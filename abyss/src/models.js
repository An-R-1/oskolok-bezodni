// Процедурні 3D-моделі: персонажі, вороги, боси, оточення.
// Усе зібрано з капсул, сфер, токарних і видавлених форм — без "кубиків".
import * as THREE from 'three';
import { NOISE, rng, rr } from './util.js';
import * as T from './tex.js';

const G = THREE;
const matCache = new Map();
export function M(color, o = {}) {
  const { unique, ...rest } = o;
  if (unique) return new G.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...rest });
  const key = color + JSON.stringify(rest);
  if (matCache.has(key)) return matCache.get(key);
  const m = new G.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...rest });
  matCache.set(key, m);
  return m;
}
export const GlowM = (color, i = 2) => M(color, { emissive: color, emissiveIntensity: i, roughness: 0.4 });

const capGeo = new Map();
function cap(r, len, seg = 8) {
  const k = r + '_' + len;
  if (!capGeo.has(k)) capGeo.set(k, new G.CapsuleGeometry(r, len, 4, seg));
  return capGeo.get(k);
}
function mesh(geo, mat, shadow = true) {
  const m = new G.Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  return m;
}
function grp(...ch) { const g = new G.Group(); ch.forEach((c) => g.add(c)); return g; }

// випинання вершин по нормалі шумом — органічні форми
export function bumpify(geo, amp = 0.15, freq = 1.5, seed = 0) {
  const p = geo.attributes.position, v = new G.Vector3(), n = new G.Vector3();
  geo.computeVertexNormals();
  const nr = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    n.fromBufferAttribute(nr, i);
    const d = NOISE.fbm(v.x * freq + seed, v.y * freq + v.z * freq * 0.7 + seed * 0.3, 3) * amp;
    // використовуємо позицію (а не нормаль) як напрям для сфер — шви залишаються закритими
    const dir = v.clone().normalize();
    v.addScaledVector(dir.lengthSq() > 0 ? dir : n, d);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function limb(r, len, mat) {
  const pivot = new G.Group();
  const m = mesh(cap(r, len), mat);
  m.position.y = -len / 2;
  pivot.add(m);
  const end = new G.Group();
  end.position.y = -len - r * 0.4;
  pivot.add(end);
  return { pivot, mesh: m, end };
}

// ---------- зброя ----------
export function buildSword(color = 0xb8c0c8, glow = 0x55e0ff) {
  const s = new G.Shape();
  s.moveTo(0, 0); s.lineTo(0.05, 0.06); s.lineTo(0.038, 0.92); s.lineTo(0, 1.08); s.lineTo(-0.038, 0.92); s.lineTo(-0.05, 0.06); s.lineTo(0, 0);
  const blade = mesh(new G.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 }), M(color, { metalness: 0.85, roughness: 0.3 }));
  blade.position.z = -0.007;
  blade.position.y = 0.1;
  const rune = mesh(new G.CylinderGeometry(0.006, 0.006, 0.7, 4), GlowM(glow, 2.5), false);
  rune.position.set(0, 0.55, 0.012);
  const guard = mesh(new G.CapsuleGeometry(0.028, 0.2, 3, 6), M(0x5a4636, { metalness: 0.6, roughness: 0.5 }));
  guard.rotation.z = Math.PI / 2; guard.position.y = 0.09;
  const grip = mesh(new G.CylinderGeometry(0.022, 0.025, 0.16, 8), M(0x2a1d14));
  const pommel = mesh(new G.SphereGeometry(0.035, 8, 6), M(0x5a4636, { metalness: 0.6 }));
  pommel.position.y = -0.09;
  const g = grp(blade, rune, guard, grip, pommel);
  g.userData.rune = rune;
  return g;
}

// ---------- гуманоїд (герой, Порожняк, Наглядач) ----------
export function buildHumanoid(o = {}) {
  const sc = o.scale || 1;
  const root = new G.Group();
  const body = new G.Group();
  root.add(body);
  const skin = o.skinMat || M(0x8a7a6a);
  const cloth = o.clothMat || M(0x2b2f36, { roughness: 0.95 });
  const dark = o.darkMat || M(0x1b1a1c);
  const hips = new G.Group();
  hips.position.y = 0.92;
  body.add(hips);
  const pelvis = mesh(new G.SphereGeometry(0.17, 10, 8), cloth);
  pelvis.scale.set(1.15, 0.7, 0.85);
  hips.add(pelvis);
  const torso = new G.Group();
  torso.position.y = 0.05;
  hips.add(torso);
  const chest = mesh(cap(0.2, 0.34, 10), o.chestMat || cloth);
  chest.position.y = 0.3;
  chest.scale.set(1.18, 1, 0.78);
  torso.add(chest);
  const head = new G.Group();
  head.position.y = 0.76;
  torso.add(head);
  const eyes = [];
  const eyeMat = GlowM(o.eye || 0x6ff3ff, 3);
  if (o.head === 'husk') {
    const h = mesh(bumpify(new G.SphereGeometry(0.15, 12, 10), 0.04, 6, 3), skin);
    h.scale.set(0.9, 1.1, 1);
    head.add(h);
    const jaw = mesh(new G.SphereGeometry(0.09, 8, 6), skin);
    jaw.position.set(0, -0.1, 0.06); jaw.scale.set(1, 0.6, 1.1);
    head.add(jaw);
    for (const x of [-0.05, 0.05]) { const e = mesh(new G.SphereGeometry(0.025, 6, 4), eyeMat, false); e.position.set(x, 0.02, 0.13); head.add(e); eyes.push(e); }
    // тріщини, що світяться
    const crack = mesh(new G.TorusGeometry(0.12, 0.008, 4, 12, 2.5), eyeMat, false);
    crack.position.set(0, 0.06, 0.02); crack.rotation.set(0.4, 0.3, 0.5);
    head.add(crack);
  } else if (o.head === 'helm') {
    const h = mesh(new G.CylinderGeometry(0.17, 0.19, 0.3, 12), o.armorMat);
    head.add(h);
    const top = mesh(new G.SphereGeometry(0.17, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), o.armorMat);
    top.position.y = 0.15; head.add(top);
    const visor = mesh(new G.BoxGeometry(0.22, 0.03, 0.05), eyeMat, false);
    visor.position.set(0, 0.03, 0.17); head.add(visor); eyes.push(visor);
    const horn = mesh(new G.ConeGeometry(0.05, 0.3, 6), o.armorMat);
    horn.position.set(0, 0.36, -0.02); head.add(horn);
  } else {
    // капюшон мандрівника
    const face = mesh(new G.SphereGeometry(0.13, 12, 10), dark);
    head.add(face);
    const hood = mesh(new G.SphereGeometry(0.17, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth);
    hood.rotation.x = -0.35; hood.position.set(0, 0.02, -0.02);
    head.add(hood);
    const tip = mesh(new G.ConeGeometry(0.1, 0.24, 8), cloth);
    tip.position.set(0, 0.06, -0.18); tip.rotation.x = -2.1;
    head.add(tip);
    for (const x of [-0.045, 0.045]) { const e = mesh(new G.SphereGeometry(0.018, 6, 4), eyeMat, false); e.position.set(x, 0, 0.115); head.add(e); eyes.push(e); }
    // шарф
    const scarf = mesh(new G.TorusGeometry(0.13, 0.05, 6, 14), M(0x5b2222, { roughness: 1 }));
    scarf.rotation.x = Math.PI / 2; scarf.position.y = -0.14;
    head.add(scarf);
  }
  const shoulderW = 0.27, armR = 0.065 * (o.armThick || 1);
  const armLen = 0.27 * (o.armLen || 1);
  const mk = (side) => {
    const sh = limb(armR, armLen, o.sleeveMat || cloth);
    sh.pivot.position.set(side * shoulderW, 0.52, 0);
    torso.add(sh.pivot);
    const fo = limb(armR * 0.85, armLen * 0.9, skin);
    sh.end.add(fo.pivot);
    const hand = mesh(new G.SphereGeometry(armR * 0.95, 8, 6), o.handMat || dark);
    fo.end.add(hand);
    if (o.claws) for (let i = -1; i <= 1; i++) { const c = mesh(new G.ConeGeometry(0.018, 0.16, 5), M(0xd8d0c0)); c.position.set(i * 0.03, -0.08, 0.02); c.rotation.x = 0.4; fo.end.add(c); }
    return { arm: sh.pivot, fore: fo.pivot, hand: fo.end };
  };
  const L = mk(1), Rr = mk(-1);
  const legMat = o.legMat || M(0x3a3026);
  const mkLeg = (side) => {
    const th = limb(0.085, 0.36, legMat);
    th.pivot.position.set(side * 0.11, -0.02, 0);
    hips.add(th.pivot);
    const sh = limb(0.07, 0.36, legMat);
    th.end.add(sh.pivot);
    const foot = mesh(new G.CapsuleGeometry(0.06, 0.12, 3, 6), o.bootMat || dark);
    foot.rotation.x = Math.PI / 2; foot.position.set(0, -0.02, 0.05);
    sh.end.add(foot);
    return { leg: th.pivot, shin: sh.pivot };
  };
  const LL = mkLeg(1), RL = mkLeg(-1);
  let cloak = null;
  if (o.cloak) {
    const geo = new G.CylinderGeometry(0.2, 0.36, 0.95, 18, 4, true, Math.PI * 0.68, Math.PI * 0.64);
    // хвилясті краї
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0) p.setY(i, y + Math.sin(p.getX(i) * 18) * 0.04); }
    geo.computeVertexNormals();
    cloak = mesh(geo, M(o.cloakColor || 0x23262c, { side: G.DoubleSide, roughness: 1 }));
    cloak.position.set(0, -0.12, -0.05);
    const cp = new G.Group(); cp.position.y = 0.62; cp.add(cloak); torso.add(cp);
    cloak = cp;
    // пояс із підсумками
    const belt = mesh(new G.TorusGeometry(0.19, 0.03, 6, 16), M(0x4a3526));
    belt.rotation.x = Math.PI / 2; belt.scale.set(1.1, 0.8, 1); belt.position.y = 0.05;
    hips.add(belt);
    const pouch = mesh(new G.SphereGeometry(0.06, 8, 6), M(0x4a3526));
    pouch.position.set(0.17, 0.0, 0.08); pouch.scale.set(1, 1.2, 0.7); hips.add(pouch);
  }
  root.scale.setScalar(sc);
  return {
    root, body, hips, torso, head, chest, eyes,
    armL: L.arm, foreL: L.fore, handL: L.hand,
    armR: Rr.arm, foreR: Rr.fore, handR: Rr.hand,
    legL: LL.leg, shinL: LL.shin, legR: RL.leg, shinR: RL.shin,
    cloak,
  };
}

export function buildHero() {
  const leather = M(0x4a3526, { roughness: 0.85, unique: true });
  const parts = buildHumanoid({
    cloak: true, cloakColor: 0x7a3c3c,
    clothMat: M(0x4a5260, { roughness: 0.95, unique: true }),
    chestMat: M(0x7a6650, { roughness: 0.6, metalness: 0.25, unique: true }),
    legMat: M(0x4e463c, { unique: true }),
    sleeveMat: M(0x4a5260, { unique: true }),
    skinMat: leather, handMat: M(0x231a14, { unique: true }), bootMat: M(0x1d1712, { unique: true }),
    darkMat: M(0x0d0c0e, { unique: true }),
  });
  // наплічник
  const pad = mesh(new G.SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M(0x6b6f75, { metalness: 0.7, roughness: 0.4, unique: true }));
  pad.position.set(-0.29, 0.58, 0); pad.rotation.z = 0.4; parts.torso.add(pad);
  const sword = buildSword();
  sword.rotation.x = Math.PI / 2;
  sword.position.set(0, -0.02, 0.02);
  parts.handR.add(sword);
  parts.sword = sword;
  // ліхтар на поясі (джерело світла в данжі)
  const lamp = mesh(new G.CylinderGeometry(0.035, 0.03, 0.08, 8), GlowM(0xffb860, 2), false);
  lamp.position.set(-0.19, 0.0, 0.1);
  parts.hips.add(lamp);
  // власні копії матеріалів — щоб невидимість не зачіпала інші об'єкти
  parts.allMats = [];
  const seen = new Map();
  parts.root.traverse((o) => {
    if (!o.isMesh) return;
    if (!seen.has(o.material)) { const c = o.material.clone(); c.userData.baseOpacity = c.opacity; c.userData.baseTransparent = c.transparent; seen.set(o.material, c); parts.allMats.push(c); }
    o.material = seen.get(o.material);
  });
  return parts;
}

export function buildHusk() {
  const skin = M(0x6d6470, { roughness: 0.9 });
  const p = buildHumanoid({ head: 'husk', skinMat: skin, clothMat: M(0x3a3236), legMat: skin, sleeveMat: skin, claws: true, armLen: 1.35, eye: 0xff6a3c, handMat: skin, bootMat: skin });
  p.hunch = 0.5;
  // наростання кристалів на спині
  for (let i = 0; i < 3; i++) {
    const c = mesh(new G.OctahedronGeometry(0.06 + i * 0.02), GlowM(0x9b5cff, 1.5), false);
    c.position.set((i - 1) * 0.08, 0.45 + i * 0.05, -0.17); c.scale.y = 2;
    p.torso.add(c);
  }
  return p;
}

export function buildWarden() {
  const armor = M(0x3c4046, { metalness: 0.75, roughness: 0.45 });
  const p = buildHumanoid({ head: 'helm', armorMat: armor, chestMat: armor, clothMat: M(0x2a2223), legMat: M(0x2f3236, { metalness: 0.5 }), sleeveMat: armor, armThick: 1.5, eye: 0xff3b2f, skinMat: M(0x30343a, { metalness: 0.6 }) });
  for (const s of [-1, 1]) {
    const pad = mesh(new G.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), armor);
    pad.position.set(s * 0.32, 0.6, 0); pad.rotation.z = -s * 0.5; p.torso.add(pad);
    const spike = mesh(new G.ConeGeometry(0.04, 0.2, 6), armor); spike.position.set(s * 0.38, 0.72, 0); spike.rotation.z = -s * 0.6; p.torso.add(spike);
  }
  // щит
  const sh = new G.Shape();
  sh.moveTo(-0.32, 0.45); sh.quadraticCurveTo(0, 0.55, 0.32, 0.45); sh.lineTo(0.3, -0.2); sh.quadraticCurveTo(0, -0.62, -0.3, -0.2); sh.lineTo(-0.32, 0.45);
  const shield = mesh(new G.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), M(0x2c2f34, { metalness: 0.8, roughness: 0.35 }));
  const emblem = mesh(new G.TorusGeometry(0.12, 0.025, 6, 16), GlowM(0xff3b2f, 1.5), false); emblem.position.z = 0.1;
  const shieldG = grp(shield, emblem);
  shieldG.position.set(0.05, -0.05, 0.18);
  p.handL.add(shieldG);
  p.shield = shieldG;
  // булава
  const mace = grp(
    mesh(new G.CylinderGeometry(0.03, 0.035, 0.8, 8), M(0x2a1d14)),
  );
  const head = mesh(bumpify(new G.IcosahedronGeometry(0.14, 1), 0.04, 5), M(0x55585e, { metalness: 0.8, roughness: 0.4, flatShading: true }));
  head.position.y = 0.45; mace.add(head);
  mace.rotation.x = Math.PI / 2; mace.position.z = 0.1;
  p.handR.add(mace);
  // кристал-джерело аури на спині (слабке місце)
  const core = mesh(new G.OctahedronGeometry(0.17), GlowM(0xff4040, 2.5), false);
  core.scale.y = 1.6; core.position.set(0, 0.45, -0.3);
  p.torso.add(core);
  p.core = core;
  p.root.scale.setScalar(1.7);
  return p;
}

// ---------- Нюхач (чотирилапий мисливець) ----------
export function buildHound() {
  const skin = M(0x4b3f3a, { roughness: 0.85 });
  const root = new G.Group(), body = new G.Group();
  root.add(body);
  body.position.y = 0.75;
  const torso = mesh(cap(0.24, 0.75, 10), skin);
  torso.rotation.x = Math.PI / 2; torso.scale.set(1, 1, 0.85);
  body.add(torso);
  // ребра
  for (let i = 0; i < 4; i++) { const r = mesh(new G.TorusGeometry(0.22, 0.025, 4, 12, Math.PI), M(0xcfc3b0)); r.position.set(0, 0.02, -0.15 + i * 0.13); r.rotation.y = Math.PI / 2; r.rotation.z = Math.PI / 2; body.add(r); }
  for (let i = 0; i < 6; i++) { const s = mesh(new G.ConeGeometry(0.035, 0.22, 5), M(0x2a2220)); s.position.set(0, 0.24, -0.4 + i * 0.15); s.rotation.x = -0.4; body.add(s); }
  const head = new G.Group(); head.position.set(0, 0.12, 0.6); body.add(head);
  const skull = mesh(cap(0.13, 0.32, 8), skin); skull.rotation.x = Math.PI / 2 - 0.2; head.add(skull);
  const jaw = new G.Group(); jaw.position.set(0, -0.07, 0.05); head.add(jaw);
  const jm = mesh(cap(0.08, 0.28, 6), skin); jm.rotation.x = Math.PI / 2; jm.position.z = 0.14; jaw.add(jm);
  for (let i = 0; i < 4; i++) { const t = mesh(new G.ConeGeometry(0.015, 0.06, 4), M(0xe8e0d0)); t.position.set((i % 2 ? 1 : -1) * 0.05, 0.04, 0.12 + i * 0.05); t.rotation.x = Math.PI; jaw.add(t); }
  const nose = mesh(new G.SphereGeometry(0.05, 8, 6), GlowM(0xffc04a, 2.5), false); nose.position.set(0, 0.03, 0.3); head.add(nose);
  const legs = [];
  for (const [x, z] of [[0.18, 0.35], [-0.18, 0.35], [0.18, -0.35], [-0.18, -0.35]]) {
    const up = limb(0.07, 0.36, skin); up.pivot.position.set(x, -0.02, z); body.add(up.pivot);
    const lo = limb(0.05, 0.36, skin); up.end.add(lo.pivot);
    const claw = mesh(new G.ConeGeometry(0.04, 0.1, 5), M(0x1a1615)); claw.rotation.x = Math.PI / 2; claw.position.z = 0.05; lo.end.add(claw);
    legs.push({ up: up.pivot, lo: lo.pivot, front: z > 0, side: x });
  }
  const tail = mesh(new G.ConeGeometry(0.05, 0.5, 6), skin); tail.position.set(0, 0.08, -0.65); tail.rotation.x = -2.2; body.add(tail);
  return { root, body, head, jaw, legs, tail, eyes: [nose] };
}

// ---------- Плювач (роздутий мішок з отрутою) ----------
export function buildSpitter() {
  const root = new G.Group(), body = new G.Group();
  root.add(body);
  body.position.y = 0.9;
  const sacMat = M(0x5d6a3a, { roughness: 0.55, emissive: 0x2f5a10, emissiveIntensity: 0.4 });
  const sac = mesh(bumpify(new G.SphereGeometry(0.55, 18, 14), 0.08, 2.5, 5), sacMat);
  sac.scale.set(1, 0.85, 1.05);
  body.add(sac);
  // світні вени
  for (let i = 0; i < 6; i++) { const v = mesh(new G.TorusGeometry(0.52, 0.012, 4, 20, 1.6), GlowM(0x9dff3a, 1.8), false); v.rotation.set(rr(0, 3), rr(0, 3), rr(0, 3)); body.add(v); }
  const head = new G.Group(); head.position.set(0, 0.25, 0.45); body.add(head);
  const hm = mesh(new G.SphereGeometry(0.18, 10, 8), M(0x4a4430)); head.add(hm);
  const tube = mesh(new G.CylinderGeometry(0.06, 0.11, 0.3, 10, 1, true), M(0x3a3424, { side: G.DoubleSide })); tube.rotation.x = Math.PI / 2; tube.position.z = 0.2; head.add(tube);
  const mouth = mesh(new G.SphereGeometry(0.05, 8, 6), GlowM(0xb6ff4a, 3), false); mouth.position.z = 0.3; head.add(mouth);
  const legs = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const up = limb(0.05, 0.45, M(0x3a3424));
    up.pivot.position.set(Math.sin(a) * 0.4, -0.25, Math.cos(a) * 0.4);
    up.pivot.rotation.y = a;
    up.pivot.rotation.x = -0.9;
    body.add(up.pivot);
    const lo = limb(0.035, 0.5, M(0x3a3424)); lo.pivot.rotation.x = 1.4; up.end.add(lo.pivot);
    legs.push({ up: up.pivot, a });
  }
  return { root, body, head, sac, legs, eyes: [mouth] };
}

// ---------- Бос: Пожирач Осколків ----------
export function buildDevourer() {
  const root = new G.Group(), body = new G.Group();
  root.add(body);
  const hide = M(0x2d2630, { roughness: 0.75 });
  const plate = M(0x1a171c, { roughness: 0.5, metalness: 0.3 });
  body.position.y = 3.2;
  const torso = mesh(bumpify(new G.SphereGeometry(2.2, 24, 18), 0.25, 0.8, 2), hide);
  torso.scale.set(1.15, 0.9, 1.35);
  body.add(torso);
  const crystals = [];
  for (let i = 0; i < 9; i++) {
    const c = mesh(new G.ConeGeometry(0.25 + Math.random() * 0.2, 1.4 + Math.random() * 1.4, 6), GlowM(0xa45cff, 2), false);
    const a = rr(-1.1, 1.1), b = rr(-0.9, 0.6);
    c.position.set(Math.sin(a) * 2.0, 1.5 + Math.cos(a) * 0.4, b * 2.2 - 0.6);
    c.rotation.set(rr(-0.4, 0.4) - 0.3, 0, rr(-0.5, 0.5) - Math.sin(a) * 0.6);
    body.add(c); crystals.push(c);
  }
  // голова з пащею
  const head = new G.Group(); head.position.set(0, 0.4, 2.7); body.add(head);
  const skull = mesh(bumpify(new G.SphereGeometry(1.1, 18, 14), 0.12, 1.2, 9), plate);
  skull.scale.set(1.1, 0.8, 1.2); head.add(skull);
  const upper = new G.Group(); upper.position.set(0, 0.1, 0.6); head.add(upper);
  const lower = new G.Group(); lower.position.set(0, -0.3, 0.5); head.add(lower);
  const um = mesh(new G.SphereGeometry(0.95, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), plate); um.scale.set(1, 0.45, 1.25); um.rotation.x = Math.PI; um.position.z = 0.4; upper.add(um);
  const lm = mesh(new G.SphereGeometry(0.85, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hide); lm.scale.set(1, 0.4, 1.2); lm.position.z = 0.4; lower.add(lm);
  for (let i = 0; i < 10; i++) {
    const a = (i / 9 - 0.5) * 2.6;
    const t1 = mesh(new G.ConeGeometry(0.07, 0.4, 5), M(0xe4dccb)); t1.position.set(Math.sin(a) * 0.75, -0.05, 0.4 + Math.cos(a) * 0.75); t1.rotation.x = Math.PI; upper.add(t1);
    const t2 = mesh(new G.ConeGeometry(0.06, 0.32, 5), M(0xe4dccb)); t2.position.set(Math.sin(a) * 0.65, 0.05, 0.4 + Math.cos(a) * 0.65); lower.add(t2);
  }
  const core = mesh(new G.IcosahedronGeometry(0.42, 1), GlowM(0xff5ad8, 3), false);
  core.position.set(0, -0.1, 0.5); head.add(core);
  const eyes = [];
  for (const x of [-0.55, 0.55]) for (const y of [0.25, 0.45]) { const e = mesh(new G.SphereGeometry(0.09, 8, 6), GlowM(0xff3cd0, 3), false); e.position.set(x * (y > 0.3 ? 0.8 : 1), y, 1.0); head.add(e); eyes.push(e); }
  // лапи
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new G.Group(); sh.position.set(s * 2.0, 0.2, 1.4); body.add(sh);
    const up = mesh(cap(0.42, 1.8, 10), hide); up.position.y = -0.9; sh.add(up);
    const el = new G.Group(); el.position.y = -1.9; sh.add(el);
    const lo = mesh(cap(0.36, 1.5, 10), plate); lo.position.y = -0.75; el.add(lo);
    const hand = new G.Group(); hand.position.y = -1.6; el.add(hand);
    for (let i = -1; i <= 1; i++) { const c = mesh(new G.ConeGeometry(0.13, 0.9, 6), M(0xd8d0c0)); c.position.set(i * 0.22, -0.2, 0.35); c.rotation.x = 1.9; hand.add(c); }
    sh.rotation.x = -0.5; el.rotation.x = -0.6;
    arms.push({ sh, el, side: s });
  }
  // задні лапи
  for (const s of [-1, 1]) { const l = mesh(cap(0.5, 1.8, 10), hide); l.position.set(s * 1.6, -2.0, -1.4); l.rotation.z = s * 0.2; body.add(l); }
  const tail = mesh(new G.ConeGeometry(0.6, 3.5, 10), hide); tail.position.set(0, -0.5, -3.6); tail.rotation.x = -1.9; body.add(tail);
  return { root, body, head, upper, lower, core, arms, crystals, eyes, tail };
}

// ---------- оточення ----------
export function deadTree(seed = 1) {
  const r = rng(seed);
  const g = new G.Group();
  const mat = M(0xffffff, { map: T.bark(), roughness: 1, color: 0xd8c8b8 });
  const h = 4 + r() * 4;
  const pts = [];
  for (let i = 0; i <= 5; i++) pts.push(new G.Vector3((r() - 0.5) * 0.6 * (i / 5), (h * i) / 5, (r() - 0.5) * 0.6 * (i / 5)));
  const trunkCurve = new G.CatmullRomCurve3(pts);
  const trunk = mesh(new G.TubeGeometry(trunkCurve, 10, 0.28 + r() * 0.15, 7), mat);
  // звуження вгору
  const p = trunk.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / h;
    const c = trunkCurve.getPoint(Math.min(1, Math.max(0, t)));
    p.setX(i, c.x + (p.getX(i) - c.x) * (1 - t * 0.75));
    p.setZ(i, c.z + (p.getZ(i) - c.z) * (1 - t * 0.75));
  }
  trunk.geometry.computeVertexNormals();
  g.add(trunk);
  const nb = 3 + Math.floor(r() * 4);
  for (let i = 0; i < nb; i++) {
    const t = 0.4 + r() * 0.5;
    const s = trunkCurve.getPoint(t);
    const a = r() * Math.PI * 2, len = 1 + r() * 2.2;
    const e = s.clone().add(new G.Vector3(Math.cos(a) * len, len * (0.3 + r() * 0.6), Math.sin(a) * len));
    const m = s.clone().lerp(e, 0.5); m.y += 0.3;
    const br = mesh(new G.TubeGeometry(new G.QuadraticBezierCurve3(s, m, e), 5, 0.08 + r() * 0.05, 5), mat);
    g.add(br);
  }
  const root = mesh(new G.ConeGeometry(0.6, 0.8, 7), mat); root.position.y = 0.2; g.add(root);
  g.userData.r = 0.5;
  return g;
}

export function rock(seed = 1, size = 1) {
  const geo = bumpify(new G.IcosahedronGeometry(size, 1), size * 0.3, 1.2 / size, seed * 3.1);
  const m = mesh(geo, M(0x6a6460, { roughness: 1, flatShading: true }));
  m.scale.y = 0.6 + (seed % 5) * 0.08;
  m.rotation.y = seed;
  return m;
}

export function oreNode() {
  const g = new G.Group();
  const base = rock(9, 0.7); base.scale.y = 0.5; g.add(base);
  for (let i = 0; i < 5; i++) {
    const c = mesh(new G.OctahedronGeometry(0.18 + Math.random() * 0.12), GlowM(0x46d6ff, 1.6), false);
    c.scale.y = 2.2;
    c.position.set(rr(-0.35, 0.35), 0.45 + Math.random() * 0.2, rr(-0.35, 0.35));
    c.rotation.set(rr(-0.5, 0.5), rr(0, 3), rr(-0.5, 0.5));
    g.add(c);
  }
  return g;
}

export function herbNode() {
  const g = new G.Group();
  const stem = M(0x4a5a34);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const l = mesh(new G.ConeGeometry(0.06, 0.6, 4), stem);
    l.position.set(Math.sin(a) * 0.12, 0.25, Math.cos(a) * 0.12);
    l.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5);
    g.add(l);
  }
  for (let i = 0; i < 3; i++) { const b = mesh(new G.SphereGeometry(0.06, 8, 6), GlowM(0xd6ff6a, 1.8), false); b.position.set(rr(-0.15, 0.15), 0.55 + i * 0.05, rr(-0.15, 0.15)); g.add(b); }
  return g;
}

export function brokenColumn(seed = 1) {
  const r = rng(seed);
  const g = new G.Group();
  const mat = M(0x8a8278, { map: T.stoneWall(), roughness: 1 });
  const h = 1.5 + r() * 3.5;
  const geo = new G.CylinderGeometry(0.45, 0.5, h, 12, 4);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2 - 0.01) p.setY(i, h / 2 + (r() - 0.5) * 0.6);
  geo.computeVertexNormals();
  const c = mesh(geo, mat); c.position.y = h / 2; g.add(c);
  const base = mesh(new G.CylinderGeometry(0.65, 0.7, 0.3, 12), mat); base.position.y = 0.15; g.add(base);
  g.userData.r = 0.6;
  return g;
}

export function carWreck() {
  const g = new G.Group();
  const s = new G.Shape();
  s.moveTo(-2.1, 0.35); s.lineTo(2.1, 0.35); s.lineTo(2.15, 0.9); s.lineTo(1.2, 1.0); s.quadraticCurveTo(0.8, 1.55, 0.2, 1.55); s.lineTo(-0.9, 1.55); s.quadraticCurveTo(-1.4, 1.5, -1.6, 1.0); s.lineTo(-2.15, 0.95); s.lineTo(-2.1, 0.35);
  const body = mesh(new G.ExtrudeGeometry(s, { depth: 1.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }), M(0xffffff, { map: T.rust(), roughness: 0.9, metalness: 0.3 }));
  body.position.z = -0.85;
  g.add(body);
  const win = mesh(new G.PlaneGeometry(1.3, 0.45), M(0x0a0a0c, { roughness: 0.2, metalness: 0.5, side: G.DoubleSide }));
  win.position.set(-0.2, 1.3, 0.94); g.add(win);
  for (const [x, z] of [[1.3, 0.85], [-1.3, 0.85], [1.3, -0.85], [-1.3, -0.85]]) {
    const w = mesh(new G.TorusGeometry(0.3, 0.12, 6, 12), M(0x1a1a1a)); w.position.set(x, 0.32, z); g.add(w);
  }
  g.rotation.z = 0.06;
  g.userData.r = 2;
  return g;
}

export function powerPole() {
  const g = new G.Group();
  const m = M(0xffffff, { map: T.wood(), color: 0xc8b098 });
  const p = mesh(new G.CylinderGeometry(0.12, 0.16, 8, 8), m); p.position.y = 4; g.add(p);
  const c = mesh(new G.CylinderGeometry(0.08, 0.08, 2.2, 6), m); c.rotation.z = Math.PI / 2; c.position.y = 7.3; g.add(c);
  g.rotation.z = 0.18;
  g.userData.r = 0.3;
  return g;
}

export function torch() {
  const g = new G.Group();
  const stick = mesh(new G.CylinderGeometry(0.04, 0.03, 0.6, 6), M(0x3a2a1c)); stick.rotation.x = 0.5; g.add(stick);
  const flame = new G.Sprite(new G.SpriteMaterial({ map: T.glowDot(), color: 0xff9a40, blending: G.AdditiveBlending, depthWrite: false }));
  flame.scale.set(0.9, 1.2, 1); flame.position.set(0, 0.35, 0.15);
  g.add(flame);
  const core = mesh(new G.ConeGeometry(0.07, 0.25, 6), GlowM(0xffc060, 3), false); core.position.set(0, 0.32, 0.14); g.add(core);
  g.userData.flame = flame;
  return g;
}

export function chest() {
  const g = new G.Group();
  const w = M(0xffffff, { map: T.wood(), color: 0xe8c8a0 });
  const iron = M(0x3a3a3e, { metalness: 0.8, roughness: 0.4 });
  const box = mesh(new G.BoxGeometry(1.1, 0.55, 0.7), w); box.position.y = 0.28; g.add(box);
  const lid = new G.Group(); lid.position.set(0, 0.55, -0.35); g.add(lid);
  const lm = mesh(new G.CylinderGeometry(0.35, 0.35, 1.1, 12, 1, false, 0, Math.PI), w); lm.rotation.z = Math.PI / 2; lm.rotation.y = Math.PI / 2; lm.position.z = 0.35; lid.add(lm);
  for (const x of [-0.4, 0.4]) { const b = mesh(new G.TorusGeometry(0.36, 0.03, 4, 12, Math.PI), iron); b.rotation.y = Math.PI / 2; b.position.set(x, 0, 0.35); lid.add(b); }
  const lock = mesh(new G.TorusGeometry(0.06, 0.02, 4, 8), GlowM(0xffd36a, 1.2)); lock.position.set(0, 0.45, 0.37); g.add(lock);
  g.userData.lid = lid;
  g.userData.r = 0.6;
  return g;
}

export function unstableCrystal() {
  const g = new G.Group();
  const mat = M(0xc070ff, { emissive: 0x9030ff, emissiveIntensity: 1.6, roughness: 0.3, unique: true });
  for (let i = 0; i < 4; i++) {
    const c = mesh(new G.OctahedronGeometry(0.28 - i * 0.04), mat, false);
    c.scale.y = 2.4; c.position.set(rr(-0.2, 0.2), 0.6, rr(-0.2, 0.2)); c.rotation.set(rr(-0.4, 0.4), 0, rr(-0.4, 0.4));
    g.add(c);
  }
  const base = rock(4, 0.45); base.scale.y = 0.4; g.add(base);
  g.userData.mat = mat;
  g.userData.r = 0.5;
  return g;
}

export function loreTablet() {
  const g = new G.Group();
  const s = mesh(new G.CylinderGeometry(0.7, 0.8, 1.9, 6, 1), M(0x5a5560, { map: T.stoneWall(), roughness: 1, flatShading: true }));
  s.scale.z = 0.3; s.position.y = 0.95; g.add(s);
  const r = mesh(new G.PlaneGeometry(0.9, 1.2), new G.MeshBasicMaterial({ map: T.runes(), color: 0x9cf0ff, blending: G.AdditiveBlending, transparent: true, depthWrite: false }), false);
  r.position.set(0, 1.0, 0.25); g.add(r);
  g.userData.r = 0.7;
  return g;
}

// портал розлому (шейдер з вихором)
export function riftPortal(color = 0xa45cff, radius = 2.2) {
  const g = new G.Group();
  const uniforms = { uTime: { value: 0 }, uColor: { value: new G.Color(color) } };
  const mat = new G.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: G.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){ vec2 p=vUv*2.-1.; float r=length(p); float a=atan(p.y,p.x);
        float s=sin(a*5.+r*12.-uTime*3.)*.5+.5; float s2=sin(a*3.-r*20.+uTime*2.)*.5+.5;
        float edge=smoothstep(1.,.85,r); float core=smoothstep(.6,0.,r);
        vec3 c=mix(uColor*.4,uColor*1.6,s*s2)+vec3(1.)*core*.6;
        gl_FragColor=vec4(c, edge*(.55+.45*s));}`,
  });
  const disc = new G.Mesh(new G.CircleGeometry(radius, 48), mat);
  disc.position.y = radius + 0.2;
  g.add(disc);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const c = mesh(new G.OctahedronGeometry(0.3), GlowM(color, 1.2), false);
    c.scale.y = 2.5;
    c.position.set(Math.cos(a) * (radius + 0.4), radius + 0.2 + Math.sin(a) * (radius + 0.4), 0);
    c.rotation.z = a + Math.PI / 2;
    g.add(c);
  }
  g.userData.uniforms = uniforms;
  g.userData.disc = disc;
  return g;
}

export function campfire() {
  const g = new G.Group();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const s = rock(i + 20, 0.22); s.position.set(Math.cos(a) * 0.7, 0.08, Math.sin(a) * 0.7); g.add(s); }
  const w = M(0xffffff, { map: T.wood(), color: 0xb89070 });
  for (let i = 0; i < 4; i++) { const l = mesh(new G.CylinderGeometry(0.07, 0.08, 1.1, 6), w); l.rotation.z = Math.PI / 2 - 0.3; l.rotation.y = (i / 4) * Math.PI; l.position.y = 0.2; g.add(l); }
  const flames = [];
  for (let i = 0; i < 3; i++) {
    const f = new G.Sprite(new G.SpriteMaterial({ map: T.glowDot(), color: i ? 0xff6a20 : 0xffc060, blending: G.AdditiveBlending, depthWrite: false }));
    f.scale.set(1.2 - i * 0.2, 1.6, 1); f.position.y = 0.6 + i * 0.15; g.add(f); flames.push(f);
  }
  g.userData.flames = flames;
  g.userData.r = 0.9;
  return g;
}

export function anvil() {
  const g = new G.Group();
  const s = new G.Shape();
  s.moveTo(-0.6, 0.0); s.lineTo(0.35, 0); s.quadraticCurveTo(0.7, 0.05, 0.85, 0.15); s.lineTo(0.35, 0.18); s.lineTo(0.3, 0.3); s.lineTo(-0.5, 0.3); s.lineTo(-0.6, 0.15); s.lineTo(-0.6, 0);
  const top = mesh(new G.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 }), M(0x3a3c40, { metalness: 0.85, roughness: 0.35 }));
  top.rotation.x = Math.PI; top.position.set(0, 1.05, 0.17); g.add(top);
  const base = mesh(new G.CylinderGeometry(0.3, 0.42, 0.75, 10), M(0xffffff, { map: T.wood(), color: 0xc09070 })); base.position.y = 0.37; g.add(base);
  const glow = mesh(new G.SphereGeometry(0.25, 8, 6), GlowM(0xff6020, 1.5), false); glow.position.set(-1.0, 0.6, 0); g.add(glow);
  const forge = mesh(new G.CylinderGeometry(0.45, 0.55, 0.6, 10, 1, true), M(0x3a3430, { side: G.DoubleSide })); forge.position.set(-1.0, 0.3, 0); g.add(forge);
  g.userData.r = 1.0;
  return g;
}

export function alchemyTable() {
  const g = new G.Group();
  const w = M(0xffffff, { map: T.wood(), color: 0xd0a880 });
  const top = mesh(new G.CylinderGeometry(0.8, 0.8, 0.08, 16), w); top.position.y = 0.9; g.add(top);
  const leg = mesh(new G.CylinderGeometry(0.1, 0.2, 0.9, 8), w); leg.position.y = 0.45; g.add(leg);
  const cols = [0x6aff9a, 0xff5a8a, 0x5ac8ff];
  for (let i = 0; i < 3; i++) {
    const pts = [new G.Vector2(0, 0), new G.Vector2(0.12, 0.02), new G.Vector2(0.14, 0.12), new G.Vector2(0.05, 0.22), new G.Vector2(0.04, 0.32), new G.Vector2(0.05, 0.34)];
    const f = mesh(new G.LatheGeometry(pts, 12), M(cols[i], { emissive: cols[i], emissiveIntensity: 1.2, transparent: true, opacity: 0.85, roughness: 0.1 }), false);
    f.position.set(Math.cos(i * 2) * 0.4, 0.94, Math.sin(i * 2) * 0.4);
    g.add(f);
  }
  const cauldron = mesh(new G.SphereGeometry(0.35, 12, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), M(0x222224, { metalness: 0.7, side: G.DoubleSide }));
  cauldron.position.set(1.2, 0.45, 0); g.add(cauldron);
  const brew = mesh(new G.CircleGeometry(0.3, 16), GlowM(0x6aff9a, 1.2), false); brew.rotation.x = -Math.PI / 2; brew.position.set(1.2, 0.6, 0); g.add(brew);
  g.userData.r = 1.0;
  return g;
}

export function altar() {
  const g = new G.Group();
  const s = mesh(new G.CylinderGeometry(0.8, 1.1, 0.9, 8), M(0x4e4a52, { map: T.stoneWall(), flatShading: true })); s.position.y = 0.45; g.add(s);
  const r = mesh(new G.TorusGeometry(0.75, 0.04, 6, 32), GlowM(0xa45cff, 1.5), false); r.rotation.x = Math.PI / 2; r.position.y = 0.92; g.add(r);
  const c = mesh(new G.OctahedronGeometry(0.3), GlowM(0xc08aff, 2), false); c.scale.y = 1.8; c.position.y = 1.8; g.add(c);
  g.userData.crystal = c;
  g.userData.r = 1.1;
  return g;
}

export function tent() {
  const g = new G.Group();
  const cloth = mesh(new G.ConeGeometry(2.2, 2.6, 6, 1, true), M(0x5a4a3a, { side: G.DoubleSide, roughness: 1 }));
  cloth.position.y = 1.3; g.add(cloth);
  const pole = mesh(new G.CylinderGeometry(0.05, 0.05, 3, 6), M(0x3a2a1c)); pole.position.y = 1.5; g.add(pole);
  const bed = mesh(new G.CapsuleGeometry(0.35, 1.2, 4, 8), M(0x6a5a48)); bed.rotation.z = Math.PI / 2; bed.position.y = 0.25; g.add(bed);
  g.userData.r = 2.0;
  return g;
}

export function mapBoard() {
  const g = new G.Group();
  const w = M(0xffffff, { map: T.wood(), color: 0xc8a888 });
  for (const x of [-0.8, 0.8]) { const p = mesh(new G.CylinderGeometry(0.06, 0.07, 2.2, 6), w); p.position.set(x, 1.1, 0); g.add(p); }
  const b = mesh(new G.BoxGeometry(1.8, 1.1, 0.06), w); b.position.y = 1.5; g.add(b);
  const paper = mesh(new G.PlaneGeometry(1.4, 0.8), M(0xcab894, { roughness: 1 })); paper.position.set(0, 1.5, 0.04); g.add(paper);
  const mark = mesh(new G.CircleGeometry(0.06, 10), GlowM(0xa45cff, 2), false); mark.position.set(0.3, 1.6, 0.05); g.add(mark);
  g.userData.r = 0.9;
  return g;
}

export function palisadeLog(h = 3.2) {
  const m = M(0xffffff, { map: T.bark(), color: 0xe0ccb4 });
  const g = new G.Group();
  const l = mesh(new G.CylinderGeometry(0.22, 0.25, h, 7), m); l.position.y = h / 2; g.add(l);
  const t = mesh(new G.ConeGeometry(0.22, 0.6, 7), m); t.position.y = h + 0.3; g.add(t);
  return g;
}

export function lootBag(color = 0xffd36a) {
  const g = new G.Group();
  const b = mesh(new G.SphereGeometry(0.22, 10, 8), M(0x6a5038)); b.scale.y = 0.8; b.position.y = 0.18; g.add(b);
  const k = mesh(new G.ConeGeometry(0.1, 0.18, 8), M(0x6a5038)); k.position.y = 0.42; g.add(k);
  const beam = new G.Sprite(new G.SpriteMaterial({ map: T.glowDot(), color, blending: G.AdditiveBlending, depthWrite: false }));
  beam.scale.set(0.6, 2.4, 1); beam.position.y = 1.0; g.add(beam);
  g.userData.beam = beam;
  return g;
}
