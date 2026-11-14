// Локації: Притулок + Попелясті пустища (відкритий світ) і данж (4 рівні).
import * as THREE from 'three';
import { game, addInteract, removeInteract, notify } from './game.js';
import * as Mdl from './models.js';
import * as T from './tex.js';
import { NOISE, rng, rr, ri, pick, clamp, lerp } from './util.js';
import { genDungeon, WALL, FLOOR, PIT, SPIKE, SECRET, TILE } from './dungeon.js';
import { DUNGEON, LORE } from './data.js';
import { spawnEnemy, spawnCrystal, openChest, spawnResourceNode } from './entities.js';
import { sfx } from './audio.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// об'єднання статичних мешів за матеріалом — менше викликів відмальовки
function batchStatic(root) {
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.userData.noBatch) o.traverse((c) => (c.userData._skip = true)); });
  const groups = new Map(), rm = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData._skip || o.material.isShaderMaterial || o.material.transparent || o.material.isMeshBasicMaterial) return;
    const a = o.geometry.attributes;
    if (!a.uv || !a.normal || a.color) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    g.clearGroups();
    g.applyMatrix4(o.matrixWorld);
    const key = o.material.uuid + (o.castShadow ? 's' : '');
    if (!groups.has(key)) groups.set(key, { mat: o.material, geos: [], shadow: o.castShadow });
    groups.get(key).geos.push(g);
    rm.push(o);
  });
  for (const o of rm) o.parent.remove(o);
  for (const { mat, geos, shadow } of groups.values()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = shadow; m.receiveShadow = true;
    root.add(m);
  }
}

const V = THREE.Vector3;
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// просторовий хеш для круглих колайдерів
class CircleHash {
  constructor(cell = 6) { this.cell = cell; this.map = new Map(); }
  key(x, z) { return Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell); }
  add(c) {
    const c0 = Math.floor((c.x - c.r) / this.cell), c1 = Math.floor((c.x + c.r) / this.cell);
    const r0 = Math.floor((c.z - c.r) / this.cell), r1 = Math.floor((c.z + c.r) / this.cell);
    for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) {
      const k = i + ',' + j; if (!this.map.has(k)) this.map.set(k, []); this.map.get(k).push(c);
    }
  }
  near(x, z) { return this.map.get(this.key(x, z)) || []; }
}

class BaseWorld {
  constructor() {
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.anim = [];
    this.lights = [];
  }
  add(o, x = 0, y = 0, z = 0) { o.position.set(x, y, z); this.root.add(o); return o; }
  dispose() {
    game.scene.remove(this.root);
    this.root.traverse((o) => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); });
    if (this.sky) game.scene.remove(this.sky);
  }
  isSafe() { return false; }
  flow() { return null; }
}

// =====================================================================
//  ВІДКРИТИЙ СВІТ
// =====================================================================
export class Overworld extends BaseWorld {
  constructor() {
    super();
    game.world = this;
    this.kind = 'over';
    this.hash = new CircleHash(6);
    this.baseR = 17;
    this.rift = new V(0, 0, 100);
    const sc = game.scene;
    sc.fog = new THREE.Fog(0x2b2326, 30, 190);
    sc.background = new THREE.Color(0x2b2326);
    // небо
    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), new THREE.MeshBasicMaterial({ map: T.skyTex(), side: THREE.BackSide, fog: false }));
    sky.rotation.y = 2.4;
    this.root.add(sky);
    // світло
    const hemi = new THREE.HemisphereLight(0xb8a8c0, 0x3a3028, 1.35);
    this.root.add(hemi);
    const sun = new THREE.DirectionalLight(0xffc69a, 1.9);
    sun.position.set(-60, 70, 40);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = sun.shadow.camera; s.left = -45; s.right = 45; s.top = 45; s.bottom = -45; s.near = 1; s.far = 220;
    sun.shadow.bias = -0.0006;
    this.sun = sun;
    this.root.add(sun, sun.target);
    this.buildTerrain();
    this.buildBase();
    this.buildWastes();
    batchStatic(this.root);
    this.spawn = { pos: new V(0, 0, -4), yaw: 0 };
  }

  height(x, z) {
    let n = NOISE.fbm(x * 0.018 + 100, z * 0.018 + 100, 4) * 6 + NOISE(x * 0.09, z * 0.09) * 0.5;
    n *= smooth(Math.hypot(x, z), 21, 36);
    n *= smooth(Math.hypot(x, z - 100), 9, 20);
    n *= lerp(0.35, 1, smooth(Math.abs(x), 3, 9)) * (z > 10 && z < 92 ? 1 : 1);
    const e = Math.max(Math.abs(x), Math.abs(z));
    if (e > 100) n += Math.pow((e - 100) / 10, 2) * 5;
    return n;
  }
  ground(x, z) { return this.height(x, z); }

  buildTerrain() {
    const size = 280, seg = 140;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const h = this.height(x, z);
      p.setY(i, h);
      const k = clamp(0.75 + h * 0.04 + NOISE(x * 0.05 + 7, z * 0.05) * 0.2, 0.4, 1.2);
      const scorch = smooth(Math.hypot(x, z - 100), 14, 4);
      col[i * 3] = k * (1 + scorch * 0.2); col[i * 3 + 1] = k * (1 - scorch * 0.3); col[i * 3 + 2] = k * (1 + scorch * 0.4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const tex = T.ashGround();
    tex.repeat.set(44, 44);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1 }));
    m.receiveShadow = true;
    this.root.add(m);
    // стежка від воріт до розлому
    const pts = [];
    for (let z = 18; z <= 92; z += 4) pts.push(new V(Math.sin(z * 0.08) * 3, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const road = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 2.2, 3, false), new THREE.MeshStandardMaterial({ color: 0x3e352e, roughness: 1 }));
    road.scale.y = 0.04;
    road.position.y = 0.05;
    road.receiveShadow = true;
    this.root.add(road);
  }

  circle(x, z, r) { this.hash.add({ x, z, r }); }
  place(obj, x, z, r, rotY = Math.random() * 6.28) {
    obj.position.set(x, this.height(x, z), z);
    obj.rotation.y = rotY;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.root.add(obj);
    if (r) this.circle(x, z, r);
    return obj;
  }

  buildBase() {
    // частокіл з воротами на північ
    for (let a = 0; a < Math.PI * 2; a += 0.032) {
      if (Math.abs(a - Math.PI / 2) < 0.24) continue;
      const log = Mdl.palisadeLog(2.8 + Math.random() * 0.8);
      const x = Math.cos(a) * this.baseR, z = Math.sin(a) * this.baseR;
      log.position.set(x, -0.2, z);
      log.rotation.set(rr(-0.05, 0.05), 0, rr(-0.05, 0.05));
      this.root.add(log);
    }
    // вежі біля воріт
    for (const s of [-1, 1]) {
      const a = Math.PI / 2 + s * 0.3;
      const tw = new THREE.Group();
      const m = Mdl.M(0xffffff, { map: T.bark(), color: 0xd0b8a0 });
      for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 6, 6), m); l.position.set(dx, 3, dz); l.castShadow = true; tw.add(l);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.7, 1.4, 4), Mdl.M(0x3a2a20)); roof.position.y = 6.6; roof.rotation.y = Math.PI / 4; tw.add(roof);
      const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.2, 4), m); plat.position.y = 4.5; plat.rotation.y = Math.PI / 4; tw.add(plat);
      const t = Mdl.torch(); t.position.set(0, 5.2, 1.2); tw.add(t); this.anim.push({ torch: t });
      this.place(tw, Math.cos(a) * this.baseR, Math.sin(a) * this.baseR, 1.4, 0);
    }
    const fire = Mdl.campfire();
    this.place(fire, 0, 0, 1.0, 0);
    this.anim.push({ fire });
    const fl = new THREE.PointLight(0xff8a40, 30, 22, 1.6);
    fl.position.set(0, 1.6, 0);
    this.root.add(fl);
    this.fireLight = fl;

    const st = (obj, x, z, r, rot, label, act) => {
      this.place(obj, x, z, r, rot);
      addInteract({ pos: new V(x, 0, z), r: r + 1.6, label, act, obj });
    };
    st(Mdl.tent(), -9, -5, 2.0, 0.6, 'Відпочити й зберегтися', () => game.ui.restAtTent());
    st(Mdl.anvil(), 8.5, -4, 1.3, -0.9, 'Кузня', () => game.ui.openStation('forge'));
    st(Mdl.alchemyTable(), 8, 5, 1.3, 0.4, 'Алхімічний стіл', () => game.ui.openStation('alchemy'));
    const alt = Mdl.altar(); alt.userData.noBatch = true;
    st(alt, -8, 5.5, 1.2, 0, 'Вівтар ритуалів', () => game.ui.openStation('altar'));
    this.anim.push({ altar: alt });
    addInteract({ pos: new V(0, 0, 0), r: 2.6, label: 'Вогнище: приготувати їжу', act: () => game.ui.openStation('fire') });
    st(Mdl.mapBoard(), 3.5, 11, 0.9, Math.PI + 0.2, 'Карта розломів', () => game.ui.openMapBoard());
    const stash = Mdl.chest();
    st(stash, -11.5, -1, 0.8, 1.2, 'Сховище і спорядження', () => game.ui.openMenu('gear'));
    // ящики й бочки для затишку
    for (let i = 0; i < 6; i++) {
      const a = rr(0, 6.28), d = rr(11, 14.5);
      if (Math.abs(a - Math.PI / 2) < 0.5) continue;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 10), Mdl.M(0xffffff, { map: T.wood(), color: 0xd0a880 }));
      b.position.y = 0.45;
      const g = new THREE.Group(); g.add(b);
      this.place(g, Math.cos(a) * d, Math.sin(a) * d, 0.5);
    }
  }

  buildWastes() {
    const r = rng(1234);
    const free = (x, z, pad = 4) =>
      Math.hypot(x, z) > this.baseR + pad &&
      Math.hypot(x, z - 100) > 13 &&
      !(Math.abs(x - Math.sin(z * 0.08) * 3) < 4 && z > 15 && z < 95) &&
      Math.max(Math.abs(x), Math.abs(z)) < 108;
    const scatter = (n, fn, pad) => {
      let k = 0;
      for (let a = 0; a < n * 10 && k < n; a++) {
        const x = rr(-110, 110, r), z = rr(-110, 110, r);
        if (!free(x, z, pad)) continue;
        fn(x, z, k++);
      }
    };
    scatter(42, (x, z, i) => this.place(Mdl.deadTree(i + 3), x, z, 0.5), 3);
    scatter(55, (x, z, i) => { const s = rr(0.6, 2.2, r); const m = Mdl.rock(i + 1, s); this.place(m, x, z, s * 0.9); }, 2);
    scatter(16, (x, z, i) => this.place(Mdl.brokenColumn(i + 7), x, z, 0.6), 3);
    scatter(6, (x, z) => { const c = this.place(Mdl.carWreck(), x, z, 0); const a = c.rotation.y; this.circle(x + Math.cos(a) * 1.2, z - Math.sin(a) * 1.2, 1.3); this.circle(x - Math.cos(a) * 1.2, z + Math.sin(a) * 1.2, 1.3); }, 4);
    // стовпи вздовж старої дороги
    for (let i = 0; i < 7; i++) this.place(Mdl.powerPole(), 9 + rr(-1, 1, r), 20 + i * 12, 0.35, rr(0, 1, r));
    // руїни біля розлому
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; this.place(Mdl.brokenColumn(i + 50), Math.cos(a) * 15, 100 + Math.sin(a) * 15, 0.6); }
    // розлом-вхід до данжу
    const portal = Mdl.riftPortal(0xa45cff, 2.6);
    portal.userData.noBatch = true;
    this.place(portal, 0, 100, 0, Math.PI);
    portal.position.y = this.height(0, 100) - 0.2;
    this.anim.push({ portal });
    const pl = new THREE.PointLight(0xb070ff, 40, 30, 1.5); pl.position.set(0, 3, 98); this.root.add(pl);
    addInteract({ pos: new V(0, 0, 100), r: 4.2, label: `Увійти: ${DUNGEON.name}`, act: () => game.ui.confirmEnterDungeon() });
    // ресурси
    scatter(14, (x, z) => spawnResourceNode('ore', x, this.height(x, z), z), 3);
    scatter(16, (x, z) => spawnResourceNode('herbs', x, this.height(x, z), z), 2);
    // зграї ворогів
    const packs = [['husk', 'husk', 'hound'], ['hound', 'hound'], ['spitter', 'husk'], ['husk', 'spitter', 'hound'], ['hound', 'hound', 'hound'], ['husk', 'husk']];
    for (const pk of packs) {
      let x, z;
      do { x = rr(-95, 95, r); z = rr(-95, 95, r); } while (!free(x, z, 22));
      pk.forEach((t, i) => spawnEnemy(t, x + Math.cos(i * 2) * 3, z + Math.sin(i * 2) * 3, { level: 0.6 + game.profile.cycle * 0.5, home: new V(x, 0, z) }));
    }
  }

  isSafe(p) { return Math.hypot(p.x, p.z) < this.baseR - 0.8; }
  areaName(p) {
    if (this.isSafe(p)) return 'Притулок';
    if (Math.hypot(p.x, p.z - 100) < 20) return 'Порог Розлому';
    return 'Попелясті пустища';
  }

  collide(pos, r, enemy = false) {
    for (const c of this.hash.near(pos.x, pos.z)) {
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
      if (d < m && d > 1e-4) { pos.x = c.x + (dx / d) * m; pos.z = c.z + (dz / d) * m; }
    }
    // частокіл (ворота на півночі)
    const d = Math.hypot(pos.x, pos.z);
    const a = Math.atan2(pos.z, pos.x);
    const inGate = Math.abs(a - Math.PI / 2) < 0.2 && !enemy;
    if (!inGate && d > this.baseR - 0.6 - r && d < this.baseR + 0.6 + r) {
      const tgt = d < this.baseR ? this.baseR - 0.6 - r : this.baseR + 0.6 + r;
      pos.x = (pos.x / d) * tgt; pos.z = (pos.z / d) * tgt;
    }
    // вороги не заходять у безпечну зону
    if (enemy && d < this.baseR + 1.2) { pos.x = (pos.x / d) * (this.baseR + 1.2); pos.z = (pos.z / d) * (this.baseR + 1.2); }
    const lim = 112;
    pos.x = clamp(pos.x, -lim, lim); pos.z = clamp(pos.z, -lim, lim);
  }
  los() { return true; }
  camClamp(from, to) {
    // камера не опускається під землю
    const h = this.height(to.x, to.z) + 0.4;
    if (to.y < h) to.y = h;
    return to;
  }

  update(dt, t) {
    for (const a of this.anim) {
      if (a.fire) a.fire.userData.flames.forEach((f, i) => { f.scale.y = 1.4 + Math.sin(t * 9 + i * 2) * 0.25; f.material.opacity = 0.85 + Math.sin(t * 13 + i) * 0.15; });
      if (a.torch) a.torch.userData.flame.scale.y = 1.1 + Math.sin(t * 11) * 0.15;
      if (a.portal) { a.portal.userData.uniforms.uTime.value = t; }
      if (a.altar) { const c = a.altar.userData.crystal; c.position.y = 1.8 + Math.sin(t * 2) * 0.15; c.rotation.y = t; }
    }
    if (this.fireLight) this.fireLight.intensity = 28 + Math.sin(t * 10) * 4 + Math.sin(t * 23) * 2;
    // тінь стежить за гравцем
    const p = game.player.pos;
    this.sun.position.set(p.x - 60, p.y + 70, p.z + 40);
    this.sun.target.position.set(p.x, p.y, p.z);
  }
}

// =====================================================================
//  ДАНЖ
// =====================================================================
export class DungeonWorld extends BaseWorld {
  constructor(depth) {
    super();
    game.world = this;
    this.kind = 'dungeon';
    this.depth = depth;
    this.cfg = DUNGEON.levels[depth - 1];
    this.rule = this.cfg.rule;
    const seed = (Date.now() & 0xffff) + depth * 977;
    this.d = genDungeon(this.cfg, depth, seed);
    this.explored = new Uint8Array(this.d.W * this.d.H);
    const sc = game.scene;
    sc.background = new THREE.Color(this.cfg.fog);
    sc.fog = new THREE.FogExp2(this.cfg.fog, this.rule === 'dark' ? 0.085 : 0.035);
    this.root.add(new THREE.HemisphereLight(0x9a8aa8, 0x2a2024, this.cfg.amb * 1.8));
    this.root.add(new THREE.AmbientLight(0x5a4a6a, this.cfg.amb * 0.8));
    this.torches = [];
    this.spikes = [];
    this.purifiers = [];
    this.secretBlocks = new Map();
    this.buildGeometry();
    this.populate();
    batchStatic(this.root);
    // пул світла від смолоскипів
    this.pool = [];
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xff9a50, 0, 18, 1.3); this.root.add(l); this.pool.push(l); }
    this.poolT = 0;
    const s = this.d.start;
    this.spawn = { pos: this.tileCenter(s.cx, s.cy), yaw: 0 };
    this.flowMap = new Int16Array(this.d.W * this.d.H);
    this.flowTile = -1;
  }

  tileCenter(tx, ty) { return new V((tx + 0.5) * TILE, 0, (ty + 0.5) * TILE); }
  tileAt(x, z) { return this.d.at(Math.floor(x / TILE), Math.floor(z / TILE)); }
  solidT(t, enemy) { return t === WALL || t === SECRET || (enemy && t === PIT); }
  ground(x, z) { return this.tileAt(x, z) === PIT ? null : 0; }
  areaName() { return `${DUNGEON.name} · ${this.depth}. ${this.cfg.name}`; }

  buildGeometry() {
    const { W, H, at } = this.d;
    const WALLH = 6.5, PITD = 14;
    const fl = (t) => t !== WALL;
    // підлога
    const fpos = [], fuv = [], fidx = [];
    const pushQuad = (arr, uv, idx, a, b, c, d, uvs) => {
      const n = arr.length / 3;
      arr.push(...a, ...b, ...c, ...d);
      uv.push(...uvs);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = at(x, y);
      if (t === FLOOR || t === SPIKE || t === SECRET) {
        const x0 = x * TILE, z0 = y * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
        pushQuad(fpos, fuv, fidx, [x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0 / 4, z0 / 4, x0 / 4, z1 / 4, x1 / 4, z1 / 4, x1 / 4, z0 / 4]);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fg.setIndex(fidx); fg.computeVertexNormals();
    const floorTex = T.stoneFloor();
    const floor = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95, color: 0xb0a8a0 }));
    floor.receiveShadow = true;
    this.root.add(floor);

    // стіни з нерівною поверхнею (шум за світовими координатами — без щілин)
    const wpos = [], wuv = [], widx = [];
    const SX = 3, SY = 7;
    const disp = (x, y, z) => {
      const a = 0.32;
      return [x + NOISE.fbm(x * 0.55 + z * 0.21 + 3, y * 0.45, 3) * a, y, z + NOISE.fbm(z * 0.55 - x * 0.21 + 41, y * 0.45 + 9, 3) * a];
    };
    const face = (ax, az, bx, bz, y0, y1) => {
      // сітка SX×SY від (ax,az) до (bx,bz)
      const base = wpos.length / 3;
      for (let j = 0; j <= SY; j++) for (let i = 0; i <= SX; i++) {
        const u = i / SX, v = j / SY;
        const x = lerp(ax, bx, u), z = lerp(az, bz, u), y = lerp(y0, y1, v);
        const p = disp(x, y, z);
        wpos.push(p[0], p[1], p[2]);
        wuv.push((x + z) / 4, y / 4);
      }
      for (let j = 0; j < SY; j++) for (let i = 0; i < SX; i++) {
        const a = base + j * (SX + 1) + i, b = a + 1, c = a + SX + 1, d = c + 1;
        widx.push(a, c, b, b, c, d);
      }
    };
    const pitWalls = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = at(x, y);
      if (!fl(t)) continue;
      const x0 = x * TILE, z0 = y * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
      const y0 = t === PIT ? -PITD : 0;
      // орієнтація граней — нормаль до прохідного тайлу
      if (at(x, y - 1) === WALL) face(x0, z0, x1, z0, y0, WALLH);
      if (at(x, y + 1) === WALL) face(x1, z1, x0, z1, y0, WALLH);
      if (at(x - 1, y) === WALL) face(x0, z1, x0, z0, y0, WALLH);
      if (at(x + 1, y) === WALL) face(x1, z0, x1, z1, y0, WALLH);
      if (t === PIT) {
        // стінки прірви під сусідньою підлогою
        const isF = (tt) => tt === FLOOR || tt === SPIKE || tt === SECRET;
        if (isF(at(x, y - 1))) pitWalls.push([x0, z0, x1, z0]);
        if (isF(at(x, y + 1))) pitWalls.push([x1, z1, x0, z1]);
        if (isF(at(x - 1, y))) pitWalls.push([x0, z1, x0, z0]);
        if (isF(at(x + 1, y))) pitWalls.push([x1, z0, x1, z1]);
      }
    }
    for (const [ax, az, bx, bz] of pitWalls) face(ax, az, bx, bz, -PITD, 0);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
    wg.setIndex(widx); wg.computeVertexNormals();
    const wallTex = T.stoneWall();
    const walls = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: wallTex, bumpMap: wallTex, bumpScale: 2, roughness: 0.95, color: 0xa89c94 }));
    walls.receiveShadow = true;
    this.root.add(walls);
    // стеля
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W * TILE, H * TILE), new THREE.MeshStandardMaterial({ color: 0x2a2428, roughness: 1, map: wallTex }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set((W * TILE) / 2, WALLH - 0.2, (H * TILE) / 2);
    this.root.add(ceil);
    // дно прірви — світіння безодні
    const abyss = new THREE.Mesh(new THREE.PlaneGeometry(W * TILE, H * TILE), new THREE.MeshBasicMaterial({ color: 0x3a1050, fog: true }));
    abyss.rotation.x = -Math.PI / 2; abyss.position.set((W * TILE) / 2, -PITD, (H * TILE) / 2);
    this.root.add(abyss);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y) === PIT && (x + y) % 3 === 0) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glowDot(), color: 0x9a40ff, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5, transparent: true }));
      sp.scale.setScalar(5); sp.position.set((x + 0.5) * TILE, -PITD + 2, (y + 0.5) * TILE); this.root.add(sp);
    }
    // таємні стіни
    const crackMat = new THREE.MeshStandardMaterial({ map: T.crackedWall(), emissive: 0x2a1040, emissiveIntensity: 0.6, roughness: 0.9 });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y) === SECRET) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(TILE, WALLH, TILE), crackMat);
      m.position.set((x + 0.5) * TILE, WALLH / 2, (y + 0.5) * TILE);
      m.userData.noBatch = true;
      this.root.add(m);
      this.secretBlocks.set(y * W + x, { mesh: m, hp: 3, x, y });
    }
    // шипи
    const spikeGeo = new THREE.ConeGeometry(0.12, 0.9, 5);
    const spikeMat = Mdl.M(0x8a8a90, { metalness: 0.8, roughness: 0.3 });
    const plateMat = Mdl.M(0x3a3634, { metalness: 0.5 });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y) === SPIKE) {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.06, 8), plateMat); plate.position.y = 0.03; g.add(plate);
      const sp = new THREE.Group(); g.add(sp);
      for (let i = 0; i < 7; i++) { const c = new THREE.Mesh(spikeGeo, spikeMat); const a = (i / 7) * 6.28; c.position.set(Math.cos(a) * 0.5 * (i ? 1 : 0), 0.45, Math.sin(a) * 0.5 * (i ? 1 : 0)); sp.add(c); }
      g.position.set((x + 0.5) * TILE, 0, (y + 0.5) * TILE);
      g.userData.noBatch = true;
      this.root.add(g);
      this.spikes.push({ g, sp, x, y, phase: (x * 0.37 + y * 0.61) % 1 });
    }
    // каміння, сталактити, опори
    const r = rng(this.depth * 31 + 5);
    for (const o of this.d.rooms) {
      if (o.role === 'boss') continue;
      for (let i = 0; i < 4; i++) {
        const tx = ri(o.x, o.x + o.w - 1, r), ty = ri(o.y, o.y + o.h - 1, r);
        const nearWall = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => at(tx + dx, ty + dy) === WALL);
        if (at(tx, ty) !== FLOOR || !nearWall) continue;
        const m = Mdl.rock(i + o.x, rr(0.4, 0.9, r)); m.position.set((tx + 0.5) * TILE + rr(-0.4, 0.4, r), 0, (ty + 0.5) * TILE + rr(-0.4, 0.4, r)); this.root.add(m);
      }
      for (let i = 0; i < 5; i++) {
        const st = new THREE.Mesh(new THREE.ConeGeometry(rr(0.15, 0.4, r), rr(0.8, 2.2, r), 6), Mdl.M(0x3e3638, { flatShading: true }));
        st.rotation.x = Math.PI; st.position.set(rr(o.x, o.x + o.w, r) * TILE, WALLH - 0.8, rr(o.y, o.y + o.h, r) * TILE); this.root.add(st);
      }
      // смолоскипи по периметру
      let placed = 0;
      for (let a = 0; a < 40 && placed < (this.rule === 'dark' ? 1 : 4); a++) {
        const tx = ri(o.x, o.x + o.w - 1, r), ty = ri(o.y, o.y + o.h - 1, r);
        if (at(tx, ty) !== FLOOR) continue;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => at(tx + dx, ty + dy) === WALL);
        if (!dirs.length) continue;
        const [dx, dy] = dirs[0];
        const t = Mdl.torch();
        const c = this.tileCenter(tx, ty);
        t.position.set(c.x + dx * 0.85, 2.6, c.z + dy * 0.85);
        t.rotation.y = Math.atan2(-dx, -dy);
        this.root.add(t);
        this.torches.push(t);
        placed++;
      }
    }
  }

  freeTile(o, r, avoid = []) {
    for (let a = 0; a < 60; a++) {
      const tx = ri(o.x + 1, o.x + o.w - 2, r), ty = ri(o.y + 1, o.y + o.h - 2, r);
      if (this.d.at(tx, ty) !== FLOOR) continue;
      const c = this.tileCenter(tx, ty);
      if (avoid.some((p) => p.distanceTo(c) < 2.5)) continue;
      return c;
    }
    return null;
  }

  populate() {
    const r = rng(this.depth * 7919 + Date.now());
    const lvl = this.depth + game.profile.cycle * 2.2;
    const cfg = this.cfg;
    if (cfg.boss) return this.populateBoss(lvl);
    const loreKey = ['l1', 'l2', 'l3'][this.depth - 1];
    for (const o of this.d.rooms) {
      const used = [];
      const c = this.tileCenter(o.cx, o.cy);
      if (o.role === 'start') {
        if (this.rule === 'poison') this.addPurifier(c.clone().add(new V(3, 0, 0)));
        continue;
      }
      if (o.role === 'exit') {
        const portal = Mdl.riftPortal(0x6a40ff, 1.8);
        portal.userData.noBatch = true;
        const edge = this.tileCenter(o.cx, o.y + 1);
        portal.position.copy(edge); portal.position.z -= 0.6; this.root.add(portal);
        this.anim.push({ portal });
        const anchor = Mdl.altar(); anchor.userData.noBatch = true; anchor.position.copy(edge); anchor.position.x += 5; anchor.position.z += 1; this.root.add(anchor);
        const pl = new THREE.PointLight(0x8a60ff, 25, 16, 1.4); pl.position.copy(edge).y += 3; this.root.add(pl);
        this.anim.push({ altar: anchor });
        const locked = () => !!cfg.miniboss && !this.minibossDead;
        addInteract({ pos: portal.position.clone(), r: 3, label: () => (locked() ? 'Прохід запечатано: переможіть Наглядача' : `Спуститися на рівень ${this.depth + 1}`), act: () => { if (locked()) { sfx.deny(); return; } game.ui.confirmDescend(); } });
        addInteract({ pos: anchor.position.clone(), r: 2.6, label: () => (locked() ? 'Якір запечатано' : 'Якір повернення: на базу зі здобиччю'), act: () => { if (locked()) { sfx.deny(); return; } game.ui.confirmExtract(); } });
        this.exitPortal = portal;
        if (cfg.miniboss) {
          this.boss = spawnEnemy(cfg.miniboss, c.x, c.z, { level: lvl, boss: true });
          this.boss.onDeath = () => { this.minibossDead = true; notify('Наглядача повалено! Печать спала.', 'gold'); };
          for (let i = 0; i < 2; i++) { const p = this.freeTile(o, r, [c]); if (p) spawnCrystal(p.x, p.z); }
        }
        if (this.rule === 'poison') this.addPurifier(c.clone().add(new V(-5, 0, -4)));
        continue;
      }
      if (o.role === 'secret') {
        const ch = Mdl.chest(); ch.userData.noBatch = true; ch.position.copy(c); this.root.add(ch);
        addInteract({ pos: c.clone(), r: 2, label: 'Відкрити таємну скриню', act: (it) => openChest(ch, it, this.depth, 0.45), obj: ch });
        continue;
      }
      const area = o.w * o.h;
      let n = Math.round((cfg.density * area) / 60 + r() * 1.2);
      if (o.role === 'shrine') n = Math.max(0, n - 2);
      for (let i = 0; i < n; i++) {
        const p = this.freeTile(o, r, used);
        if (!p) continue;
        used.push(p);
        spawnEnemy(pick(cfg.enemies, r), p.x, p.z, { level: lvl });
      }
      if (o.role === 'treasure') {
        const ch = Mdl.chest(); ch.userData.noBatch = true; ch.position.copy(c); ch.rotation.y = rr(0, 6, r); this.root.add(ch);
        addInteract({ pos: c.clone(), r: 2, label: 'Відкрити скриню', act: (it) => openChest(ch, it, this.depth, 0.1), obj: ch });
      }
      if (o.role === 'crystal' || o.role === 'pit') {
        for (let i = 0; i < (o.role === 'crystal' ? 3 : 1); i++) { const p = this.freeTile(o, r, used); if (p) { used.push(p); spawnCrystal(p.x, p.z); } }
      }
      if (o.role === 'shrine') {
        const tb = Mdl.loreTablet(); tb.position.copy(c); this.root.add(tb);
        addInteract({ pos: c.clone(), r: 2.2, label: 'Прочитати напис', act: () => game.ui.showLore(loreKey) });
        if (this.rule === 'poison') this.addPurifier(c.clone().add(new V(2.5, 0, 2)));
        const ch = Mdl.chest(); ch.userData.noBatch = true; const p = this.freeTile(o, r, [c]);
        if (p) { ch.position.copy(p); this.root.add(ch); addInteract({ pos: p.clone(), r: 2, label: 'Відкрити скриню', act: (it) => openChest(ch, it, this.depth, 0), obj: ch }); }
      }
      if (this.rule === 'poison' && o.role === 'combat' && r() < 0.6) this.addPurifier(c.clone());
    }
  }

  populateBoss(lvl) {
    const A = this.d.arena;
    const c = this.tileCenter(A.cx, A.cy);
    c.x -= 1; c.z -= 1;
    this.arenaC = c;
    this.arenaR = A.R0 * TILE;
    // арена: кільце світла і кристалів
    const ring = new THREE.Mesh(new THREE.TorusGeometry(A.R0 * TILE - 0.3, 0.12, 6, 96), Mdl.GlowM(0xa45cff, 2));
    ring.rotation.x = Math.PI / 2; ring.position.set(c.x, 0.05, c.z); this.root.add(ring);
    const pl = new THREE.PointLight(0xc080ff, 120, 60, 1.4); pl.position.set(c.x, 12, c.z); this.root.add(pl);
    const pl2 = new THREE.PointLight(0xff7040, 30, 30, 1.6); pl2.position.set(c.x, 3, c.z + 18); this.root.add(pl2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      const cr = new THREE.Mesh(new THREE.ConeGeometry(0.6, rr(3, 7), 6), Mdl.GlowM(0x8a40ff, 1.2));
      cr.position.set(c.x + Math.cos(a) * (A.R1 * TILE + 3), -2, c.z + Math.sin(a) * (A.R1 * TILE + 3));
      cr.rotation.set(rr(-0.3, 0.3), 0, rr(-0.3, 0.3));
      this.root.add(cr);
    }
    const st = this.d.start;
    const sc = this.tileCenter(st.cx, st.cy);
    const tb = Mdl.loreTablet(); tb.position.set(sc.x + 5, 0, sc.z); tb.rotation.y = -Math.PI / 2; this.root.add(tb);
    addInteract({ pos: tb.position.clone(), r: 2.2, label: 'Прочитати напис', act: () => game.ui.showLore('l3') });
    spawnCrystal(c.x + 9, c.z + 6); spawnCrystal(c.x - 9, c.z + 6); spawnCrystal(c.x, c.z - 10);
    this.boss = spawnEnemy('devourer', c.x, c.z - 6, { level: lvl, boss: true });
    this.boss.yaw = 0;
    this.boss.onDeath = () => {
      this.bossDead = true;
      const portal = Mdl.riftPortal(0xffb040, 2.2);
      portal.position.copy(c); this.root.add(portal); this.anim.push({ portal });
      addInteract({ pos: c.clone(), r: 3.2, label: 'Повернутися до Притулку переможцем', act: () => game.ui.confirmExtract(true) });
    };
  }

  addPurifier(p) {
    const g = new THREE.Group();
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), Mdl.GlowM(0x6affd8, 2.2)); c.scale.y = 2.4; c.position.y = 1.6; g.add(c);
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.6, 6, 48), new THREE.MeshBasicMaterial({ color: 0x6affd8, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    const l = new THREE.PointLight(0x6affd8, 14, 12, 1.5); l.position.y = 2; g.add(l);
    g.position.copy(p);
    g.userData.noBatch = true;
    this.root.add(g);
    this.purifiers.push({ pos: p.clone(), crystal: c });
  }

  collide(pos, r, enemy = false) {
    const x0 = Math.floor((pos.x - r) / TILE), x1 = Math.floor((pos.x + r) / TILE);
    const z0 = Math.floor((pos.z - r) / TILE), z1 = Math.floor((pos.z + r) / TILE);
    for (let ty = z0; ty <= z1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (!this.solidT(this.d.at(tx, ty), enemy)) continue;
      const nx = clamp(pos.x, tx * TILE, (tx + 1) * TILE), nz = clamp(pos.z, ty * TILE, (ty + 1) * TILE);
      const dx = pos.x - nx, dz = pos.z - nz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d > 1e-4) { pos.x = nx + (dx / d) * r; pos.z = nz + (dz / d) * r; }
        else { pos.x += r; }
      }
    }
  }
  los(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    const n = Math.ceil(d / 0.5);
    for (let i = 1; i < n; i++) {
      const t = this.tileAt(a.x + (dx * i) / n, a.z + (dz * i) / n);
      if (t === WALL || t === SECRET) return false;
    }
    return true;
  }
  // скільки товщини стіни між точками (для обміну крізь тонкі перешкоди)
  wallThickness(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    const n = Math.ceil(d / 0.25);
    let c = 0;
    for (let i = 1; i < n; i++) { const t = this.tileAt(a.x + (dx * i) / n, a.z + (dz * i) / n); if (t === WALL || t === SECRET) c++; }
    return c * 0.25;
  }
  camClamp(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, d = Math.hypot(dx, dy, dz);
    const n = Math.ceil(d / 0.2);
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = from.x + dx * t, z = from.z + dz * t, y = from.y + dy * t;
      const tt = this.tileAt(x, z);
      if (tt === WALL || tt === SECRET || y > 6 || (y < 0.2 && tt !== PIT)) {
        const k = Math.max(0, (i - 2) / n);
        to.set(from.x + dx * k, from.y + dy * k, from.z + dz * k);
        return to;
      }
    }
    return to;
  }
  hitSecret(pos, dir) {
    // удар по тріснутій стіні попереду
    for (const d of [1, 1.8, 2.6]) {
      const x = pos.x + dir.x * d, z = pos.z + dir.z * d;
      const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
      const b = this.secretBlocks.get(ty * this.d.W + tx);
      if (b) {
        b.hp--;
        sfx.hit();
        game.fx && game.fx.burst(new V(x, 1.5, z), 0xb08aff, 14);
        if (b.hp <= 0) {
          this.root.remove(b.mesh);
          this.d.g[ty * this.d.W + tx] = FLOOR;
          this.secretBlocks.delete(ty * this.d.W + tx);
          sfx.boom();
          notify('Стіна обвалилася — таємний прохід!', 'gold');
          // підлога під колишньою стіною
          const f = new THREE.Mesh(new THREE.PlaneGeometry(TILE, TILE), new THREE.MeshStandardMaterial({ map: T.stoneFloor(), color: 0xb0a8a0 }));
          f.rotation.x = -Math.PI / 2; f.position.set((tx + 0.5) * TILE, 0.01, (ty + 0.5) * TILE); this.root.add(f);
          this.flowTile = -1;
        }
        return true;
      }
    }
    return false;
  }

  // карта потоку (BFS) для переслідування гравця коридорами
  flow(x, z) {
    const { W, H, at } = this.d;
    const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
    const v = this.flowMap[ty * W + tx];
    if (v <= 0) return null;
    let best = null, bv = v;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      const nv = this.flowMap[ny * W + nx];
      if (nv > 0 && nv < bv) {
        if (dx && dy && (this.solidT(at(tx + dx, ty), true) || this.solidT(at(tx, ty + dy), true))) continue;
        bv = nv; best = [dx, dy];
      }
    }
    if (!best) return null;
    const c = this.tileCenter(tx + best[0], ty + best[1]);
    const dx = c.x - x, dz = c.z - z, l = Math.hypot(dx, dz) || 1;
    return { x: dx / l, z: dz / l };
  }
  updateFlow(p) {
    const { W, H, at } = this.d;
    const tx = Math.floor(p.x / TILE), ty = Math.floor(p.z / TILE);
    const k = ty * W + tx;
    if (k === this.flowTile) return;
    this.flowTile = k;
    const f = this.flowMap; f.fill(0);
    if (this.solidT(at(tx, ty), true)) return;
    const q = [k]; f[k] = 1;
    let qi = 0;
    while (qi < q.length) {
      const c = q[qi++], cx = c % W, cy = (c / W) | 0, cv = f[c];
      if (cv > 45) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy, n = ny * W + nx;
        if (f[n] || this.solidT(at(nx, ny), true)) continue;
        f[n] = cv + 1; q.push(n);
      }
    }
  }

  update(dt, t) {
    const p = game.player.pos;
    this.updateFlow(p);
    // розвідана карта
    const { W } = this.d;
    const ptx = Math.floor(p.x / TILE), pty = Math.floor(p.z / TILE);
    const rad = this.rule === 'dark' ? 4 : 6;
    for (let y = pty - rad; y <= pty + rad; y++) for (let x = ptx - rad; x <= ptx + rad; x++) if (x >= 0 && y >= 0 && x < W && y < this.d.H) this.explored[y * W + x] = 1;
    for (const a of this.anim) {
      if (a.portal) a.portal.userData.uniforms.uTime.value = t;
      if (a.altar) { const c = a.altar.userData.crystal; c.position.y = 1.8 + Math.sin(t * 2) * 0.15; c.rotation.y = t; }
    }
    for (const tc of this.torches) tc.userData.flame.scale.y = 1.1 + Math.sin(t * 11 + tc.position.x) * 0.15;
    for (const pu of this.purifiers) { pu.crystal.rotation.y = t * 1.5; pu.crystal.position.y = 1.6 + Math.sin(t * 2) * 0.1; }
    // пастки-шипи: цикл 3 с
    for (const s of this.spikes) {
      const ph = (t / 3 + s.phase) % 1;
      const up = ph > 0.72 && ph < 0.95;
      const warn = ph > 0.6 && ph <= 0.72;
      s.sp.position.y = up ? 0 : warn ? -0.65 + Math.sin(t * 60) * 0.04 : -0.85;
      s.up = up;
    }
    // світло смолоскипів — найближчі до гравця
    this.poolT -= dt;
    if (this.poolT <= 0) {
      this.poolT = 0.4;
      const sorted = this.torches.map((tc) => ({ tc, d: tc.position.distanceToSquared(p) })).sort((a, b) => a.d - b.d);
      this.pool.forEach((l, i) => {
        const s = sorted[i];
        if (s && s.d < 1200) { l.position.copy(s.tc.position); l.position.y += 0.4; l.intensity = 30; }
        else l.intensity = 0;
      });
    }
    for (const l of this.pool) if (l.intensity > 0) l.intensity = 28 + Math.sin(t * 12 + l.position.x) * 4;
  }

  spikeAt(pos) {
    const tx = Math.floor(pos.x / TILE), ty = Math.floor(pos.z / TILE);
    const s = this.spikes.find((s) => s.x === tx && s.y === ty);
    return s && s.up;
  }
  nearPurifier(pos) { return this.purifiers.some((p) => p.pos.distanceTo(pos) < 6); }
}
