// A bot and its effects. Units are metres: it stands on y = 0, faces +z and is 1.8 tall.
import * as THREE from './vendor/ar-libs.js';
import { sound } from './sound.js';

const ENTRANCE = 2.2, CHARGE = 2, POWER = 5.5;   // seconds; CHARGE matches the build-up in powerup.mp3
const MAX = 420;                                  // streaks drawn at once

// Adds light without raising canvas alpha; plain additive blending would darken the camera picture behind.
const LIGHT = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const load = (loader, url) => loader.loadAsync(new URL(url, import.meta.url).href);
const clamp01 = x => Math.min(1, Math.max(0, x)), ease = x => 1 - (1 - clamp01(x)) ** 3;
const rnd = (a, b) => a + Math.random() * (b - a);

function radial(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, a] of stops) r.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

// Every spark and lightning segment is one camera-facing quad between two points.
function streaks(color) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
  const A = attr('a', 3), B = attr('b', 3), S = attr('s', 2);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...LIGHT, side: THREE.DoubleSide, uniforms: { color: { value: new THREE.Color(color) } },
    vertexShader: `attribute vec3 a,b;attribute vec2 s;varying vec2 u;varying float o;
      void main(){vec4 p=modelViewMatrix*vec4(a,1.),q=modelViewMatrix*vec4(b,1.);vec3 d=q.xyz-p.xyz+vec3(1e-6,0.,0.),c=mix(p.xyz,q.xyz,position.x);
      vec3 n=normalize(cross(d,c));float k=length(modelViewMatrix[0].xyz);c+=n*position.y*s.x*k+normalize(d)*(position.x*2.-1.)*s.x*k;u=vec2(position.x,position.y);o=s.y;gl_Position=projectionMatrix*vec4(c,1.);}`,
    fragmentShader: `uniform vec3 color;varying vec2 u;varying float o;
      void main(){float e=1.-abs(u.y),h=smoothstep(.55,1.,e);gl_FragColor=vec4(mix(color,vec3(1.),h),e*e*o*smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x));}` }));
  mesh.frustumCulled = false; let n = 0;
  return { mesh, begin() { n = 0; }, add(a, b, width, alpha) { if (n >= MAX || alpha <= 0) return; A.setXYZ(n, a.x, a.y, a.z); B.setXYZ(n, b.x, b.y, b.z); S.setXY(n++, width, alpha); },
    end() { geo.instanceCount = n; mesh.visible = n > 0; A.needsUpdate = B.needsUpdate = S.needsUpdate = true; } };
}

export async function createScene(renderer, card) {
  const loader = new THREE.GLTFLoader(); loader.setMeshoptDecoder(THREE.MeshoptDecoder);
  const gltf = await load(loader, card.model);
  const root = new THREE.Group(), color = new THREE.Color(card.color), v3 = a => new THREE.Vector3(...a);
  renderer.localClippingEnabled = true;
  const env = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment()).texture;
  const soft = radial([[0, 1], [.4, .35], [1, 0]]);

  // Bot. Its painted lights are picked out by saturation and driven by one "power" value.
  const power = { value: 1 }, clip = new THREE.Plane(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const bot = new THREE.Group(); root.add(bot); bot.add(gltf.scene);
  let mesh;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    mesh = o; o.frustumCulled = false;
    Object.assign(o.material, { envMap: env, envMapIntensity: 1.8, metalness: .55, roughness: 1.4, clippingPlanes: [clip] });
    o.material.onBeforeCompile = s => {
      s.uniforms.power = power; s.uniforms.glow = { value: color };
      s.fragmentShader = 'uniform float power;uniform vec3 glow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>',
        `float hi=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b)),lo=min(diffuseColor.r,min(diffuseColor.g,diffuseColor.b));
         float lit=smoothstep(.45,.75,(hi-lo)/max(hi,.001))*smoothstep(.12,.35,hi)*step(.5,dot(normalize(diffuseColor.rgb+1e-4),normalize(glow+1e-4)));
         totalEmissiveRadiance+=lit*power*mix(glow,vec3(1.),min(power*.03,.25))*hi;`);
    };
  });
  const bones = Object.fromEntries(mesh.skeleton.bones.map(b => [b.name, b]));
  // Pins an object to a rest-pose point so it follows the chest.
  gltf.scene.updateMatrixWorld(true);
  const pin = (point, object) => { object.position.copy(bones.spine_02.worldToLocal(v3(point))); bones.spine_02.add(object); return object; };
  const flare = (size, opacity) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color, ...LIGHT, opacity })); s.scale.setScalar(size); return s; };
  const core = pin(card.core, flare(.5, .5)), muzzle = pin(card.muzzle, flare(.3, 0));
  // Drawn over the chest so the armour never slices it, and faded out when seen from behind.
  core.material.depthTest = false; core.renderOrder = 5; let coreGlow = 0;
  const seenFrom = new THREE.Vector3();
  core.onBeforeRender = (r, s, cam) => { root.worldToLocal(seenFrom.setFromMatrixPosition(cam.matrixWorld)).sub(core.userData.at).normalize(); core.material.opacity = coreGlow * THREE.MathUtils.smoothstep(seenFrom.z, -.1, .5); };
  core.userData.at = v3(card.core);
  const lamp = new THREE.PointLight(color, 0, 0, 0); root.add(lamp);
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(1, 3, 3);
  const rim = new THREE.DirectionalLight(color, 3); rim.position.set(-2.5, 2, -2);
  for (const l of [key, rim]) root.add(l, l.target);

  // Ground: contact shadow, glow, delta gate and shockwave.
  const flat = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; root.add(m); return m; };
  const light = o => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...LIGHT, ...o });
  const shadow = flat(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshBasicMaterial({ map: radial([[0, .75], [.5, .4], [1, 0]]), color: 0, transparent: true, depthWrite: false }), .002);
  const pool = flat(new THREE.PlaneGeometry(3, 3), light({ map: soft }), .004);
  const delta = (r, w) => { const tri = s => [90, 210, 330].map(d => new THREE.Vector2(Math.cos(d * Math.PI / 180) * s, -Math.sin(d * Math.PI / 180) * s)); const s = new THREE.Shape(tri(r)); s.holes.push(new THREE.Path(tri(r - w))); return new THREE.ShapeGeometry(s); };
  const gates = [flat(delta(.95, .07), light(), .006), flat(delta(.68, .035), light(), .007), flat(new THREE.RingGeometry(.98, 1, 72), light(), .008)];
  const wave = flat(new THREE.RingGeometry(.965, 1, 96), light(), .01);

  const fx = streaks(color); root.add(fx.mesh);
  const sparks = [], bolts = []; let shot = null;
  const spark = (p, v, life, o = {}) => sparks.length < 300 && sparks.push({ p: p.clone(), v, life, t: 0, g: 5, w: .013, ...o });
  const burst = (p, count, speed) => { for (let i = 0; i < count; i++) spark(p, new THREE.Vector3(rnd(-1, 1), rnd(-.4, 1.2), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(.3, 1)), rnd(.4, 1.1)); };
  const lightning = (a, b, life = .22) => { const pts = [a.clone()]; for (let i = 1; i < 7; i++) pts.push(a.clone().lerp(b, i / 7).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(a.distanceTo(b) * .09))); pts.push(b.clone()); bolts.push({ pts, t: 0, life }); };
  const where = o => root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));

  const mixer = new THREE.AnimationMixer(gltf.scene), actions = {};
  for (const c of gltf.animations) actions[c.name] = mixer.clipAction(c);
  let current, t = 0, clock = 0, next = 0, act = null, afterglow = 0, zap = 0;
  const play = (name, once) => {
    const a = actions[name].reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (current && current !== a) a.crossFadeFrom(current, .18, false); a.play(); current = a;
  };
  const begin = (kind, o = {}) => { if (t < ENTRANCE || act) return false; act = { kind, t: 0, done: false, ...o }; return true; };

  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  const api = {
    root, get busy() { return t < ENTRANCE || !!act; },
    restart() { t = 0; act = shot = null; afterglow = 0; sparks.length = bolts.length = 0; mixer.stopAllAction(); current = null; play(card.idle); sound.play('arrive', .8); },
    // Tap: strikes, with the cannon every third go.
    move() {
      const n = next % 3; if (n === 2) { if (!begin('cannon')) return; play(card.cannon, true); }
      else { const s = card.strikes[(next - Math.floor(next / 3)) % card.strikes.length]; if (!begin('strike', { at: s[2], bone: s[1] })) return; play(s[0], true); }
      next++;
    },
    powerUp() { if (begin('power')) { play(card.charge, true); sound.play('powerup'); } },
    update(dt) {
      t += dt; clock += dt; mixer.update(dt);
      const rise = ease((t - .4) / (ENTRANCE - .4)), open = ease(t / .7); let charge = 0;
      bot.visible = t > .4; bot.position.y = (1 - rise) * -1.95; bot.rotation.y = (1 - rise) * -1.6;
      root.updateWorldMatrix(true, true); clip.copy(floor).applyMatrix4(root.matrixWorld);
      const heart = where(core); core.userData.at.copy(heart);

      if (act) {
        act.t += dt;
        if (act.kind === 'strike') {
          if (!act.done && act.t > act.at) { act.done = true; const p = where(bones[act.bone]); burst(p, 34, 2.6); lightning(heart, p); sound.play('strike', .8); }
          if (act.t > .4 && !current.isRunning()) { act = null; play(card.idle); }
        } else if (act.kind === 'cannon') {
          charge = act.done ? 0 : clamp01(act.t / .3) * .4;
          if (!act.done && act.t > .3) { act.done = true; const p = where(muzzle); shot = { p, t: 0 }; burst(p, 26, 2.2); sound.play('strike'); }
          if (act.t > .5 && !current.isRunning()) { act = null; play(card.idle); }
        } else {
          if (act.t < CHARGE) {
            charge = (act.t / CHARGE) ** 1.6;
            for (let i = 0; i < 2; i++) if (Math.random() < .25 + charge) {   // sparks spiral up into the core
              const a = rnd(0, 6.28), r = rnd(.8, 1.5), p = new THREE.Vector3(Math.cos(a) * r, rnd(.02, .5), Math.sin(a) * r);
              spark(p, new THREE.Vector3(-Math.sin(a), .6, Math.cos(a)).multiplyScalar(1.6), .9, { pull: heart, g: 0, w: .013 });
            }
          } else if (!act.done) {
            act.done = true; afterglow = 1; play(card.release, true); burst(heart, 110, 4.5);
            for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28; spark(new THREE.Vector3(Math.cos(a) * .3, .03, Math.sin(a) * .3), new THREE.Vector3(Math.cos(a) * 2.6, rnd(.3, 1.4), Math.sin(a) * 2.6), rnd(.5, 1)); }
          } else if (current !== actions[card.idle] && !current.isRunning()) play(card.idle);
          if (act.t > POWER) act = null;
        }
      }
      afterglow = Math.max(0, afterglow - dt / 6);
      const energy = charge * 5 + afterglow * 3.5, breath = .5 + .5 * Math.sin(clock * 2.1);

      // Small arcs crawl over the armour while it is charged.
      zap -= dt;
      if (zap < 0 && energy > .8 && t > ENTRANCE) {
        zap = rnd(.09, .2) * (1 + 3 / energy);
        const names = ['hand_L', 'hand_R', 'foot_L', 'foot_R', 'head', 'lowerarm_L', 'lowerarm_R', 'calf_L', 'calf_R'], b = names[Math.random() * names.length | 0];
        lightning(b.startsWith('foot') || b.startsWith('calf') ? tmpA.set(rnd(-.9, .9), .01, rnd(-.6, .9)).clone() : heart, where(bones[b]));
      }
      if (Math.random() < dt * (3 + energy * 5) && rise > .3) spark(new THREE.Vector3(rnd(-.8, .8), .02, rnd(-.8, .8)), new THREE.Vector3(0, rnd(.3, .8), 0), rnd(.8, 1.8), { g: 0, w: .009 });

      power.value = rise * (1.6 + breath * 1.2 + energy * 1.6);
      coreGlow = Math.min(1, rise * (.32 + .18 * breath + energy * .13)); core.scale.setScalar(.38 + .06 * breath + energy * .13);
      muzzle.material.opacity = Math.max(charge && act?.kind === 'cannon' ? 1 : 0, shot ? 1 - shot.t * 5 : 0);
      lamp.position.copy(heart).z += .35; lamp.intensity = rise * (.4 + breath * .3 + energy * .7);
      shadow.material.opacity = rise * .8; pool.material.opacity = open * (.22 + .06 * breath + Math.min(energy, 5) * .1);
      const gate = open * (t < ENTRANCE ? 1 : .35 + Math.min(energy, 5) * .13 + Math.max(0, ENTRANCE + .8 - t) * .6);
      gates[0].material.opacity = gate; gates[1].material.opacity = gate * .8; gates[2].material.opacity = gate * .6;
      gates[1].rotation.z = clock * .4; gates.forEach(g => g.scale.setScalar(Math.max(open, .001)));
      const w = act?.kind === 'power' && act.done ? (act.t - CHARGE) / .9 : 2; wave.visible = w < 1; wave.scale.setScalar(.3 + ease(w) * 2.4); wave.material.opacity = .8 * (1 - clamp01(w)) ** 2;

      fx.begin();
      for (let i = sparks.length; i--;) {
        const s = sparks[i]; s.t += dt; if (s.t > s.life) { sparks.splice(i, 1); continue; }
        if (s.pull) s.v.lerp(tmpA.copy(s.pull).sub(s.p).multiplyScalar(4), dt * 5); else s.v.y -= s.g * dt;
        s.p.addScaledVector(s.v, dt); if (s.p.y < .01 && s.v.y < 0) { s.p.y = .01; s.v.multiplyScalar(.5).y *= -1; }
        fx.add(tmpB.copy(s.p).addScaledVector(s.v, -.045), s.p, s.w, 1 - (s.t / s.life) ** 2);
      }
      for (let i = bolts.length; i--;) { const b = bolts[i]; b.t += dt; if (b.t > b.life) { bolts.splice(i, 1); continue; } for (let k = 1; k < b.pts.length; k++) fx.add(b.pts[k - 1], b.pts[k], .022, 1 - b.t / b.life); }
      if (shot) { shot.t += dt; const z = shot.t * 9; fx.add(tmpA.copy(shot.p).setZ(shot.p.z + Math.max(0, z - .8)), tmpB.copy(shot.p).setZ(shot.p.z + z), .07, clamp01(2 - shot.t * 4)); if (shot.t > .5) shot = null; }
      fx.end(); sound.hum(rise * (.03 + Math.min(energy, 5) * .02));
    },
  };
  return api;
}
