// Синтезований звук (WebAudio) — без зовнішніх файлів.
let ctx = null, master = null, noise = null;

export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}

function dest(pan) {
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(master);
    return p;
  }
  return master;
}

const SHOT = {
  rifle:   { len: 0.22, f0: 3000, f1: 320, thump: 115, g: 1.0 },
  smg:     { len: 0.14, f0: 3800, f1: 520, thump: 150, g: 0.8 },
  shotgun: { len: 0.40, f0: 2400, f1: 180, thump: 80,  g: 1.3 },
  sniper:  { len: 0.60, f0: 2600, f1: 120, thump: 70,  g: 1.5 },
};

export function shot(kind, vol = 1, pan = 0) {
  if (!ctx || vol < 0.04) return;
  const P = SHOT[kind] || SHOT.rifle;
  const t = ctx.currentTime;
  const out = dest(pan);
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(P.f0, t);
  f.frequency.exponentialRampToValueAtTime(P.f1, t + P.len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol * P.g, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + P.len);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(t, Math.random() * 0.4, P.len + 0.05);
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(P.thump * 1.6, t);
  o.frequency.exponentialRampToValueAtTime(P.thump * 0.4, t + 0.12);
  const og = ctx.createGain();
  og.gain.setValueAtTime(vol * 0.9 * P.g, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  o.connect(og); og.connect(out);
  o.start(t); o.stop(t + 0.16);
}

function blip(freq, dur, vol, type = 'sine', when = 0, slideTo = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function click(when = 0, vol = 0.25, f = 1800) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 3;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  src.connect(bp); bp.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5, 0.06);
}

export const hit = (head) => { blip(head ? 1900 : 1250, 0.06, 0.18, 'square'); if (head) blip(2500, 0.07, 0.14, 'square', 0.05); };
export const killSnd = () => { blip(880, 0.1, 0.2, 'triangle'); blip(1320, 0.18, 0.2, 'triangle', 0.09); };
export const hurt = () => { blip(150, 0.18, 0.4, 'sawtooth', 0, 60); };
export const empty = () => click(0, 0.2, 2400);
export const reload = (dur) => { click(0.25, 0.3, 1400); click(dur - 0.25, 0.4, 2200); };
export const spawn = () => { blip(520, 0.08, 0.12, 'sine'); blip(780, 0.12, 0.12, 'sine', 0.08); };
export const win = () => { blip(523, 0.18, 0.2, 'triangle'); blip(659, 0.18, 0.2, 'triangle', 0.16); blip(784, 0.35, 0.22, 'triangle', 0.32); };
export const lose = () => { blip(330, 0.3, 0.2, 'triangle'); blip(247, 0.5, 0.22, 'triangle', 0.25); };
export const switchW = () => click(0, 0.18, 1000);
