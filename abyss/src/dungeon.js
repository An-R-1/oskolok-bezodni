// Генерація данжу на сітці тайлів: кімнати, коридори, прірви, пастки, таємні проходи.
import { rng, ri, pick } from './util.js';

export const WALL = 0, FLOOR = 1, PIT = 2, SPIKE = 3, SECRET = 4;
export const TILE = 2; // метри на тайл

export function genDungeon(cfg, depth, seed) {
  const r = rng(seed);
  const W = 64, H = 64;
  const g = new Uint8Array(W * H);
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? WALL : g[y * W + x]);
  const set = (x, y, v) => { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) g[y * W + x] = v; };
  const rooms = [];

  if (cfg.boss) return genBossArena(W, H, g, at, set);

  const target = cfg.rooms;
  for (let a = 0; a < 600 && rooms.length < target; a++) {
    const w = ri(7, 12, r), h = ri(7, 12, r);
    const x = ri(2, W - w - 3, r), y = ri(2, H - h - 3, r);
    if (rooms.some((o) => x < o.x + o.w + 3 && x + w + 3 > o.x && y < o.y + o.h + 3 && y + h + 3 > o.y)) continue;
    rooms.push({ x, y, w, h, cx: Math.floor(x + w / 2), cy: Math.floor(y + h / 2), role: 'combat', links: [] });
  }
  const carveRoom = (o) => { for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) set(x, y, FLOOR); };
  rooms.forEach(carveRoom);

  const carveCorr = (a, b, before) => {
    let x = a.cx, y = a.cy;
    const hf = r() < 0.5;
    const step = (nx, ny) => { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) if (at(nx + i, ny + j) === WALL) set(nx + i, ny + j, FLOOR); };
    const goX = () => { while (x !== b.cx) { x += Math.sign(b.cx - x); step(x, y); } };
    const goY = () => { while (y !== b.cy) { y += Math.sign(b.cy - y); step(x, y); } };
    if (hf) { goX(); goY(); } else { goY(); goX(); }
  };
  // мінімальне кістякове дерево (Прим) + кілька петель
  const inT = [0], edges = [];
  while (inT.length < rooms.length) {
    let best = null;
    for (const i of inT) for (let j = 0; j < rooms.length; j++) {
      if (inT.includes(j)) continue;
      const d = Math.hypot(rooms[i].cx - rooms[j].cx, rooms[i].cy - rooms[j].cy);
      if (!best || d < best.d) best = { i, j, d };
    }
    inT.push(best.j); edges.push([best.i, best.j]);
  }
  for (let k = 0; k < 2; k++) {
    const i = ri(0, rooms.length - 1, r), j = ri(0, rooms.length - 1, r);
    if (i !== j && !edges.some((e) => (e[0] === i && e[1] === j) || (e[0] === j && e[1] === i))) edges.push([i, j]);
  }
  for (const [i, j] of edges) { carveCorr(rooms[i], rooms[j]); rooms[i].links.push(j); rooms[j].links.push(i); }

  // старт — кімната, найближча до краю; вихід — найдальша за графом
  rooms.forEach((o) => (o.edge = Math.min(o.cx, o.cy)));
  let start = 0;
  rooms.forEach((o, i) => { if (o.edge < rooms[start].edge) start = i; });
  const dist = rooms.map(() => Infinity); dist[start] = 0;
  const q = [start];
  while (q.length) { const c = q.shift(); for (const n of rooms[c].links) if (dist[n] === Infinity) { dist[n] = dist[c] + 1; q.push(n); } }
  let exit = 0;
  rooms.forEach((o, i) => { if (dist[i] > dist[exit] || (dist[i] === dist[exit] && o.w * o.h > rooms[exit].w * rooms[exit].h)) exit = i; });
  rooms[start].role = 'start';
  rooms[exit].role = 'exit';
  if (cfg.miniboss) {
    // розширюємо залу мінібоса
    const o = rooms[exit];
    const nw = Math.max(o.w, 12), nh = Math.max(o.h, 12);
    o.x = Math.max(2, Math.min(W - nw - 3, o.cx - (nw >> 1))); o.y = Math.max(2, Math.min(H - nh - 3, o.cy - (nh >> 1)));
    o.w = nw; o.h = nh; o.cx = Math.floor(o.x + nw / 2); o.cy = Math.floor(o.y + nh / 2);
    carveRoom(o);
  }
  const roles = ['pit', 'treasure', 'trap', 'crystal', 'shrine', 'combat', 'pit', 'crystal'];
  let ri2 = 0;
  const shuffled = rooms.map((_, i) => i).filter((i) => i !== start && i !== exit).sort(() => r() - 0.5);
  for (const i of shuffled) rooms[i].role = roles[ri2++ % roles.length];
  // гарантуємо святилище з лором
  if (!rooms.some((o) => o.role === 'shrine') && shuffled.length) rooms[shuffled[0]].role = 'shrine';

  // прірви в кімнатах-прірвах (з можливим вузьким мостом)
  for (const o of rooms) {
    if (o.role !== 'pit') continue;
    const bridge = r() < 0.6;
    for (let y = o.y + 2; y < o.y + o.h - 2; y++) for (let x = o.x + 2; x < o.x + o.w - 2; x++) {
      if (bridge && y === o.cy) continue;
      set(x, y, PIT);
    }
  }
  for (const o of rooms) {
    if (o.role !== 'trap') continue;
    for (let y = o.y + 1; y < o.y + o.h - 1; y++) for (let x = o.x + 1; x < o.x + o.w - 1; x++) if (r() < 0.3 && at(x, y) === FLOOR) set(x, y, SPIKE);
  }

  // таємна кімната за тріснутою стіною
  let secret = null;
  for (let a = 0; a < 200 && !secret; a++) {
    const w = 5, h = 5;
    const x = ri(2, W - w - 3, r), y = ri(2, H - h - 3, r);
    let ok = true;
    for (let yy = y - 2; yy < y + h + 2 && ok; yy++) for (let xx = x - 2; xx < x + w + 2; xx++) if (at(xx, yy) !== WALL) { ok = false; break; }
    if (!ok) continue;
    const o = { x, y, w, h, cx: x + 2, cy: y + 2, role: 'secret', links: [] };
    let near = null, nd = 1e9;
    rooms.forEach((p) => { if (p.role === 'exit' && cfg.miniboss) return; const d = Math.hypot(p.cx - o.cx, p.cy - o.cy); if (d < nd) { nd = d; near = p; } });
    if (!near || nd > 16) continue;
    const before = g.slice();
    carveRoom(o);
    carveCorr(o, near);
    for (let yy = 1; yy < H - 1; yy++) for (let xx = 1; xx < W - 1; xx++) {
      const i = yy * W + xx;
      if (before[i] !== WALL || g[i] === WALL) continue;
      if (xx >= o.x && xx < o.x + o.w && yy >= o.y && yy < o.y + o.h) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => before[(yy + dy) * W + xx + dx] !== WALL && !(xx + dx >= o.x && xx + dx < o.x + o.w && yy + dy >= o.y && yy + dy < o.y + o.h));
      if (nb) g[i] = SECRET;
    }
    secret = o;
    rooms.push(o);
  }
  return { W, H, g, at, rooms, start: rooms[start], exit: rooms[exit], secret };
}

function genBossArena(W, H, g, at, set) {
  const cx = 32, cy = 28, R0 = 12, R1 = 15;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d < R0) set(x, y, FLOOR);
    else if (d < R1) set(x, y, PIT);
  }
  // вхідна зала і міст через прірву
  const entry = { x: 27, y: 48, w: 10, h: 9, cx: 32, cy: 52, role: 'start', links: [] };
  for (let y = entry.y; y < entry.y + entry.h; y++) for (let x = entry.x; x < entry.x + entry.w; x++) set(x, y, FLOOR);
  for (let y = cy + R0 - 2; y < entry.y; y++) for (let x = 31; x < 33; x++) set(x, y, FLOOR);
  const arena = { x: cx - R0, y: cy - R0, w: R0 * 2, h: R0 * 2, cx, cy, role: 'boss', links: [] };
  return { W, H, g, at, rooms: [entry, arena], start: entry, exit: arena, secret: null, arena: { cx, cy, R0, R1 } };
}
