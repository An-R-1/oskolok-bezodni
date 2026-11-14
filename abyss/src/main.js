// Точка входу: рендер, ігровий цикл, камера, переходи між локаціями.
import * as THREE from 'three';
import { game, notify } from './game.js';
import { input, initInput, requestLock, exitLock } from './input.js';
import { initAudio, sfx, setAmbient } from './audio.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import { Player } from './player.js';
import { Overworld, DungeonWorld } from './world.js';
import { updateProjectiles, updatePickups, updateHazards } from './entities.js';
import { newProfile, stats, save, load, importCode, itemById } from './state.js';
import { DUNGEON, RES } from './data.js';
import { clamp } from './util.js';

const V = THREE.Vector3;
const $ = (id) => document.getElementById(id);

// ---------- рендер ----------
const canvas = $('c');
const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !touch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, touch ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 700);
game.renderer = renderer; game.scene = scene; game.camera = camera;
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

game.fx = new FX(scene, camera);
game.hitstop = 0;
game.camYaw = 0;
game.refreshStats = (persist) => {
  game.stats = stats(game.profile);
  const P = game.player;
  if (P) { P.hp = Math.min(P.hp, game.stats.maxHp); P.en = Math.min(P.en, game.stats.maxEn); P.sta = Math.min(P.sta, game.stats.maxSta); }
  if (persist && game.world && P && game.world.isSafe(P.pos)) save(game.profile);
};
game.noise = (pos, r) => { for (const e of game.enemies) e.hear(pos, r); };

const cam = { yaw: 0, pitch: 0.22, camPos: new V(), dir: new V(0, 0, 1) };
let wasSafe = true;
let menuMode = true;

// ---------- локації ----------
function clearArea() {
  for (const e of game.enemies) e.dispose();
  game.enemies = [];
  for (const p of game.projectiles) scene.remove(p.mesh);
  game.projectiles = [];
  for (const p of game.pickups) scene.remove(p.obj);
  game.pickups = [];
  for (const p of game.props) if (p.obj) scene.remove(p.obj);
  game.props = [];
  for (const h of game.hazards) if (h.mesh) scene.remove(h.mesh);
  game.hazards = [];
  game.interacts = [];
  if (game.world) game.world.dispose();
  game.world = null;
  game.fx.clear();
  const P = game.player;
  if (P) { if (P.decoy) P.removeDecoy(); if (P.healZone) { scene.remove(P.healZone.mesh); P.healZone = null; } }
  game.ui && game.ui.bossBar(null);
}

function loadArea(kind, depth = 0) {
  clearArea();
  game.area = kind; game.depth = depth;
  if (kind === 'over') new Overworld(); else new DungeonWorld(depth);
  const W = game.world;
  game.player.place(W.spawn.pos, W.spawn.yaw);
  cam.yaw = W.spawn.yaw; cam.pitch = 0.22;
  wasSafe = W.isSafe(game.player.pos);
  setAmbient(kind === 'over' ? 'wastes' : depth === 4 ? 'boss' : 'dungeon');
  if (kind === 'dungeon') {
    const L = DUNGEON.levels[depth - 1];
    game.ui.banner(`${depth}. ${L.name}`, L.ruleText);
    game.profile.deepest = Math.max(game.profile.deepest, depth);
  }
  game.ui._area = null;
}

function secureBag() {
  const pr = game.profile;
  const got = [];
  for (const k of Object.keys(pr.bag)) { if (pr.bag[k]) got.push(`${RES[k].icon}${pr.bag[k]}`); pr.res[k] += pr.bag[k]; pr.bag[k] = 0; }
  let items = 0;
  for (const it of pr.items) if (!it.secured) { it.secured = true; items++; }
  if (items) got.push(`предметів: ${items}`);
  return got;
}
function endExpedition(msg) {
  const got = secureBag();
  const pr = game.profile;
  const hadBuff = pr.buffs.meal || pr.buffs.ritual;
  pr.buffs.meal = false; pr.buffs.ritual = false;
  game.refreshStats();
  save(pr);
  if (got.length) notify(`${msg}: ${got.join(' ')}`, 'gold');
  else if (msg !== 'Здобич у безпеці') notify(msg, 'gold');
  if (hadBuff) notify('Ефекти їжі й ритуалу завершилися разом із походом', 'blue');
}

const hooks = {
  enterDungeon() { initAudio(); sfx.portal(); loadArea('dungeon', 1); resume(); hint('dungeon', 'Наприкінці кожного рівня — портал униз і якір повернення. Кристали можна підірвати ударом або обміном (1).'); },
  descend() { sfx.portal(); loadArea('dungeon', game.world.depth + 1); resume(); },
  extract(victory) {
    sfx.portal();
    loadArea('over');
    endExpedition(victory ? 'Повернення переможцем' : 'Повернення з походу');
    if (victory) {
      game.profile.cycle++;
      save(game.profile);
      notify(`Відлуння ${game.profile.cycle}: розломи посилилися — вороги сильніші, здобич багатша`, 'purple');
      game.ui.banner('Розлом стабілізовано', `Відлуння ${game.profile.cycle} · Прототип пройдено — продовжуйте гру`);
    }
    resume();
  },
  computeDeathLoss() {
    const pr = game.profile;
    const lost = { res: {}, items: 0 };
    for (const k of Object.keys(pr.bag)) { const l = Math.ceil(pr.bag[k] / 2); lost.res[k] = l; pr.bag[k] -= l; }
    const gone = pr.items.filter((i) => !i.secured);
    lost.items = gone.length;
    pr.items = pr.items.filter((i) => i.secured);
    for (const slot of ['weapon', 'armor', 'artifact']) {
      if (pr.equip[slot] && !itemById(pr, pr.equip[slot])) {
        const best = pr.items.filter((i) => i.kind === slot).sort((a, b) => (b.dmg || b.def || 0) - (a.dmg || a.def || 0))[0];
        pr.equip[slot] = best ? best.id : null;
      }
    }
    if (!pr.equip.weapon) { const w = { id: 'w' + Date.now(), kind: 'weapon', name: 'Іржавий клинок', rarity: 0, dmg: 14, crit: 0.05, up: 0, secured: true }; pr.items.push(w); pr.equip.weapon = w.id; }
    pr.deaths++;
    return lost;
  },
  respawn() {
    loadArea('over');
    game.refreshStats();
    game.player.reset();
    endExpedition('Збережено половину ресурсів');
    resume();
  },
  toMenu() { save(game.profile); showMainMenu(); },
};

function resume() { game.paused = false; if (!input.touch) requestLock(canvas); }

// ---------- підказки для новачка ----------
function hint(key, text) {
  const pr = game.profile;
  pr.hints = pr.hints || [];
  if (pr.hints.includes(key)) return;
  pr.hints.push(key);
  notify('Підказка: ' + text, 'hint');
}

// ---------- старт ----------
game.ui = new UI(hooks);
initInput(canvas, () => { if (game.running && !game.ui.isOpen && !menuMode) game.ui.openPause(); });
game.profile = load() || newProfile();
game.refreshStats();
game.player = new Player();
loadArea('over');

function startGame(profile, isNew) {
  initAudio();
  game.profile = profile;
  game.refreshStats();
  game.player.reset();
  loadArea('over');
  menuMode = false;
  game.running = true;
  input.enabled = true;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (input.touch) $('touch').classList.remove('hidden');
  save(profile);
  resume();
  if (isNew) setTimeout(() => game.ui.showLore('intro'), 600);
  setTimeout(() => hint('move', input.touch ? 'Лівий палець — рух, правий — огляд. Підійдіть до об\'єктів у Притулку й натисніть «ДІЯ».' : 'WASD — рух, миша — камера. Підійдіть до об\'єктів у Притулку й натисніть E.'), 1500);
  setTimeout(() => hint('rift', 'Розлом — на північ за воротами. У пустищах збирайте руду й попелицю для кузні та алхімії.'), 9000);
}
function showMainMenu() {
  menuMode = true;
  game.running = false;
  input.enabled = false;
  exitLock();
  game.ui.close(true);
  $('hud').classList.add('hidden');
  $('touch').classList.add('hidden');
  $('menu').classList.remove('hidden');
  const s = load();
  $('btnContinue').style.display = s ? '' : 'none';
  if (s) $('saveInfo').textContent = `Рівень ${s.level} · найглибше: ${s.deepest || '—'} · Відлуння ${s.cycle}`;
  else $('saveInfo').textContent = '';
}
$('btnNew').onclick = () => {
  if (load() && !$('btnNew').dataset.sure) { $('btnNew').dataset.sure = '1'; $('btnNew').textContent = 'Точно? Поточне збереження зникне'; return; }
  delete $('btnNew').dataset.sure; $('btnNew').textContent = 'Нова гра';
  startGame(newProfile(), true);
};
$('btnContinue').onclick = () => startGame(load(), false);
$('btnImport').onclick = () => $('importBox').classList.toggle('hidden');
$('btnImportGo').onclick = () => {
  const p = importCode($('importCode').value);
  if (!p) { $('importMsg').textContent = 'Код не розпізнано'; return; }
  startGame(p, false);
};
$('menuControls').innerHTML = game.ui.controlsHtml();
showMainMenu();

// ---------- камера ----------
const tmpPivot = new V(), tmpDesired = new V();
function updateCamera(dt) {
  const P = game.player;
  if (menuMode) {
    const t = performance.now() / 1000;
    camera.position.set(Math.sin(t * 0.05) * 30, 12, Math.cos(t * 0.05) * 30 - 5);
    camera.lookAt(0, 3, 20);
    return;
  }
  const dir = cam.dir.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), -Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
  const right = new V(-Math.cos(cam.yaw), 0, Math.sin(cam.yaw));
  tmpPivot.copy(P.pos).add(new V(0, 1.6, 0)).addScaledVector(right, 0.6);
  const dist = game.depth === 4 ? 6.4 : P.dead ? 5.5 : 4.4;
  tmpDesired.copy(tmpPivot).addScaledVector(dir, -dist);
  game.world.camClamp(tmpPivot, tmpDesired);
  camera.position.copy(tmpDesired);
  const sh = game.ui.shakeAmt;
  if (sh > 0) {
    camera.position.x += (Math.random() - 0.5) * sh * 0.5;
    camera.position.y += (Math.random() - 0.5) * sh * 0.5;
    game.ui.shakeAmt = Math.max(0, sh - dt * 2.5);
  }
  camera.lookAt(tmpPivot.clone().addScaledVector(dir, 10));
  cam.camPos.copy(camera.position);
}

// заповнювальне світло від камери — щоб герой і вороги читалися в темряві
const fill = new THREE.DirectionalLight(0xa0a8d0, 0.55);
scene.add(fill, fill.target);

// ---------- цикл ----------
let last = performance.now();
function tick(dt) {
  const ui = game.ui;
  if (game.running && !game.paused) {
    game.profile.playTime += dt;
    if (game.hitstop > 0) { game.hitstop -= dt; dt *= 0.12; }
    game.time += dt;
    cam.yaw -= input.lookX * 0.0024;
    cam.pitch = clamp(cam.pitch + input.lookY * 0.0022, -0.6, 1.2);
    game.camYaw = cam.yaw;
    const P = game.player;
    P.update(dt, cam);
    for (const e of game.enemies) e.update(dt);
    game.enemies = game.enemies.filter((e) => !e.removed);
    for (const p of game.props) p.update && p.update(dt);
    updateProjectiles(dt);
    updatePickups(dt);
    updateHazards(dt);
    game.world.update(dt, game.time);
    // взаємодія
    let best = null, bd = 1e9;
    if (!P.dead) for (const it of game.interacts) {
      const d = Math.hypot(it.pos.x - P.pos.x, it.pos.z - P.pos.z);
      if (d < it.r && d < bd) { bd = d; best = it; }
    }
    ui.nearInteract = best;
    if (best && input.hit('use')) best.act(best);
    // безпечна зона
    const W = game.world;
    const safe = W.isSafe(P.pos);
    if (W.kind === 'over' && safe && !wasSafe && !P.dead) endExpedition('Здобич у безпеці');
    wasSafe = safe;
    if (!safe && W.kind === 'over') hint('wastes', 'У пустищах здобич під ризиком, доки не повернетеся за частокіл.');
    if (P.swapTarget) hint('swap', 'Ціль для обміну позначена фіолетовим. Натисніть 1 — Обмін місцями. Ворог над прірвою впаде!');
    if (game.enemies.some((e) => e.alert && !e.dead)) hint('combat', 'ЛКМ — комбо, ПКМ — блок; натиснути ПКМ саме перед ударом — парирування. F — постріл осколком.');
    if (input.hit('menu') && !ui.isOpen) ui.openMenu();
    else if (input.hit('pause') && !ui.isOpen) ui.openPause();
  } else if (game.running && ui.isOpen) {
    if (input.hit('menu') || input.hit('pause')) { if (!$('modal').querySelector('.death')) ui.close(); }
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const ui = game.ui;
  tick(dt);
  if (game.world) {
    if (menuMode) game.world.update(dt, performance.now() / 1000);
    updateCamera(dt);
  }
  fill.position.copy(camera.position);
  fill.target.position.copy(game.player.pos);
  game.fx.update(dt);
  if (game.running) ui.update(dt);
  renderer.render(scene, camera);
  input.endFrame();
}
requestAnimationFrame(frame);
window.__game = game;
game.cam = cam;
// для автоматичних перевірок: прогнати симуляцію без рендеру
window.__sim = (secs, step = 1 / 30) => { for (let t = 0; t < secs; t += step) { tick(step); updateCamera(step); game.fx.update(step); input.endFrame(); } };
