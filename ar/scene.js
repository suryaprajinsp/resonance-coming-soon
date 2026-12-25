// A bot and its effects. Units are metres: it stands on y = 0, faces +z and is 1.8 tall.
import * as THREE from './vendor/ar-libs.js';
import { sound } from './sound.js';

// Seconds. CHARGE and AIM + 1 match the peaks in powerup.mp3 and cannon.mp3.
const OPEN = 2.4, RISE = 4.6, ENTRANCE = OPEN + RISE + .6;
const CHARGE = 2, AIM = 3.2, FIRE = AIM + 1, CEASE = FIRE + 1.7, POWER = CEASE + 1.2;
const MAX = 420;                                  // streaks drawn at once

// Adds light without raising canvas alpha; plain additive blending would darken the camera picture behind.
const LIGHT = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const load = (loader, url) => loader.loadAsync(new URL(url, import.meta.url).href);
const clamp01 = x => Math.min(1, Math.max(0, x)), ease = x => 1 - (1 - clamp01(x)) ** 3;
const step = (a, b, x) => { x = clamp01((x - a) / (b - a)); return x * x * (3 - 2 * x); };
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

// The gate: a delta-shaped shaft that opens in the ground, drawn on one flat quad.
// "open" cuts the hole, "trace" draws the outline, "heat" brightens everything.
function gate(color) {
  const uniforms = { color: { value: color }, open: { value: 0 }, trace: { value: 0 }, heat: { value: 0 }, time: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec2 p;varying vec3 eye;void main(){p=position.xz;vec3 o=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;eye=position-o;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 color;uniform float open,trace,heat,time;varying vec2 p;varying vec3 eye;
      float tri(vec2 q,float r){return max(-q.y,abs(q.x)*.8660254+q.y*.5)-r;}
      float band(float d,float w){return exp(-d*d/(w*w));}
      void main(){
        float r=.56*max(trace,.001),d=tri(p,r),dist=length(p);vec3 v=normalize(eye);vec3 c=vec3(0.);
        float angle=abs(atan(p.x,p.y))/3.14159,drawn=smoothstep(angle-.02,angle+.02,trace*1.08);
        c+=color*(band(d,.012)*1.5*(.32+heat)+band(d,.07)*.5*(.08+heat))*drawn;
        c+=color*band(tri(p,r+.13),.006)*drawn*(.12+heat*.6);
        float notch=step(.55,fract(atan(p.y,p.x)*12./3.14159+time*.12));c+=color*band(dist-1.42*trace,.012)*notch*(.08+heat*.7);
        c+=color*band(dist-1.52*trace,.005)*(.1+heat*.5);
        c+=color*exp(-dist*dist*2.2)*trace*(.05+heat*.2)*(1.-open*.6);
        float hole=1.-smoothstep(-.006,.006,tri(p,r*open)),inside=0.;
        if(hole>0.&&open>0.){                       // look down the shaft: glowing rims receding below the surface
          vec3 s=color*.02;vec2 slope=v.xz/max(-v.y,.12);
          for(int i=1;i<=9;i++){float z=(float(i)-fract(time*.55))*.2;vec2 q=p+slope*z;float a=time*.05*z,t=tri(mat2(cos(a),-sin(a),sin(a),cos(a))*q,r*open);
            s+=color*band(t,.012+z*.01)*exp(-z*.9)*1.1;s+=color*.018*exp(-z)*step(t,0.);}
          vec2 q=p+slope*1.7;s+=mix(color,vec3(1.),.6)*exp(-dot(q,q)*7.)*(.8+.6*heat);
          c=mix(c,s,hole);inside=hole;
        }
        float edge=1.-smoothstep(1.6,1.78,dist);gl_FragColor=vec4(c*edge,inside*.96);
        #include <colorspace_fragment>
      }` }));
  mesh.position.y = .004; mesh.renderOrder = -2; return { mesh, u: uniforms };
}

// A soft column of light with three sides, standing on the gate.
function pillar(color) {
  const uniforms = { color: { value: color }, level: { value: 0 }, time: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.1, 2.6, 3, 1, true).translate(0, 1.3, 0), new THREE.ShaderMaterial({ ...LIGHT, side: THREE.DoubleSide, uniforms,
    vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 color;uniform float level,time;varying vec2 u;void main(){float x=u.x*150.,i=floor(x),h=fract(sin(i*12.9898)*43758.5453),l=smoothstep(.5,.1,abs(fract(x)-.5)),s=.5+.5*sin(u.x*38.+sin(u.x*21.)*3.),f=pow(1.-u.y,2.4),y=fract(u.y*1.3-time*(.35+h*.5)+h*7.),r=step(.45,h)*l*smoothstep(.6,.98,y)*smoothstep(1.,.98,y);gl_FragColor=vec4(color,level*f*(.1+.14*s+.75*r));}` }));
  return { mesh, u: uniforms };
}

// The big shot: a beam along +z from its own origin.
function beam(color) {
  const uniforms = { color: { value: color }, level: { value: 0 }, time: { value: 0 }, reach: { value: 0 } }, group = new THREE.Group();
  const tube = (radius, core) => group.add(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 20, 24, true).rotateX(Math.PI / 2).translate(0, 0, .5), new THREE.ShaderMaterial({ ...LIGHT, side: THREE.DoubleSide, uniforms, defines: { CORE: core },
    vertexShader: `uniform float level,time,reach;varying float z;varying vec3 n,w;void main(){z=position.z;vec3 p=position;p.xy*=level*(1.+.12*sin(z*46.-time*60.))*mix(.55,1.,smoothstep(0.,.06,z));p.z*=reach;vec4 m=modelViewMatrix*vec4(p,1.);w=normalize(m.xyz);n=normalize(normalMatrix*vec3(position.xy,0.));gl_Position=projectionMatrix*m;}`,
    fragmentShader: `uniform vec3 color;uniform float level,time;varying float z;varying vec3 n,w;void main(){float f=pow(abs(dot(n,w)),CORE==1?.8:2.2),a=f*level*smoothstep(1.,.55,z);gl_FragColor=vec4(CORE==1?mix(color,vec3(1.),.85):color,a*(CORE==1?1.:.5+.18*sin(z*70.-time*80.)));}` })));
  tube(.15, 0); tube(.055, 1); group.traverse(o => o.frustumCulled = false); return { mesh: group, u: uniforms };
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
    o.material.normalScale?.multiplyScalar(.8);
    Object.assign(o.material, { envMap: env, envMapIntensity: 1.35, metalness: .62, roughness: 1.5, clippingPlanes: [clip] });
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
  const ray = beam(color);   // rides on the shoulder, so it follows the recoil
  pin(card.muzzle, ray.mesh); ray.mesh.quaternion.copy(bones.spine_02.getWorldQuaternion(new THREE.Quaternion())).invert(); ray.mesh.visible = false;
  const lamp = new THREE.PointLight(color, 0, 0, 0); root.add(lamp);
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(1, 3, 3);
  const rim = new THREE.DirectionalLight(color, 3); rim.position.set(-2.5, 2, -2);
  for (const l of [key, rim]) root.add(l, l.target);

  // Ground: contact shadow, glow, delta gate and shockwave.
  const flat = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; root.add(m); return m; };
  const light = o => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...LIGHT, ...o });
  const shadow = flat(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshBasicMaterial({ map: radial([[0, .75], [.5, .4], [1, 0]]), color: 0, transparent: true, depthWrite: false }), .002);
  const pool = flat(new THREE.PlaneGeometry(3, 3), light({ map: soft }), .004);
  const portal = gate(color), column = pillar(color); root.add(portal.mesh, column.mesh);
  const wave = flat(new THREE.RingGeometry(.965, 1, 96), light(), .01);

  const fx = streaks(color); root.add(fx.mesh);
  const sparks = [], bolts = [];
  const spark = (p, v, life, o = {}) => sparks.length < 300 && sparks.push({ p: p.clone(), v, life, t: 0, g: 5, w: .013, ...o });
  const burst = (p, count, speed) => { for (let i = 0; i < count; i++) spark(p, new THREE.Vector3(rnd(-1, 1), rnd(-.4, 1.2), rnd(-1, 1)).normalize().multiplyScalar(speed * rnd(.3, 1)), rnd(.4, 1.1)); };
  const lightning = (a, b, life = .22) => { const pts = [a.clone()]; for (let i = 1; i < 7; i++) pts.push(a.clone().lerp(b, i / 7).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(a.distanceTo(b) * .09))); pts.push(b.clone()); bolts.push({ pts, t: 0, life }); };
  const where = o => root.worldToLocal(o.getWorldPosition(new THREE.Vector3()));

  const mixer = new THREE.AnimationMixer(gltf.scene), actions = {};
  for (const c of gltf.animations) actions[c.name] = mixer.clipAction(c);
  let current, t = 0, clock = 0, next = 0, act = null, afterglow = 0, zap = 0, spin = 0, yaw = 0, kick = 0, shake = 0;
  const play = (name, once, speed = 1, fade = .28) => {
    const a = actions[name].reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once; a.timeScale = speed;
    if (current && current !== a) a.crossFadeFrom(current, fade, false); a.play(); current = a;
  };
  const begin = (kind, o = {}) => { if (t < ENTRANCE || act) return false; act = { kind, t: 0, done: false, ...o }; return true; };

  // Body mechanics on top of the clips. Angles are radians about the bot's own axes.
  const rig = gltf.scene, X = v3([1, 0, 0]), Y = v3([0, 1, 0]), Z = v3([0, 0, 1]), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), rigInv = new THREE.Matrix4();
  const at = (b, out = new THREE.Vector3()) => out.setFromMatrixPosition(b.matrixWorld).applyMatrix4(rigInv);
  const turnQ = (b, q) => { b.parent.getWorldQuaternion(q2).premultiply(q3.copy(rigQ).invert()); b.quaternion.premultiply(q3.copy(q2).invert().multiply(q).multiply(q2)); b.updateMatrixWorld(true); };
  const rigQ = new THREE.Quaternion(), turn = (b, axis, angle) => { if (Math.abs(angle) > 1e-4) turnQ(b, q1.setFromAxisAngle(axis, angle)); };
  const swing = (b, from, to) => turnQ(b, q1.setFromUnitVectors(from.normalize(), to.normalize()));
  const plant = (side, foot, footQ) => {   // two-bone leg IK keeps the sole where the clip put it
    const hip = bones['thigh_' + side], knee = bones['calf_' + side], sole = bones['foot_' + side], h = at(hip), k = at(knee), f = at(sole), a = h.distanceTo(k), b = k.distanceTo(f);
    const line = foot.clone().sub(h), d = Math.min(line.length(), (a + b) * .999); line.normalize();
    const pole = k.clone().sub(h).addScaledVector(Z, .12); pole.addScaledVector(line, -pole.dot(line)).normalize();
    const c = (a * a + d * d - b * b) / (2 * a * d), kneeTo = h.clone().addScaledVector(line, a * c).addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - c * c)));
    swing(hip, k.sub(h), kneeTo.clone().sub(h)); const k2 = at(knee); swing(knee, at(sole).sub(k2), foot.clone().sub(k2));
    sole.getWorldQuaternion(q2).premultiply(q3.copy(rigQ).invert()); turnQ(sole, q1.copy(footQ).multiply(q2.invert()));
  };
  const look = { yaw: 0, pitch: 0 }, viewer = new THREE.Vector3(0, 1.5, 4);
  const pose = { crouch: 0, lean: 0, twist: 0, spread: 0, bend: 0, raise: 0, hold: 0, nod: 0 };
  function mechanics(dt, want, speed) {
    for (const k in pose) pose[k] += ((want[k] || 0) - pose[k]) * (1 - Math.exp(-dt * speed));
    rig.updateWorldMatrix(true, true); rigInv.copy(rig.matrixWorld).invert(); rig.getWorldQuaternion(rigQ);
    const feet = ['L', 'R'].map(s => { const f = bones['foot_' + s]; return [s, at(f), f.getWorldQuaternion(new THREE.Quaternion()).premultiply(q3.copy(rigQ).invert())]; });
    const breath = Math.sin(clock * 1.7), sway = Math.sin(clock * .83);
    bones.pelvis.position.y -= pose.crouch + .004 + .004 * breath; bones.pelvis.position.z -= kick * .07; bones.pelvis.position.x += .012 * sway; bones.pelvis.updateMatrixWorld(true);
    for (const f of feet) if (grounded) plant(...f);
    turn(bones.spine_01, X, pose.lean * .5 - kick * .16); turn(bones.spine_02, X, pose.lean * .5 - kick * .14 + .012 * breath + shake * rnd(-.012, .012));
    turn(bones.spine_01, Y, pose.twist + .02 * sway);
    for (const [s, m] of [['L', 1], ['R', -1]]) {
      const up = bones['upperarm_' + s], low = bones['lowerarm_' + s];
      turn(up, Z, m * (pose.spread + .015 * breath)); turn(up, X, -pose.raise); turn(low, X, -pose.bend);
      if (s === 'R' && pose.hold) { turn(up, X, -pose.hold * .9); turn(up, Z, -pose.hold * .35); turn(low, X, -pose.hold * 1.75); }   // hand up to steady the cannon
      if (s === 'L' && pose.hold) { turn(up, X, pose.hold * .25); turn(up, Z, pose.hold * .3); turn(low, X, -pose.hold * .7); }
    }
    // The head follows whoever is holding the phone.
    const e = viewer.clone().applyMatrix4(rigInv).sub(at(bones.head)), free = act?.kind === 'strike' ? .3 : 1, ly = Math.atan2(e.x, e.z), k = 1 - Math.exp(-dt * 4);
    look.yaw += ((Math.abs(ly) < 1.9 ? THREE.MathUtils.clamp(ly, -.8, .8) : 0) * free - look.yaw) * k;
    look.pitch += (THREE.MathUtils.clamp(-Math.atan2(e.y, Math.hypot(e.x, e.z)), -.45, .3) * free * (t > ENTRANCE - 1.2 ? 1 : 0) - look.pitch) * k;
    turn(bones.neck, Y, look.yaw * .4 - pose.twist * .6); turn(bones.head, Y, look.yaw * .6); turn(bones.head, X, look.pitch + pose.nod);
  }
  let grounded = false;
  // The mixer only writes bones whose clip value changed, so undo last frame's mechanics before it runs.
  const base = mesh.skeleton.bones.map(b => [b, b.position.clone(), b.quaternion.clone()]);
  const clipPose = dt => {
    for (const [b, p, q] of base) { b.position.copy(p); b.quaternion.copy(q); }
    mixer.update(dt);
    for (const [b, p, q] of base) { p.copy(b.position); q.copy(b.quaternion); }
  };

  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  const strike = () => { const s = card.strikes[next % card.strikes.length]; if (begin('strike', { at: s[2] / .85, bone: s[1] })) { play(s[0], true, .85, .12); next++; } };
  const api = {
    root, viewer, get busy() { return t < ENTRANCE || !!act; },
    restart() { t = 0; act = null; afterglow = kick = shake = spin = yaw = 0; sparks.length = bolts.length = 0; ray.mesh.visible = false; mixer.stopAllAction(); for (const [b, p, q] of base) { p.copy(b.position); q.copy(b.quaternion); } current = null; play(card.idle); sound.play('portal', .9); },
    move: strike,
    fire() { if (begin('cannon')) { play(card.idle); sound.play('cannon'); } },
    powerUp() { if (begin('power')) { play(card.idle); sound.play('powerup'); } },
    spin(angle) { yaw += angle; spin = angle * 60; },   // a drag; it coasts to a stop afterwards
    face() { yaw = Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI; spin = 0; },
    update(dt) {
      const before = t; t += dt; clock += dt; clipPose(dt); let charge = 0, want = {}, speed = 6;
      yaw += spin * dt; spin *= Math.exp(-dt * 4);
      kick *= Math.exp(-dt * 5); shake = 0;

      // Entrance: the outline draws itself out from the card's centre, the shaft opens, the bot rises above it, then lands.
      const trace = ease(t / 1.5), up = step(OPEN, OPEN + RISE, t), land = step(OPEN + RISE, ENTRANCE, t), shut = step(ENTRANCE, ENTRANCE + 1.2, t);
      const hole = step(1.1, OPEN, t) * (1 - shut), entering = t < ENTRANCE;
      grounded = t > OPEN + RISE + .3;
      bot.visible = t > OPEN; bot.position.y = -2.05 + up * 2.2 - land * .15; bot.rotation.y = yaw + (1 - up) * -2.4;
      if (entering) want = { spread: .32, bend: .25, nod: .25 * (1 - step(OPEN + RISE * .7, OPEN + RISE, t)) };
      if (before < ENTRANCE && !entering) { pose.crouch = .13; sound.play('strike', .5); landing(); }

      root.updateWorldMatrix(true, true); clip.copy(floor).applyMatrix4(root.matrixWorld);
      let beamOn = 0;
      if (act) {
        act.t += dt;
        if (act.kind === 'strike') {
          want = { crouch: .05, lean: .06 };
          if (!act.done && act.t > act.at) { act.done = true; const p = where(bones[act.bone]); burst(p, 34, 2.6); lightning(where(core), p); sound.play('strike', .8); }
          if (act.t > .4 && !current.isRunning()) { act = null; play(card.idle); }
        } else {
          const cannonAt = act.kind === 'power' ? AIM : 0;
          if (act.kind === 'power' && act.t < AIM) {
            if (act.t < CHARGE) {   // crouch, gather sparks into the core
              const k = act.t / CHARGE; charge = k ** 1.6; shake = charge * .7; want = { crouch: .06 + .1 * k, lean: .3 + .1 * k, spread: .3, bend: .75, nod: .3 };
              for (let i = 0; i < 2; i++) if (Math.random() < .25 + charge) {
                const a = rnd(0, 6.28), d = rnd(.8, 1.5), p = new THREE.Vector3(Math.cos(a) * d, rnd(.02, .5), Math.sin(a) * d);
                spark(p, new THREE.Vector3(-Math.sin(a), .6, Math.cos(a)).multiplyScalar(1.6), .9, { pull: where(core), g: 0, w: .013 });
              }
            } else {   // release
              speed = 16; want = act.t < CHARGE + .75 ? { crouch: -.01, lean: -.24, spread: 1.05, bend: .35, nod: -.25 } : { crouch: .04, spread: .3, bend: .3 };
              if (!act.done) { act.done = true; afterglow = 1; burst(where(core), 110, 4.5); buzz(60);
                for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28; spark(new THREE.Vector3(Math.cos(a) * .3, .03, Math.sin(a) * .3), new THREE.Vector3(Math.cos(a) * 2.6, rnd(.3, 1.4), Math.sin(a) * 2.6), rnd(.5, 1)); } }
            }
          } else {   // cannon: brace, charge the muzzle, hold the beam, recover
            const c = act.t - cannonAt, fire = FIRE - AIM, cease = CEASE - AIM;
            if (act.kind === 'power' && !act.aimed) { act.aimed = true; sound.play('cannon'); }
            want = c < cease + .25 ? { crouch: .11, lean: c > fire ? .2 : .13, hold: 1, twist: -.06 } : { crouch: .02 }; speed = 8;
            if (c < fire) {
              charge = .35 * (c / fire); muzzleGlow = c / fire; shake = muzzleGlow * .4;
              if (Math.random() < .75) { const m = where(muzzle), o = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-.2, 1.2)).normalize().multiplyScalar(rnd(.35, .6)); spark(m.clone().add(o), o.clone().multiplyScalar(-.5), .45, { pull: m, g: 0, w: .01 }); }
            } else if (c < cease) {
              if (!act.shot) { act.shot = true; kick = 1.15; buzz([90, 40, 220]); burst(where(muzzle), 60, 3.4); rings.push(0, .12, .26); }
              beamOn = step(fire, fire + .08, c) * (1 - step(cease - .22, cease, c)); shake = 1; kick = Math.max(kick, .42); muzzleGlow = 1.3; charge = .3;
              if (Math.random() < .7) { const m = where(muzzle), f = ahead(); spark(m.addScaledVector(f, .1), f.multiplyScalar(rnd(1, 3)).add(new THREE.Vector3(rnd(-1.3, 1.3), rnd(-.6, 1.6), rnd(-1.3, 1.3))), rnd(.3, .7)); }
              if (Math.random() < dt * 9) lightning(where(core), where(muzzle), .16);
            } else muzzleGlow = Math.max(0, 1 - (c - cease) * 1.6);
            if (c > POWER - AIM) { act = null; muzzleGlow = 0; }
          }
        }
      }
      if (!act) muzzleGlow = 0;
      mechanics(dt, want, speed); root.updateWorldMatrix(true, true);
      const heart = where(core); core.userData.at.copy(heart);
      afterglow = Math.max(0, afterglow - dt / 7);
      const energy = charge * 5 + afterglow * 3.5, breath = .5 + .5 * Math.sin(clock * 2.1), awake = step(OPEN + RISE * .35, OPEN + RISE * .8, t);

      ray.mesh.visible = beamOn > .01; ray.u.level.value = beamOn; ray.u.time.value = clock; ray.u.reach.value = 6;

      // Small arcs crawl over the armour while it is charged.
      zap -= dt;
      if (zap < 0 && energy > .8 && !entering) {
        zap = rnd(.09, .2) * (1 + 3 / energy);
        const names = ['hand_L', 'hand_R', 'foot_L', 'foot_R', 'head', 'lowerarm_L', 'lowerarm_R', 'calf_L', 'calf_R'], b = names[Math.random() * names.length | 0];
        lightning(b.startsWith('foot') || b.startsWith('calf') ? tmpA.set(rnd(-.9, .9), .01, rnd(-.6, .9)).clone() : heart, where(bones[b]));
      }
      if (entering) {   // sparks run along the rim, then stream up out of the shaft
        if (t < OPEN && Math.random() < .8) spark(onRim(rnd(0, 3), .56 * trace), new THREE.Vector3(rnd(-.3, .3), rnd(.3, 1.3), rnd(-.3, .3)), rnd(.3, .7));
        if (t > OPEN && t < OPEN + RISE) { if (Math.random() < .6) spark(new THREE.Vector3(rnd(-.45, .45), .01, rnd(-.45, .3)), new THREE.Vector3(0, rnd(.9, 2.2), 0), rnd(.6, 1.1), { g: 0, w: .009 }); if (Math.random() < dt * 2.5) lightning(onRim(rnd(0, 3), .56), where(bones[['hand_L', 'hand_R', 'calf_L', 'calf_R'][Math.random() * 4 | 0]]).setY(Math.max(.02, where(bones.hand_L).y))); }
      }
      if (Math.random() < dt * (3 + energy * 5) && up > .9) spark(new THREE.Vector3(rnd(-.8, .8), .02, rnd(-.8, .8)), new THREE.Vector3(0, rnd(.3, .8), 0), rnd(.8, 1.8), { g: 0, w: .009 });

      power.value = .25 + awake * (1.4 + breath * 1.2 + energy * 1.6);
      coreGlow = Math.min(1, awake * (.32 + .18 * breath + energy * .13)); core.scale.setScalar(.38 + .06 * breath + energy * .13);
      muzzle.material.opacity = Math.min(1, muzzleGlow); muzzle.scale.setScalar(.18 + muzzleGlow * .34 + shake * rnd(0, .05));
      lamp.position.copy(heart).z += .35; lamp.intensity = awake * (.4 + breath * .3 + energy * .7) + beamOn * 2;
      const lit = entering ? step(0, 1, t) * (1 - land * .4) : (1 - shut) * .6;
      portal.u.trace.value = trace; portal.u.open.value = hole; portal.u.time.value = clock; portal.u.heat.value = Math.max(lit * (1 - shut), Math.min(energy, 5) * .13);
      column.u.level.value = step(1.6, OPEN + .4, t) * (1 - step(OPEN + RISE * .75, ENTRANCE, t)); column.u.time.value = clock; column.mesh.visible = column.u.level.value > .005;
      shadow.material.opacity = shut * .8; pool.material.opacity = .1 * lit + shut * (.07 + .03 * breath + Math.min(energy, 5) * .06);
      const w = act?.kind === 'power' && act.done ? (act.t - CHARGE) / .9 : thud; thud += dt / .8; wave.visible = w < 1; wave.scale.setScalar(.3 + ease(w) * 2.4); wave.material.opacity = .8 * (1 - clamp01(w)) ** 2;

      fx.begin();
      for (let i = sparks.length; i--;) {
        const s = sparks[i]; s.t += dt; if (s.t > s.life) { sparks.splice(i, 1); continue; }
        if (s.pull) s.v.lerp(tmpA.copy(s.pull).sub(s.p).multiplyScalar(4), dt * 5); else s.v.y -= s.g * dt;
        s.p.addScaledVector(s.v, dt); if (s.p.y < .01 && s.v.y < 0) { s.p.y = .01; s.v.multiplyScalar(.5).y *= -1; }
        fx.add(tmpB.copy(s.p).addScaledVector(s.v, -.045), s.p, s.w, 1 - (s.t / s.life) ** 2);
      }
      for (let i = bolts.length; i--;) { const b = bolts[i]; b.t += dt; if (b.t > b.life) { bolts.splice(i, 1); continue; } for (let k = 1; k < b.pts.length; k++) fx.add(b.pts[k - 1], b.pts[k], .022, 1 - b.t / b.life); }
      if (rings.length) {   // pressure rings running down the beam
        const m = where(muzzle), f = ahead(), side = new THREE.Vector3().crossVectors(f, Y).normalize(), top = new THREE.Vector3().crossVectors(side, f);
        for (let i = rings.length; i--;) { const k = rings[i] += dt; if (k > .75) { rings.splice(i, 1); continue; } const age = Math.max(0, k - .1 * i), R = .08 + age * .75, o = m.clone().addScaledVector(f, .15 + age * 1.6), pt = a => o.clone().addScaledVector(side, Math.cos(a) * R).addScaledVector(top, Math.sin(a) * R); for (let j = 0; j < 20; j++) fx.add(pt(j / 20 * 6.283), pt((j + 1) / 20 * 6.283), .012, .9 * (1 - k / .75)); }
      }
      fx.end(); sound.hum(awake * (.03 + Math.min(energy, 5) * .02));
    },
  };
  let muzzleGlow = 0, thud = 2; const rings = [], chestRest = bones.spine_02.getWorldQuaternion(new THREE.Quaternion()).invert(), corner = [v3([.866, 0, -.5]), v3([0, 0, 1]), v3([-.866, 0, -.5])];
  const ahead = () => { const q = bones.spine_02.getWorldQuaternion(new THREE.Quaternion()).premultiply(root.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(chestRest); return v3([0, 0, 1]).applyQuaternion(q); };
  const onRim = (u, r) => corner[u | 0].clone().lerp(corner[((u | 0) + 1) % 3], u % 1).multiplyScalar(r * 2).setY(.01);
  const landing = () => { thud = 0; for (let i = 0; i < 18; i++) { const a = i / 18 * 6.28; spark(new THREE.Vector3(Math.cos(a) * .3, .03, Math.sin(a) * .3), new THREE.Vector3(Math.cos(a) * 1.8, rnd(.2, .8), Math.sin(a) * 1.8), rnd(.3, .7)); } };
  const buzz = p => { try { navigator.vibrate?.(p); } catch { /* not allowed here */ } };
  return api;
}
