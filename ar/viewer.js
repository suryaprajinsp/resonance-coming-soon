// Full-screen AR viewer. Any page can host it: give buttons data-ar="camera", "floor" or "view",
// an <a data-ar="quicklook">, and a [data-ar-msg] element, then call wireViewer(card).
import { sound } from './sound.js';

const BOT = 1.8, CARD_HEIGHT = 1.45;   // bot height in card mode, in card widths; pinch changes it
const TABLETOP = .17;                 // floor mode's small size, as a fraction of life size
const FAILED = 'Something didn’t load. Check your connection and try again.';

const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('viewer.css', import.meta.url).href; document.head.append(css);
const ui = document.createElement('div'); ui.className = 'rtar'; ui.hidden = true;
ui.setAttribute('role', 'dialog'); ui.setAttribute('aria-label', 'AR viewer');
ui.innerHTML = `<div class="rtar-stage"></div>
  <div class="rtar-top"><span class="rtar-brand">RESONANCE</span><button type="button" data-ui="close" class="rtar-chip">Close</button></div>
  <div class="rtar-hint" role="status" hidden><span></span></div>
  <div class="rtar-bar" hidden><button type="button" data-ui="power" class="rtar-main">Power up</button>
    <div class="rtar-tools"><button type="button" data-ui="cannon" class="rtar-chip">Fire cannon</button><button type="button" data-ui="reset" class="rtar-chip">Reset view</button><button type="button" data-ui="pose" class="rtar-chip">Card is upright</button><button type="button" data-ui="size" class="rtar-chip">Tabletop size</button>
    <button type="button" data-ui="move" class="rtar-chip">Move</button><button type="button" data-ui="sound" class="rtar-chip" aria-pressed="true">Sound on</button></div></div>`;
document.body.append(ui);
const $ = name => ui.querySelector(`[data-ui=${name}]`), stage = ui.firstElementChild, bar = ui.querySelector('.rtar-bar'), hintBox = ui.querySelector('.rtar-hint');
let hintTimer; const hint = (text, ms) => { clearTimeout(hintTimer); hintBox.hidden = !text; hintBox.firstElementChild.textContent = text || ''; if (ms) hintTimer = setTimeout(hint, ms); };

// Heavy files start downloading while the visitor reads the page.
let libs; const loadLibs = () => libs ??= Promise.all([import('./vendor/ar-libs.js'), import('./scene.js')]).catch(e => { libs = null; throw e; });

// One view at a time. "live" is replaced on every open, so late async work can tell it was closed.
let live = null, opener = null;
function open() {
  opener = document.activeElement; live = { cleanup: [], signal: new AbortController() };
  ui.hidden = false; bar.hidden = true; document.documentElement.classList.add('rtar-open');
  history.pushState({ rtar: 1 }, ''); sound.unlock(); say(''); $('close').focus({ preventScroll: true }); return live;
}
function close(message) {
  if (!live) return;
  const view = live; live = null; view.signal.abort(); sound.hum(0);
  for (const f of view.cleanup.reverse()) try { f(); } catch (e) { console.error(e); }
  stage.replaceChildren(); hint(''); ui.hidden = true; document.documentElement.classList.remove('rtar-open');
  if (history.state?.rtar) history.back(); if (message) say(message); opener?.focus?.({ preventScroll: true });
}
const say = text => { const m = document.querySelector('[data-ar-msg]'); if (m) m.textContent = text; };
addEventListener('popstate', () => close());
addEventListener('keydown', e => e.key === 'Escape' && close());
$('close').onclick = () => close();
$('power').onclick = () => live?.bot?.powerUp();
$('cannon').onclick = () => live?.bot?.fire();
$('sound').onclick = () => { const off = sound.toggle(); $('sound').textContent = off ? 'Sound off' : 'Sound on'; $('sound').setAttribute('aria-pressed', String(!off)); };
// Runs every frame: animates the bot, greys out moves while one is playing, explains the gestures once it has arrived.
function tick(bot, dt, eye) {
  bot.viewer.setFromMatrixPosition(eye.matrixWorld); bot.update(dt);
  $('power').disabled = $('cannon').disabled = bot.busy;
  if (!bot.busy && live && !live.told) { live.told = true; hint('Drag to turn. Pinch to zoom. Tap to attack.', 5000); }
}
function controls(...names) { bar.hidden = false; for (const n of ['pose', 'size', 'move']) $(n).hidden = !names.includes(n); }

const on = (target, type, fn) => target.addEventListener(type, fn, { signal: live.signal.signal });
function onTap(fn) {
  let x, y, many; on(stage, 'pointerdown', e => { many = !e.isPrimary; x = e.clientX; y = e.clientY; });
  on(stage, 'pointerup', e => { if (e.isPrimary && !many && Math.hypot(e.clientX - x, e.clientY - y) < 10) fn(); });
}
function onDrag(fn) {   // one finger only
  let last = null; const down = new Set();
  on(stage, 'pointerdown', e => { down.add(e.pointerId); last = down.size === 1 ? [e.clientX, e.clientY] : null; });
  on(window, 'pointermove', e => { if (!last || !down.has(e.pointerId)) return; fn(e.clientX - last[0], e.clientY - last[1]); last = [e.clientX, e.clientY]; });
  for (const n of ['pointerup', 'pointercancel']) on(window, n, e => { down.delete(e.pointerId); last = null; });
}
function onPinch(fn) {
  on(stage, 'wheel', e => { e.preventDefault(); fn(Math.exp(-e.deltaY * .0015)); });
  const at = new Map(); let gap = 0;
  const span = () => { const [a, b] = at.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
  on(stage, 'pointerdown', e => { at.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (at.size === 2) gap = span(); });
  on(stage, 'pointermove', e => { if (!at.has(e.pointerId)) return; at.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (at.size === 2) { const g = span(); if (gap) fn(g / gap); gap = g; } });
  for (const n of ['pointerup', 'pointercancel']) on(stage, n, e => at.delete(e.pointerId));
}
function setup(THREE, renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  live.cleanup.push(() => { renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss(); });
}

// Returns { stream } or { problem }.
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return { problem: isSecureContext
    ? 'This browser can’t use the camera. Open this link in Safari or Chrome.'
    : 'The camera only works on a secure (https) link.' };
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } }) };
  } catch (e) {
    if (e.name === 'NotAllowedError') return { problem: 'Camera access is blocked. Allow it in your browser settings, then try again.' };
    if (e.name === 'NotFoundError') return { problem: 'No camera was found on this device.' };
    return { problem: 'The camera couldn’t start. Close other apps using it, then try again.' };
  }
}

// MindAR normally opens the camera itself; handing it our stream avoids a second permission prompt.
function useStream(ar, stream) {
  ar._startVideo = () => new Promise((resolve, reject) => {
    const v = ar.video = document.createElement('video');
    v.muted = v.playsInline = v.autoplay = true; v.setAttribute('playsinline', '');
    v.style.cssText = 'position:absolute;top:0;left:0;z-index:-2'; stage.appendChild(v);
    v.onloadedmetadata = () => { v.width = v.videoWidth; v.height = v.videoHeight; v.play().then(resolve, reject); };
    v.srcObject = stream;
  });
}

// On the card: the bot stands on the card itself.
async function camera(card) {
  const view = open(); hint('Starting the camera…');
  const { stream, problem } = await openCamera();
  if (problem) return view === live && close(problem);
  const stopCamera = () => stream.getTracks().forEach(t => t.stop());
  if (view !== live) return stopCamera();
  view.cleanup.push(stopCamera);
  try {
    hint(`Loading ${card.name}…`);
    const [THREE, { createScene }] = await loadLibs(); if (view !== live) return;
    const ar = new THREE.MindARThree({ container: stage, imageTargetSrc: new URL(card.target, import.meta.url).href,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no', filterMinCF: 0.001, filterBeta: 100, warmupTolerance: 3, missTolerance: 10 });
    useStream(ar, stream); setup(THREE, ar.renderer);
    const bot = view.bot = await createScene(ar.renderer, card); if (view !== live) return;
    const anchor = ar.addAnchor(card.index); let size = CARD_HEIGHT, upright = false;
    const pose = () => {   // flat card: stand up out of it. Upright card: stand in front of it.
      bot.root.scale.setScalar(size / BOT); bot.root.rotation.x = upright ? 0 : Math.PI / 2;
      bot.root.position.set(0, upright ? -.5 : 0, upright ? .25 * size : 0);
    };
    pose(); anchor.group.add(bot.root);
    onPinch(k => { size = THREE.MathUtils.clamp(size * k, .5, 6); pose(); }); onDrag(dx => bot.spin(dx * .012));
    $('reset').onclick = () => { size = CARD_HEIGHT; bot.face(); pose(); };
    $('pose').textContent = 'Card is upright';
    $('pose').onclick = () => { upright = !upright; $('pose').textContent = upright ? 'Card is flat' : 'Card is upright'; pose(); };
    let lostAt = -Infinity;
    anchor.onTargetFound = () => { if (view !== live) return; hint(''); if (performance.now() - lostAt > 2500) bot.restart(); };
    anchor.onTargetLost = () => { if (view !== live) return; lostAt = performance.now(); sound.hum(0); hint('Point your phone at the card'); };
    onTap(() => anchor.visible && bot.move());
    await ar.start();
    if (view !== live) return ar.controller?.dispose?.();
    view.cleanup.push(() => { ar.controller.stopProcessVideo(); ar.controller.dispose?.(); });
    controls('pose'); if (!anchor.visible) hint('Point your phone at the card');
    const clock = new THREE.Clock();
    ar.renderer.setAnimationLoop(() => { const dt = Math.min(clock.getDelta(), .1); if (anchor.visible) tick(bot, dt, ar.camera); ar.renderer.render(ar.scene, ar.camera); });
  } catch (e) { console.error(e); if (view === live) close(FAILED); }
}

// Life size on Android: Chrome tracks the floor itself.
async function floor(card) {
  const view = open(); hint(`Loading ${card.name}…`); let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], domOverlay: { root: ui } });
  } catch (e) { console.error(e); return view === live && close('Life-size view couldn’t start. Allow the camera and try again.'); }
  if (view !== live) return session.end();
  session.addEventListener('end', () => view === live && close());
  view.cleanup.push(() => session.end().catch(() => {}));
  try {
    const [THREE, { createScene }] = await loadLibs(); if (view !== live) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); setup(THREE, renderer);
    stage.append(renderer.domElement); renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local');
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), bot = await createScene(renderer, card);
    if (view !== live) return;
    view.bot = bot; scene.add(bot.root); bot.root.visible = false;
    const ring = new THREE.Mesh(new THREE.RingGeometry(.13, .16, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: card.color }));
    ring.visible = false; scene.add(ring);
    await renderer.xr.setSession(session);
    const hits = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') });
    if (view !== live) return;
    let placed = false, small = false;
    const seek = () => { placed = bot.root.visible = false; bar.hidden = true; sound.hum(0); hint('Move your phone slowly over the floor or a table'); };
    session.addEventListener('select', () => {
      if (placed) return session.domOverlayState || bot.move();   // with the overlay, onTap handles it
      if (!ring.visible) return;
      const eye = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
      bot.root.position.copy(ring.position); bot.root.rotation.y = Math.atan2(eye.x - ring.position.x, eye.z - ring.position.z);
      placed = bot.root.visible = true; ring.visible = false; view.told = false; controls('size', 'move'); bot.restart(); hint('Step back to see all of it', 4000);
    });
    for (const b of ui.querySelectorAll('button')) on(b, 'beforexrselect', e => e.preventDefault());
    let zoom = 1; const fit = () => { bot.root.scale.setScalar(zoom * (small ? TABLETOP : 1)); $('size').textContent = small ? 'Life size' : 'Tabletop size'; };
    $('size').onclick = () => { small = !small; zoom = 1; fit(); };
    $('reset').onclick = () => { zoom = 1; bot.face(); fit(); };
    onTap(() => placed && bot.move()); onDrag(dx => placed && bot.spin(dx * .012)); onPinch(k => { if (placed) { zoom = THREE.MathUtils.clamp(zoom * k, .3, 3); fit(); } });
    $('move').onclick = seek; fit(); seek();
    const clock = new THREE.Clock(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(), m = new THREE.Matrix4();
    renderer.setAnimationLoop((_, frame) => {
      const dt = Math.min(clock.getDelta(), .1);
      if (!placed && frame) {
        const pose = frame.getHitTestResults(hits)[0]?.getPose(renderer.xr.getReferenceSpace());
        if (pose) { m.fromArray(pose.transform.matrix).decompose(pos, q, s); up.set(0, 1, 0).applyQuaternion(q); }
        const ok = !!pose && up.y > .8;   // level surfaces only
        if (ok) { ring.position.copy(pos); if (!ring.visible) hint('Tap to place it here'); } ring.visible = ok;
      }
      if (placed) tick(bot, dt, renderer.xr.getCamera());
      renderer.render(scene, cam);
    });
  } catch (e) { console.error(e); if (view === live) close(FAILED); }
}

// Life size where the browser can't track the floor (iPhone): the live camera behind, steered by the
// phone's motion sensors. It assumes the phone is held at chest height, so it works best standing still.
const HELD_AT = 1.45;
async function room(card) {
  const view = open(); hint('Starting the camera…');
  const sensors = await Promise.resolve().then(() => window.DeviceOrientationEvent?.requestPermission?.()).catch(() => 'denied');   // iOS wants this straight after the tap
  if (view !== live) return;
  const { stream, problem } = await openCamera();
  if (problem) return view === live && close(problem);
  const stopCamera = () => stream.getTracks().forEach(t => t.stop());
  if (view !== live) return stopCamera();
  view.cleanup.push(stopCamera);
  try {
    const video = document.createElement('video'); video.muted = video.playsInline = video.autoplay = true; video.setAttribute('playsinline', '');
    video.className = 'rtar-video'; video.srcObject = stream; stage.append(video); video.play().catch(() => {});
    hint(`Loading ${card.name}…`);
    const [THREE, { createScene }] = await loadLibs(); if (view !== live) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); setup(THREE, renderer);
    const bot = await createScene(renderer, card); if (view !== live) return;
    view.bot = bot; renderer.domElement.className = 'rtar-over'; stage.append(renderer.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, 1, .05, 60); scene.add(bot.root); bot.root.visible = false;
    const resize = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; resize(); on(window, 'resize', resize);
    const ring = new THREE.Mesh(new THREE.RingGeometry(.2, .25, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: card.color })); scene.add(ring);

    const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(-.4, 0, 0)), turn = new THREE.Euler(), back = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), roll = new THREE.Quaternion(), rad = THREE.MathUtils.degToRad;
    cam.quaternion.copy(want);
    on(window, 'deviceorientation', e => {
      if (e.beta == null) return;
      want.setFromEuler(turn.set(rad(e.beta), rad(e.alpha || 0), -rad(e.gamma), 'YXZ')).multiply(back)
        .multiply(roll.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -rad(screen.orientation?.angle ?? window.orientation ?? 0)));
    });
    let placed = false, small = false, zoom = 1; const spot = new THREE.Vector3(), dir = new THREE.Vector3();
    // Tabletop brings the ground closer along the same line of sight, so the bot stays where it was put.
    const fit = () => { bot.root.scale.setScalar(zoom * (small ? TABLETOP : 1)); bot.root.position.copy(spot).multiplyScalar(small ? .36 : 1); $('size').textContent = small ? 'Life size' : 'Tabletop size'; };
    const seek = () => { placed = bot.root.visible = false; bar.hidden = true; sound.hum(0); hint(sensors === 'denied' ? 'Motion access is off, so hold still. Tap to place it' : 'Point at the floor, then tap to place it'); };
    onTap(() => {
      if (placed) return bot.move(); if (!ring.visible) return;
      placed = bot.root.visible = true; ring.visible = false; spot.copy(ring.position); bot.root.rotation.y = Math.atan2(-spot.x, -spot.z);
      view.told = false; fit(); controls('size', 'move'); bot.restart(); hint('Tilt up to see all of it', 4000);
    });
    onDrag(dx => placed && bot.spin(dx * .012)); onPinch(k => { if (placed) { zoom = THREE.MathUtils.clamp(zoom * k, .3, 3); fit(); } });
    $('size').onclick = () => { small = !small; zoom = 1; fit(); }; $('move').onclick = seek;
    $('reset').onclick = () => { zoom = 1; bot.face(); fit(); }; seek();
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), .1); cam.quaternion.slerp(want, 1 - Math.exp(-dt * 18)); cam.updateMatrixWorld();
      if (placed) tick(bot, dt, cam);
      else { cam.getWorldDirection(dir); ring.visible = dir.y < -.2; if (ring.visible) ring.position.copy(dir).multiplyScalar(HELD_AT / -dir.y); }
      renderer.render(scene, cam);
    });
  } catch (e) { console.error(e); if (view === live) close(FAILED); }
}

async function orbit(card) {
  const view = open(); hint(`Loading ${card.name}…`);
  try {
    const [THREE, { createScene }] = await loadLibs(); if (view !== live) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true }); setup(THREE, renderer);
    const bot = view.bot = await createScene(renderer, card); if (view !== live) return;
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, .05, 40);
    scene.background = new THREE.Color(0x10101a); scene.add(bot.root); stage.append(renderer.domElement);
    const resize = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
    resize(); on(window, 'resize', resize);
    let yaw, pitch, zoom, coast = 0; const reset = () => { yaw = -.3; pitch = .2; zoom = 1; coast = 0; }; reset(); $('reset').onclick = reset;
    onDrag((dx, dy) => { yaw -= dx * .009; coast = -dx * .5; pitch = THREE.MathUtils.clamp(pitch + dy * .006, .02, 1.35); });
    onPinch(k => { zoom = THREE.MathUtils.clamp(zoom / k, .3, 1.8); });
    onTap(bot.move); bot.restart(); controls(); hint('');
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), .1); yaw += coast * dt; coast *= Math.exp(-dt * 4); tick(bot, dt, cam);
      const d = Math.max(4.4, 2.5 / cam.aspect) * zoom, aim = .95 - .2 * Math.min(zoom, 1);
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, aim + Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d); cam.lookAt(0, aim, 0);
      renderer.render(scene, cam);
    });
  } catch (e) { console.error(e); if (view === live) close(FAILED); }
}

export function wireViewer(card) {
  const find = name => document.querySelector(`[data-ar=${name}]`), modes = { camera, floor: room, view: orbit };
  for (const [name, run] of Object.entries(modes)) { const b = find(name); if (b) { b.disabled = false; b.onclick = () => live || run(card); } }
  const quick = find('quicklook'), life = find('floor');
  if (life) {
    if (matchMedia('(pointer: coarse)').matches) life.hidden = false;
    navigator.xr?.isSessionSupported('immersive-ar').then(ok => { if (ok) { life.hidden = false; life.onclick = () => live || floor(card); } }, () => {});
  }
  // Apple's viewer needs the exact file type, which some hosts don't send, so fetch the file and label it here.
  if (quick && document.createElement('a').relList?.supports?.('ar')) fetch(new URL(card.usdz, import.meta.url))
    .then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); })
    .then(b => { quick.href = URL.createObjectURL(new Blob([b], { type: 'model/vnd.usdz+zip' })); quick.hidden = false; }).catch(() => {});
  loadLibs().catch(() => {});
}
