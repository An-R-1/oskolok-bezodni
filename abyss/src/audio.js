// Синтезований звук (WebAudio) — без файлів.
let ctx = null, master = null, noiseBuf = null, ambient = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { ctx = null; }
}
export function setVolume(v) { if (master) master.gain.value = v; }

function env(g, t, a, peak, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function tone(type, f0, f1, dur, vol = 0.3, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  env(g, t, 0.01, vol, dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, f0, f1, vol = 0.3, q = 1, type = 'bandpass', delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.005, vol, dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
}

export const sfx = {
  swing: () => noise(0.18, 2400, 500, 0.18, 0.8),
  hit: () => { noise(0.12, 900, 200, 0.35, 1.2); tone('square', 140, 60, 0.12, 0.12); },
  crit: () => { noise(0.18, 1600, 300, 0.4, 1); tone('sawtooth', 300, 80, 0.2, 0.15); },
  hurt: () => { tone('sawtooth', 180, 70, 0.25, 0.2); noise(0.15, 600, 150, 0.25); },
  block: () => { tone('triangle', 900, 700, 0.12, 0.2); noise(0.08, 3000, 2000, 0.15, 3); },
  parry: () => { tone('triangle', 1400, 1800, 0.25, 0.25); tone('sine', 2100, 2600, 0.3, 0.15, 0.03); },
  swap: () => { tone('sine', 300, 1200, 0.18, 0.25); tone('sine', 1200, 300, 0.22, 0.2, 0.12); noise(0.3, 400, 3000, 0.12, 2); },
  dash: () => noise(0.22, 600, 3500, 0.22, 1.5),
  stealth: () => { tone('sine', 600, 200, 0.6, 0.15); noise(0.6, 2000, 300, 0.08, 4); },
  heal: () => { tone('sine', 520, 780, 0.4, 0.15); tone('sine', 660, 990, 0.4, 0.12, 0.1); },
  shoot: () => { tone('square', 900, 300, 0.12, 0.1); noise(0.1, 4000, 1500, 0.1, 2); },
  spit: () => noise(0.25, 300, 900, 0.2, 2, 'lowpass'),
  boom: () => { noise(0.7, 800, 40, 0.6, 0.6, 'lowpass'); tone('sine', 90, 30, 0.6, 0.4); },
  pickup: () => { tone('sine', 880, 1320, 0.1, 0.12); tone('sine', 1320, 1760, 0.12, 0.1, 0.06); },
  level: () => [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.3, 0.15, i * 0.09)),
  deny: () => tone('square', 200, 150, 0.15, 0.1),
  roar: () => { tone('sawtooth', 110, 50, 1.2, 0.3); noise(1.2, 400, 100, 0.3, 0.7, 'lowpass'); },
  slam: () => { noise(0.5, 300, 40, 0.6, 0.8, 'lowpass'); tone('sine', 60, 30, 0.5, 0.5); },
  step: () => noise(0.05, 300, 150, 0.04, 1, 'lowpass'),
  ui: () => tone('sine', 660, 660, 0.06, 0.08),
  portal: () => { tone('sine', 200, 800, 1.0, 0.18); noise(1.0, 200, 2000, 0.1, 3); },
  fall: () => tone('sine', 600, 80, 1.0, 0.2),
};

// фоновий гул — різний для локацій
export function setAmbient(kind) {
  if (!ctx) return;
  if (ambient) { const a = ambient; a.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5); setTimeout(() => { try { a.nodes.forEach((n) => n.stop()); } catch (e) { /* */ } }, 2000); ambient = null; }
  if (!kind) return;
  const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(master);
  const nodes = [];
  const base = { base: 55, wastes: 49, dungeon: 41, boss: 36 }[kind] || 45;
  for (const [mul, vol] of [[1, 0.05], [1.5, 0.025], [2.02, 0.015]]) {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = base * mul;
    const og = ctx.createGain(); og.gain.value = vol; o.connect(og); og.connect(g); o.start(); nodes.push(o);
  }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'wastes' ? 500 : 250;
  const ng = ctx.createGain(); ng.gain.value = kind === 'wastes' ? 0.05 : 0.03;
  s.connect(f); f.connect(ng); ng.connect(g); s.start(); nodes.push(s);
  g.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
  ambient = { g, nodes };
}
