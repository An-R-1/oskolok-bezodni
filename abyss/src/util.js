// Дрібні математичні помічники, генератор випадкових чисел і шум.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
export const TAU = Math.PI * 2;

export function angDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export const dampAngle = (a, b, l, dt) => a + angDiff(a, b) * (1 - Math.exp(-l * dt));

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const R = Math.random;
export const rr = (a, b, r = R) => a + (b - a) * r();
export const ri = (a, b, r = R) => Math.floor(rr(a, b + 1, r));
export const pick = (arr, r = R) => arr[Math.floor(r() * arr.length)];
export const chance = (p, r = R) => r() < p;

// Value-noise 2D з fbm
export function makeNoise(seed = 1) {
  const r = rng(seed);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const g = new Float32Array(256);
  for (let i = 0; i < 256; i++) g[i] = r() * 2 - 1;
  const f = (t) => t * t * (3 - 2 * t);
  const h = (a, b) => g[p[(p[a & 255] + b) & 255]];
  function n2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = f(x - xi), v = f(y - yi);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
  }
  n2.fbm = (x, y, o = 4) => {
    let a = 0, amp = 1, fr = 1, s = 0;
    for (let i = 0; i < o; i++) { a += n2(x * fr, y * fr) * amp; s += amp; amp *= 0.5; fr *= 2; }
    return a / s;
  };
  return n2;
}
export const NOISE = makeNoise(7);

export function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  const m = Math.floor(s / 60);
  return m + ':' + String(s % 60).padStart(2, '0');
}
