/**
 * Kitchen timer alarm: loud, repeating, until dismissed.
 * - Primary: an <audio loop> playing a generated WAV (plays even when the iOS ringer switch is off,
 *   unlike Web Audio). It is "unlocked" by the first user tap anywhere in the app.
 * - Fallback: a Web Audio beep loop.
 * - Vibration pattern repeated while ringing (where supported).
 */

const SAMPLE_RATE = 22050;

/** Build a 16-bit mono PCM WAV: three beeps then a pause (~2s), meant to be looped. */
export function buildAlarmWav() {
  const beep = (freq, dur) => {
    const n = Math.round(SAMPLE_RATE * dur);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, i / 400, (n - i) / 400); // short fade in/out, no clicks
      const v = Math.sign(Math.sin(2 * Math.PI * freq * t)) * 0.35 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.2;
      out[i] = Math.round(v * env * 0.9 * 32767);
    }
    return out;
  };
  const gap = (dur) => new Int16Array(Math.round(SAMPLE_RATE * dur));
  const parts = [beep(1046, 0.16), gap(0.08), beep(1046, 0.16), gap(0.08), beep(1318, 0.26), gap(0.9)];
  const total = parts.reduce((a, p) => a + p.length, 0);
  const buf = new ArrayBuffer(44 + total * 2);
  const dv = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); dv.setUint32(4, 36 + total * 2, true); w(8, "WAVE"); w(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, SAMPLE_RATE, true); dv.setUint32(28, SAMPLE_RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, "data"); dv.setUint32(40, total * 2, true);
  let o = 44;
  for (const p of parts) for (let i = 0; i < p.length; i++, o += 2) dv.setInt16(o, p[i], true);
  return buf;
}

let audioEl = null;
let audioCtx = null;
let unlocked = false;
let ringing = false;
let vibTimer = null;
let ctxTimer = null;

function ensureAudioEl() {
  if (audioEl || typeof Audio === "undefined") return audioEl;
  try {
    const url = URL.createObjectURL(new Blob([buildAlarmWav()], { type: "audio/wav" }));
    audioEl = new Audio(url);
    audioEl.loop = true;
    audioEl.preload = "auto";
    audioEl.setAttribute("playsinline", "");
  } catch { audioEl = null; }
  return audioEl;
}

/** call from any user gesture (cheap, safe to call many times) */
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state !== "running") void audioCtx.resume();
  } catch { /* ignore */ }
  const a = ensureAudioEl();
  if (a && !unlocked && !ringing) {
    try {
      a.muted = true;
      const p = a.play();
      const done = () => { try { a.pause(); a.currentTime = 0; } catch { /* ignore */ } a.muted = false; unlocked = true; };
      if (p?.then) p.then(done).catch(() => { a.muted = false; }); else done();
    } catch { /* ignore */ }
  }
}

export function installAudioUnlock() {
  const h = () => unlockAudio();
  for (const ev of ["pointerdown", "touchend", "click", "keydown"]) document.addEventListener(ev, h, { capture: true, passive: true });
}

function webAudioBeepOnce() {
  try {
    const c = audioCtx;
    if (!c || c.state !== "running") return;
    [0, 0.24, 0.48].forEach((dt, k) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "square";
      o.frequency.value = k === 2 ? 1318 : 1046;
      const t0 = c.currentTime + dt;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(g).connect(c.destination);
      o.start(t0);
      o.stop(t0 + 0.22);
    });
  } catch { /* ignore */ }
}

export function isRinging() { return ringing; }

export function startRinging() {
  if (ringing) return;
  ringing = true;
  const a = ensureAudioEl();
  let viaAudio = false;
  if (a) {
    try {
      a.muted = false;
      a.currentTime = 0;
      const p = a.play();
      viaAudio = true;
      if (p?.catch) p.catch(() => { if (ringing && !ctxTimer) startCtxLoop(); });
    } catch { viaAudio = false; }
  }
  if (!viaAudio) startCtxLoop();
  const vib = () => { try { navigator.vibrate?.([400, 150, 400, 150, 700]); } catch { /* ignore */ } };
  vib();
  vibTimer = setInterval(vib, 2500);
}
function startCtxLoop() {
  unlockAudio();
  webAudioBeepOnce();
  ctxTimer = setInterval(webAudioBeepOnce, 1800);
}

export function stopRinging() {
  if (!ringing) return;
  ringing = false;
  try { audioEl?.pause(); if (audioEl) audioEl.currentTime = 0; } catch { /* ignore */ }
  clearInterval(vibTimer); vibTimer = null;
  clearInterval(ctxTimer); ctxTimer = null;
  try { navigator.vibrate?.(0); } catch { /* ignore */ }
}
