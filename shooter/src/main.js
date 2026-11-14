import * as THREE from 'three';
import { rand, randInt, clamp, lerp, randn, angleDiff, rayBox, raySphere, rayCyl } from './util.js';
import { buildWorld } from './world.js';
import { createSoldier, TEAMS } from './soldier.js';
import { WEAPONS, buildViewModel } from './weapons.js';
import * as SND from './audio.js';

const $ = (id) => document.getElementById(id);
const isTouch = window.matchMedia('(pointer:coarse)').matches;
const DEBUG = /[?&]debug/.test(location.search);

// ================= рендерер, сцена =================
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.autoClear = false;

const scene = new THREE.Scene();
const world = buildWorld(scene, { shadowSize: isTouch ? 1024 : 2048 });
const { colliders } = world;

const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 700);
camera.rotation.order = 'YXZ';
scene.add(camera);

// сцена зброї (малюється поверх)
const wScene = new THREE.Scene();
const wCam = new THREE.PerspectiveCamera(60, 1, 0.02, 10);
wScene.add(new THREE.HemisphereLight(0xe6edf5, 0x5b544b, 1.6));
const wSun = new THREE.DirectionalLight(0xfff1dc, 2.4);
wSun.position.set(-2, 3, 2);
wScene.add(wSun);
const vmRoot = new THREE.Group();
wScene.add(vmRoot);

let baseFov = 75;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  wCam.aspect = w / h;
  baseFov = camera.aspect < 1.2 ? lerp(92, 75, clamp((camera.aspect - 0.45) / 0.75, 0, 1)) : 75;
  wCam.fov = camera.aspect < 1 ? 75 : 60;
  wCam.updateProjectionMatrix();
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ================= стан гри =================
const DIFFS = [
  { name: 'Легко', aim: 0.055, react: 0.8, pause: 1.3, turn: 3.5, head: 0.05, speed: 3.3 },
  { name: 'Нормально', aim: 0.034, react: 0.5, pause: 1.0, turn: 5, head: 0.14, speed: 3.9 },
  { name: 'Важко', aim: 0.021, react: 0.28, pause: 0.7, turn: 8, head: 0.28, speed: 4.4 },
];
const G = {
  state: 'menu', // menu | playing | paused | ended
  time: 0,
  playerTeam: 'red',
  diff: 1,
  entities: [],
  player: null,
  score: { red: 0, blue: 0 },
  timeLeft: 360,
  killLimit: 30,
  locked: false,
  noLock: false,
  sens: 1,
  adsToggle: false,
};
window.__game = G;

const input = { fire: false, ads: false, jump: false, sprint: false, reload: false, look: false, keys: {} };
const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let nextId = 1;
const BOT_NAMES = {
  red: ['Вовк', 'Ворон', 'Тінь', 'Кобра', 'Грім', 'Рись'],
  blue: ['Сокіл', 'Орел', 'Барс', 'Шторм', 'Лис', 'Яструб'],
};

// ---- ефекти: трасери, іскри ----
const tracerGeo = new THREE.BoxGeometry(0.03, 0.03, 1);
const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, fog: false, toneMapped: false });
const tracers = [];
for (let i = 0; i < 60; i++) {
  const m = new THREE.Mesh(tracerGeo, tracerMat);
  m.visible = false; m.frustumCulled = false;
  scene.add(m);
  tracers.push({ m, active: false, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, t: 0 });
}
function addTracer(from, to) {
  const tr = tracers.find((t) => !t.active);
  if (!tr) return;
  tr.from.copy(from);
  tr.dir.copy(to).sub(from);
  tr.len = tr.dir.length();
  if (tr.len < 1) return;
  tr.dir.multiplyScalar(1 / tr.len);
  tr.t = 0; tr.active = true; tr.m.visible = true;
}
const sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
const sparkMats = {
  wall: new THREE.MeshBasicMaterial({ color: 0xffc46a, fog: false, toneMapped: false }),
  dust: new THREE.MeshBasicMaterial({ color: 0xb7b2a6, transparent: true, opacity: 0.8 }),
  flesh: new THREE.MeshBasicMaterial({ color: 0x8a1c14 }),
};
const sparks = [];
for (let i = 0; i < 90; i++) {
  const m = new THREE.Mesh(sparkGeo, sparkMats.wall);
  m.visible = false;
  scene.add(m);
  sparks.push({ m, active: false, v: new THREE.Vector3(), life: 0 });
}
function burst(pos, back, kind, n) {
  for (let i = 0; i < n; i++) {
    const s = sparks.find((x) => !x.active);
    if (!s) return;
    s.active = true; s.m.visible = true;
    s.m.material = kind === 'flesh' ? sparkMats.flesh : (i % 3 === 0 ? sparkMats.dust : sparkMats.wall);
    s.m.position.copy(pos);
    s.v.set(back.x * 2 + randn() * 1.3, back.y * 2 + rand(0.5, 2.2), back.z * 2 + randn() * 1.3);
    s.life = rand(0.25, 0.55);
    s.m.scale.setScalar(rand(0.6, 1.3));
  }
}
const muzzleLight = new THREE.PointLight(0xffc870, 0, 9, 2);
scene.add(muzzleLight);
let muzzleLightT = 0;

// ================= сутності =================
function makeEntity(team, name, isPlayer, weaponIdx = 0) {
  const e = {
    id: nextId++, name, team, isPlayer,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    yaw: 0, pitch: 0, health: 100, alive: false, onGround: true,
    kills: 0, deaths: 0, respawnT: 0, protT: 0, deadT: 0, lastFire: -10,
    weapon: WEAPONS[weaponIdx], model: null, ai: null, phase: 0,
  };
  if (!isPlayer) {
    e.model = createSoldier(team, name);
    scene.add(e.model.group);
    e.model.group.visible = false;
    e.ai = {
      target: null, acquireT: 0, lastSeen: -10, lastSeenPos: new THREE.Vector3(),
      goal: null, strafeDir: 1, strafeT: 0, avoidOff: 0, avoidT: 0, turnPref: Math.random() < 0.5 ? 1 : -1,
      lastPos: new THREE.Vector3(), stuckT: 0, burst: 0, pauseT: 0, nextShot: 0, ammo: e.weapon.mag, reloadT: 0, perceiveT: Math.random() * 0.2,
      moving: false,
    };
  } else {
    e.weapons = WEAPONS.map((w) => ({ ammo: w.mag, reserve: w.reserve }));
    e.cur = 0; e.reloading = false; e.reloadT = 0; e.switchT = 0; e.nextShot = 0; e.firedThisPress = false;
    e.recoilPitch = 0; e.recoilYaw = 0; e.bloom = 0; e.lastHurt = -10; e.killer = null; e.bob = 0; e.adsT = 0;
  }
  return e;
}

function spawnEntity(e) {
  const zc = e.team === 'red' ? 33 : -33;
  let x = 0, z = zc;
  for (let i = 0; i < 40; i++) {
    x = rand(-13, 13); z = zc + rand(-4, 4);
    if (!world.isFree(x, z, 0.8)) continue;
    let ok = true;
    for (const o of G.entities) if (o !== e && o.alive && Math.hypot(o.pos.x - x, o.pos.z - z) < 1.6) { ok = false; break; }
    if (ok) break;
  }
  e.pos.set(x, 0, z);
  e.vel.set(0, 0, 0);
  e.yaw = e.team === 'red' ? 0 : Math.PI;
  e.pitch = 0;
  e.health = 100; e.alive = true; e.protT = 2.2; e.deadT = 0; e.onGround = true;
  if (e.isPlayer) {
    e.weapons = WEAPONS.map((w) => ({ ammo: w.mag, reserve: w.reserve }));
    e.reloading = false; e.switchT = 0.35; e.recoilPitch = 0; e.recoilYaw = 0; e.killer = null;
    e.lastHurt = -10;
    SND.spawn();
    hideMsg();
  } else {
    const ai = e.ai;
    ai.target = null; ai.goal = null; ai.ammo = e.weapon.mag; ai.reloadT = 0; ai.burst = 0; ai.pauseT = 0;
    ai.lastPos.copy(e.pos); ai.stuckT = 0;
    e.model.group.visible = true;
    e.model.group.rotation.x = 0;
    e.model.nameTag.visible = true;
  }
}

function startMatch(team) {
  SND.init();
  // прибрати старих
  for (const e of G.entities) if (e.model) scene.remove(e.model.group);
  G.entities = [];
  G.playerTeam = team;
  const enemy = team === 'red' ? 'blue' : 'red';
  const p = makeEntity(team, 'Ви', true);
  G.player = p;
  G.entities.push(p);
  const mix = [0, 0, 1, 0, 1, 2];
  for (let i = 0; i < 5; i++) G.entities.push(makeEntity(team, BOT_NAMES[team][i], false, mix[i % mix.length]));
  for (let i = 0; i < 6; i++) G.entities.push(makeEntity(enemy, BOT_NAMES[enemy][i], false, mix[(i + 1) % mix.length]));
  G.score.red = 0; G.score.blue = 0;
  G.timeLeft = 360;
  G.adsToggle = false;
  for (const e of G.entities) spawnEntity(e);
  for (const e of G.entities) if (e.model) e.model.nameTag.visible = e.team === team;
  selectWeapon(0, true);
  $('menu').classList.add('hidden');
  $('end').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touch').classList.remove('hidden');
  $('hp').style.setProperty('--tc', TEAMS[team].css);
  G.state = 'playing';
  requestLock();
  updateScoreHud(true);
}

// ================= керування =================
function requestLock() {
  if (isTouch) return;
  try {
    const r = canvas.requestPointerLock();
    if (r && r.catch) r.catch(() => { G.noLock = true; });
  } catch (e) { G.noLock = true; }
}
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  if (!G.locked && G.state === 'playing' && !G.noLock) pause();
});
document.addEventListener('pointerlockerror', () => { G.noLock = true; });

function pause() {
  if (G.state !== 'playing') return;
  G.state = 'paused';
  input.fire = false;
  $('pause').classList.remove('hidden');
  $('pnote').textContent = G.noLock ? 'Прицілювання: затисніть праву кнопку миші й рухайте мишею. Стрільба — ліва кнопка, цілитись у приціл — Q.' : '';
}
function resume() {
  if (G.state !== 'paused') return;
  G.state = 'playing';
  $('pause').classList.add('hidden');
  requestLock();
}
$('pause').addEventListener('click', resume);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.code;
  input.keys[k] = true;
  if (k === 'Tab') { e.preventDefault(); if (G.state === 'playing') showBoard(true); }
  if (G.state === 'playing') {
    if (k === 'KeyR') startReload();
    if (k >= 'Digit1' && k <= 'Digit4') selectWeapon(parseInt(k.slice(5), 10) - 1);
    if (k === 'Escape' && G.noLock) pause();
  } else if (G.state === 'paused' && k === 'Escape' && G.noLock) resume();
});
window.addEventListener('keyup', (e) => {
  input.keys[e.code] = false;
  if (e.code === 'Tab') showBoard(false);
});
window.addEventListener('mousedown', (e) => {
  if (isTouch || G.state !== 'playing') return;
  if (e.button === 0) input.fire = true;
  if (e.button === 2) { if (G.noLock) input.look = true; else input.ads = true; }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.fire = false;
  if (e.button === 2) { input.look = false; input.ads = false; }
});
window.addEventListener('mousemove', (e) => {
  if (G.state !== 'playing' || !G.player || !G.player.alive) return;
  if (G.locked || (G.noLock && input.look)) look(e.movementX, e.movementY, 0.0022);
});
window.addEventListener('wheel', (e) => {
  if (G.state !== 'playing') return;
  selectWeapon((G.player.cur + (e.deltaY > 0 ? 1 : -1) + WEAPONS.length) % WEAPONS.length);
}, { passive: true });
window.addEventListener('contextmenu', (e) => e.preventDefault());

function look(dx, dy, k) {
  const p = G.player;
  const zoom = (camera.fov / baseFov);
  const s = k * G.sens * zoom;
  p.yaw -= dx * s;
  p.pitch = clamp(p.pitch - dy * s, -1.5, 1.5);
}

// ---- сенсорне керування ----
if (isTouch) {
  document.body.classList.add('touch');
  const jz = $('joyZone'), base = $('joyBase'), knob = $('joyKnob'), lz = $('lookZone');
  const R = 56;
  jz.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (joy.id === null) {
        joy.id = t.identifier; joy.ox = t.clientX; joy.oy = t.clientY;
        base.style.left = t.clientX + 'px'; base.style.top = t.clientY + 'px';
        knob.style.left = t.clientX + 'px'; knob.style.top = t.clientY + 'px';
        base.classList.add('on'); knob.classList.add('on');
      }
    }
  }, { passive: false });
  jz.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== joy.id) continue;
      let dx = t.clientX - joy.ox, dy = t.clientY - joy.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      joy.x = dx / R; joy.y = dy / R;
      knob.style.left = joy.ox + dx + 'px'; knob.style.top = joy.oy + dy + 'px';
    }
  }, { passive: false });
  const joyEnd = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joy.id) {
        joy.id = null; joy.x = 0; joy.y = 0;
        base.classList.remove('on'); knob.classList.remove('on');
      }
    }
  };
  jz.addEventListener('touchend', joyEnd);
  jz.addEventListener('touchcancel', joyEnd);

  let lookId = null, lx = 0, ly = 0;
  lz.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
  }, { passive: false });
  lz.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== lookId) continue;
      if (G.state === 'playing' && G.player && G.player.alive) look(t.clientX - lx, t.clientY - ly, 0.0042);
      lx = t.clientX; ly = t.clientY;
    }
  }, { passive: false });
  const lookEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
  lz.addEventListener('touchend', lookEnd);
  lz.addEventListener('touchcancel', lookEnd);

  const hold = (id, on, off) => {
    const el = $(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); el.classList.add('down'); on(); }, { passive: false });
    const up = (e) => { e.preventDefault(); el.classList.remove('down'); if (off) off(); };
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
  };
  let fireCount = 0;
  const fireOn = () => { fireCount++; input.fire = true; SND.init(); };
  const fireOff = () => { fireCount = Math.max(0, fireCount - 1); if (!fireCount) input.fire = false; };
  hold('btnFire', fireOn, fireOff);
  hold('btnFireL', fireOn, fireOff);
  hold('btnJump', () => { input.jump = true; }, () => { input.jump = false; });
  hold('btnReload', () => startReload());
  hold('btnSwap', () => { if (G.state === 'playing') selectWeapon((G.player.cur + 1) % WEAPONS.length); });
  hold('btnAds', () => { G.adsToggle = !G.adsToggle; });
  hold('btnPause', () => pause());
}

// ================= фізика руху =================
const R_BODY = 0.4;
function moveEntity(e, dt) {
  const E = world.E - 0.5;
  for (const axis of ['x', 'z']) {
    e.pos[axis] += e.vel[axis] * dt;
    for (let it = 0; it < 2; it++) {
      for (const c of colliders) {
        if (c.top <= e.pos.y + world.STEP) continue;
        const cx = clamp(e.pos.x, c.minX, c.maxX), cz = clamp(e.pos.z, c.minZ, c.maxZ);
        let dx = e.pos.x - cx, dz = e.pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= R_BODY * R_BODY) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2), push = R_BODY - d;
          e.pos.x += (dx / d) * push; e.pos.z += (dz / d) * push;
        } else {
          const l = e.pos.x - c.minX, r = c.maxX - e.pos.x, t = e.pos.z - c.minZ, b = c.maxZ - e.pos.z;
          const m = Math.min(l, r, t, b);
          if (m === l) e.pos.x = c.minX - R_BODY; else if (m === r) e.pos.x = c.maxX + R_BODY;
          else if (m === t) e.pos.z = c.minZ - R_BODY; else e.pos.z = c.maxZ + R_BODY;
        }
      }
    }
  }
  e.pos.x = clamp(e.pos.x, -E, E);
  e.pos.z = clamp(e.pos.z, -E, E);
  e.vel.y -= 19 * dt;
  e.pos.y += e.vel.y * dt;
  const gh = world.groundHeight(e.pos.x, e.pos.z, e.pos.y - e.vel.y * dt * 0);
  if (e.pos.y <= gh) { e.pos.y = gh; e.vel.y = 0; e.onGround = true; }
  else e.onGround = e.pos.y - gh < 0.03;
}

// ================= бій =================
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _b = new THREE.Vector3();

function hitscan(shooter, o, d, maxDist, assist = 1) {
  let tObs = maxDist;
  for (const c of colliders) {
    const t = rayBox(o.x, o.y, o.z, d.x, d.y, d.z, c.minX, 0, c.minZ, c.maxX, c.top, c.maxZ, tObs);
    if (t < tObs) tObs = t;
  }
  if (d.y < -1e-5) { const t = -o.y / d.y; if (t > 0 && t < tObs) tObs = t; }
  let best = null, bestT = tObs, head = false;
  for (const e of G.entities) {
    if (e === shooter || !e.alive || e.team === shooter.team || e.protT > 0) continue;
    let t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, e.pos.x, e.pos.y + 1.66, e.pos.z, 0.22 * assist);
    if (t < bestT) { best = e; bestT = t; head = true; continue; }
    t = rayCyl(o.x, o.y, o.z, d.x, d.y, d.z, e.pos.x, e.pos.z, 0.37 * assist, e.pos.y, e.pos.y + 1.5);
    if (t < bestT) { best = e; bestT = t; head = false; }
  }
  return { t: bestT, ent: best, head, obstructed: !best && bestT < maxDist };
}

function losBlocked(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  const ix = dx / len, iy = dy / len, iz = dz / len;
  for (const c of colliders) {
    if (rayBox(ax, ay, az, ix, iy, iz, c.minX, 0, c.minZ, c.maxX, c.top, c.maxZ, len) < len - 0.2) return true;
  }
  return false;
}

// постріл будь-якого стрільця. origin/dir — Vector3 (dir нормалізований). visFrom — звідки малювати трасер
function fireShot(shooter, origin, dir, w, spread, visFrom, assist = 1) {
  const n = w.pellets;
  for (let i = 0; i < n; i++) {
    _d.copy(dir);
    if (spread > 0) {
      _d.x += randn() * spread; _d.y += randn() * spread; _d.z += randn() * spread;
      _d.normalize();
    }
    const r = hitscan(shooter, origin, _d, 160, assist);
    _p.copy(_d).multiplyScalar(r.t).add(origin);
    if (i < 3 || n === 1) addTracer(visFrom, _p);
    if (r.ent) {
      burst(_p, _b.copy(_d).multiplyScalar(-1), 'flesh', 3);
      let dmg = w.dmg * (r.head ? 2.0 : 1.0);
      const dist = r.t;
      if (w.id === 'shotgun') dmg *= clamp(1.25 - dist / 28, 0.2, 1);
      damage(r.ent, dmg, shooter, r.head, w);
    } else if (r.obstructed || r.t < 159) {
      burst(_p, _b.copy(_d).multiplyScalar(-1), 'wall', 4);
    }
  }
  shooter.lastFire = G.time;
}

function damage(target, amt, attacker, head, w) {
  if (!target.alive || target.protT > 0) return;
  target.health -= amt;
  if (target.isPlayer) {
    target.lastHurt = G.time;
    showDamage(attacker);
    SND.hurt();
  } else if (attacker && attacker.alive) {
    const ai = target.ai;
    if (!ai.target || G.time - ai.lastSeen > 1.0) {
      ai.target = attacker; ai.lastSeen = G.time; ai.lastSeenPos.copy(attacker.pos);
      ai.acquireT = Math.min(ai.acquireT, 0.2);
    }
  }
  const killed = target.health <= 0;
  if (attacker && attacker.isPlayer) hitMarker(head, killed);
  if (killed) killEntity(target, attacker, head, w);
}

function killEntity(t, killer, head, w) {
  t.alive = false; t.health = 0; t.deaths++; t.deadT = 0; t.respawnT = t.isPlayer ? 4 : 3.5 + Math.random() * 1.5;
  t.vel.set(0, 0, 0);
  if (killer && killer !== t) { killer.kills++; G.score[killer.team]++; }
  addFeed(killer, t, w, head);
  if (t.isPlayer) {
    t.killer = killer;
    input.fire = false;
    showMsg('ВАС ВБИТО' + (killer ? ' — ' + killer.name : ''), 'death');
    SND.hurt();
  } else {
    t.model.nameTag.visible = false;
  }
  if (killer && killer.isPlayer) {
    showKillMsg(t.name, head);
    SND.killSnd();
  }
  updateScoreHud(true);
  if (G.score.red >= G.killLimit || G.score.blue >= G.killLimit) endMatch();
}

function endMatch() {
  if (G.state === 'ended') return;
  G.state = 'ended';
  input.fire = false;
  try { document.exitPointerLock(); } catch (e) { /* noop */ }
  const my = G.playerTeam, other = my === 'red' ? 'blue' : 'red';
  const a = G.score[my], b = G.score[other];
  const res = a > b ? 'ПЕРЕМОГА' : a < b ? 'ПОРАЗКА' : 'НІЧИЯ';
  $('endTitle').textContent = res;
  $('endTitle').className = a > b ? 'win' : a < b ? 'lose' : '';
  $('endScore').innerHTML = `<span style="color:${TEAMS.red.css}">${TEAMS.red.name} ${G.score.red}</span> : <span style="color:${TEAMS.blue.css}">${G.score.blue} ${TEAMS.blue.name}</span>`;
  $('endBoard').innerHTML = boardHtml();
  $('end').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  if (a > b) SND.win(); else if (a < b) SND.lose();
}

// ---- гравець: стрільба/перезарядка/зброя ----
function curW() { return WEAPONS[G.player.cur]; }
function selectWeapon(i, silent) {
  const p = G.player;
  if (!p) return;
  if (!silent && (i === p.cur || p.switchT > 0)) return;
  p.cur = i; p.reloading = false; p.switchT = 0.35; p.firedThisPress = false;
  vms.forEach((v, k) => { v.group.visible = k === i; });
  if (!silent) SND.switchW();
  updateAmmoHud(true);
}
function startReload() {
  const p = G.player;
  if (!p || !p.alive || p.reloading || p.switchT > 0) return;
  const w = curW(), st = p.weapons[p.cur];
  if (st.ammo >= w.mag || st.reserve <= 0) return;
  p.reloading = true; p.reloadT = w.reload;
  G.adsToggle = false;
  SND.reload(w.reload);
}
function playerFire() {
  const p = G.player, w = curW(), st = p.weapons[p.cur];
  if (p.reloading || p.switchT > 0 || G.time < p.nextShot) return;
  if (!w.auto && p.firedThisPress) return;
  if (st.ammo <= 0) { SND.empty(); p.nextShot = G.time + 0.3; startReload(); return; }
  st.ammo--;
  p.nextShot = G.time + 60 / w.rpm;
  p.firedThisPress = true;
  const hs = Math.hypot(p.vel.x, p.vel.z);
  let sp = lerp(w.spread, w.adsSpread, p.adsT);
  if (hs > 1) sp *= 1.5;
  if (!p.onGround) sp *= 2.5;
  sp += p.bloom;
  p.bloom = Math.min(p.bloom + w.recoil * 0.35, 0.02);
  const yaw = p.yaw + p.recoilYaw, pit = p.pitch + p.recoilPitch;
  _d.set(-Math.sin(yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(yaw) * Math.cos(pit));
  _o.set(p.pos.x, p.pos.y + 1.65, p.pos.z);
  const dirCopy = _d.clone();
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const vis = _o.clone().addScaledVector(right, 0.18).addScaledVector(dirCopy, 0.9);
  vis.y -= 0.16;
  fireShot(p, _o, dirCopy, w, sp, vis, isTouch ? 1.35 : 1);
  SND.shot(w.id, 0.8, 0);
  p.recoilPitch = Math.min(p.recoilPitch + w.recoil * (1 - 0.4 * p.adsT), 0.3);
  p.recoilYaw += randn() * w.recoil * 0.25;
  vm.kick = 1;
  vms[p.cur].flash.visible = true;
  vms[p.cur].flash.rotation.z = rand(0, 6);
  vm.flashT = 0.05;
  muzzleLight.position.set(vis.x, vis.y, vis.z);
  muzzleLight.intensity = 6; muzzleLightT = 0.05;
  if (st.ammo === 0 && st.reserve > 0) setTimeout(() => { if (G.state === 'playing' && G.player === p && p.alive) startReload(); }, 150);
  updateAmmoHud(true);
}

// ================= viewmodels =================
const vms = WEAPONS.map((w) => {
  const v = buildViewModel(w.id, TEAMS.red);
  vmRoot.add(v.group);
  return v;
});
const vm = { kick: 0, flashT: 0, bob: 0 };
function rebuildViewModels(team) {
  for (const v of vms) vmRoot.remove(v.group);
  vms.length = 0;
  for (const w of WEAPONS) { const v = buildViewModel(w.id, TEAMS[team]); vmRoot.add(v.group); vms.push(v); }
}

// ================= гравець: оновлення =================
function updatePlayer(dt) {
  const p = G.player;
  if (!p.alive) {
    p.deadT += dt;
    p.respawnT -= dt;
    $('msgSub').textContent = 'Відродження через ' + Math.max(0, Math.ceil(p.respawnT));
    if (p.respawnT <= 0) spawnEntity(p);
    return;
  }
  p.protT = Math.max(0, p.protT - dt);
  p.switchT = Math.max(0, p.switchT - dt);
  const k = input.keys;
  let fw = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - joy.y;
  let st = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + joy.x;
  const l = Math.hypot(fw, st);
  if (l > 1) { fw /= l; st /= l; }
  const wantAds = input.ads || G.adsToggle || (G.noLock && k.KeyQ);
  const w = curW();
  p.adsT = lerp(p.adsT, wantAds && !p.reloading && p.switchT <= 0 ? 1 : 0, 1 - Math.exp(-14 * dt));
  const sprint = (k.ShiftLeft || k.ShiftRight) && fw > 0.5 && !wantAds;
  const speed = 5.0 * (sprint ? 1.42 : 1) * lerp(1, 0.62, p.adsT);
  const sinY = Math.sin(p.yaw), cosY = Math.cos(p.yaw);
  const wx = (-sinY * fw + cosY * st) * speed;
  const wz = (-cosY * fw - sinY * st) * speed;
  const acc = p.onGround ? 14 : 2.5;
  const a = 1 - Math.exp(-acc * dt);
  p.vel.x = lerp(p.vel.x, wx, a);
  p.vel.z = lerp(p.vel.z, wz, a);
  if ((k.Space || input.jump) && p.onGround) { p.vel.y = 6.4; p.onGround = false; }
  moveEntity(p, dt);

  // зброя
  if (p.reloading) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) {
      const s = p.weapons[p.cur];
      const need = w.mag - s.ammo, take = Math.min(need, s.reserve);
      s.ammo += take; s.reserve -= take;
      p.reloading = false;
      updateAmmoHud(true);
    }
  }
  if (input.fire) playerFire(); else p.firedThisPress = false;
  p.recoilPitch *= Math.exp(-7 * dt);
  p.recoilYaw *= Math.exp(-7 * dt);
  p.bloom *= Math.exp(-6 * dt);
  // регенерація здоров'я
  if (G.time - p.lastHurt > 6 && p.health < 100) { p.health = Math.min(100, p.health + 9 * dt); }

  const hs = Math.hypot(p.vel.x, p.vel.z);
  p.bob += hs * dt * (sprint ? 1.9 : 1.6);
}

function updateCamera(dt) {
  const p = G.player;
  let eye = 1.65, roll = 0, pitch = p.pitch + p.recoilPitch, yaw = p.yaw + p.recoilYaw;
  if (p.alive) {
    const hs = Math.hypot(p.vel.x, p.vel.z);
    eye += Math.sin(p.bob * 2) * 0.03 * Math.min(1, hs / 4) * (1 - p.adsT);
    roll = -(input.keys.KeyD ? 1 : 0) * 0.012 + (input.keys.KeyA ? 1 : 0) * 0.012;
  } else {
    const t = Math.min(1, p.deadT / 0.8);
    eye = lerp(1.65, 0.35, t);
    roll = lerp(0, 0.5, t);
    if (p.killer) {
      const dx = p.killer.pos.x - p.pos.x, dz = p.killer.pos.z - p.pos.z;
      const target = Math.atan2(-dx, -dz);
      p.yaw += clamp(angleDiff(p.yaw, target), -2 * dt, 2 * dt);
    }
  }
  camera.position.set(p.pos.x, p.pos.y + eye, p.pos.z);
  camera.rotation.set(pitch, yaw, roll, 'YXZ');
  const w = curW();
  const fovAds = w.adsFov;
  const tf = lerp(baseFov, baseFov * (fovAds / 75), p.adsT);
  camera.fov = p.alive ? tf : baseFov;
  camera.updateProjectionMatrix();

  // viewmodel
  const showVM = p.alive && !(w.scope && p.adsT > 0.85);
  vms.forEach((v, i) => { v.group.visible = i === p.cur && showVM; });
  const v = vms[p.cur];
  v.arms.visible = p.adsT < 0.5;
  vm.kick = Math.max(0, vm.kick - dt * 9);
  vm.flashT -= dt;
  if (vm.flashT <= 0) v.flash.visible = false;
  const hip = w.hip, ads = w.ads, t = p.adsT;
  const hs = Math.hypot(p.vel.x, p.vel.z);
  const bobAmt = Math.min(1, hs / 5) * (1 - t * 0.85);
  let px = lerp(hip[0], ads[0], t) + Math.cos(p.bob) * 0.012 * bobAmt;
  let py = lerp(hip[1], ads[1], t) + Math.abs(Math.sin(p.bob)) * 0.014 * bobAmt;
  let pz = lerp(hip[2], ads[2], t) + vm.kick * 0.05;
  let rx = vm.kick * 0.05, rz = 0;
  if (p.reloading) {
    const ph = 1 - p.reloadT / w.reload;
    const dip = Math.sin(Math.PI * clamp(ph, 0, 1));
    py -= 0.15 * dip; rx -= 0.6 * dip; rz += 0.5 * dip; px -= 0.05 * dip;
  }
  if (p.switchT > 0) { const s = p.switchT / 0.35; py -= 0.35 * s; rx -= 0.5 * s; }
  if (!p.onGround) py -= 0.015;
  vmRoot.position.set(px, py, pz);
  vmRoot.rotation.set(rx, 0, rz);
  vmRoot.scale.setScalar(0.52);
  const vv = vms[p.cur];
  vv.group.position.set(0, 0, 0);
  // приціл-оверлей
  const scopeOn = w.scope && p.adsT > 0.85 && p.alive;
  $('scope').classList.toggle('on', !!scopeOn);
  $('crosshair').style.opacity = scopeOn ? 0 : (p.alive ? 1 - p.adsT * 0.4 : 0);
  // прицільна сітка: розмір від розкиду
  let sp = lerp(w.spread, w.adsSpread, p.adsT);
  if (hs > 1) sp *= 1.5;
  sp += p.bloom;
  const px2 = (sp * window.innerHeight) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  $('crosshair').style.setProperty('--g', clamp(px2, 3, 70) + 'px');
}

// ================= ШІ ботів =================
function eyeY(e) { return e.pos.y + 1.6; }
function clearRay(x, z, dx, dz, len) {
  for (const c of colliders) {
    if (c.top < 0.5) continue;
    if (rayBox(x, 0.8, z, dx, 0, dz, c.minX - 0.2, 0, c.minZ - 0.2, c.maxX + 0.2, c.top, c.maxZ + 0.2, len) < len) return false;
  }
  return true;
}
const FEEL = [0, 0.5, 1.0, 1.5, 2.1];
function pickAvoid(b, dx, dz) {
  const ai = b.ai, base = Math.atan2(dz, dx);
  if (clearRay(b.pos.x, b.pos.z, dx, dz, 2.6)) return 0;
  for (const off of FEEL) {
    if (off === 0) continue;
    for (const sg of [ai.turnPref, -ai.turnPref]) {
      const a = base + off * sg;
      if (clearRay(b.pos.x, b.pos.z, Math.cos(a), Math.sin(a), 2.2)) return off * sg;
    }
  }
  return 3.1;
}
function randomGoal(b) {
  for (let i = 0; i < 30; i++) {
    const x = rand(-36, 36);
    const z = b.team === 'red' ? rand(-30, 14) : rand(-14, 30);
    if (world.isFree(x, z, 0.9)) return new THREE.Vector3(x, 0, z);
  }
  return new THREE.Vector3(0, 0, 0);
}

function perceive(b) {
  const ai = b.ai, D = DIFFS[G.diff];
  let best = null, bd = 1e9;
  const ex = b.pos.x, ez = b.pos.z, ey = eyeY(b);
  const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
  for (const e of G.entities) {
    if (e.team === b.team || !e.alive || e.protT > 0) continue;
    const dx = e.pos.x - ex, dz = e.pos.z - ez, d = Math.hypot(dx, dz);
    if (d > 62 || d >= bd) continue;
    const dot = (dx * fx + dz * fz) / (d || 1);
    const heard = G.time - e.lastFire < 0.8 && d < 38;
    if (!(dot > 0.3 || d < 7 || heard)) continue;
    if (losBlocked(ex, ey, ez, e.pos.x, e.pos.y + 1.3, e.pos.z)) continue;
    best = e; bd = d;
  }
  if (best) {
    if (ai.target !== best) { ai.target = best; ai.acquireT = D.react * rand(0.7, 1.3); }
    ai.lastSeen = G.time;
    ai.lastSeenPos.copy(best.pos);
  }
}

const _bo = new THREE.Vector3(), _bd = new THREE.Vector3(), _bv = new THREE.Vector3();
function botFire(b, t, moving) {
  const ai = b.ai, w = b.weapon, D = DIFFS[G.diff];
  if (ai.pauseT > 0 || G.time < ai.nextShot) return;
  if (ai.ammo <= 0) { ai.reloadT = w.reload * 1.1; return; }
  if (ai.burst <= 0) ai.burst = w.auto ? randInt(3, 8) : 1;
  ai.ammo--; ai.burst--;
  ai.nextShot = G.time + 60 / w.rpm;
  if (ai.burst <= 0) ai.pauseT = rand(0.25, 0.8) * D.pause;
  _bo.set(b.pos.x, eyeY(b), b.pos.z);
  const d = Math.hypot(t.pos.x - b.pos.x, t.pos.z - b.pos.z);
  const aimY = t.pos.y + (Math.random() < D.head ? 1.64 : 1.15);
  _bd.set(t.pos.x - _bo.x, aimY - _bo.y, t.pos.z - _bo.z).normalize();
  const sigma = D.aim * (1 + d / 45) * (moving ? 1.3 : 1) * (w.id === 'smg' ? 1.2 : 1);
  const spread = Math.sqrt(sigma * sigma + (w.pellets > 1 ? w.spread * w.spread : 0));
  const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
  _bv.set(b.pos.x + fx * 0.9 - fz * -0.12, b.pos.y + 1.3, b.pos.z + fz * 0.9 + fx * -0.12);
  const dirCopy = _bd.clone();
  const origin = _bo.clone();
  fireShot(b, origin, dirCopy, w, spread, _bv.clone());
  // звук з урахуванням відстані до гравця
  const p = G.player;
  const dist = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
  const vol = Math.pow(clamp(1 - dist / 75, 0, 1), 1.6) * 0.8;
  const rel = angleDiff(p.yaw, Math.atan2(-(b.pos.x - p.pos.x), -(b.pos.z - p.pos.z)));
  SND.shot(w.id, vol, -Math.sin(rel));
  b.model.flash.visible = true;
}

function updateBot(b, dt) {
  const ai = b.ai, D = DIFFS[G.diff], m = b.model;
  if (!b.alive) {
    b.deadT += dt;
    const k = Math.min(1, b.deadT / 0.55);
    m.group.rotation.x = -k * 1.5;
    m.group.position.set(b.pos.x, b.pos.y - k * 0.1, b.pos.z);
    if (b.deadT > 7) m.group.visible = false;
    b.respawnT -= dt;
    if (b.respawnT <= 0) spawnEntity(b);
    return;
  }
  b.protT = Math.max(0, b.protT - dt);
  ai.pauseT -= dt;
  ai.acquireT -= dt;
  ai.perceiveT -= dt;
  if (ai.perceiveT <= 0) { ai.perceiveT = 0.16 + Math.random() * 0.1; perceive(b); }
  if (ai.reloadT > 0) { ai.reloadT -= dt; if (ai.reloadT <= 0) ai.ammo = b.weapon.mag; }

  const tgt = ai.target && ai.target.alive ? ai.target : null;
  if (!tgt) ai.target = null;
  if (tgt && G.time - ai.lastSeen > 3.5) ai.target = null;
  const seen = ai.target && G.time - ai.lastSeen < 0.4;

  let dx = 0, dz = 0, speed = 0, face = b.yaw, moving = false;
  if (ai.target) {
    const t = ai.target;
    const tx = seen ? t.pos.x : ai.lastSeenPos.x, tz = seen ? t.pos.z : ai.lastSeenPos.z;
    const ex = tx - b.pos.x, ez = tz - b.pos.z, d = Math.hypot(ex, ez) || 1;
    face = Math.atan2(-ex, -ez);
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafeDir = Math.random() < 0.5 ? -1 : 1; ai.strafeT = rand(0.8, 2.2); }
    const fwx = ex / d, fwz = ez / d, rtx = -fwz, rtz = fwx;
    let fw = 0;
    if (seen) fw = d > 24 ? 1 : d < 9 ? -0.8 : 0.1;
    else fw = d > 3 ? 1 : 0;
    dx = fwx * fw + rtx * ai.strafeDir * (seen ? 0.75 : 0);
    dz = fwz * fw + rtz * ai.strafeDir * (seen ? 0.75 : 0);
    speed = D.speed * (seen ? 0.8 : 1);
    if (seen && ai.acquireT <= 0 && !ai.reloadT && Math.abs(angleDiff(b.yaw, face)) < 0.14) botFire(b, t, true);
  } else {
    if (!ai.goal || Math.hypot(ai.goal.x - b.pos.x, ai.goal.z - b.pos.z) < 2.2) ai.goal = randomGoal(b);
    dx = ai.goal.x - b.pos.x; dz = ai.goal.z - b.pos.z;
    face = Math.atan2(-dx, -dz);
    speed = D.speed;
  }
  const dl = Math.hypot(dx, dz);
  if (dl > 0.01 && speed > 0) {
    dx /= dl; dz /= dl;
    ai.avoidT -= dt;
    if (ai.avoidT <= 0) { ai.avoidT = 0.12; ai.avoidOff = pickAvoid(b, dx, dz); }
    if (ai.avoidOff !== 0) {
      const c = Math.cos(ai.avoidOff), s = Math.sin(ai.avoidOff);
      const nx = dx * c - dz * s, nz = dx * s + dz * c;
      dx = nx; dz = nz;
    }
    moving = true;
    if (!ai.target) face = Math.atan2(-dx, -dz);
  }
  const a = 1 - Math.exp(-10 * dt);
  b.vel.x = lerp(b.vel.x, moving ? dx * speed : 0, a);
  b.vel.z = lerp(b.vel.z, moving ? dz * speed : 0, a);
  moveEntity(b, dt);
  b.yaw += clamp(angleDiff(b.yaw, face), -D.turn * dt, D.turn * dt);

  // застрягання
  ai.stuckT += dt;
  if (ai.stuckT > 1.2) {
    if (moving && Math.hypot(b.pos.x - ai.lastPos.x, b.pos.z - ai.lastPos.z) < 0.5) {
      ai.goal = null; ai.turnPref *= -1; ai.avoidT = 0;
      if (ai.target && !seen) ai.target = null;
    }
    ai.lastPos.copy(b.pos); ai.stuckT = 0;
  }

  // анімація
  const hs = Math.hypot(b.vel.x, b.vel.z);
  b.phase += hs * dt * 2.4;
  const sw = Math.sin(b.phase) * Math.min(1, hs / 3) * 0.75;
  m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
  m.body.position.y = Math.abs(Math.sin(b.phase)) * 0.03 * Math.min(1, hs / 3);
  m.group.position.set(b.pos.x, b.pos.y, b.pos.z);
  m.group.rotation.y = b.yaw;
  m.group.rotation.x = 0;
  if (G.time - b.lastFire > 0.06) m.flash.visible = false;
}

// ================= HUD =================
let lastScoreKey = '';
function updateScoreHud(force) {
  const key = G.score.red + ':' + G.score.blue + ':' + Math.ceil(G.timeLeft);
  if (!force && key === lastScoreKey) return;
  lastScoreKey = key;
  $('sRed').textContent = G.score.red;
  $('sBlue').textContent = G.score.blue;
  const t = Math.max(0, Math.ceil(G.timeLeft));
  $('timer').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}
let lastAmmoKey = '';
function updateAmmoHud(force) {
  const p = G.player;
  if (!p) return;
  const w = curW(), st = p.weapons[p.cur];
  const key = p.cur + ':' + st.ammo + ':' + st.reserve + ':' + p.reloading;
  if (!force && key === lastAmmoKey) return;
  lastAmmoKey = key;
  $('wname').textContent = w.name;
  $('ammoNum').textContent = p.reloading ? '···' : st.ammo;
  $('ammoRes').textContent = '/ ' + st.reserve;
  $('ammoNum').classList.toggle('low', st.ammo <= Math.ceil(w.mag * 0.25));
  const items = $('wlist').children;
  for (let i = 0; i < items.length; i++) items[i].classList.toggle('on', i === p.cur);
}
function updateHealthHud() {
  const p = G.player;
  const h = Math.max(0, Math.ceil(p.health));
  $('hpFill').style.width = h + '%';
  $('hpNum').textContent = h;
  $('hp').classList.toggle('low', h <= 30);
  const vig = clamp(1 - p.health / 100, 0, 1) * 0.9;
  $('vig').style.opacity = p.alive ? Math.min(0.85, vig * 0.9 + (G.time - p.lastHurt < 0.25 ? 0.25 : 0)) : 0.7;
  $('shield').style.opacity = p.alive && p.protT > 0 ? 0.5 : 0;
}
function addFeed(killer, victim, w, head) {
  const d = document.createElement('div');
  d.className = 'fe';
  const kc = killer ? TEAMS[killer.team].css : '#999';
  const vc = TEAMS[victim.team].css;
  const wn = w ? w.name : '';
  d.innerHTML = `<b style="color:${kc}">${killer ? killer.name : '—'}</b><i>${wn}${head ? ' ✦' : ''}</i><b style="color:${vc}">${victim.name}</b>`;
  if (killer && killer.isPlayer || victim.isPlayer) d.classList.add('me');
  $('feed').prepend(d);
  while ($('feed').children.length > 5) $('feed').lastChild.remove();
  setTimeout(() => d.remove(), 5500);
}
let hmT = 0;
function hitMarker(head, kill) {
  const h = $('hitm');
  h.className = 'on' + (kill ? ' kill' : head ? ' head' : '');
  hmT = 0.22;
  SND.hit(head);
}
let kmT = 0;
function showKillMsg(name, head) {
  const k = $('killmsg');
  k.textContent = (head ? 'ВБИТО В ГОЛОВУ  ' : 'ВБИТО  ') + name.toUpperCase();
  k.classList.add('on');
  kmT = 1.6;
}
function showMsg(t, cls) { $('msgMain').textContent = t; $('msg').className = 'on ' + (cls || ''); }
function hideMsg() { $('msg').className = ''; }
function showDamage(attacker) {
  const el = $('dmgdir');
  if (!attacker) return;
  const p = G.player;
  const rel = angleDiff(p.yaw, Math.atan2(-(attacker.pos.x - p.pos.x), -(attacker.pos.z - p.pos.z)));
  el.style.transform = `rotate(${-rel}rad)`;
  el.style.opacity = 1;
  dmgT = 0.9;
}
let dmgT = 0;

function boardHtml() {
  const row = (e) => `<tr class="${e.isPlayer ? 'me' : ''}"><td>${e.name}</td><td>${e.kills}</td><td>${e.deaths}</td></tr>`;
  const tbl = (team) => {
    const list = G.entities.filter((e) => e.team === team).sort((a, b) => b.kills - a.kills);
    return `<table style="--tc:${TEAMS[team].css}"><thead><tr><th>${TEAMS[team].name}</th><th>У</th><th>С</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`;
  };
  return tbl('red') + tbl('blue');
}
function showBoard(on) {
  const b = $('board');
  if (on) { b.innerHTML = boardHtml(); b.classList.remove('hidden'); } else b.classList.add('hidden');
}

// міні-карта
const mini = $('mini'), mctx = mini.getContext('2d');
const MS = mini.width / 100; // px на метр (видимо 100 м)
const mapLayer = document.createElement('canvas');
mapLayer.width = mapLayer.height = 400;
(() => {
  const g = mapLayer.getContext('2d');
  g.fillStyle = '#20252b'; g.fillRect(0, 0, 400, 400);
  const s = 400 / 100;
  g.translate(200, 200); g.scale(s, s);
  g.fillStyle = '#2d343c'; g.fillRect(-40, -40, 80, 80);
  for (const c of colliders) {
    g.fillStyle = c.kind === 'wall' ? '#8c9096' : c.top > 2 ? '#6c727a' : '#575d65';
    g.fillRect(c.minX, c.minZ, c.maxX - c.minX, c.maxZ - c.minZ);
  }
  g.fillStyle = 'rgba(168,57,43,0.35)'; g.fillRect(-15, 28, 30, 10);
  g.fillStyle = 'rgba(47,79,154,0.45)'; g.fillRect(-15, -38, 30, 10);
})();
function drawMini() {
  const p = G.player, W = mini.width, c = W / 2;
  mctx.clearRect(0, 0, W, W);
  mctx.save();
  mctx.beginPath(); mctx.arc(c, c, c - 1, 0, Math.PI * 2); mctx.clip();
  mctx.fillStyle = '#14181c'; mctx.fillRect(0, 0, W, W);
  mctx.translate(c, c);
  mctx.rotate(p.yaw);
  const sc = W / 100 * 1.6;
  mctx.scale(sc, sc);
  mctx.translate(-p.pos.x, -p.pos.z);
  mctx.drawImage(mapLayer, -50, -50, 100, 100);
  for (const e of G.entities) {
    if (!e.alive || e === p) continue;
    const ally = e.team === p.team;
    if (!ally && G.time - e.lastFire > 1.2) continue;
    mctx.fillStyle = TEAMS[e.team].css;
    mctx.beginPath(); mctx.arc(e.pos.x, e.pos.z, ally ? 1.5 : 2, 0, Math.PI * 2); mctx.fill();
    if (!ally) { mctx.strokeStyle = '#fff'; mctx.lineWidth = 0.35; mctx.stroke(); }
  }
  mctx.restore();
  // гравець
  mctx.fillStyle = '#fff';
  mctx.beginPath(); mctx.moveTo(c, c - 7); mctx.lineTo(c + 5, c + 5); mctx.lineTo(c, c + 2); mctx.lineTo(c - 5, c + 5); mctx.closePath(); mctx.fill();
  mctx.strokeStyle = 'rgba(255,255,255,0.35)'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.arc(c, c, c - 1, 0, Math.PI * 2); mctx.stroke();
}

// ================= меню =================
let chosenDiff = 1;
document.querySelectorAll('#diff button').forEach((b) => {
  b.addEventListener('click', () => {
    chosenDiff = parseInt(b.dataset.d, 10);
    document.querySelectorAll('#diff button').forEach((x) => x.classList.toggle('on', x === b));
  });
});
$('sens').addEventListener('input', (e) => { G.sens = parseFloat(e.target.value); $('sensV').textContent = G.sens.toFixed(1); });
function begin(team) {
  G.diff = chosenDiff;
  rebuildViewModels(team);
  startMatch(team);
}
$('pickRed').addEventListener('click', () => begin('red'));
$('pickBlue').addEventListener('click', () => begin('blue'));
$('again').addEventListener('click', () => begin(G.playerTeam));
$('toMenu').addEventListener('click', () => {
  $('end').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('menu').classList.remove('hidden');
  G.state = 'menu';
});
$('wlist').innerHTML = WEAPONS.map((w, i) => `<span><b>${i + 1}</b>${w.name}</span>`).join('');
if (isTouch) $('hintDesktop').classList.add('hidden'); else $('hintTouch').classList.add('hidden');

// ================= головний цикл =================
function simulate(dt) {
  G.time += dt;
  G.timeLeft -= dt;
  if (G.timeLeft <= 0) { G.timeLeft = 0; endMatch(); }
  updatePlayer(dt);
  for (const e of G.entities) if (!e.isPlayer) updateBot(e, dt);
  updateEffects(dt);
  updateCamera(dt);
  updateNameTags();
  updateScoreHud(false);
  updateAmmoHud(false);
  updateHealthHud();
  miniT -= dt;
  if (miniT <= 0) { miniT = 0.066; drawMini(); }
}

let last = performance.now();
let miniT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (G.state === 'playing') {
    simulate(dt);
  } else if (G.state === 'menu') {
    G.time += dt;
    const a = G.time * 0.08;
    camera.position.set(Math.cos(a) * 58, 17, Math.sin(a) * 58);
    camera.lookAt(0, 1.5, 0);
    camera.fov = 62; camera.updateProjectionMatrix();
  } else {
    updateEffects(dt);
  }

  renderer.clear();
  renderer.render(scene, camera);
  if (G.state !== 'menu' && G.player && G.player.alive && !(curW().scope && G.player.adsT > 0.85)) {
    renderer.clearDepth();
    renderer.render(wScene, wCam);
  }
}

function updateNameTags() {
  const p = G.player;
  for (const e of G.entities) {
    if (!e.model || !e.alive) continue;
    if (e.team !== p.team) { e.model.nameTag.visible = false; continue; }
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
    e.model.nameTag.visible = d < 55 && d > 3.5;
    e.model.nameTag.material.opacity = clamp(1.4 - d / 45, 0.35, 1);
  }
}

function updateEffects(dt) {
  for (const t of tracers) {
    if (!t.active) continue;
    t.t += dt * 260;
    const head = Math.min(t.t, t.len), tail = Math.max(0, t.t - 4);
    if (tail >= t.len) { t.active = false; t.m.visible = false; continue; }
    const mid = (head + tail) / 2;
    t.m.position.set(t.from.x + t.dir.x * mid, t.from.y + t.dir.y * mid, t.from.z + t.dir.z * mid);
    t.m.scale.z = Math.max(0.05, head - tail);
    t.m.lookAt(t.m.position.x + t.dir.x, t.m.position.y + t.dir.y, t.m.position.z + t.dir.z);
  }
  for (const s of sparks) {
    if (!s.active) continue;
    s.life -= dt;
    if (s.life <= 0) { s.active = false; s.m.visible = false; continue; }
    s.v.y -= 9 * dt;
    s.m.position.addScaledVector(s.v, dt);
    if (s.m.position.y < 0.02) { s.m.position.y = 0.02; s.v.set(0, 0, 0); }
  }
  if (muzzleLightT > 0) { muzzleLightT -= dt; if (muzzleLightT <= 0) muzzleLight.intensity = 0; }
  if (hmT > 0) { hmT -= dt; if (hmT <= 0) $('hitm').className = ''; }
  if (kmT > 0) { kmT -= dt; if (kmT <= 0) $('killmsg').classList.remove('on'); }
  if (dmgT > 0) { dmgT -= dt; $('dmgdir').style.opacity = Math.max(0, dmgT / 0.9); }
}

requestAnimationFrame(frame);

// для автотестів
window.__test = {
  begin, G, world, camera, input,
  teleport(x, z, yaw = 0) { const p = G.player; p.pos.set(x, 0, z); p.yaw = yaw; },
  sim(sec, step = 1 / 30) { for (let t = 0; t < sec && G.state === 'playing'; t += step) simulate(step); },
};
if (DEBUG) {
  const f = document.createElement('div');
  f.style.cssText = 'position:fixed;left:4px;bottom:4px;color:#0f0;font:12px monospace;z-index:99';
  document.body.appendChild(f);
  let n = 0, t0 = performance.now();
  setInterval(() => { const t1 = performance.now(); f.textContent = Math.round((n * 1000) / (t1 - t0)) + ' fps'; n = 0; t0 = t1; }, 1000);
  (function c() { n++; requestAnimationFrame(c); })();
}
