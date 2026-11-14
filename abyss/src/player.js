// Герой: рух, бій (комбо, парирування, постріл), чотири навички, стани.
import * as THREE from 'three';
import { game, notify } from './game.js';
import { input } from './input.js';
import { buildHero, buildHumanoid, M } from './models.js';
import { glowDot } from './tex.js';
import { clamp, dampAngle, angDiff, R, rr } from './util.js';
import { SKILLS } from './data.js';
import { stats, xpNeed, masteryLvl } from './state.js';
import { spawnProjectile, explosion } from './entities.js';
import { sfx } from './audio.js';

const V = THREE.Vector3;
const COMBO = [
  { dur: 0.44, hit: 0.46, mul: 1.0, sta: 10 },
  { dur: 0.44, hit: 0.46, mul: 1.12, sta: 10 },
  { dur: 0.66, hit: 0.52, mul: 1.75, sta: 16, heavy: true },
];

export function gainXP(n) {
  const p = game.profile;
  p.xp += n;
  while (p.xp >= xpNeed(p.level) && p.level < 30) {
    p.xp -= xpNeed(p.level);
    p.level++;
    p.attrPts += 3;
    p.skillPts += 1;
    sfx.level();
    notify(`Рівень ${p.level}! +3 очки характеристик, +1 очко навичок (Tab)`, 'gold');
    if (game.player) { game.refreshStats(); const P = game.player; P.hp = game.stats.maxHp; P.en = game.stats.maxEn; game.fx.ring(P.pos, 0xffd36a, 0.5, 4, 0.8); game.fx.burst(P.pos.clone().setY(P.pos.y + 1), 0xffd36a, 30, 5); }
  }
}

export class Player {
  constructor() {
    this.m = buildHero();
    this.root = this.m.root;
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    game.scene.add(this.root);
    this.pos = new V(); this.vel = new V(); this.knock = new V();
    this.vy = 0; this.yaw = 0; this.radius = 0.45;
    this.groundY = 0; this.grounded = true; this.jumps = 0;
    this.cds = { swap: 0, dash: 0, stealth: 0, heal: 0, shoot: 0 };
    this.dashCharges = 1;
    this.lantern = new THREE.PointLight(0xffc080, 0, 16, 1.4);
    game.scene.add(this.lantern);
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: 0xc08aff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
    this.marker.scale.setScalar(0.9); this.marker.visible = false;
    game.scene.add(this.marker);
    this.reset();
  }
  reset() {
    const s = game.stats;
    this.hp = s.maxHp; this.sta = s.maxSta; this.en = s.maxEn;
    this.dead = false; this.deadT = 0;
    this.atk = null; this.queued = false;
    this.blocking = false; this.blockStart = -9;
    this.counterT = 0; this.dashCrit = 0; this.rageT = 0;
    this.dash = null; this.invisible = 0; this.silent = false;
    this.hot = null; this.healZone = null; this.decoy && this.removeDecoy();
    this.decoy = null;
    this.poisonT = 0; this.tox = 0; this.immuneT = 0;
    this.lastHurt = -10; this.staT = 0; this.noiseT = 0; this.spikeT = 0;
    this.stunT = 0; this.invulT = 1.5;
    this.swapTarget = null;
    this.skillBlocked = false;
    this.knock.set(0, 0, 0);
    for (const k in this.cds) this.cds[k] = 0;
    this.dashCharges = game.profile.skills.dash >= 3 ? 2 : 1;
    this.setInvisVisual(false);
  }
  place(pos, yaw) {
    this.pos.copy(pos); this.yaw = yaw; this.vy = 0; this.vel.set(0, 0, 0);
    const g = game.world.ground(pos.x, pos.z);
    this.pos.y = g === null ? 0 : g;
    this.lastSafe = this.pos.clone();
  }

  get dashing() { return !!this.dash; }

  // ------------------------------------------------------------
  update(dt, cam) {
    const P = game.profile, S = game.stats, W = game.world;
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    if (this.dead) { this.deadT += dt; this.animate(dt, 0); return; }
    this.invulT = Math.max(0, this.invulT - dt);
    this.counterT = Math.max(0, this.counterT - dt);
    this.dashCrit = Math.max(0, this.dashCrit - dt);
    this.rageT = Math.max(0, this.rageT - dt);
    this.immuneT = Math.max(0, this.immuneT - dt);
    this.stunT = Math.max(0, this.stunT - dt);
    // заряди ривка
    const maxCh = P.skills.dash >= 3 ? 2 : 1;
    if (this.dashCharges < maxCh && this.cds.dash <= 0) { this.dashCharges++; if (this.dashCharges < maxCh) this.cds.dash = this.dashCdTime(); }

    // аура Наглядача блокує навички
    this.skillBlocked = game.enemies.some((e) => e.type === 'warden' && !e.dead && e.auraOff <= 0 && e.pos.distanceTo(this.pos) < e.def.aura);
    if (this.skillBlocked && this.invisible) this.breakStealth('Аура Наглядача розвіяла невидимість');

    // ---- рух ----
    const mv = input.move();
    const fwd = new V(Math.sin(cam.yaw), 0, Math.cos(cam.yaw));
    const right = new V(-Math.cos(cam.yaw), 0, Math.sin(cam.yaw));
    const wish = new V().addScaledVector(fwd, mv.y).addScaledVector(right, mv.x);
    const moving = wish.lengthSq() > 0.01;
    const sprint = input.is('sprint') && moving && this.sta > 5 && !this.atk && !this.blocking;
    let speed = sprint ? 7.8 : 4.8;
    if (this.invisible) speed *= 1 + (P.skills.stealth >= 2 ? 0.15 : 0) + S.stealthSpeed;
    if (this.atk) speed *= 0.25;
    if (this.blocking) speed *= 0.45;
    if (this.stunT > 0) speed = 0;
    const target = wish.multiplyScalar(speed);
    const accel = this.grounded ? 14 : 4;
    this.vel.x += (target.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (target.z - this.vel.z) * Math.min(1, accel * dt);

    if (sprint) {
      this.sta -= 16 * dt; this.staT = 0.6;
      this.noiseT -= dt;
      if (this.noiseT <= 0) {
        this.noiseT = 0.5;
        if (this.invisible && P.skills.stealth < 2) this.breakStealth('Біг надто гучний — невидимість порушено');
        else if (!this.invisible) game.noise(this.pos, 7);
      }
    }
    // поворот корпусу
    const combat = this.atk || this.blocking || this.cds.shoot > 0.2;
    if (combat) this.yaw = dampAngle(this.yaw, cam.yaw, 18, dt);
    else if (moving) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 12, dt);

    // ---- ривок ----
    if (this.dash) {
      this.dash.t -= dt;
      this.vel.copy(this.dash.dir).multiplyScalar(this.dash.speed);
      if (P.skills.dash >= 2) {
        for (const e of game.enemies) {
          if (e.dead || this.dash.hit.has(e) || e.def.static) continue;
          if (e.pos.distanceTo(this.pos) < e.radius + 1.0) { this.dash.hit.add(e); e.damage(S.dmg * 0.9 * S.skillPow, { from: this.pos, knock: this.dash.dir.clone().multiplyScalar(6) }); }
        }
      }
      if (Math.random() < 0.8) game.fx.trail(this.pos.clone().setY(this.pos.y + 1), 0x5ad1ff, 0.9, 0.3);
      if (this.dash.t <= 0) { this.dash = null; this.vel.multiplyScalar(0.3); if (P.skills.dash >= 3) this.dashCrit = 1.5; }
    }

    // ---- гравітація і стрибок ----
    const grav = W.rule === 'gravity' ? 11 : 26;
    if (input.hit('jump') && this.stunT <= 0) {
      if (this.grounded) { this.vy = 8.8; this.grounded = false; this.jumps = 1; sfx.step(); }
      else if (P.skills.dash >= 2 && this.jumps < 2) { this.vy = 8; this.jumps = 2; game.fx.ring(this.pos, 0x5ad1ff, 0.2, 1.5, 0.3); sfx.dash(); }
    }
    if (!this.dash) this.vy -= grav * dt;
    else this.vy = Math.max(this.vy, 0) * 0.5;

    // ---- інтеграція ----
    this.knock.multiplyScalar(Math.exp(-dt * 6));
    this.pos.x += (this.vel.x + this.knock.x) * dt;
    this.pos.z += (this.vel.z + this.knock.z) * dt;
    this.pos.y += this.vy * dt;
    W.collide(this.pos, this.radius);
    const g = W.ground(this.pos.x, this.pos.z);
    if (g === null) {
      this.grounded = false;
      this.groundY = -50;
      if (this.pos.y < -6) this.fellIn();
    } else {
      this.groundY = g;
      if (this.pos.y <= g) {
        if (!this.grounded && this.vy < -14 && W.rule !== 'gravity') this.dot((-this.vy - 14) * 2.5);
        this.pos.y = g; this.vy = 0; this.grounded = true; this.jumps = 0;
        if (!this.dash) this.lastSafe.copy(this.pos);
      } else if (this.pos.y > g + 0.05) this.grounded = false;
    }

    // ---- бій ----
    if (this.stunT <= 0) this.combat(dt, cam);
    // ---- навички ----
    if (this.stunT <= 0) {
      if (input.hit('s1')) this.useSkill('swap', cam);
      if (input.hit('s2')) this.useSkill('dash', cam, wish);
      if (input.hit('s3')) this.useSkill('stealth', cam);
      if (input.hit('s4')) this.useSkill('heal', cam);
      if (input.hit('potion')) this.drinkPotion();
    }
    this.swapTarget = this.findSwapTarget(cam);
    if (this.swapTarget && this.cds.swap <= 0) {
      this.marker.visible = true;
      this.marker.position.copy(this.swapTarget.pos).y += (this.swapTarget.headH || 1.5) + 0.6;
      this.marker.material.opacity = 0.6 + Math.sin(game.time * 8) * 0.3;
    } else this.marker.visible = false;

    // ---- стани ----
    if (this.invisible) {
      this.invisible -= dt;
      if (this.invisible <= 0) this.breakStealth('Невидимість розвіялась');
      for (const m of this.m.allMats) m.opacity = 0.14 + Math.sin(game.time * 6) * 0.05;
    }
    if (this.hot) {
      const h = Math.min(dt, this.hot.t) * this.hot.rate;
      this.hp = Math.min(S.maxHp, this.hp + h);
      this.hot.t -= dt;
      if (Math.random() < 0.3) game.fx.trail(this.pos.clone().add(new V(rr(-0.4, 0.4), rr(0.3, 1.8), rr(-0.4, 0.4))), 0x7dff9a, 0.3, 0.6);
      if (this.hot.t <= 0) this.hot = null;
    }
    if (this.healZone) {
      this.healZone.t -= dt;
      if (this.pos.distanceTo(this.healZone.pos) < 4) this.hp = Math.min(S.maxHp, this.hp + S.maxHp * 0.04 * dt);
      if (Math.random() < 0.4) game.fx.trail(this.healZone.pos.clone().add(new V(rr(-3.5, 3.5), 0.2, rr(-3.5, 3.5))), 0x7dff9a, 0.4, 1);
      if (this.healZone.t <= 0) { game.scene.remove(this.healZone.mesh); this.healZone = null; }
    }
    if (this.decoy) {
      this.decoy.t -= dt;
      this.decoy.obj.rotation.y += dt * 0.5;
      if (this.decoy.t <= 0) this.removeDecoy();
    }
    if (this.poisonT > 0) { this.poisonT -= dt; this.dot(4 * dt); }
    if (W.rule === 'poison' && this.immuneT <= 0) {
      if (W.nearPurifier(this.pos)) this.tox = Math.max(0, this.tox - 30 * dt);
      else this.tox = Math.min(100, this.tox + 2.6 * (1 - S.poisonRes) * dt);
      if (this.tox >= 100) this.dot(6 * dt);
    }
    if (W.kind === 'dungeon' && this.grounded && W.spikeAt(this.pos)) {
      this.spikeT -= dt;
      if (this.spikeT <= 0) { this.spikeT = 0.8; this.takeHit(18 + W.depth * 4, { pos: this.pos.clone().add(new V(0, -1, 0)) }, { unblockable: true, trap: true }); }
    }
    // регенерація
    if (game.time - this.lastHurt > 5) this.hp = Math.min(S.maxHp, this.hp + S.regenHp * dt);
    this.en = Math.min(S.maxEn, this.en + S.regenEn * dt);
    this.staT -= dt;
    if (this.staT <= 0 && !this.blocking) this.sta = Math.min(S.maxSta, this.sta + S.regenSta * dt);
    if (this.hp <= 0) this.die();

    // ліхтар
    const dark = W.rule === 'dark';
    this.lantern.intensity = W.kind === 'dungeon' ? (dark ? 30 : 34) : 0;
    this.lantern.distance = dark ? 12 : 22;
    this.lantern.decay = 1.25;
    this.lantern.position.set(this.pos.x, this.pos.y + 2.2, this.pos.z);

    this.animate(dt, Math.hypot(this.vel.x, this.vel.z) / 7.8);
  }

  // ------------------------------------------------------------
  combat(dt, cam) {
    const S = game.stats;
    // блок і парирування
    if (input.hit('block') && !this.atk && !this.dash) { this.blockStart = game.time; }
    this.blocking = input.is('block') && !this.atk && !this.dash && this.sta > 0;
    if (this.blocking) this.staT = 0.4;
    // атака
    if (input.hit('attack') && !this.dash) {
      if (!this.atk && this.sta >= 6) this.startSwing(0);
      else if (this.atk && this.atk.t > COMBO[this.atk.i].dur * 0.4 && this.atk.i < 2) this.queued = true;
    }
    if (this.atk) {
      const c = COMBO[this.atk.i];
      this.atk.t += dt;
      if (!this.atk.done && this.atk.t >= c.dur * c.hit) { this.atk.done = true; this.strike(c); }
      if (this.atk.t >= c.dur) {
        if (this.queued && this.sta >= 6) { this.startSwing(this.atk.i + 1); }
        else this.atk = null;
        this.queued = false;
      }
    }
    // постріл осколком
    if (input.hit('shoot') && this.cds.shoot <= 0 && !this.dash) {
      if (this.en < 10) { sfx.deny(); game.ui.flashBar('en'); }
      else this.shoot(cam);
    }
  }
  startSwing(i) {
    const c = COMBO[i];
    this.atk = { i, t: 0, done: false };
    this.sta -= c.sta; this.staT = 0.7;
    this.yaw = game.camYaw;
    sfx.swing();
  }
  strike(c) {
    const S = game.stats, P = game.profile, W = game.world;
    const dir = new V(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.vel.addScaledVector(dir, c.heavy ? 5 : 2.5);
    let hits = 0;
    const ambush = this.invisible > 0;
    for (const e of game.enemies) {
      if (e.dead) continue;
      const to = e.pos.clone().sub(this.pos); const dy = to.y; to.y = 0;
      const d = to.length();
      const reach = 2.4 + e.radius + (c.heavy ? 0.4 : 0);
      if (d > reach || Math.abs(dy) > (e.headH || 2) + 0.5) continue;
      if (d > 0.6 && to.normalize().dot(dir) < (e.radius > 2 ? 0.1 : 0.42)) continue;
      let crit = R() < S.crit || this.counterT > 0 || this.dashCrit > 0;
      let mul = c.mul * (this.rageT > 0 ? 1.25 : 1);
      if (ambush) { mul *= P.skills.stealth >= 3 ? 3 : 1.5; crit = true; }
      const dealt = e.damage(S.dmg * mul, { from: this.pos, crit, heavy: c.heavy, element: S.element, knock: dir.clone().multiplyScalar(c.heavy ? 7 : 3) });
      if (dealt && S.lifesteal) this.hp = Math.min(S.maxHp, this.hp + dealt * S.lifesteal);
      hits++;
    }
    for (const pr of game.props) if (pr.kind === 'crystal' && !pr.gone && pr.pos.distanceTo(this.pos) < 2.6) { pr.ignite(0.6); hits++; }
    if (hits) {
      sfx[this.counterT > 0 || ambush ? 'crit' : 'hit']();
      game.ui.shake(c.heavy ? 0.25 : 0.12);
      game.hitstop = c.heavy ? 0.07 : 0.035;
      this.counterT = 0; this.dashCrit = 0;
    } else if (W.kind === 'dungeon') W.hitSecret(this.pos, dir);
    game.noise(this.pos, 8);
    if (ambush) {
      if (P.skills.stealth >= 3) { this.invisible = Math.min(this.invisible, 1.2); notify('Удар із тіні ×3!', 'purple'); }
      else this.breakStealth('Атака з невидимості!');
    }
  }
  shoot(cam) {
    const S = game.stats;
    this.en -= 10; this.cds.shoot = 0.45;
    const from = this.pos.clone().add(new V(0, 1.45, 0)).addScaledVector(new V(-Math.cos(cam.yaw), 0, Math.sin(cam.yaw)), 0.4);
    const aimPt = cam.camPos.clone().addScaledVector(cam.dir, 45);
    // наведення на ворога під прицілом
    let best = null, bd = 1e9;
    for (const e of game.enemies) {
      if (e.dead) continue;
      const c = e.pos.clone().setY(e.pos.y + e.headH * 0.6);
      const rel = c.clone().sub(cam.camPos);
      const along = rel.dot(cam.dir);
      if (along < 2 || along > 45) continue;
      const perp = rel.addScaledVector(cam.dir, -along).length();
      if (perp < e.radius + 0.9 && along < bd) { bd = along; best = c; }
    }
    const aim = best || aimPt;
    const vel = aim.clone().sub(from).normalize().multiplyScalar(40);
    const crit = R() < S.crit || this.counterT > 0;
    let dmg = S.dmg * 0.7 * S.skillPow;
    if (this.invisible) { dmg *= game.profile.skills.stealth >= 3 ? 3 : 1.5; }
    spawnProjectile({ pos: from, vel, owner: 'player', dmg, crit, color: 0x6ff3ff, size: 0.35, element: S.element, life: 1.6 });
    sfx.shoot();
    this.yaw = cam.yaw;
    game.noise(this.pos, 10);
    if (this.invisible) { if (game.profile.skills.stealth >= 3) this.invisible = Math.min(this.invisible, 1.2); else this.breakStealth('Постріл видав вас'); }
  }

  // ------------------------------------------------------------
  findSwapTarget(cam) {
    const P = game.profile, W = game.world;
    const range = P.skills.swap >= 2 ? 28 : 20;
    let best = null, bs = 1e9;
    const cands = game.enemies.filter((e) => e.canSwap()).concat(game.props.filter((p) => p.kind === 'crystal' && p.canSwap()));
    for (const t of cands) {
      const d = t.pos.distanceTo(this.pos);
      if (d > range || d < 1.5) continue;
      const c = t.pos.clone().setY(t.pos.y + (t.headH || 1.5) * 0.5);
      const rel = c.clone().sub(cam.camPos);
      const along = rel.dot(cam.dir);
      if (along < 1) continue;
      const perp = rel.addScaledVector(cam.dir, -along).length();
      const tol = (t.radius || 0.5) + 0.6 + along * 0.03;
      if (perp > tol) continue;
      if (W.kind === 'dungeon' && !W.los(this.pos, t.pos)) {
        if (P.skills.swap < 2 || W.wallThickness(this.pos, t.pos) > 2.1) continue;
      }
      const s = perp / tol + along * 0.01;
      if (s < bs) { bs = s; best = t; }
    }
    return best;
  }

  dashCdTime() { const S = game.stats; return SKILLS.dash.cd * (1 - S.dashCd) * (1 - masteryLvl(game.profile, 'dash') * 0.02); }

  useSkill(k, cam, wish) {
    const P = game.profile, S = game.stats, def = SKILLS[k], W = game.world;
    const rank = P.skills[k];
    const mpow = 1 + masteryLvl(P, k) * 0.03;
    const pow = S.skillPow * mpow;
    const cdMul = 1 - masteryLvl(P, k) * 0.02;
    if (k === 'stealth' && this.invisible) { this.breakStealth('Ви вийшли з невидимості'); return; }
    if (k === 'dash' ? this.dashCharges <= 0 : this.cds[k] > 0) { sfx.deny(); game.ui.flashSkill(k); return; }
    if (this.skillBlocked && (k === 'swap' || k === 'stealth')) { sfx.deny(); notify('Аура Наглядача блокує цю навичку', 'red'); return; }
    if (this.en < def.cost) { sfx.deny(); game.ui.flashBar('en'); notify('Бракує енергії', 'red'); return; }

    if (k === 'swap') {
      const t = this.swapTarget;
      if (!t) {
        const big = game.enemies.find((e) => e.type === 'devourer' && !e.dead && e.pos.distanceTo(this.pos) < 30);
        notify(big ? 'Пожирач занадто великий для обміну. Цільтеся в ворогів або кристали' : 'Немає цілі для обміну (наведіть приціл на ворога чи кристал)', 'red');
        sfx.deny(); return;
      }
      const a = this.pos.clone(), b = t.pos.clone();
      const aFloor = W.ground(a.x, a.z);
      this.pos.copy(b); this.vy = 0;
      t.pos.copy(a);
      if (t.vy !== undefined) t.vy = 0;
      if (t.knock) t.knock.set(0, 0, 0);
      game.fx.beam(a.clone().setY(a.y + 1), b.clone().setY(b.y + 1), 0xc08aff, 0.35, 0.12);
      game.fx.burst(a.clone().setY(a.y + 1), 0xb46bff, 22, 5);
      game.fx.burst(b.clone().setY(b.y + 1), 0xb46bff, 22, 5);
      sfx.swap();
      if (t.kind === 'crystal') { t.ignite(1.2); notify('Кристал нестабільний — 1 секунда!', 'purple'); }
      else {
        t.alert = true;
        if (rank >= 2) t.stun = Math.max(t.stun, 1.5);
        if (aFloor === null) notify('Ворог над прірвою!', 'purple');
        if (rank >= 3) {
          game.fx.ring(a, 0xc08aff, 0.3, 3.8, 0.4);
          for (const e of game.enemies) if (!e.dead && e.pos.distanceTo(a) < 3.8) e.damage(28 * pow, { from: b, heavy: true });
        }
      }
      this.cds.swap = def.cd * (1 - S.swapCd) * cdMul;
    } else if (k === 'dash') {
      let dir = wish && wish.lengthSq() > 0.01 ? wish.clone().normalize() : new V(Math.sin(cam.yaw), 0, Math.cos(cam.yaw));
      this.dash = { t: 0.22, dir, speed: 8.5 / 0.22, hit: new Set() };
      this.atk = null;
      this.dashCharges--;
      if (this.cds.dash <= 0) this.cds.dash = this.dashCdTime();
      sfx.dash();
      game.fx.burst(this.pos.clone().setY(this.pos.y + 1), 0x5ad1ff, 12, 3);
    } else if (k === 'stealth') {
      this.invisible = def.duration;
      this.silent = rank >= 2;
      this.setInvisVisual(true);
      sfx.stealth();
      game.fx.burst(this.pos.clone().setY(this.pos.y + 1), 0x9be0c8, 26, 3, 0.8);
      for (const e of game.enemies) if (e.alert && !e.isBoss) { e.lastSeen = this.pos.clone(); e.lostT = 3; }
      if (rank >= 3) this.spawnDecoy();
      notify('Невидимість: до 10 хв. Атака, шкода чи шум її порушать', 'blue');
    } else if (k === 'heal') {
      const mul = (W.rule === 'dark' ? 0.5 : 1) * pow * (1 + S.healPow);
      this.hot = { t: 4, rate: (S.maxHp * 0.35 * mul) / 4 };
      this.poisonT = 0; this.tox = 0;
      if (rank >= 2) { this.hp = Math.min(S.maxHp, this.hp + S.maxHp * 0.15 * mul); this.rageT = 6; }
      if (rank >= 3) {
        if (this.healZone) game.scene.remove(this.healZone.mesh);
        const mesh = new THREE.Mesh(new THREE.RingGeometry(3.7, 4, 40), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
        mesh.rotation.x = -Math.PI / 2; mesh.position.copy(this.pos).y += 0.08;
        game.scene.add(mesh);
        this.healZone = { pos: this.pos.clone(), t: 8, mesh };
      }
      sfx.heal();
      game.fx.ring(this.pos, 0x7dff9a, 0.3, 2.5, 0.6);
      this.cds.heal = def.cd * cdMul;
    }
    if (k !== 'stealth' || true) { this.en -= def.cost; P.mastery[k]++; }
    const ml = masteryLvl(P, k);
    if (P.mastery[k] === 3 * ml * ml && ml > 0) notify(`Майстерність «${def.name}»: ${ml}`, 'blue');
  }

  spawnDecoy() {
    const ghost = buildHumanoid({ cloak: true, clothMat: new THREE.MeshBasicMaterial({ color: 0x9be0c8, transparent: true, opacity: 0.35 }) });
    ghost.root.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ color: 0x9be0c8, transparent: true, opacity: 0.35, depthWrite: false }); });
    ghost.root.position.copy(this.pos);
    ghost.root.rotation.y = this.yaw;
    game.scene.add(ghost.root);
    this.decoy = { pos: this.pos.clone(), t: 6, obj: ghost.root };
  }
  removeDecoy() { if (this.decoy) { game.scene.remove(this.decoy.obj); game.fx.burst(this.decoy.pos.clone().setY(1), 0x9be0c8, 14, 3); } this.decoy = null; }

  setInvisVisual(on) {
    for (const m of this.m.allMats) {
      m.transparent = on ? true : m.userData.baseTransparent;
      m.opacity = on ? 0.15 : m.userData.baseOpacity;
      m.depthWrite = !on;
      m.needsUpdate = true;
    }
  }
  breakStealth(msg) {
    if (!this.invisible) return;
    this.invisible = 0;
    this.setInvisVisual(false);
    this.cds.stealth = SKILLS.stealth.cd * (1 - masteryLvl(game.profile, 'stealth') * 0.02);
    if (msg) notify(msg, 'blue');
  }

  drinkPotion() {
    const P = game.profile, S = game.stats;
    if ((this.poisonT > 0 || this.tox > 40) && P.potions.antidote > 0) {
      P.potions.antidote--; this.poisonT = 0; this.tox = 0; this.immuneT = 60;
      sfx.heal(); notify('Антидот: імунітет до отрути на 60 с', 'green'); return;
    }
    if (P.potions.heal <= 0) { sfx.deny(); notify('Немає лікувальних зілль (зваріть на базі)', 'red'); return; }
    if (this.hp >= S.maxHp) { notify('Здоров\'я повне', 'red'); return; }
    P.potions.heal--;
    this.hp = Math.min(S.maxHp, this.hp + S.maxHp * 0.45 * (game.world.rule === 'dark' ? 0.5 : 1));
    sfx.heal();
    game.fx.burst(this.pos.clone().setY(this.pos.y + 1), 0xff5a8a, 14, 2);
  }

  // ------------------------------------------------------------
  takeHit(dmg, src, o = {}) {
    if (this.dead || this.invulT > 0) return;
    const S = game.stats;
    if (this.dash) { game.fx.number(this.pos.clone().setY(this.pos.y + 2), 'УХИЛЕННЯ', '#5ad1ff'); return; }
    const from = src.pos || this.pos;
    const to = from.clone().sub(this.pos); to.y = 0;
    const front = to.lengthSq() < 0.01 || to.normalize().dot(new V(Math.sin(this.yaw), 0, Math.cos(this.yaw))) > 0.2;
    if (this.blocking && front && !o.unblockable) {
      if (o.parryable && game.time - this.blockStart < 0.24) {
        sfx.parry();
        if (src.stun !== undefined) { src.stun = Math.max(src.stun, src.isBoss ? 1.6 : 1.8); src.state = 'stagger'; }
        this.counterT = 2;
        game.fx.burst(this.pos.clone().add(new V(0, 1.4, 0)).addScaledVector(to, 0.8), 0xffffff, 20, 6);
        game.fx.number(this.pos.clone().setY(this.pos.y + 2.2), 'ПАРИРУВАННЯ!', '#ffffff', true);
        game.hitstop = 0.12;
        return;
      }
      sfx.block();
      dmg *= 0.3;
      this.sta -= dmg * 2.5 + 8; this.staT = 0.8;
      if (this.sta <= 0) { this.sta = 0; this.stunT = 0.8; this.blocking = false; notify('Захист пробито!', 'red'); }
    }
    dmg *= S.defMul;
    this.hp -= dmg;
    this.lastHurt = game.time;
    if (o.poison && this.immuneT <= 0) this.poisonT = Math.max(this.poisonT, o.poison * (1 - S.poisonRes));
    if (o.knock) this.knock.copy(o.knock);
    if (this.invisible) this.breakStealth('Поранення порушило невидимість');
    sfx.hurt();
    game.ui.hurt(dmg / S.maxHp, from);
    game.ui.shake(Math.min(0.5, 0.15 + dmg / 60));
    game.fx.number(this.pos.clone().setY(this.pos.y + 2), '-' + Math.round(dmg), '#ff5a4a');
    if (this.hp <= 0) this.die();
  }
  dot(amount) {
    if (this.dead || this.invulT > 0) return;
    this.hp -= amount * game.stats.defMul;
    this.lastHurt = game.time;
    if (this.hp <= 0) this.die();
  }
  fellIn() {
    const S = game.stats;
    sfx.fall();
    this.hp -= S.maxHp * 0.2;
    notify('Ви впали в прірву! −20% здоров\'я', 'red');
    if (this.hp <= 0) { this.die(); return; }
    this.pos.copy(this.lastSafe); this.vy = 0; this.vel.set(0, 0, 0);
    this.invulT = 1;
  }
  die() {
    if (this.dead) return;
    this.dead = true; this.hp = 0; this.deadT = 0;
    this.breakStealth();
    this.atk = null; this.dash = null; this.blocking = false;
    sfx.hurt(); sfx.fall();
    setTimeout(() => game.ui.showDeath(), 1800);
  }

  // ------------------------------------------------------------
  animate(dt, mv) {
    const m = this.m;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.phase = (this.phase || 0) + dt * (5 + mv * 7);
    const t = this.phase;
    if (this.dead) {
      const k = Math.min(1, this.deadT * 2);
      m.body.rotation.x = -k * 1.45; m.body.position.y = -k * 0.75;
      return;
    }
    m.body.rotation.x = 0;
    const air = !this.grounded;
    const s = Math.sin(t);
    m.legL.rotation.x = air ? -0.7 : -s * 0.8 * mv;
    m.legR.rotation.x = air ? 0.3 : s * 0.8 * mv;
    m.shinL.rotation.x = air ? 1.1 : Math.max(0, s) * 1.1 * mv + 0.05;
    m.shinR.rotation.x = air ? 0.5 : Math.max(0, -s) * 1.1 * mv + 0.05;
    m.body.position.y = air ? 0 : Math.abs(Math.cos(t)) * 0.06 * mv - 0.02;
    m.torso.rotation.x = 0.08 + mv * 0.2;
    m.torso.rotation.y = 0;
    m.armL.rotation.set(s * 0.6 * mv, 0, 0.12);
    m.foreL.rotation.x = -0.3 - mv * 0.4;
    m.armR.rotation.set(-s * 0.5 * mv - 0.2, 0, -0.15);
    m.foreR.rotation.x = -0.5;
    m.head.rotation.x = -0.08;
    if (this.cloakAnim === undefined) this.cloakAnim = 0;
    m.cloak.rotation.x = -0.1 - mv * 0.45 - (air ? 0.4 : 0) + Math.sin(game.time * 3) * 0.03;
    if (this.blocking) {
      m.armR.rotation.set(-1.4, 0.6, -0.6); m.foreR.rotation.x = -1.2;
      m.armL.rotation.set(-1.2, -0.4, 0.4); m.foreL.rotation.x = -1.3;
      m.torso.rotation.x = 0.2;
    }
    if (this.atk) {
      const c = COMBO[this.atk.i], k = this.atk.t / c.dur;
      const wind = Math.min(1, k / c.hit), str = clamp((k - c.hit) / 0.25, 0, 1);
      if (this.atk.i === 0) {
        m.armR.rotation.set(-0.3 - wind * 2.2 + str * 2.6, 0, -0.4 - wind * 0.3 + str * 0.8);
        m.torso.rotation.y = wind * 0.5 - str * 0.9;
      } else if (this.atk.i === 1) {
        m.armR.rotation.set(-1.4, 0, -1.3 + wind * 0.2 - str * 0.2);
        m.armR.rotation.y = -wind * 0.6 + str * 1.6;
        m.torso.rotation.y = -wind * 0.6 + str * 1.1;
      } else {
        m.armR.rotation.set(-0.4 - wind * 2.6 + str * 2.9, 0, -0.15);
        m.armL.rotation.set(-0.4 - wind * 2.4 + str * 2.6, 0, 0.15);
        m.torso.rotation.x = -wind * 0.25 + str * 0.5;
        m.legL.rotation.x = -0.5 * str; m.shinR.rotation.x = 0.6 * str;
      }
      m.foreR.rotation.x = -0.25;
    }
    if (this.cds.shoot > 0.25) { m.armL.rotation.set(-1.55, 0, 0.1); m.foreL.rotation.x = 0; }
    if (this.dash) { m.torso.rotation.x = 0.6; m.legL.rotation.x = -1.2; m.shinL.rotation.x = 1.6; m.legR.rotation.x = 0.6; m.shinR.rotation.x = 1.0; m.cloak.rotation.x = -1; }
    const rune = m.sword.userData.rune;
    rune.material.emissiveIntensity = this.counterT > 0 || this.dashCrit > 0 ? 6 : this.rageT > 0 ? 4 : 2.5;
  }
}
