// Профіль гравця: рівень, характеристики, навички, інвентар, збереження.
import { WEAPON_BASES, ARMOR_BASES, ARTIFACTS, ELEMENTS, RARITY, LEGENDARY } from './data.js';
import { pick, R, clamp } from './util.js';

const SAVE_KEY = 'oskolok_bezodni_save_v1';
let uid = 1;
export const newId = () => 'i' + Date.now().toString(36) + (uid++);

export function newProfile() {
  const sword = { id: newId(), kind: 'weapon', name: 'Іржавий клинок', rarity: 0, dmg: 14, crit: 0.05, up: 0, secured: true };
  const coat = { id: newId(), kind: 'armor', name: 'Латана куртка', rarity: 0, def: 5, hp: 0, up: 0, secured: true };
  return {
    v: 1,
    level: 1, xp: 0, attrPts: 0, skillPts: 0,
    attr: { str: 0, agi: 0, vit: 0, wil: 0 },
    skills: { swap: 1, dash: 1, stealth: 1, heal: 1 },
    mastery: { swap: 0, dash: 0, stealth: 0, heal: 0 },
    res: { shards: 4, ore: 2, herbs: 3, meat: 0 },
    bag: { shards: 0, ore: 0, herbs: 0, meat: 0 },
    potions: { heal: 2, antidote: 0 },
    items: [sword, coat],
    equip: { weapon: sword.id, armor: coat.id, artifact: null },
    buffs: { meal: false, ritual: false },
    lore: [],
    hints: [],
    deepest: 0, wardenKills: 0, bossKills: 0, cycle: 0, deaths: 0,
    playTime: 0,
  };
}

export const xpNeed = (lvl) => Math.round(70 * Math.pow(lvl, 1.45));

export function itemById(p, id) { return p.items.find((i) => i.id === id) || null; }

// похідні характеристики
export function stats(p) {
  const a = p.attr;
  const w = itemById(p, p.equip.weapon), ar = itemById(p, p.equip.armor), art = itemById(p, p.equip.artifact);
  const e = art ? art.eff : {};
  const wUp = w ? 1 + w.up * 0.12 : 1;
  const s = {
    maxHp: 100 + a.vit * 12 + (ar ? ar.hp + ar.up * 8 : 0) + (p.buffs.meal ? 20 : 0),
    maxSta: 100 + a.agi * 6 + (e.stamina || 0),
    maxEn: 100 + a.wil * 8 + (e.energy || 0),
    dmg: (w ? w.dmg : 8) * wUp * (1 + a.str * 0.06),
    crit: (w ? w.crit : 0.03) + a.agi * 0.01 + (e.crit || 0),
    def: (ar ? ar.def + ar.up * 3 : 0) + a.vit * 0.5,
    regenHp: 0.4 + a.vit * 0.12 + (p.buffs.meal ? 1.2 : 0),
    regenEn: 6 + a.wil * 0.5 + (p.buffs.ritual ? 3 : 0),
    regenSta: 30 + a.agi * 1.2,
    skillPow: 1 + a.wil * 0.04 + (p.buffs.ritual ? 0.15 : 0),
    poisonRes: clamp((e.poisonRes || 0) + a.vit * 0.02, 0, 0.9),
    swapCd: e.swapCd || 0, dashCd: e.dashCd || 0, healPow: e.healPow || 0,
    lifesteal: e.lifesteal || 0, stealthSpeed: e.stealthSpeed || 0,
    element: w ? w.element : null,
  };
  s.defMul = 50 / (50 + s.def);
  return s;
}

export function masteryLvl(p, k) { return Math.min(10, Math.floor(Math.sqrt(p.mastery[k] / 3))); }

// ---- генерація луту ----
export function rollRarity(depth, boost = 0) {
  const r = R() - boost - depth * 0.03;
  if (r < 0.04) return 2;
  if (r < 0.28) return 1;
  return 0;
}

export function rollItem(depth = 1, boost = 0, cycle = 0) {
  const rarity = Math.min(2, rollRarity(depth, boost));
  const lv = depth + cycle * 3;
  const mul = (1 + lv * 0.1) * [1, 1.18, 1.4][rarity];
  const t = R();
  let it;
  if (t < 0.42) {
    const b = pick(WEAPON_BASES);
    it = { kind: 'weapon', name: b.name, dmg: Math.round(b.dmg * mul), crit: +(b.crit + rarity * 0.02).toFixed(2) };
    if (rarity >= 1 && R() < 0.75) it.element = pick(Object.keys(ELEMENTS));
  } else if (t < 0.75) {
    const b = pick(ARMOR_BASES);
    it = { kind: 'armor', name: b.name, def: Math.round(b.def * mul), hp: Math.round(b.hp * mul + rarity * 6) };
  } else {
    const b = pick(ARTIFACTS);
    const k = 1 + rarity * 0.35;
    const eff = {};
    for (const [key, v] of Object.entries(b.eff)) eff[key] = +(v * k).toFixed(2);
    it = { kind: 'artifact', name: b.name, eff, text: b.text + (rarity ? ` (×${k.toFixed(2)})` : '') };
  }
  if (rarity === 2) it.name = 'Прадавній ' + it.name.toLowerCase();
  else if (rarity === 1) it.name = it.name + ' Глибин';
  return { id: newId(), rarity, up: 0, secured: false, ...it };
}

export function legendary() { return { ...LEGENDARY, id: newId(), secured: false }; }

export function itemLines(it) {
  const L = [];
  if (it.kind === 'weapon') {
    L.push(`Шкода ${Math.round(it.dmg * (1 + it.up * 0.12))}${it.up ? ` (+${it.up})` : ''}`, `Крит ${Math.round(it.crit * 100)}%`);
    if (it.element) L.push(`${ELEMENTS[it.element].name}: ${ELEMENTS[it.element].desc}`);
  } else if (it.kind === 'armor') {
    L.push(`Захист ${it.def + it.up * 3}${it.up ? ` (+${it.up})` : ''}`);
    if (it.hp || it.up) L.push(`Здоров'я +${it.hp + it.up * 8}`);
  } else L.push(it.text);
  return L;
}
export const rarityColor = (r) => RARITY[r].color;

// ---- збереження ----
let memSave = null;
export function save(p) {
  const s = JSON.stringify(p);
  memSave = s;
  try { localStorage.setItem(SAVE_KEY, s); return true; } catch (e) { return false; }
}
export function load() {
  let s = null;
  try { s = localStorage.getItem(SAVE_KEY); } catch (e) { /* немає сховища */ }
  if (!s) s = memSave;
  if (!s) return null;
  try { return migrate(JSON.parse(s)); } catch (e) { return null; }
}
export function hasSave() { return !!load(); }
export function exportCode(p) { return btoa(unescape(encodeURIComponent(JSON.stringify(p)))); }
export function importCode(code) {
  try { const p = migrate(JSON.parse(decodeURIComponent(escape(atob(code.trim()))))); return p; } catch (e) { return null; }
}
function migrate(p) {
  const base = newProfile();
  if (!p || typeof p !== 'object' || !p.attr) return null;
  for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
  return p;
}
export function wipeSave() { memSave = null; try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* */ } }
