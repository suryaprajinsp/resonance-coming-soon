const $ = id => document.getElementById(id);
const stage = $('stage'), intro = $('intro'), msg = $('msg'), start = $('start'), view = $('view');
const hint = text => { $('hint').hidden = !text; $('hint').firstElementChild.textContent = text || ''; };

// Heavy files start downloading while the visitor reads the intro.
let libs; const loadLibs = () => libs ??= Promise.all([import('./vendor/ar-libs.js'), import('./scene.js')]).catch(e => { libs = null; throw e; });
loadLibs().catch(() => {});

function busy(on, text) { start.disabled = view.disabled = on; if (text) msg.textContent = text; }
function enter() { intro.hidden = true; $('bar').hidden = false; }
function onTap(fn) {
  let x, y; stage.addEventListener('pointerdown', e => { x = e.clientX; y = e.clientY; });
  stage.addEventListener('pointerup', e => { if (Math.hypot(e.clientX - x, e.clientY - y) < 10) fn(); });
}
function setup(THREE, renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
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

start.onclick = async () => {
  busy(true, 'Starting the camera…');
  const { stream, problem } = await openCamera();
  if (problem) return busy(false, problem);
  try {
    msg.textContent = 'Loading Delta Bot…';
    const [THREE, { createScene }] = await loadLibs();
    const ar = new THREE.MindARThree({ container: stage, imageTargetSrc: new URL('target.mind', import.meta.url).href,
      uiLoading: 'no', uiScanning: 'no', uiError: 'no', filterMinCF: 0.001, filterBeta: 100, warmupTolerance: 3, missTolerance: 10 });
    useStream(ar, stream); setup(THREE, ar.renderer);
    const scene = await createScene(ar.renderer), anchor = ar.addAnchor(0);
    anchor.group.add(scene.root);
    let lostAt = -Infinity;
    anchor.onTargetFound = () => { if (performance.now() - lostAt > 2500) scene.restart(); hint('Tap for a move'); setTimeout(() => anchor.visible && hint(''), 4000); };
    anchor.onTargetLost = () => { lostAt = performance.now(); hint('Point your phone at the print'); };
    onTap(() => anchor.visible && scene.move());
    await ar.start();
    enter(); if (!anchor.visible) hint('Point your phone at the print');
    const clock = new THREE.Clock();
    ar.renderer.setAnimationLoop(() => { const dt = Math.min(clock.getDelta(), .1); if (anchor.visible) scene.update(dt); ar.renderer.render(ar.scene, ar.camera); });
  } catch (e) {
    console.error(e);
    stream.getTracks().forEach(t => t.stop()); stage.replaceChildren();
    busy(false, 'Something didn’t load. Check your connection and try again.');
  }
};

view.onclick = async () => {
  busy(true, 'Loading Delta Bot…');
  try {
    const [THREE, { createScene }] = await loadLibs();
    const renderer = new THREE.WebGLRenderer({ antialias: true }); setup(THREE, renderer);
    const content = await createScene(renderer), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, .01, 20);
    scene.background = new THREE.Color(0x10131b); scene.add(content.root); stage.append(renderer.domElement);
    const resize = () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
    resize(); addEventListener('resize', resize);
    let yaw = -.35, pitch = .1, last = null;
    stage.addEventListener('pointerdown', e => last = [e.clientX, e.clientY]);
    addEventListener('pointermove', e => { if (!last) return; yaw = THREE.MathUtils.clamp(yaw - (e.clientX - last[0]) * .006, -1.3, 1.3); pitch = THREE.MathUtils.clamp(pitch + (e.clientY - last[1]) * .005, -.7, 1); last = [e.clientX, e.clientY]; });
    addEventListener('pointerup', () => last = null); addEventListener('pointercancel', () => last = null);
    onTap(content.move); enter(); hint('Drag to look around, tap for a move'); setTimeout(() => hint(''), 5000);
    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      content.update(Math.min(clock.getDelta(), .1));
      const d = Math.max(2.5, 1.9 / cam.aspect);
      cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d + .2); cam.lookAt(0, 0, .2);
      renderer.render(scene, cam);
    });
  } catch (e) { console.error(e); stage.replaceChildren(); busy(false, 'Something didn’t load. Check your connection and try again.'); }
};
