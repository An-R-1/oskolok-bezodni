// Візуальні ефекти: частинки, хвилі, промені, числа шкоди.
import * as THREE from 'three';
import { glowDot } from './tex.js';
import { rr } from './util.js';

export class FX {
  constructor(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.parts = [];
    this.free = [];
    const map = glowDot();
    for (let i = 0; i < 260; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false; scene.add(s);
      this.free.push(s);
    }
    this.rings = [];
    this.beams = [];
    this.nums = [];
    this.numEl = document.getElementById('nums');
    this.v = new THREE.Vector3();
  }
  burst(pos, color = 0xffffff, n = 10, speed = 4, life = 0.6, size = 0.35, grav = -4) {
    for (let i = 0; i < n; i++) {
      const s = this.free.pop();
      if (!s) return;
      s.visible = true;
      s.material.color.setHex(color);
      s.material.opacity = 1;
      s.position.copy(pos);
      s.scale.setScalar(size);
      const a = Math.random() * 6.28, b = rr(-1, 1);
      const sp = speed * rr(0.4, 1);
      this.parts.push({ s, vx: Math.cos(a) * sp * Math.sqrt(1 - b * b), vy: b * sp + speed * 0.4, vz: Math.sin(a) * sp * Math.sqrt(1 - b * b), life, t: life, size, grav });
    }
  }
  trail(pos, color, size = 0.4, life = 0.35) {
    const s = this.free.pop();
    if (!s) return;
    s.visible = true; s.material.color.setHex(color); s.material.opacity = 0.8;
    s.position.copy(pos); s.scale.setScalar(size);
    this.parts.push({ s, vx: 0, vy: 0.3, vz: 0, life, t: life, size, grav: 0 });
  }
  ring(pos, color = 0xffffff, r0 = 0.5, r1 = 5, life = 0.5, y = 0.1) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, pos.y + y, pos.z);
    this.scene.add(m);
    this.rings.push({ m, r0, r1, life, t: life });
  }
  beam(a, b, color = 0xb46bff, life = 0.3, w = 0.08) {
    const d = b.clone().sub(a), len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(w, w, len, 6, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.scene.add(m);
    this.beams.push({ m, life, t: life });
  }
  number(pos, text, color = '#fff', big = false) {
    if (!this.numEl) return;
    const el = document.createElement('div');
    el.className = 'num' + (big ? ' big' : '');
    el.textContent = text;
    el.style.color = color;
    this.numEl.appendChild(el);
    this.nums.push({ el, p: pos.clone().add(new THREE.Vector3(rr(-0.3, 0.3), 0, rr(-0.3, 0.3))), t: 0.9, life: 0.9 });
    if (this.nums.length > 40) { const n = this.nums.shift(); n.el.remove(); }
  }
  update(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.t -= dt;
      if (p.t <= 0) { p.s.visible = false; this.free.push(p.s); this.parts.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
      const k = p.t / p.life;
      p.s.material.opacity = k;
      p.s.scale.setScalar(p.size * (0.4 + k * 0.6));
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t -= dt;
      const k = 1 - r.t / r.life;
      const s = r.r0 + (r.r1 - r.r0) * k;
      r.m.scale.set(s, s, s);
      r.m.material.opacity = 0.9 * (1 - k);
      if (r.t <= 0) { this.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t -= dt;
      b.m.material.opacity = b.t / b.life;
      if (b.t <= 0) { this.scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); this.beams.splice(i, 1); }
    }
    const w = innerWidth, h = innerHeight;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.t -= dt;
      n.p.y += dt * 1.4;
      if (n.t <= 0) { n.el.remove(); this.nums.splice(i, 1); continue; }
      this.v.copy(n.p).project(this.camera);
      if (this.v.z > 1) { n.el.style.display = 'none'; continue; }
      n.el.style.display = '';
      n.el.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * w}px,${(-this.v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`;
      n.el.style.opacity = Math.min(1, n.t * 2.5);
    }
  }
  clear() {
    for (const p of this.parts) { p.s.visible = false; this.free.push(p.s); }
    this.parts = [];
    for (const r of this.rings) this.scene.remove(r.m);
    for (const b of this.beams) this.scene.remove(b.m);
    this.rings = []; this.beams = [];
    for (const n of this.nums) n.el.remove();
    this.nums = [];
  }
}
