// The AR scene. Units: the tracked print is 1 wide, centred on 0,0; +z comes out of the print.
import * as THREE from './vendor/ar-libs.js';

const BOT_HEIGHT = 1.12;   // relative to the print's width
const PORTAL = { size: 0.867, y: -0.033 };   // where the fingerprint sits on the print
const HOVER = 0.38;        // how far the bot floats in front of the print
const ENTRANCE = 2.2;      // seconds
const MOVES = ['Delta_Fire', 'Delta_Punch', 'Delta_CalderaBreak', 'Delta_Hook', 'Delta_Kick', 'Delta_DropKick'];

// Adds light without raising canvas alpha; plain additive blending would darken the camera picture behind.
const LIGHT = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

const load = (loader, url) => loader.loadAsync(new URL(url, import.meta.url).href);
const ease = t => 1 - Math.pow(1 - THREE.MathUtils.clamp(t, 0, 1), 3);

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.4, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export async function createScene(renderer) {
  const gltfLoader = new THREE.GLTFLoader(); gltfLoader.setMeshoptDecoder(THREE.MeshoptDecoder);
  const [gltf, art, ridges] = await Promise.all([
    load(gltfLoader, 'delta-bot.glb'),
    load(new THREE.TextureLoader(), 'ridges.jpg'),
    fetch(new URL('ridges.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('ridges.json ' + r.status); return r.json(); }),
  ]);
  const root = new THREE.Group();
  renderer.localClippingEnabled = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new THREE.RoomEnvironment()).texture;

  // Portal: the print's own ridges lift off the surface.
  art.colorSpace = THREE.SRGBColorSpace;
  const portal = ridges.map(({ o }) => {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(o.map(p => new THREE.Vector2(...p))));
    const pos = geo.attributes.position, uv = geo.attributes.uv; let r = 0;
    for (let i = 0; i < pos.count; i++) { uv.setXY(i, pos.getX(i) + .5, pos.getY(i) + .5); r += Math.hypot(pos.getX(i), pos.getY(i)) / pos.count; }
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: art, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    mesh.userData.r = r; mesh.scale.setScalar(PORTAL.size); mesh.position.y = PORTAL.y; root.add(mesh); return mesh;
  });

  const glow = glowTexture();
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.9),
    new THREE.MeshBasicMaterial({ map: glow, color: 0x2a9dff, transparent: true, ...LIGHT, depthWrite: false, toneMapped: false }));
  halo.position.z = .16; root.add(halo);

  // Threads: light strands running from the print out to the bot's depth.
  const N = 72, line = new Float32Array(N * 6), col = new Float32Array(N * 6);
  const cyan = new THREE.Color(0x4fd8ff), pink = new THREE.Color(0xff3fb4), tmp = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2, x = Math.cos(a) * .42, y = Math.sin(a) * .42;
    line.set([x, y, 0, x * 1.12, y * 1.12, .16 + .3 * Math.abs(Math.sin(i * 7.3))], i * 6);
    tmp.lerpColors(cyan, pink, x + .5); col.set([tmp.r, tmp.g, tmp.b, 0, 0, 0], i * 6);
  }
  const threadGeo = new THREE.BufferGeometry();
  threadGeo.setAttribute('position', new THREE.BufferAttribute(line, 3)); threadGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const threads = new THREE.LineSegments(threadGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, ...LIGHT, depthWrite: false, toneMapped: false }));
  threads.position.y = PORTAL.y; root.add(threads);

  const M = 90, seed = Array.from({ length: M }, () => [Math.random() * Math.PI * 2, .15 + Math.random() * .5, Math.random(), .12 + Math.random() * .2]);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 3), 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: glow, color: 0x8fe9ff, size: .03, transparent: true, ...LIGHT, depthWrite: false, toneMapped: false }));
  dust.frustumCulled = false; root.add(dust);

  // Bot. It is clipped at the print surface so it appears to climb out of it.
  const clip = new THREE.Plane(), clipLocal = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const bot = new THREE.Group(); root.add(bot); bot.add(gltf.scene);
  gltf.scene.scale.setScalar(BOT_HEIGHT / 1.8); gltf.scene.position.y = -BOT_HEIGHT * .5;
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false; o.material.envMap = env; o.material.envMapIntensity = 2.2; o.material.clippingPlanes = [clip];
  });
  const key = new THREE.DirectionalLight(0xffffff, 3); key.position.set(.6, 1.2, 2);
  const rimA = new THREE.DirectionalLight(0x35c8ff, 5); rimA.position.set(-2, .6, -.4);
  const rimB = new THREE.DirectionalLight(0xff2fa8, 4); rimB.position.set(2, .4, -.4);
  for (const l of [key, rimA, rimB]) root.add(l, l.target);

  const mixer = new THREE.AnimationMixer(gltf.scene), actions = {};
  for (const c of gltf.animations) actions[c.name] = mixer.clipAction(c);
  let current = null, next = 0, t = 0, clock = 0;
  const play = (name, once) => {
    const a = actions[name].reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (current && current !== a) a.crossFadeFrom(current, .2, false);
    a.play(); current = a;
  };
  mixer.addEventListener('finished', () => play('Delta_Idle'));

  const api = {
    root,
    restart() { t = 0; mixer.stopAllAction(); current = null; play('Delta_Idle'); },
    move() { if (t < ENTRANCE || current !== actions.Delta_Idle) return; play(MOVES[next++ % MOVES.length], true); },
    update(dt) {
      t += dt; clock += dt; mixer.update(dt);
      const open = ease(t / .9), rise = ease((t - .5) / (ENTRANCE - .5));
      for (const m of portal) {
        m.position.z = open * (.03 + .09 * (.5 - m.userData.r) * 2 + .02 * Math.sin(clock * 2.2 - m.userData.r * 14));
        m.material.opacity = open;
      }
      halo.material.opacity = open * (.42 + .06 * Math.sin(clock * 1.7));
      threads.scale.z = Math.max(open, .001); threads.material.opacity = open * .8; threads.rotation.z = clock * .12;
      const p = dustGeo.attributes.position;
      seed.forEach(([a, r, o, v], i) => { const k = (o + clock * v) % 1; p.setXYZ(i, Math.cos(a + clock * .2) * r, Math.sin(a + clock * .2) * r, k * .75); });
      p.needsUpdate = true; dust.material.opacity = open * .8;
      bot.visible = t > .5;
      bot.position.set(0, .03 * Math.sin(clock * 1.6) * rise, THREE.MathUtils.lerp(-.45, HOVER, rise));
      bot.rotation.y = (1 - rise) * -1.2 + .18 * Math.sin(clock * .7) * rise;
      root.updateWorldMatrix(true, false); clip.copy(clipLocal).applyMatrix4(root.matrixWorld);
    },
  };
  api.restart();
  return api;
}
