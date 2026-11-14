// Вороги з ШІ, боси, снаряди, лут, нестабільні кристали, ресурси.
import * as THREE from 'three';
import { game, addInteract, removeInteract, notify } from './game.js';
import { ENEMIES, ELEMENTS, LORE } from './data.js';
import * as Mdl from './models.js';
import { glowDot } from './tex.js';
import { clamp, rr, ri, R, angDiff, dampAngle, pick, lerp } from './util.js';
import { rollItem, legendary, rarityColor } from './state.js';
import { sfx } from './audio.js';
import { gainXP } from './player.js';

const V = THREE.Vector3;
const tmp = new V();

ENEMIES.node = { name: 'Вузол резонансу', hp: 90, dmg: 0, speed: 0, range: 0, xp: 25, radius: 0.8, shards: [1, 2], drop: 0, static: true };

// ---------------- Вороги ----------------
export class Enemy {
  constructor(type, x, z, o = {}) {
    this.type = type;
    this.def = ENEMIES[type];
    const lvl = o.level || 1;
    this.lvl = lvl;
    const mul = 1 + (lvl - 1) * (o.boss ? 0.12 : 0.24);
    this.maxHp = Math.round(this.def.hp * mul);
    this.hp = this.maxHp;
    this.dmg = this.def.dmg * (1 + (lvl - 1) * 0.16);
    this.radius = this.def.radius;
    this.isBoss = !!o.boss;
    const g = game.world ? null : null;
    this.pos = new V(x, 0, z);
    this.vy = 0;
    this.yaw = rr(0, 6.28);
    this.home = o.home || this.pos.clone();
    this.state = 'idle'; this.t = 0; this.atkCd = rr(0.5, 1.5);
    this.alert = false; this.lostT = 0; this.lastSeen = null;
    this.stun = 0; this.slow = 0; this.burn = 0; this.poison = 0; this.flinch = 0;
    this.phase = rr(0, 6); this.moving = 0;
    this.dead = false; this.deadT = 0;
    this.wander = null; this.wanderT = 0;
    this.knock = new V();
    const build = { husk: Mdl.buildHusk, hound: Mdl.buildHound, spitter: Mdl.buildSpitter, warden: Mdl.buildWarden, devourer: Mdl.buildDevourer, node: buildNode }[type];
    this.m = build();
    this.root = this.m.root;
    game.scene.add(this.root);
    this.root.traverse((c) => { if (c.isMesh) c.castShadow = true; });
    // мітка-попередження (атака готується)
    this.warn = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    this.warn.scale.setScalar(this.isBoss ? 3 : 1.2);
    game.scene.add(this.warn);
    this.headH = { husk: 1.9, hound: 1.3, spitter: 1.9, warden: 3.3, devourer: 6.5, node: 2.6 }[type];
    if (!this.isBoss && !this.def.static) {
      this.bar = new THREE.Group();
      const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthTest: false }));
      bg.center.set(0, 0.5); bg.scale.set(1.0, 0.09, 1); bg.position.x = -0.5;
      const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xd8413a, depthTest: false }));
      fg.center.set(0, 0.5); fg.scale.set(1.0, 0.07, 1); fg.position.x = -0.5;
      bg.renderOrder = 10; fg.renderOrder = 11;
      this.bar.add(bg, fg); this.barFill = fg;
      this.bar.visible = false;
      game.scene.add(this.bar);
    }
    if (type === 'warden') { this.auraOff = 0; this.pattern = 0; this.charge = null; }
    if (type === 'devourer') { this.bossPhase = 1; this.pattern = 0; this.coreOpen = 0; this.invuln = false; this.nodes = []; this.summonT = 0; this.voidT = 6; }
    this.root.position.copy(this.pos);
  }

  get alive() { return !this.dead; }
  canSwap() {
    if (this.dead || this.type === 'devourer' || this.type === 'node') return false;
    if (this.type === 'warden') return this.state === 'stagger';
    return true;
  }

  dispose() {
    game.scene.remove(this.root); game.scene.remove(this.warn);
    if (this.bar) game.scene.remove(this.bar);
  }

  facingDot(p) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, l = Math.hypot(dx, dz) || 1;
    return (Math.sin(this.yaw) * dx + Math.cos(this.yaw) * dz) / l;
  }

  update(dt) {
    const P = game.player, W = game.world;
    if (this.dead) {
      this.deadT += dt;
      this.root.position.y -= dt * (this.fell ? 9 : 0.6);
      this.root.rotation.z = Math.min(1.4, this.deadT * 3) * (this.type === 'hound' ? 1 : 0.6);
      if (this.deadT > (this.fell ? 1.2 : 2.2)) { this.dispose(); this.removed = true; }
      return;
    }
    this.phase += dt;
    // стани
    if (this.burn > 0) { this.burn -= dt; this.dotT = (this.dotT || 0) + dt; }
    if (this.poison > 0) { this.poison -= dt; this.dotT = (this.dotT || 0) + dt; }
    if (this.dotT > 0.5) {
      this.dotT = 0;
      const d = (this.burn > 0 ? 5 : 0) + (this.poison > 0 ? 3.5 : 0);
      if (d) this.damage(d * (1 + (game.stats ? game.stats.skillPow - 1 : 0)), { dot: true, color: this.burn > 0 ? '#ff8a40' : '#9dff3a' });
      if (this.dead) return;
    }
    if (this.slow > 0) this.slow -= dt;
    if (this.flinch > 0) this.flinch -= dt;
    if (this.type === 'warden' && this.auraOff > 0) this.auraOff -= dt;

    // падіння (після обміну або поштовху над прірвою)
    const gy = W.ground(this.pos.x, this.pos.z);
    if (gy === null) {
      this.vy -= 28 * dt;
      this.pos.y += this.vy * dt;
      this.pos.addScaledVector(this.knock, dt);
      if (this.pos.y < -7) { this.die({ fell: true }); return; }
      this.syncModel(dt);
      return;
    }
    if (this.pos.y > gy + 0.01 || this.vy > 0) { this.vy -= 28 * dt; this.pos.y = Math.max(gy, this.pos.y + this.vy * dt); if (this.pos.y <= gy) this.vy = 0; }
    else this.pos.y = gy;
    if (this.knock.lengthSq() > 0.01) { this.pos.addScaledVector(this.knock, dt); this.knock.multiplyScalar(Math.exp(-dt * 8)); W.collide(this.pos, this.radius, false); }

    if (this.def.static) { this.syncModel(dt); return; }
    if (this.type === 'devourer') this.bossPhases(dt);
    if (this.stun > 0) { this.stun -= dt; this.state = 'stagger'; this.t = 0; this.syncModel(dt); return; }

    // сприйняття
    const target = this.pickTarget(P, W);
    const dist = target ? Math.hypot(target.x - this.pos.x, target.z - this.pos.z) : 1e9;

    const spMul = (this.slow > 0 ? 0.6 : 1) * (this.enraged ? 1.3 : 1);
    let move = null, speed = this.def.speed * spMul;
    this.t += dt;
    this.atkCd -= dt;
    switch (this.state) {
      case 'idle': {
        if (this.alert) { this.state = 'chase'; break; }
        this.wanderT -= dt;
        if (this.wanderT <= 0) { this.wanderT = rr(2, 5); this.wander = R() < 0.6 ? this.home.clone().add(new V(rr(-6, 6), 0, rr(-6, 6))) : null; }
        if (this.wander && this.pos.distanceTo(this.wander) > 0.8) { move = this.dirTo(this.wander); speed *= 0.3; }
        break;
      }
      case 'chase': {
        if (!this.alert) { this.state = 'idle'; break; }
        if (!target) break;
        const range = this.def.range;
        if (this.type === 'spitter') {
          if (dist < this.def.prefer - 3) { move = this.dirTo(target).multiplyScalar(-1); }
          else if (dist > this.def.prefer + 2 || !this.seen) move = this.dirTo(target, true);
          if (this.seen && dist < range && this.atkCd <= 0) this.beginAttack('spit');
        } else if (this.type === 'warden') {
          if (this.seen && this.atkCd <= 0) {
            if (dist < 3.8) this.beginAttack(this.pattern++ % 3 === 2 ? 'slam' : 'bash');
            else if (dist > 7 && dist < 16 && R() < 0.6) this.beginAttack('charge');
            else move = this.dirTo(target, true);
          } else move = this.dirTo(target, true);
          if (dist < 2.6) move = null;
        } else if (this.type === 'devourer') {
          this.bossThink(dt, target, dist);
          if (this.state === 'chase' && dist > 6) move = this.dirTo(target, true);
        } else {
          if (dist > range * 0.8 || !this.seen) move = this.dirTo(target, true);
          if (this.seen && dist < range * (this.type === 'hound' ? 1.6 : 0.95) && this.atkCd <= 0) this.beginAttack(this.type === 'hound' ? 'lunge' : 'claw');
        }
        // повернення додому у відкритому світі
        if (W.kind === 'over' && this.pos.distanceTo(this.home) > 45) { this.alert = false; this.state = 'idle'; this.wander = this.home.clone(); }
        break;
      }
      case 'windup': {
        if (target) this.yaw = dampAngle(this.yaw, Math.atan2(target.x - this.pos.x, target.z - this.pos.z), this.type === 'devourer' ? 2.5 : 6, dt);
        const wu = this.def.windup * (this.enraged ? 0.75 : 1) * (this.atk === 'slam' ? 1.4 : this.atk === 'charge' ? 1.1 : 1);
        this.warn.material.opacity = (this.t / wu) * 0.9;
        if (this.flinch > 0 && !this.isBoss) { this.state = 'chase'; this.warn.material.opacity = 0; break; }
        if (this.t >= wu) { this.warn.material.opacity = 0; this.performAttack(P, W, target); }
        break;
      }
      case 'lunge': {
        const sp = 15;
        move = new V(Math.sin(this.yaw), 0, Math.cos(this.yaw)); speed = sp;
        if (!this.hitDone && P.pos.distanceTo(this.pos) < 1.6 + P.radius) { this.hitDone = true; P.takeHit(this.dmg, this, { parryable: true }); }
        if (this.t > 0.28) { this.state = 'recover'; this.t = 0; }
        break;
      }
      case 'charge': {
        move = new V(Math.sin(this.yaw), 0, Math.cos(this.yaw)); speed = 12;
        if (!this.hitDone && P.pos.distanceTo(this.pos) < 2.2 + P.radius) {
          this.hitDone = true;
          P.takeHit(this.dmg * 1.2, this, { parryable: false, knock: move.clone().multiplyScalar(12) });
        }
        const before = this.pos.clone();
        this.pos.addScaledVector(move, speed * dt);
        W.collide(this.pos, this.radius, true);
        const moved = this.pos.distanceTo(before);
        if (moved < speed * dt * 0.4) {
          // врізався в стіну — приголомшений і вразливий
          this.state = 'stagger'; this.t = 0; this.stun = 2.8; game.ui.shake(0.5); sfx.slam();
          game.fx.burst(this.pos.clone().add(new V(0, 2, 0)), 0xffd060, 20, 6);
          notify('Наглядач оглушений — зайдіть зі спини!', 'gold');
          move = null;
        } else if (this.t > 1.4) { this.state = 'recover'; this.t = 0; }
        move = null; speed = 0;
        break;
      }
      case 'recover': {
        const rec = this.def.recover * (this.enraged ? 0.7 : 1) * (this.atk === 'spit' ? 0.5 : 1);
        if (this.t > rec) { this.state = 'chase'; this.t = 0; }
        break;
      }
      case 'stagger': { if (this.t > 0.3 && this.stun <= 0) { this.state = 'chase'; this.t = 0; } break; }
      case 'open': {
        // бос: паща відкрита, ядро вразливе
        this.coreOpen = 1;
        if (this.t > 2.6) { this.coreOpen = 0; this.state = 'chase'; this.t = 0; }
        break;
      }
    }

    // рух
    if (move && move.lengthSq() > 0) {
      move.normalize();
      // розштовхування з іншими ворогами
      for (const o of game.enemies) {
        if (o === this || o.dead || o.def.static) continue;
        const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz), m = this.radius + o.radius;
        if (d < m && d > 0.01) { move.x += (dx / d) * 0.8; move.z += (dz / d) * 0.8; }
      }
      move.normalize();
      this.pos.x += move.x * speed * dt;
      this.pos.z += move.z * speed * dt;
      if (this.state !== 'lunge') this.yaw = dampAngle(this.yaw, Math.atan2(move.x, move.z), this.type === 'devourer' ? 2 : 8, dt);
      this.moving = Math.min(1, speed / Math.max(1, this.def.speed));
    } else this.moving = Math.max(0, this.moving - dt * 4);
    if (this.state === 'lunge') { this.pos.addScaledVector(new V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 0); }
    W.collide(this.pos, this.radius, true);
    if (this.type === 'devourer' && W.arenaC) {
      const dx = this.pos.x - W.arenaC.x, dz = this.pos.z - W.arenaC.z, d = Math.hypot(dx, dz), lim = W.arenaR - this.radius - 0.5;
      if (d > lim) { this.pos.x = W.arenaC.x + (dx / d) * lim; this.pos.z = W.arenaC.z + (dz / d) * lim; }
    }
    // контакт з гравцем — не проходити крізь
    if (!P.dead && !P.dashing) {
      const dx = P.pos.x - this.pos.x, dz = P.pos.z - this.pos.z, d = Math.hypot(dx, dz), m = this.radius + P.radius;
      if (d < m && d > 0.01 && Math.abs(P.pos.y - this.pos.y) < 2) { P.pos.x = this.pos.x + (dx / d) * m; P.pos.z = this.pos.z + (dz / d) * m; }
    }
    this.syncModel(dt);
  }

  pickTarget(P, W) {
    this.seen = false;
    if (P.dead) { this.alert = false; return null; }
    const dist = P.pos.distanceTo(this.pos);
    const safe = W.isSafe(P.pos);
    let visible = !safe && dist < this.def.sight * (W.rule === 'dark' && this.type !== 'hound' ? 0.6 : 1) && W.los(this.pos, P.pos);
    if (visible && P.invisible) {
      const smell = this.def.smell && dist < this.def.smell * (P.silent ? 0.7 : 1);
      const aura = this.type === 'warden' && this.auraOff <= 0 && dist < this.def.aura;
      visible = smell || aura;
    }
    // фронт зору для неуважних (ззаду не бачать, якщо не тривога)
    if (visible && !this.alert && this.facingDot(P.pos) < -0.3 && dist > 4) visible = false;
    if (this.isBoss && dist < this.def.sight && !safe) visible = visible || this.alert;
    // приманка-ілюзія
    if (P.decoy && P.decoy.t > 0 && P.decoy.pos.distanceTo(this.pos) < 18 && !(this.def.smell && dist < this.def.smell)) {
      this.alert = true; this.seen = true; this.lostT = 0;
      return P.decoy.pos;
    }
    if (visible) {
      if (!this.alert) { this.alert = true; this.alertNear(); }
      this.lastSeen = P.pos.clone(); this.lostT = 0; this.seen = true;
      return P.pos;
    }
    if (this.alert) {
      this.lostT += 0.016;
      if (this.lostT > (this.isBoss ? 999 : 7)) { this.alert = false; this.state = 'idle'; this.home = this.pos.clone(); }
      return this.lastSeen;
    }
    return null;
  }
  alertNear() {
    for (const o of game.enemies) if (o !== this && !o.dead && !o.alert && o.pos.distanceTo(this.pos) < 9) { o.alert = true; o.lastSeen = game.player.pos.clone(); }
  }
  hear(pos, r) {
    if (this.dead || game.world.isSafe(game.player.pos)) return;
    if (this.pos.distanceTo(pos) < r) { this.alert = true; this.lastSeen = pos.clone(); this.lostT = 0; }
  }
  dirTo(p, useFlow = false) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    if (useFlow && game.world.kind === 'dungeon' && !game.world.los(this.pos, p)) {
      const f = game.world.flow(this.pos.x, this.pos.z);
      if (f) return new V(f.x, 0, f.z);
    }
    return new V(dx, 0, dz).normalize();
  }

  beginAttack(kind) {
    this.state = 'windup'; this.t = 0; this.atk = kind; this.hitDone = false;
    if (kind === 'slam' && this.type === 'warden') { game.fx.ring(this.pos, 0xff3020, 5.5, 5.6, this.def.windup * 1.4); }
  }

  performAttack(P, W, target) {
    const kind = this.atk;
    this.t = 0;
    this.atkCd = { claw: 1.2, lunge: 1.8, spit: 2.4, bash: 1.2, slam: 2.2, charge: 3.5 }[kind] || 1.5;
    if (this.enraged) this.atkCd *= 0.65;
    const d = P.pos.distanceTo(this.pos);
    const inArc = (arc) => this.facingDot(P.pos) > Math.cos(arc);
    if (kind === 'claw' || kind === 'bash') {
      sfx.swing();
      const reach = this.def.range + 0.6 + P.radius;
      if (d < reach && inArc(1.1) && Math.abs(P.pos.y - this.pos.y) < 1.6) P.takeHit(this.dmg, this, { parryable: true });
      this.state = 'recover';
    } else if (kind === 'lunge') { this.state = 'lunge'; sfx.swing(); }
    else if (kind === 'spit') {
      sfx.spit();
      const from = this.pos.clone().add(new V(Math.sin(this.yaw) * 0.8, 1.2, Math.cos(this.yaw) * 0.8));
      const aim = (target || P.pos).clone();
      if (target === P.pos) aim.addScaledVector(P.vel, 0.45);
      aim.y += 0.9;
      lob(from, aim, 13, { owner: 'enemy', dmg: this.dmg, poison: 4, color: 0x9dff3a, size: 0.55 });
      this.state = 'recover';
    } else if (kind === 'slam') {
      sfx.slam(); game.ui.shake(0.6);
      game.fx.ring(this.pos, 0xffa040, 0.5, 5.8, 0.4);
      game.fx.burst(this.pos.clone().add(new V(0, 0.3, 0)), 0xaa8866, 26, 7);
      if (d < 5.8 && P.pos.y - P.groundY < 0.6) P.takeHit(this.dmg * 1.3, this, { parryable: false, unblockable: true, knock: P.pos.clone().sub(this.pos).setY(0).normalize().multiplyScalar(10) });
      this.state = 'recover';
    } else if (kind === 'charge') { this.state = 'charge'; sfx.roar(); }
    else if (this.type === 'devourer') this.bossAttack(kind, P, d);
  }

  // ---------- Пожирач ----------
  bossPhases(dt) {
    const P = game.player;
    if (!this.alert) return;
    const frac = this.hp / this.maxHp;
    if (this.bossPhase === 1 && frac < 0.6) this.enterPhase2();
    if (this.bossPhase === 2 && this.nodes.length && this.nodes.every((n) => n.dead)) this.endPhase2();
    if (this.bossPhase === 2 && frac < 0.3 && !this.invuln) { this.bossPhase = 3; this.enraged = true; sfx.roar(); notify('Пожирач лютує! Остерігайтеся порожнечі під ногами', 'red'); game.ui.shake(0.8); }
    if (this.bossPhase >= 3 && !P.dead) {
      this.voidT -= dt;
      if (this.voidT <= 0) { this.voidT = 5; spawnVoidPool(P.pos.clone()); }
    }
    if (this.bossPhase === 2 && this.invuln) {
      this.summonT -= dt;
      if (this.summonT <= 0) { this.summonT = 14; this.summonAdds(2); }
    }
  }
  bossThink(dt, target, dist) {
    if (this.atkCd > 0 || !target) return;
    if (this.invuln) { if (dist < 30) this.beginAttack('volley'); return; }
    const c = this.pattern++ % 4;
    if (dist < 8.5 && c !== 3) this.beginAttack(c === 1 ? 'slamB' : 'swipe');
    else if (dist < 26) this.beginAttack(c === 3 ? 'slamB' : 'volley');
  }
  bossAttack(kind, P, d) {
    if (kind === 'swipe') {
      sfx.swing(); sfx.slam();
      if (d < 8.2 && this.facingDot(P.pos) > Math.cos(1.1) && P.pos.y - P.groundY < 1.2) P.takeHit(this.dmg, this, { parryable: false, knock: P.pos.clone().sub(this.pos).setY(0).normalize().multiplyScalar(9) });
      game.fx.burst(this.pos.clone().add(new V(Math.sin(this.yaw) * 5, 1, Math.cos(this.yaw) * 5)), 0xffffff, 16, 6);
      this.state = 'recover';
    } else if (kind === 'slamB') {
      sfx.slam(); game.ui.shake(1);
      // ударна хвиля, яку треба перестрибнути
      game.hazards.push({ kind: 'wave', pos: this.pos.clone(), r: 1, speed: 13, max: 26, dmg: this.dmg * 0.9, hit: false });
      game.fx.ring(this.pos, 0xff6ad8, 1, 26, 2.0);
      this.state = 'open'; this.t = 0;
      sfx.roar();
    } else if (kind === 'volley') {
      sfx.spit();
      const from = this.pos.clone().add(new V(Math.sin(this.yaw) * 3.5, 3.8, Math.cos(this.yaw) * 3.5));
      const n = this.enraged ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const aim = P.pos.clone().add(new V(rr(-4, 4), 0.5, rr(-4, 4)));
        if (i === 0) aim.copy(P.pos).addScaledVector(P.vel, 0.5).setY(P.pos.y + 0.5);
        lob(from, aim, 16 + i, { owner: 'enemy', dmg: this.dmg * 0.55, color: 0xff5ad8, size: 0.8, splash: 1.8 });
      }
      this.state = 'recover';
    }
  }
  enterPhase2() {
    this.bossPhase = 2; this.invuln = true; this.state = 'recover'; this.t = 0;
    sfx.roar(); game.ui.shake(1);
    notify('Пожирач закрився щитом! Зруйнуйте 3 вузли резонансу', 'red');
    const W = game.world;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * 6.28 + 0.5;
      const n = spawnEnemy('node', W.arenaC.x + Math.cos(a) * 15, W.arenaC.z + Math.sin(a) * 15, { level: this.lvl });
      this.nodes.push(n);
    }
    this.summonT = 1;
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(4.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xa45cff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    game.scene.add(this.shieldMesh);
  }
  endPhase2() {
    this.invuln = false; this.nodes = [];
    if (this.shieldMesh) { game.scene.remove(this.shieldMesh); this.shieldMesh = null; }
    this.stun = 4.5; this.coreOpen = 1;
    sfx.roar(); game.ui.shake(0.8);
    notify('Щит зруйновано! Пожирач приголомшений — бийте в ядро!', 'gold');
  }
  summonAdds(n) {
    const W = game.world;
    for (let i = 0; i < n + 1; i++) {
      const a = rr(0, 6.28);
      const e = spawnEnemy(i % 2 ? 'hound' : 'husk', W.arenaC.x + Math.cos(a) * 12, W.arenaC.z + Math.sin(a) * 12, { level: this.lvl * 0.8 });
      e.alert = true; e.lastSeen = game.player.pos.clone();
      game.fx.burst(e.pos.clone().add(new V(0, 1, 0)), 0xa45cff, 20, 5);
    }
  }

  // ---------- шкода ----------
  damage(amount, o = {}) {
    if (this.dead) return 0;
    if (this.invuln) { if (!o.dot) game.fx.number(this.pos.clone().setY(this.pos.y + this.headH), 'НЕВРАЗЛИВИЙ', '#c9a6ff'); sfx.block(); return 0; }
    let dmg = amount;
    let tag = '';
    if (o.from && !o.dot) {
      const front = this.facingDot(o.from) > 0.35;
      if (this.type === 'warden') {
        if (front && this.state !== 'stagger') { dmg *= 0.25; tag = 'ЩИТ'; sfx.block(); }
        else if (!front) { dmg *= 2.2; tag = 'СЛАБКЕ МІСЦЕ'; if (this.auraOff <= 0) notify('Аура Наглядача згасла на 8 с', 'blue'); this.auraOff = 8; }
      } else if (this.type === 'devourer') {
        if (this.coreOpen && front) { dmg *= 3; tag = 'ЯДРО ×3'; }
        else if (!front) dmg *= 1.3;
      } else if (!front) { dmg *= 1.35; }
    }
    if (o.crit) dmg *= 2;
    dmg = Math.round(dmg);
    this.hp -= dmg;
    const hp = this.pos.clone(); hp.y += this.headH * 0.85;
    game.fx.number(hp, (tag ? tag + ' ' : '') + dmg, o.color || (o.crit ? '#ffd23c' : tag ? '#ff9a4a' : '#ffffff'), o.crit || !!tag);
    if (!o.dot) game.fx.burst(hp.clone().setY(this.pos.y + this.headH * 0.55), o.crit ? 0xffd060 : 0xff5040, o.crit ? 14 : 7, 4);
    if (o.element === 'fire') this.burn = 3;
    if (o.element === 'frost') this.slow = 3;
    if (o.element === 'venom') this.poison = 4;
    if (!this.isBoss && !o.dot) {
      if (o.knock) this.knock.copy(o.knock);
      if (o.crit || o.heavy) this.flinch = 0.35;
    }
    if (!o.dot) { this.alert = true; this.lastSeen = game.player.pos.clone(); }
    if (this.hp <= 0) this.die(o);
    return dmg;
  }

  die(o = {}) {
    if (this.dead) return;
    this.dead = true; this.hp = 0;
    this.warn.material.opacity = 0;
    if (this.bar) this.bar.visible = false;
    if (this.shieldMesh) game.scene.remove(this.shieldMesh);
    this.fell = !!o.fell;
    if (o.fell) { notify(`${this.def.name} падає в безодню!`, 'purple'); sfx.fall(); }
    const p = this.pos.clone().setY(Math.max(0, this.pos.y) + 0.6);
    game.fx.burst(p, 0xa45cff, this.isBoss ? 60 : 16, this.isBoss ? 10 : 4, 1);
    gainXP(Math.round(this.def.xp * (1 + (this.lvl - 1) * 0.3)));
    game.run.kills++;
    // лут
    const [a, b] = this.def.shards;
    const n = ri(a, b) + Math.floor(this.lvl / 2);
    const bag = game.profile.bag;
    if (o.fell) { bag.shards += n; }
    else {
      for (let i = 0; i < Math.min(n, 8); i++) spawnPickup({ res: 'shards', n: i < 7 ? 1 : n - 7 }, p);
      if (this.def.meat) for (let i = 0; i < ri(...this.def.meat); i++) spawnPickup({ res: 'meat', n: 1 }, p);
      if (R() < 0.35 && this.type !== 'node') spawnPickup({ res: R() < 0.5 ? 'ore' : 'herbs', n: 1 }, p);
      if (R() < this.def.drop) spawnPickup({ item: rollItem(game.world.depth || 1, this.def.boss ? 0.35 : 0, game.profile.cycle) }, p);
    }
    if (this.type === 'warden') { game.profile.wardenKills++; if (!o.fell) spawnPickup({ item: rollItem(3, 0.5, game.profile.cycle) }, p); game.ui.bossBar(null); }
    if (this.type === 'devourer') {
      game.profile.bossKills++;
      spawnPickup({ item: legendary() }, p.clone().setY(0.5));
      for (let i = 0; i < 3; i++) spawnPickup({ item: rollItem(4, 0.6, game.profile.cycle) }, p);
      game.ui.bossBar(null);
      sfx.roar();
      setTimeout(() => game.ui.showLore('boss'), 2500);
    }
    if (this.onDeath) this.onDeath();
  }

  // ---------- анімація ----------
  syncModel(dt) {
    const m = this.m, t = this.phase;
    this.root.position.copy(this.pos);
    // відсікання: далеко або впритул до камери (щоб не затуляти огляд)
    const cp = game.camera.position;
    const dc = Math.hypot(cp.x - this.pos.x, cp.z - this.pos.z);
    const far = game.world.kind === 'dungeon' ? 48 : 120;
    this.root.visible = dc < far && !(dc < this.radius + 0.9 && this.type !== 'devourer');
    this.root.rotation.y = this.yaw;
    const mv = this.moving;
    const head = this.pos.clone(); head.y += this.headH;
    this.warn.position.copy(head);
    if (this.state !== 'windup') this.warn.material.opacity = Math.max(0, this.warn.material.opacity - dt * 4);
    if (this.bar) {
      const show = this.alert && this.hp < this.maxHp;
      this.bar.visible = show;
      if (show) { this.bar.position.copy(head).y += 0.35; this.barFill.scale.x = Math.max(0, this.hp / this.maxHp); this.bar.quaternion.copy(game.camera.quaternion); }
    }
    const wind = this.state === 'windup' ? Math.min(1, this.t / this.def.windup) : 0;
    const rec = this.state === 'recover' ? Math.max(0, 1 - this.t / 0.4) : 0;
    if (this.type === 'husk' || this.type === 'warden') {
      const sp = this.type === 'warden' ? 6 : 8;
      const s = Math.sin(t * sp) * mv;
      m.legL.rotation.x = -s * 0.7; m.legR.rotation.x = s * 0.7;
      m.shinL.rotation.x = Math.max(0, s) * 0.9; m.shinR.rotation.x = Math.max(0, -s) * 0.9;
      m.torso.rotation.x = (m.hunch || 0.15) + Math.sin(t * 2) * 0.03;
      m.body.position.y = Math.abs(Math.cos(t * sp)) * 0.05 * mv;
      if (this.type === 'husk') {
        m.armL.rotation.x = s * 0.4 - wind * 2.4 + rec * 0.8; m.armR.rotation.x = -s * 0.4 - wind * 2.6 + rec * 1.0;
        m.armL.rotation.z = 0.25; m.armR.rotation.z = -0.25;
        m.head.rotation.z = Math.sin(t * 3) * 0.15;
      } else {
        const atk = this.atk;
        m.armL.rotation.x = -0.9 + (atk === 'bash' ? -wind * 0.6 + rec * 0.6 : 0); m.armL.rotation.y = 0.5;
        m.foreL.rotation.x = -0.6;
        m.armR.rotation.x = s * 0.3 - (atk === 'slam' ? wind * 2.9 : atk === 'bash' ? wind * 1.2 : 0) + rec * 0.6;
        if (this.state === 'charge') { m.armL.rotation.x = -1.5; m.torso.rotation.x = 0.5; }
        if (this.state === 'stagger') { m.torso.rotation.x = 0.7 + Math.sin(t * 20) * 0.05; m.armR.rotation.x = 0.3; }
        m.core.material = this.auraOff > 0 ? Mdl.M(0x442222) : Mdl.GlowM(0xff4040, 2 + Math.sin(t * 5));
      }
      if (this.state === 'stagger' && this.type === 'husk') m.torso.rotation.x = 0.9;
    } else if (this.type === 'hound') {
      const sp = 12, s = t * sp;
      m.legs.forEach((l, i) => {
        const ph = s + (l.front ? 0 : Math.PI) + (l.side > 0 ? 0 : Math.PI * 0.5);
        l.up.rotation.x = Math.sin(ph) * 0.7 * mv - (this.state === 'windup' ? 0.4 : 0);
        l.lo.rotation.x = l.front ? -Math.max(0, Math.cos(ph)) * 0.8 * mv : Math.max(0, Math.cos(ph)) * 0.9 * mv;
      });
      m.body.position.y = 0.75 + Math.abs(Math.sin(s)) * 0.08 * mv - wind * 0.25;
      m.body.rotation.x = wind * 0.2;
      m.jaw.rotation.x = 0.1 + wind * 0.6 + (this.state === 'lunge' ? 0.7 : 0) + Math.max(0, Math.sin(t * 9)) * 0.08;
      m.head.rotation.y = Math.sin(t * 1.7) * 0.25 * (1 - mv);
      m.tail.rotation.z = Math.sin(t * 6) * 0.4;
    } else if (this.type === 'spitter') {
      const s = t * 7;
      m.legs.forEach((l, i) => { l.up.rotation.x = -0.9 + Math.sin(s + i) * 0.35 * Math.max(0.2, mv); });
      const puff = 1 + Math.sin(t * 3) * 0.04 + wind * 0.25;
      m.sac.scale.set(puff, 0.85 * puff, 1.05 * puff);
      m.head.rotation.x = -wind * 0.4;
      m.body.position.y = 0.9 + Math.sin(t * 2) * 0.05;
    } else if (this.type === 'devourer') {
      const breathe = Math.sin(t * 1.5) * 0.04;
      m.body.scale.set(1 + breathe, 1 - breathe * 0.5, 1);
      const open = this.coreOpen ? 1 : this.atk === 'volley' && this.state === 'windup' ? wind : 0;
      m.upper.rotation.x = -open * 0.5; m.lower.rotation.x = open * 0.6;
      m.core.scale.setScalar(1 + open * 0.6 + Math.sin(t * 8) * 0.05);
      m.arms.forEach((a, i) => {
        const swing = (this.atk === 'swipe' || this.atk === 'slamB') && this.state === 'windup' ? wind : 0;
        a.sh.rotation.x = -0.5 - swing * 1.8 + Math.sin(t * 3 * mv + i * 3) * 0.25 * mv + (this.state === 'recover' && this.t < 0.3 ? 0.9 : 0);
        a.el.rotation.x = -0.6 - swing * 0.6;
      });
      m.body.position.y = 3.2 + Math.sin(t * 2) * 0.1 - (this.state === 'stagger' ? 1 : 0);
      m.crystals.forEach((c, i) => { c.material = this.invuln ? Mdl.GlowM(0x6ad8ff, 2.5) : Mdl.GlowM(0xa45cff, 1.5 + Math.sin(t * 4 + i) * 0.5); });
      m.tail.rotation.y = Math.sin(t) * 0.3;
      if (this.shieldMesh) { this.shieldMesh.position.copy(this.pos).y += 3.5; this.shieldMesh.scale.setScalar(1 + Math.sin(t * 3) * 0.03); }
      game.ui.bossBar(this);
    } else if (this.type === 'node') {
      m.crystal.rotation.y = t * 1.5;
      m.crystal.position.y = 2.2 + Math.sin(t * 2) * 0.2;
    }
    if (this.type === 'warden' && this.alert) game.ui.bossBar(this);
  }
}

function buildNode() {
  const root = new THREE.Group();
  const base = Mdl.rock(17, 0.8); base.scale.y = 0.5; root.add(base);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), Mdl.GlowM(0x6ad8ff, 2.5)); crystal.scale.y = 1.8; root.add(crystal);
  const l = new THREE.PointLight(0x6ad8ff, 12, 10, 1.5); l.position.y = 2; root.add(l);
  return { root, crystal };
}

export function spawnEnemy(type, x, z, o) {
  const e = new Enemy(type, x, z, o);
  const W = game.world || o.world;
  game.enemies.push(e);
  return e;
}

// ---------------- Снаряди ----------------
const projGeo = new THREE.SphereGeometry(1, 10, 8);
export function spawnProjectile(o) {
  // o: pos, vel, owner, dmg, grav, color, size, poison, splash, crit, element
  const mesh = new THREE.Mesh(projGeo, Mdl.GlowM(o.color || 0xffffff, 3));
  mesh.scale.setScalar((o.size || 0.3) * 0.5);
  mesh.position.copy(o.pos);
  game.scene.add(mesh);
  const p = { ...o, mesh, life: o.life || 3, grav: o.grav ?? 0 };
  game.projectiles.push(p);
  return p;
}
function lob(from, to, speed, o) {
  const d = to.clone().sub(from);
  const flat = Math.hypot(d.x, d.z);
  const t = Math.max(0.35, flat / speed);
  const g = 14;
  const vel = new V(d.x / t, (d.y + 0.5 * g * t * t) / t, d.z / t);
  return spawnProjectile({ pos: from, vel, grav: g, ...o });
}

export function updateProjectiles(dt) {
  const W = game.world, P = game.player;
  for (let i = game.projectiles.length - 1; i >= 0; i--) {
    const p = game.projectiles[i];
    p.life -= dt;
    p.vel.y -= p.grav * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.position.copy(p.pos);
    if (Math.random() < 0.6) game.fx.trail(p.pos, p.color || 0xffffff, (p.size || 0.3) * 1.4, 0.25);
    let hit = false;
    const g = W.ground(p.pos.x, p.pos.z);
    if ((g !== null && p.pos.y < g + 0.05) || p.life <= 0) hit = true;
    if (W.kind === 'dungeon') { const t = W.tileAt(p.pos.x, p.pos.z); if (t === 0 || t === 4) { hit = true; if (p.owner === 'player' && t === 4) W.hitSecret(p.pos.clone().sub(p.vel.clone().normalize().multiplyScalar(0.5)), p.vel.clone().setY(0).normalize()); } }
    if (p.owner === 'enemy') {
      if (!P.dead && p.pos.distanceTo(P.pos.clone().setY(P.pos.y + 0.9)) < 0.7 + (p.size || 0.3) * 0.5) {
        P.takeHit(p.dmg, { pos: p.pos.clone().sub(p.vel) }, { parryable: false, projectile: true, poison: p.poison });
        hit = true; p.direct = true;
      }
    } else {
      for (const e of game.enemies) {
        if (e.dead) continue;
        const c = e.pos.clone(); c.y += e.headH * 0.5;
        const rad = e.radius + (e.type === 'devourer' ? 1.5 : 0.3);
        if (Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < rad && p.pos.y > e.pos.y - 0.2 && p.pos.y < e.pos.y + e.headH + 0.4) {
          e.damage(p.dmg, { from: P.pos, crit: p.crit, element: p.element, knock: p.vel.clone().setY(0).normalize().multiplyScalar(4) });
          hit = true; break;
        }
      }
      for (const c of game.props) if (!hit && c.kind === 'crystal' && !c.gone && p.pos.distanceTo(c.pos.clone().setY(0.8)) < 0.9) { c.ignite(0.5); hit = true; }
    }
    if (hit) {
      game.fx.burst(p.pos, p.color || 0xffffff, 8, 3, 0.4);
      if (p.splash && !p.direct && !P.dead && p.pos.distanceTo(P.pos) < p.splash) P.takeHit(p.dmg * 0.6, { pos: p.pos }, { projectile: true });
      if (p.poison && p.owner === 'enemy') spawnPoisonPuddle(p.pos.clone());
      game.scene.remove(p.mesh);
      game.projectiles.splice(i, 1);
    }
  }
}

// калюжі отрути й порожнечі
function spawnPoisonPuddle(pos) {
  const g = game.world.ground(pos.x, pos.z);
  if (g === null) return;
  const m = new THREE.Mesh(new THREE.CircleGeometry(1.3, 20), new THREE.MeshBasicMaterial({ color: 0x7dff3a, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.set(pos.x, g + 0.05, pos.z);
  game.scene.add(m);
  game.hazards.push({ kind: 'puddle', pos: m.position.clone(), r: 1.3, t: 3.5, mesh: m, dps: 4, poison: true });
}
function spawnVoidPool(pos) {
  const g = game.world.ground(pos.x, pos.z);
  if (g === null) return;
  const m = new THREE.Mesh(new THREE.CircleGeometry(2.6, 28), new THREE.MeshBasicMaterial({ color: 0xff3cd0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.set(pos.x, g + 0.06, pos.z);
  game.scene.add(m);
  game.hazards.push({ kind: 'void', pos: m.position.clone(), r: 2.6, t: 6, arm: 1.2, mesh: m, dps: 16 });
}

export function updateHazards(dt) {
  const P = game.player;
  for (let i = game.hazards.length - 1; i >= 0; i--) {
    const h = game.hazards[i];
    if (h.kind === 'wave') {
      const prev = h.r;
      h.r += h.speed * dt;
      const d = Math.hypot(P.pos.x - h.pos.x, P.pos.z - h.pos.z);
      if (!h.hit && !P.dead && d > prev - 0.6 && d < h.r + 0.6 && P.pos.y - P.groundY < 0.5) { h.hit = true; P.takeHit(h.dmg, { pos: h.pos }, { unblockable: true, knock: P.pos.clone().sub(h.pos).setY(0).normalize().multiplyScalar(8) }); }
      if (h.r > h.max) game.hazards.splice(i, 1);
      continue;
    }
    h.t -= dt;
    if (h.arm > 0) { h.arm -= dt; h.mesh.material.opacity = 0.1 + (1 - h.arm) * 0.2; }
    else if (h.kind === 'void') h.mesh.material.opacity = 0.55 + Math.sin(game.time * 10) * 0.1;
    if (!(h.arm > 0) && !P.dead && Math.hypot(P.pos.x - h.pos.x, P.pos.z - h.pos.z) < h.r && P.pos.y - P.groundY < 0.5) {
      P.dot(h.dps * dt, h.poison);
    }
    if (h.t <= 0) { game.scene.remove(h.mesh); game.hazards.splice(i, 1); }
    else if (h.t < 0.6) h.mesh.material.opacity *= 0.9;
  }
}

// ---------------- Нестабільні кристали ----------------
export function spawnCrystal(x, z) {
  const obj = Mdl.unstableCrystal();
  obj.position.set(x, 0, z);
  game.scene.add(obj);
  const c = {
    kind: 'crystal', pos: new V(x, 0, z), obj, radius: 0.6, fuse: -1, gone: false, headH: 1.2,
    canSwap() { return !this.gone; },
    ignite(t) { if (this.fuse < 0) { this.fuse = t; sfx.ui(); } },
    update(dt) {
      if (this.gone) return;
      const g = game.world.ground(this.pos.x, this.pos.z);
      if (g === null) { this.vy = (this.vy || 0) - 28 * dt; this.pos.y += this.vy * dt; if (this.pos.y < -6) { this.gone = true; game.scene.remove(this.obj); return; } }
      else this.pos.y = g;
      this.obj.position.copy(this.pos);
      const m = this.obj.userData.mat;
      if (this.fuse >= 0) {
        this.fuse -= dt;
        m.emissiveIntensity = 2 + Math.sin(game.time * 40) * 1.5;
        this.obj.scale.setScalar(1 + (0.6 - Math.max(0, this.fuse)) * 0.3);
        if (this.fuse <= 0) this.explode();
      } else m.emissiveIntensity = 1.4 + Math.sin(game.time * 3 + this.pos.x) * 0.4;
    },
    explode() {
      this.gone = true;
      game.scene.remove(this.obj);
      explosion(this.pos.clone().setY(this.pos.y + 0.8), 4.8, 75, 0xc070ff);
    },
  };
  game.props.push(c);
  return c;
}

export function explosion(pos, r, dmg, color = 0xffa040, fromPlayer = true) {
  sfx.boom(); game.ui.shake(0.6);
  game.fx.burst(pos, color, 40, 9, 0.8, 0.6);
  game.fx.ring(pos.clone().setY(pos.y - 0.7), color, 0.5, r, 0.5);
  const pow = game.stats ? game.stats.skillPow : 1;
  for (const e of game.enemies) {
    if (e.dead) continue;
    const d = e.pos.distanceTo(pos);
    if (d < r + e.radius) {
      e.damage(dmg * pow * (e.isBoss ? 0.6 : 1), { from: pos, heavy: true, knock: e.pos.clone().sub(pos).setY(0).normalize().multiplyScalar(e.isBoss ? 0 : 9) });
      if (!e.isBoss) e.stun = Math.max(e.stun, 0.8);
    }
  }
  for (const c of game.props) if (c.kind === 'crystal' && !c.gone && c.pos.distanceTo(pos) < r) c.ignite(0.25);
  const P = game.player;
  if (!P.dead && P.pos.distanceTo(pos) < r * 0.8) P.takeHit(dmg * 0.35, { pos }, { unblockable: true, knock: P.pos.clone().sub(pos).setY(0).normalize().multiplyScalar(8) });
}

// ---------------- Лут ----------------
export function spawnPickup(o, pos) {
  let obj;
  if (o.item) obj = Mdl.lootBag(parseInt(rarityColor(o.item.rarity).slice(1), 16));
  else {
    const col = { shards: 0xc08aff, ore: 0x7fd6ff, herbs: 0xc6ff6a, meat: 0xff9a7a }[o.res];
    obj = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: col, blending: THREE.AdditiveBlending, depthWrite: false }));
    obj.scale.setScalar(0.55);
  }
  obj.position.copy(pos);
  game.scene.add(obj);
  const vel = new V(rr(-3, 3), rr(4, 7), rr(-3, 3));
  if (o.item) vel.multiplyScalar(0.4);
  game.pickups.push({ ...o, obj, pos: pos.clone(), vel, t: 0 });
}

export function updatePickups(dt) {
  const P = game.player, W = game.world;
  for (let i = game.pickups.length - 1; i >= 0; i--) {
    const p = game.pickups[i];
    p.t += dt;
    const g = W.ground(p.pos.x, p.pos.z);
    const floor = (g === null ? -20 : g) + (p.item ? 0 : 0.5);
    if (p.vel) {
      p.vel.y -= 18 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < floor) { p.pos.y = floor; p.vel = null; }
      if (W.kind === 'dungeon') W.collide(p.pos, 0.3);
    }
    if (p.pos.y < -10) { game.scene.remove(p.obj); game.pickups.splice(i, 1); continue; }
    const d = P.pos.distanceTo(p.pos);
    if (!p.item && p.t > 0.5 && d < 5 && !P.dead) {
      p.vel = null;
      p.pos.lerp(P.pos.clone().setY(P.pos.y + 1), Math.min(1, dt * 9));
    }
    p.obj.position.copy(p.pos);
    if (!p.item) p.obj.position.y += Math.sin(game.time * 4 + i) * 0.1;
    else p.obj.rotation.y += dt;
    if (d < (p.item ? 1.5 : 1.0) && p.t > 0.4 && !P.dead) {
      if (p.item) {
        game.profile.items.push(p.item);
        notify(`Здобуто: ${p.item.name}`, 'item:' + rarityColor(p.item.rarity));
      } else {
        game.profile.bag[p.res] += p.n;
        game.ui.resPing(p.res, p.n);
      }
      sfx.pickup();
      game.scene.remove(p.obj);
      game.pickups.splice(i, 1);
    }
  }
}

export function openChest(ch, it, depth, boost) {
  removeInteract(it);
  sfx.pickup(); sfx.portal();
  const P = game.player;
  if (P.invisible && game.profile.skills.stealth < 2) P.breakStealth('Скриня скрипнула — невидимість порушено');
  const lid = ch.userData.lid;
  let k = 0;
  const iv = setInterval(() => { k += 0.08; lid.rotation.x = -Math.min(1.9, k * 2); if (k > 1) clearInterval(iv); }, 16);
  const pos = ch.position.clone().setY(0.8);
  spawnPickup({ item: rollItem(depth, boost, game.profile.cycle) }, pos);
  if (boost > 0.3) spawnPickup({ item: rollItem(depth + 1, boost, game.profile.cycle) }, pos);
  for (let i = 0; i < ri(3, 7) + depth; i++) spawnPickup({ res: 'shards', n: 1 }, pos);
  for (let i = 0; i < ri(1, 3); i++) spawnPickup({ res: R() < 0.5 ? 'ore' : 'herbs', n: 1 }, pos);
  game.fx.burst(pos, 0xffd36a, 24, 5);
}

export function spawnResourceNode(kind, x, y, z) {
  const obj = kind === 'ore' ? Mdl.oreNode() : Mdl.herbNode();
  obj.userData.noBatch = true;
  obj.position.set(x, y, z);
  obj.rotation.y = rr(0, 6);
  game.world ? game.world.root.add(obj) : game.scene.add(obj);
  game._pendingNodes = game._pendingNodes || [];
  const it = addInteract({
    pos: new V(x, y, z), r: 2,
    label: kind === 'ore' ? 'Видобути осколкову руду' : 'Зібрати попелицю',
    act: () => {
      removeInteract(it);
      obj.parent && obj.parent.remove(obj);
      const n = ri(2, 4);
      const bag = game.profile.bag;
      if (kind === 'ore') { bag.ore += n; if (R() < 0.5) bag.shards += 1; } else bag.herbs += n;
      game.ui.resPing(kind, n);
      sfx.pickup();
      game.fx.burst(new V(x, y + 0.6, z), kind === 'ore' ? 0x46d6ff : 0xd6ff6a, 14, 3);
      game.noise(new V(x, y, z), kind === 'ore' ? 9 : 3);
    },
  });
  game._pendingNodes.push(obj);
  return obj;
}
