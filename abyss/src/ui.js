// Інтерфейс: HUD, меню персонажа, станції бази, діалоги, мінікарта.
import { game, notify } from './game.js';
import { SKILLS, RES, RARITY, RECIPES, LORE, DUNGEON, ELEMENTS, ENEMIES } from './data.js';
import { stats, xpNeed, itemById, itemLines, rarityColor, masteryLvl, save, exportCode, importCode } from './state.js';
import { input, exitLock, requestLock } from './input.js';
import { sfx, setVolume } from './audio.js';
import { WALL, FLOOR, PIT, SPIKE, SECRET, TILE } from './dungeon.js';
import { fmtTime } from './util.js';
import { gainXP } from './player.js';

const $ = (id) => document.getElementById(id);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const resLine = (o, have) => Object.entries(o).map(([k, v]) => `<span class="rc ${have && have[k] < v ? 'lack' : ''}" style="color:${RES[k].color}">${RES[k].icon} ${v}</span>`).join(' ');

export class UI {
  constructor(hooks) {
    this.hooks = hooks; // startNew, continueGame, descend, extract, enterDungeon, respawn, resume, pause
    this.shakeAmt = 0;
    this.modal = null;
    this.menuTab = 'stats';
    this.boss = null;
    this.mini = $('mini').getContext('2d');
    this.buildSkillBar();
    this.lastToast = '';
  }

  // ===================== HUD =====================
  buildSkillBar() {
    const bar = $('skills');
    bar.innerHTML = '';
    this.slots = {};
    for (const [k, s] of Object.entries(SKILLS)) {
      const d = h('div', 'slot', `<div class="ic" style="color:${s.color}">${s.icon}</div><div class="cd"></div><div class="ky">${s.key}</div><div class="pips"></div><div class="lock">⊘</div>`);
      d.title = s.name;
      bar.appendChild(d);
      this.slots[k] = d;
    }
    const pot = h('div', 'slot pot', `<div class="ic" style="color:#ff5a8a">⚱</div><div class="ky">Q</div><div class="cnt" id="potCnt">0</div>`);
    bar.appendChild(pot);
  }
  update(dt) {
    const P = game.player, S = game.stats, pr = game.profile;
    if (!P) return;
    const pct = (a, b) => Math.max(0, Math.min(100, (a / b) * 100)) + '%';
    $('hpFill').style.width = pct(P.hp, S.maxHp);
    $('hpTxt').textContent = `${Math.ceil(P.hp)} / ${Math.round(S.maxHp)}`;
    $('staFill').style.width = pct(P.sta, S.maxSta);
    $('enFill').style.width = pct(P.en, S.maxEn);
    $('enTxt').textContent = Math.floor(P.en);
    $('xpFill').style.width = pct(pr.xp, xpNeed(pr.level));
    $('lvl').textContent = pr.level;
    $('pts').style.display = pr.attrPts || pr.skillPts ? '' : 'none';
    $('vit').classList.toggle('low', P.hp / S.maxHp < 0.3);
    for (const [k, s] of Object.entries(SKILLS)) {
      const el = this.slots[k];
      let cd = P.cds[k], max = s.cd;
      if (k === 'dash') { if (P.dashCharges > 0) cd = 0; max = P.dashCdTime(); }
      const ready = cd <= 0;
      el.querySelector('.cd').style.background = ready ? 'none' : `conic-gradient(rgba(0,0,0,.72) ${(cd / max) * 360}deg, transparent 0)`;
      el.classList.toggle('noen', P.en < s.cost);
      el.classList.toggle('blocked', P.skillBlocked && (k === 'swap' || k === 'stealth'));
      el.classList.toggle('active', (k === 'stealth' && P.invisible > 0) || (k === 'heal' && !!P.hot));
      el.querySelector('.pips').innerHTML = '<i class="on"></i>'.repeat(pr.skills[k]) + '<i></i>'.repeat(3 - pr.skills[k]);
      if (k === 'dash' && pr.skills.dash >= 3) el.querySelector('.ky').textContent = `2 ·${P.dashCharges}`;
      if (k === 'swap') el.classList.toggle('target', !!P.swapTarget && ready);
    }
    $('potCnt').textContent = pr.potions.heal + (pr.potions.antidote ? `+${pr.potions.antidote}` : '');
    // статуси
    const st = [];
    if (P.invisible > 0) st.push(`<span class="st inv">◐ Невидимість ${fmtTime(P.invisible)}</span>`);
    if (P.poisonT > 0) st.push(`<span class="st poi">☠ Отрута</span>`);
    if (game.world && game.world.rule === 'poison') st.push(`<span class="st poi ${P.tox >= 100 ? 'blink' : ''}">Токсини ${Math.floor(P.tox)}%</span>`);
    if (P.immuneT > 0) st.push(`<span class="st grn">Імунітет ${Math.ceil(P.immuneT)}с</span>`);
    if (P.rageT > 0) st.push(`<span class="st rage">Сила +25%</span>`);
    if (P.counterT > 0) st.push(`<span class="st gold">Контратака: крит</span>`);
    if (P.dashCrit > 0) st.push(`<span class="st blue">Ривок: крит</span>`);
    if (pr.buffs.meal) st.push(`<span class="st grn">Ситість</span>`);
    if (pr.buffs.ritual) st.push(`<span class="st pur">Резонанс</span>`);
    if (P.skillBlocked) st.push(`<span class="st red">Аура: навички заблоковано</span>`);
    const sh = st.join('');
    if (sh !== this._st) { $('status').innerHTML = sh; this._st = sh; }
    // рюкзак
    const b = pr.bag;
    const unsec = pr.items.filter((i) => !i.secured).length;
    const bagHtml = Object.keys(RES).map((k) => `<span style="color:${RES[k].color}">${RES[k].icon} ${b[k]}</span>`).join('') + (unsec ? `<span class="itm">▣ ${unsec}</span>` : '');
    if (bagHtml !== this._bag) { $('bagRes').innerHTML = bagHtml; this._bag = bagHtml; }
    const W = game.world;
    const safe = W && W.isSafe(P.pos);
    $('bag').classList.toggle('safe', !!safe);
    // зона
    if (W) {
      const nm = W.areaName(P.pos);
      if (nm !== this._area) { this._area = nm; $('areaName').textContent = nm; $('areaRule').textContent = W.kind === 'dungeon' ? W.cfg.ruleText : safe ? 'Безпечна зона · здобич у безпеці' : 'Небезпечна зона · здобич під ризиком'; }
    }
    // підказка взаємодії
    const it = this.nearInteract;
    if (it) {
      const lbl = typeof it.label === 'function' ? it.label() : it.label;
      $('prompt').innerHTML = `<b>${input.touch ? 'ДІЯ' : 'E'}</b> ${lbl}`;
      $('prompt').classList.add('on');
      $('btnUse') && $('btnUse').classList.add('show');
    } else { $('prompt').classList.remove('on'); $('btnUse') && $('btnUse').classList.remove('show'); }
    // бос
    if (this.boss && (this.boss.dead || this.boss.removed)) this.bossBar(null);
    if (this.boss) $('bossFill').style.width = pct(this.boss.hp, this.boss.maxHp);
    this.drawMini();
    // віньєтка болю
    const v = $('vig');
    v.style.opacity = Math.max(+v.style.opacity - dt * 1.6, P.hp / S.maxHp < 0.25 ? 0.35 + Math.sin(game.time * 5) * 0.1 : 0);
  }

  drawMini() {
    const g = this.mini, W = game.world, P = game.player;
    const s = 200;
    g.clearRect(0, 0, s, s);
    g.save();
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2, 0, 7); g.clip();
    g.fillStyle = 'rgba(10,8,12,.72)'; g.fillRect(0, 0, s, s);
    const yaw = game.camYaw;
    g.translate(s / 2, s / 2);
    g.rotate(yaw - Math.PI);
    const dun = W.kind === 'dungeon';
    const sc = dun ? 2.2 : 0.9;
    this.msc = sc;
    if (dun) {
      const { W: GW, H: GH, at } = W.d;
      const ptx = Math.floor(P.pos.x / TILE), pty = Math.floor(P.pos.z / TILE);
      const R = 26;
      for (let y = pty - R; y <= pty + R; y++) for (let x = ptx - R; x <= ptx + R; x++) {
        if (x < 0 || y < 0 || x >= GW || y >= GH || !W.explored[y * GW + x]) continue;
        const t = at(x, y);
        if (t === WALL) continue;
        g.fillStyle = t === PIT ? '#3a1550' : t === SPIKE ? '#6a3a2a' : t === SECRET ? '#5a3a7a' : '#5c5650';
        g.fillRect((x * TILE - P.pos.x) * sc, (y * TILE - P.pos.z) * sc, TILE * sc + 0.6, TILE * sc + 0.6);
      }
      const ex = W.d.exit;
      if (ex && W.explored[ex.cy * GW + ex.cx]) this.miniDot(g, (ex.cx + 0.5) * TILE, (ex.cy + 0.5) * TILE, '#a45cff', 5);
    } else {
      g.strokeStyle = 'rgba(255,190,120,.7)'; g.lineWidth = 2;
      g.beginPath(); g.arc((0 - P.pos.x) * sc, (0 - P.pos.z) * sc, W.baseR * sc, 0, 7); g.stroke();
      g.fillStyle = 'rgba(255,190,120,.18)'; g.fill();
      this.miniDot(g, 0, 100, '#a45cff', 6);
    }
    for (const e of game.enemies) {
      if (e.dead) continue;
      const d = e.pos.distanceTo(P.pos);
      if (d > 45 || (!e.alert && d > 16)) continue;
      this.miniDot(g, e.pos.x, e.pos.z, e.isBoss ? '#ff3cd0' : '#ff4a3a', e.isBoss ? 5 : 3);
    }
    g.restore();
    g.save(); g.translate(s / 2, s / 2);
    g.rotate(-(P.yaw - yaw));
    g.fillStyle = '#ffe2a8';
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill();
    g.restore();
  }
  miniDot(g, x, z, col, r) {
    const P = game.player, sc = this.msc;
    g.fillStyle = col;
    g.beginPath(); g.arc((x - P.pos.x) * sc, (z - P.pos.z) * sc, r, 0, 7); g.fill();
  }

  toast(text, kind = '') {
    if (text === this.lastToast && performance.now() - this.lastToastT < 1200) return;
    this.lastToast = text; this.lastToastT = performance.now();
    const t = h('div', 'toast ' + (kind.startsWith('item:') ? 'item' : kind));
    if (kind.startsWith('item:')) t.style.borderLeftColor = t.style.color = kind.slice(5);
    t.textContent = text;
    $('toasts').prepend(t);
    setTimeout(() => t.classList.add('out'), 3800);
    setTimeout(() => t.remove(), 4400);
    const all = $('toasts').children;
    if (all.length > 6) all[all.length - 1].remove();
  }
  shake(a) { this.shakeAmt = Math.max(this.shakeAmt, a); }
  hurt(frac, from) {
    const v = $('vig');
    v.style.opacity = Math.min(1, +v.style.opacity + 0.35 + frac * 2);
  }
  bossBar(e) {
    if (e === this.boss) return;
    this.boss = e;
    $('boss').classList.toggle('on', !!e);
    if (e) $('bossName').textContent = e.def.name + (e.type === 'devourer' ? ' — головний бос' : ' — мінібос');
  }
  resPing(k, n) {
    const el = h('div', 'ping', `${RES[k].icon} +${n}`);
    el.style.color = RES[k].color;
    $('bag').appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }
  flashBar(k) { const e = $(k + 'Bar'); e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); }
  flashSkill(k) { const e = this.slots[k]; e.classList.remove('flash'); void e.offsetWidth; e.classList.add('flash'); }
  banner(title, sub) {
    $('bnTitle').textContent = title; $('bnSub').textContent = sub || '';
    const b = $('banner'); b.classList.remove('on'); void b.offsetWidth; b.classList.add('on');
  }

  // ===================== МОДАЛЬНІ ВІКНА =====================
  open(node, cls = '') {
    this.close(true);
    exitLock();
    game.paused = true;
    const wrap = $('modal');
    wrap.className = 'screen ' + cls;
    wrap.innerHTML = '';
    wrap.appendChild(node);
    wrap.classList.remove('hidden');
    this.modal = node;
    sfx.ui();
  }
  close(silent) {
    if (!this.modal) return;
    $('modal').classList.add('hidden');
    $('modal').innerHTML = '';
    this.modal = null;
    if (!silent) { game.paused = false; if (!input.touch) requestLock(game.renderer.domElement); }
  }
  get isOpen() { return !!this.modal; }
  panel(title, sub) {
    const p = h('div', 'panel');
    p.appendChild(h('div', 'ph', `<h2>${title}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}<button class="x" aria-label="Закрити">✕</button>`));
    p.querySelector('.x').onclick = () => this.close();
    const body = h('div', 'pb');
    p.appendChild(body);
    p.body = body;
    return p;
  }
  dialog(title, text, buttons) {
    const p = this.panel(title);
    p.classList.add('small');
    p.body.appendChild(h('div', 'dtext', text));
    const row = h('div', 'btns');
    for (const b of buttons) {
      const bt = h('button', 'btn ' + (b.cls || ''), b.label);
      bt.onclick = () => { sfx.ui(); b.act(); };
      row.appendChild(bt);
    }
    p.body.appendChild(row);
    this.open(p);
  }

  // ---------- меню персонажа ----------
  openMenu(tab) {
    if (tab) this.menuTab = tab;
    const p = this.panel('Шукач', `Рівень ${game.profile.level}`);
    p.classList.add('wide');
    const tabs = h('div', 'tabs');
    const defs = [['stats', 'Персонаж'], ['skills', 'Навички'], ['gear', 'Спорядження'], ['journal', 'Журнал']];
    for (const [k, n] of defs) {
      const pr = game.profile;
      const badge = (k === 'stats' && pr.attrPts) || (k === 'skills' && pr.skillPts) ? ' •' : '';
      const b = h('button', 'tab' + (this.menuTab === k ? ' on' : ''), n + badge);
      b.onclick = () => { this.menuTab = k; sfx.ui(); this.renderMenu(p); tabs.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b)); };
      tabs.appendChild(b);
    }
    p.insertBefore(tabs, p.body);
    this.renderMenu(p);
    this.open(p);
  }
  renderMenu(p) {
    const b = p.body;
    b.innerHTML = '';
    p.querySelector('.sub').textContent = `Рівень ${game.profile.level}`;
    ({ stats: () => this.tabStats(b, p), skills: () => this.tabSkills(b, p), gear: () => this.tabGear(b, p), journal: () => this.tabJournal(b, p) })[this.menuTab]();
  }
  tabStats(b, p) {
    const pr = game.profile, S = stats(pr);
    const need = xpNeed(pr.level);
    b.appendChild(h('div', 'xpline', `Досвід ${pr.xp} / ${need} <div class="xpb"><i style="width:${(pr.xp / need) * 100}%"></i></div>`));
    b.appendChild(h('div', 'pts-line', pr.attrPts ? `Вільних очок характеристик: <b>${pr.attrPts}</b>` : 'Нові очки — з кожним рівнем'));
    const A = [
      ['str', 'Сила', 'шкода зброєю +6% за очко'],
      ['agi', 'Спритність', 'крит +1%, витривалість +6'],
      ['vit', 'Живучість', 'здоров\'я +12, захист, опір'],
      ['wil', 'Воля', 'енергія +8, сила навичок +4%'],
    ];
    const grid = h('div', 'attrs');
    for (const [k, n, d] of A) {
      const row = h('div', 'attr', `<div><b>${n}</b><small>${d}</small></div><span class="v">${pr.attr[k]}</span>`);
      const btn = h('button', 'plus', '+');
      btn.disabled = !pr.attrPts;
      btn.onclick = () => { pr.attr[k]++; pr.attrPts--; game.refreshStats(true); sfx.ui(); this.renderMenu(p); };
      row.appendChild(btn);
      grid.appendChild(row);
    }
    b.appendChild(grid);
    const rows = [
      ['Здоров\'я', Math.round(S.maxHp)], ['Витривалість', Math.round(S.maxSta)], ['Енергія (концентрація)', Math.round(S.maxEn)],
      ['Шкода зброєю', Math.round(S.dmg)], ['Шанс крит. удару', Math.round(S.crit * 100) + '%'], ['Захист', `${Math.round(S.def)} (−${Math.round((1 - S.defMul) * 100)}% шкоди)`],
      ['Відновлення здоров\'я', S.regenHp.toFixed(1) + '/с поза боєм'], ['Відновлення енергії', S.regenEn.toFixed(1) + '/с'],
      ['Ефективність навичок', Math.round(S.skillPow * 100) + '%'], ['Опір отруті', Math.round(S.poisonRes * 100) + '%'],
    ];
    if (S.element) rows.push(['Стихія зброї', ELEMENTS[S.element].name]);
    if (S.lifesteal) rows.push(['Вампіризм', Math.round(S.lifesteal * 100) + '%']);
    b.appendChild(h('div', 'derived', rows.map(([a, v]) => `<div><span>${a}</span><b>${v}</b></div>`).join('')));
  }
  tabSkills(b, p) {
    const pr = game.profile;
    b.appendChild(h('div', 'pts-line', pr.skillPts ? `Вільних очок навичок: <b>${pr.skillPts}</b>` : 'Очко навичок дається з кожним рівнем. Майстерність росте від використання.'));
    const grid = h('div', 'skillgrid');
    for (const [k, s] of Object.entries(SKILLS)) {
      const r = pr.skills[k], ml = masteryLvl(pr, k);
      const nextM = 3 * (ml + 1) * (ml + 1);
      const card = h('div', 'scard');
      card.innerHTML = `<div class="sh"><span class="ic" style="color:${s.color}">${s.icon}</span><div><b>${s.name}</b><small>${s.branch} · клавіша ${s.key} · ${s.cost} енергії · ${s.cd} с</small></div></div>
        <p>${s.desc}</p>
        <ol>${s.ranks.map((t, i) => `<li class="${i < r ? 'on' : ''}">${t}</li>`).join('')}</ol>
        <div class="mast">Майстерність ${ml}/10 <i><b style="width:${ml >= 10 ? 100 : (pr.mastery[k] / nextM) * 100}%"></b></i><small>+3% сили, −2% перезарядки за рівень</small></div>`;
      if (r < 3) {
        const bt = h('button', 'btn sm', `Покращити (1 очко)`);
        bt.disabled = !pr.skillPts;
        bt.onclick = () => { pr.skills[k]++; pr.skillPts--; sfx.level(); game.refreshStats(true); this.renderMenu(p); };
        card.appendChild(bt);
      } else card.appendChild(h('div', 'maxed', 'Максимальний ранг'));
      grid.appendChild(card);
    }
    for (const [n, d] of [['Бойові здібності', 'спецудари проти босів, стихійні комбо'], ['Виживання', 'табір, пастки, полювання'], ['Контроль простору', 'бар\'єри, уповільнення, притягування']]) {
      grid.appendChild(h('div', 'scard locked', `<div class="sh"><span class="ic">⊘</span><div><b>${n}</b><small>Наступний етап розробки</small></div></div><p>${d}</p>`));
    }
    b.appendChild(grid);
  }
  tabGear(b, p) {
    const pr = game.profile;
    const atBase = game.world && game.world.isSafe(game.player.pos);
    const slots = h('div', 'eqslots');
    for (const [k, n] of [['weapon', 'Зброя'], ['armor', 'Броня'], ['artifact', 'Артефакт']]) {
      const it = itemById(pr, pr.equip[k]);
      slots.appendChild(h('div', 'eq', `<small>${n}</small>${it ? `<b style="color:${rarityColor(it.rarity)}">${it.name}</b><span>${itemLines(it).join(' · ')}</span>` : '<i>порожньо</i>'}`));
    }
    b.appendChild(slots);
    const pot = pr.potions;
    b.appendChild(h('div', 'potline', `Зілля: <b style="color:#ff5a8a">⚱ лікувальне ×${pot.heal}</b> · <b style="color:#9dff3a">антидот ×${pot.antidote}</b> &nbsp;|&nbsp; Сховище: ${Object.keys(RES).map((k) => `<span style="color:${RES[k].color}">${RES[k].icon} ${pr.res[k]}</span>`).join(' ')}`));
    const list = h('div', 'inv');
    const items = pr.items.slice().sort((a, b) => (b.secured ? 0 : 1) - (a.secured ? 0 : 1) || b.rarity - a.rarity);
    if (!items.length) list.appendChild(h('div', 'empty', 'Інвентар порожній'));
    for (const it of items) {
      const eq = Object.values(pr.equip).includes(it.id);
      const row = h('div', 'irow' + (eq ? ' eqd' : ''));
      row.innerHTML = `<div class="kind">${{ weapon: '⚔', armor: '⛨', artifact: '✦' }[it.kind]}</div><div class="inf"><b style="color:${rarityColor(it.rarity)}">${it.name}</b> <small>${RARITY[it.rarity].name}${it.secured ? '' : ' · <em>під ризиком</em>'}</small><span>${itemLines(it).join(' · ')}</span></div>`;
      if (!eq) {
        const bt = h('button', 'btn sm', 'Вдягнути');
        bt.onclick = () => { pr.equip[it.kind] = it.id; game.refreshStats(true); sfx.ui(); this.renderMenu(p); };
        row.appendChild(bt);
        const del = h('button', 'btn sm g', atBase ? 'Розібрати' : 'Викинути');
        del.title = atBase ? 'Отримати осколки' : 'Предмет зникне';
        del.onclick = () => {
          pr.items = pr.items.filter((x) => x !== it);
          if (atBase && it.secured) { const g = 2 + it.rarity * 4; pr.res.shards += g; notify(`Розібрано: +${g} осколків`); }
          sfx.ui(); this.renderMenu(p); if (atBase) save(pr);
        };
        row.appendChild(del);
      } else row.appendChild(h('span', 'eqtag', 'спорядж.'));
      list.appendChild(row);
    }
    b.appendChild(list);
    b.appendChild(h('div', 'hint2', 'Знайдене в поході позначене «під ризиком»: у разі загибелі воно зникне. Доставте його в Притулок, щоб зберегти.'));
  }
  tabJournal(b) {
    const pr = game.profile;
    const L = h('div', 'lore');
    for (const k of Object.keys(LORE)) {
      const o = LORE[k];
      const have = pr.lore.includes(k);
      L.appendChild(h('div', 'lent' + (have ? '' : ' unk'), have ? `<b>${o.title}</b><p>${o.text}</p>` : '<b>??? </b><p>Запис ще не знайдено. Шукайте написи в данжі.</p>'));
    }
    b.appendChild(h('h3', '', 'Таємниця розломів'));
    b.appendChild(L);
    b.appendChild(h('h3', '', 'Літопис'));
    b.appendChild(h('div', 'derived', [
      ['Найглибший рівень', pr.deepest ? `${pr.deepest} з ${DUNGEON.levels.length}` : '—'], ['Наглядачів повалено', pr.wardenKills], ['Пожирачів повалено', pr.bossKills],
      ['Відлуння (посилення світу)', pr.cycle], ['Загибелей', pr.deaths], ['Час у грі', fmtTime(pr.playTime)],
    ].map(([a, v]) => `<div><span>${a}</span><b>${v}</b></div>`).join('')));
    b.appendChild(h('h3', '', 'Збереження'));
    const row = h('div', 'btns left');
    const ex = h('button', 'btn sm', 'Код збереження');
    ex.onclick = () => this.showSaveCode();
    row.appendChild(ex);
    b.appendChild(row);
    b.appendChild(h('div', 'hint2', 'Прогрес зберігається в Притулку (відпочинок, крафт, повернення з походу) у цьому браузері. Код збереження — резервна копія, яку можна вставити на іншому пристрої.'));
  }
  showSaveCode() {
    const code = exportCode(game.profile);
    const p = this.panel('Код збереження');
    p.classList.add('small');
    const ta = h('textarea', 'code'); ta.value = code; ta.readOnly = true;
    p.body.appendChild(h('div', 'dtext', 'Скопіюйте цей код і збережіть. Його можна вставити в головному меню («Імпорт»).'));
    p.body.appendChild(ta);
    const row = h('div', 'btns');
    const c = h('button', 'btn', 'Копіювати');
    c.onclick = () => { ta.select(); navigator.clipboard && navigator.clipboard.writeText(code).then(() => (c.textContent = 'Скопійовано'), () => (c.textContent = 'Виділено — Ctrl+C')); };
    row.appendChild(c);
    const back = h('button', 'btn g', 'Назад'); back.onclick = () => this.openMenu('journal');
    row.appendChild(back);
    p.body.appendChild(row);
    this.open(p);
    ta.select();
  }

  // ---------- станції бази ----------
  openStation(kind) {
    const titles = { forge: ['Кузня', 'Руда й осколки → сильніше спорядження'], alchemy: ['Алхімічний стіл', 'Попелиця → зілля'], fire: ['Вогнище', 'Їжа дає ефект на весь наступний похід'], altar: ['Вівтар ритуалів', 'Осколки → тимчасова сила резонансу'] };
    const [t, sub] = titles[kind];
    const p = this.panel(t, sub);
    const render = () => {
      p.body.innerHTML = '';
      const pr = game.profile;
      p.body.appendChild(h('div', 'potline', `Сховище: ${Object.keys(RES).map((k) => `<span style="color:${RES[k].color}">${RES[k].icon} ${RES[k].name} ${pr.res[k]}</span>`).join(' · ')}`));
      for (const r of RECIPES[kind]) {
        let lvl = 0, extra = '';
        if (r.id === 'upW' || r.id === 'upA') {
          const it = itemById(pr, pr.equip[r.id === 'upW' ? 'weapon' : 'armor']);
          if (!it) continue;
          lvl = it.up;
          extra = `<small>${it.name} · рівень загартування ${it.up}</small>`;
        }
        if (r.id === 'heal') extra = `<small>У сумці: ${pr.potions.heal}</small>`;
        if (r.id === 'antidote') extra = `<small>У сумці: ${pr.potions.antidote}</small>`;
        if (r.id === 'meal' && pr.buffs.meal) extra = '<small>Ви вже ситі</small>';
        if (r.id === 'ritual' && pr.buffs.ritual) extra = '<small>Резонанс уже активний</small>';
        const cost = r.cost(lvl);
        const can = Object.entries(cost).every(([k, v]) => pr.res[k] >= v) && !(r.id === 'meal' && pr.buffs.meal) && !(r.id === 'ritual' && pr.buffs.ritual);
        const row = h('div', 'recipe', `<div><b>${r.name}</b><span>${r.desc}</span>${extra}</div><div class="cost">${resLine(cost, pr.res)}</div>`);
        const bt = h('button', 'btn sm', 'Створити');
        bt.disabled = !can;
        bt.onclick = () => {
          for (const [k, v] of Object.entries(cost)) pr.res[k] -= v;
          this.craft(r.id);
          sfx.pickup(); game.refreshStats(true); save(pr); render();
        };
        row.appendChild(bt);
        p.body.appendChild(row);
      }
    };
    render();
    this.open(p);
  }
  craft(id) {
    const pr = game.profile;
    if (id === 'upW') { itemById(pr, pr.equip.weapon).up++; notify('Зброю загартовано', 'gold'); }
    if (id === 'upA') { itemById(pr, pr.equip.armor).up++; notify('Броню укріплено', 'gold'); }
    if (id === 'heal') pr.potions.heal++;
    if (id === 'antidote') pr.potions.antidote++;
    if (id === 'meal') { pr.buffs.meal = true; notify('Ситість: +20 здоров\'я до кінця походу', 'green'); }
    if (id === 'ritual') { pr.buffs.ritual = true; notify('Резонанс: навички сильніші до кінця походу', 'purple'); }
  }
  restAtTent() {
    const P = game.player;
    P.hp = game.stats.maxHp; P.en = game.stats.maxEn; P.sta = game.stats.maxSta; P.poisonT = 0;
    const ok = save(game.profile);
    sfx.heal();
    notify(ok ? 'Ви відпочили. Гру збережено.' : 'Ви відпочили. Сховище браузера недоступне — використайте код збереження (Журнал).', 'green');
  }
  openMapBoard() {
    const pr = game.profile;
    const p = this.panel('Карта розломів', DUNGEON.name);
    const lv = DUNGEON.levels.map((l, i) => `<div class="lvl ${pr.deepest > i ? 'done' : ''}"><b>${i + 1}. ${l.name}</b><span>${l.ruleText}</span><small>${l.boss ? 'Головний бос: ' + ENEMIES[l.boss].name : l.miniboss ? 'Мінібос: ' + ENEMIES[l.miniboss].name : 'Вороги: ' + [...new Set(l.enemies)].map((e) => ENEMIES[e].name).join(', ')}</small></div>`).join('');
    p.body.appendChild(h('div', 'levels', lv));
    p.body.appendChild(h('div', 'dtext', `<b>Як працює похід.</b> Розлом — на північ від воріт. Кожен рівень генерується заново. Наприкінці рівня оберіть: спуститися глибше (більше здобичі, сильніші вороги) або активувати якір і повернутися з усім знайденим. Якщо загинете — втратите половину ресурсів і всі не доставлені предмети, але досвід і рівні залишаться.${pr.cycle ? `<br><br><b>Відлуння ${pr.cycle}:</b> після перемоги над Пожирачем вороги сильніші, а здобич багатша.` : ''}`));
    this.open(p);
  }
  showLore(k) {
    const pr = game.profile;
    const isNew = !pr.lore.includes(k);
    if (isNew) { pr.lore.push(k); gainXPSafe(40); }
    const o = LORE[k];
    this.dialog(o.title, `<p class="lorep">${o.text}</p>${isNew ? '<small class="newl">Новий запис у журналі · +40 досвіду</small>' : ''}`, [{ label: 'Далі', act: () => this.close() }]);
  }

  // ---------- переходи ----------
  confirmEnterDungeon() {
    const pr = game.profile;
    const tips = [];
    if (!pr.potions.heal) tips.push('У вас немає лікувальних зілль — зваріть їх на алхімічному столі.');
    if (!pr.buffs.meal && pr.res.meat >= 2) tips.push('Можна приготувати м\'ясо на вогнищі (Ситість).');
    if (pr.attrPts || pr.skillPts) tips.push('Є нерозподілені очки (Tab).');
    this.dialog(DUNGEON.name, `Рівень 1: <b>${DUNGEON.levels[0].name}</b>. ${DUNGEON.levels[0].ruleText}.<br><br>Все знайдене в данжі буде під ризиком, доки ви не повернетеся через якір.${tips.length ? '<ul class="tips">' + tips.map((t) => `<li>${t}</li>`).join('') + '</ul>' : ''}`, [
      { label: 'Увійти в розлом', act: () => { this.close(true); this.hooks.enterDungeon(); } },
      { label: 'Ще підготуюся', cls: 'g', act: () => this.close() },
    ]);
  }
  confirmDescend() {
    const W = game.world, next = DUNGEON.levels[W.depth];
    if (!next) return;
    const b = game.profile.bag;
    this.dialog(`Спуститися на рівень ${W.depth + 1}`, `<b>${next.name}</b><br>${next.ruleText}.<br><br>Зараз під ризиком: ${Object.keys(RES).map((k) => `<span style="color:${RES[k].color}">${RES[k].icon} ${b[k]}</span>`).join(' ')} і предметів: ${game.profile.items.filter((i) => !i.secured).length}.<br>Глибше — сильніші вороги й багатша здобич.`, [
      { label: 'Спуститися', act: () => { this.close(true); this.hooks.descend(); } },
      { label: 'Залишитися', cls: 'g', act: () => this.close() },
    ]);
  }
  confirmExtract(victory) {
    this.dialog(victory ? 'Перемога' : 'Якір повернення', victory ? 'Розлом стабілізувався. Повернутися до Притулку з усією здобиччю?' : 'Повернутися до Притулку з усім знайденим? Данж згенерується заново під час наступного походу.', [
      { label: 'Повернутися', act: () => { this.close(true); this.hooks.extract(victory); } },
      { label: 'Ще ні', cls: 'g', act: () => this.close() },
    ]);
  }
  showDeath() {
    const lost = this.hooks.computeDeathLoss();
    const p = this.panel('Ви загинули');
    p.classList.add('small', 'death');
    p.querySelector('.x').remove();
    p.body.appendChild(h('div', 'dtext', `Розлом забирає своє. Втрачено: ${Object.keys(RES).map((k) => `<span style="color:${RES[k].color}">${RES[k].icon} ${lost.res[k]}</span>`).join(' ')}${lost.items ? ` і предметів: ${lost.items}` : ''}.<br>Досвід, рівень і все в сховищі залишилися з вами.`));
    const row = h('div', 'btns');
    const bt = h('button', 'btn', 'Прокинутися в Притулку');
    bt.onclick = () => { this.close(true); this.hooks.respawn(); };
    row.appendChild(bt);
    p.body.appendChild(row);
    this.open(p);
  }
  openPause() {
    const p = this.panel('Пауза');
    p.classList.add('small');
    const vol = h('label', 'set', `Гучність <input type="range" min="0" max="1" step="0.05" value="${this.vol ?? 0.5}">`);
    vol.querySelector('input').oninput = (e) => { this.vol = +e.target.value; setVolume(this.vol); };
    const sens = h('label', 'set', `Чутливість миші <input type="range" min="0.3" max="2.5" step="0.1" value="${input.sens}">`);
    sens.querySelector('input').oninput = (e) => { input.sens = +e.target.value; };
    p.body.appendChild(vol); p.body.appendChild(sens);
    p.body.appendChild(h('div', 'dtext controls', this.controlsHtml()));
    const row = h('div', 'btns');
    const r = h('button', 'btn', 'Продовжити'); r.onclick = () => this.close();
    const m = h('button', 'btn g', 'Персонаж (Tab)'); m.onclick = () => this.openMenu();
    const q = h('button', 'btn g', 'У головне меню'); q.onclick = () => { this.close(true); this.hooks.toMenu(); };
    row.append(r, m, q);
    p.body.appendChild(row);
    this.open(p);
  }
  controlsHtml() {
    if (input.touch) return 'Лівий палець — рух (до краю — біг), правий — огляд. Кнопки: удар, блок, стрибок, постріл, навички 1–4, зілля, дія.';
    return `<b>WASD</b> рух · <b>Shift</b> біг · <b>Пробіл</b> стрибок · <b>Миша</b> камера<br><b>ЛКМ</b> удар (комбо ×3) · <b>ПКМ</b> блок / вчасно — парирування · <b>F</b> постріл осколком<br><b>1</b> Обмін місцями · <b>2</b> Ривок · <b>3</b> Невидимість · <b>4</b> Лікування · <b>Q</b> зілля<br><b>E</b> взаємодія · <b>Tab</b> персонаж · <b>Esc</b> пауза`;
  }
}

function gainXPSafe(n) { gainXP(n); }
