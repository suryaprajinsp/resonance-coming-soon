// Sound effects plus a quiet core hum. unlock() must run inside a tap: phones block audio until then.
const NAMES = ['portal', 'powerup', 'cannon', 'strike'];
let ctx, out, hum, muted = false; const buffers = {};
export const sound = {
  unlock() {
    if (ctx) return ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); out = ctx.createGain(); out.connect(ctx.destination); out.gain.value = muted ? 0 : 1; ctx.resume();
    for (const n of NAMES) fetch(new URL(`sounds/${n}.mp3`, import.meta.url)).then(r => r.arrayBuffer())
      .then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then(b => buffers[n] = b).catch(() => {});
    hum = ctx.createGain(); hum.gain.value = 0; hum.connect(out);
    for (const [f, g] of [[55, .5], [110.4, .3], [165, .12]]) { const o = ctx.createOscillator(), v = ctx.createGain(); o.frequency.value = f; v.gain.value = g; o.connect(v).connect(hum); o.start(); }
    document.addEventListener('visibilitychange', () => document.hidden ? ctx.suspend() : ctx.resume());
  },
  play(name, volume = 1) {
    if (!ctx || !buffers[name]) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buffers[name]; g.gain.value = volume; s.connect(g).connect(out); s.start();
  },
  hum(level) { hum?.gain.setTargetAtTime(level, ctx.currentTime, .15); },
  toggle() { muted = !muted; if (out) out.gain.value = muted ? 0 : 1; return muted; },
};
