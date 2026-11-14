// Ввід: клавіатура, миша (pointer lock) і сенсорне керування.
const KEYMAP = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump',
  Digit1: 's1', Digit2: 's2', Digit3: 's3', Digit4: 's4',
  KeyE: 'use', KeyQ: 'potion', KeyF: 'shoot', KeyR: 'shoot',
  Tab: 'menu', KeyI: 'menu', KeyC: 'menu', Escape: 'pause', KeyP: 'pause',
};

export const input = {
  down: new Set(),
  pressed: new Set(),
  lookX: 0, lookY: 0,
  joy: { x: 0, y: 0, active: false },
  touch: false,
  locked: false,
  sens: 1,
  enabled: false,
  hit(a) { return this.pressed.has(a); },
  is(a) { return this.down.has(a); },
  endFrame() { this.pressed.clear(); this.lookX = 0; this.lookY = 0; },
  press(a) { if (!this.down.has(a)) this.pressed.add(a); this.down.add(a); },
  release(a) { this.down.delete(a); },
  move() {
    let x = 0, y = 0;
    if (this.down.has('fwd')) y += 1;
    if (this.down.has('back')) y -= 1;
    if (this.down.has('left')) x -= 1;
    if (this.down.has('right')) x += 1;
    if (this.joy.active) { x = this.joy.x; y = this.joy.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  },
};

export function initInput(canvas, onPauseRequest) {
  window.addEventListener('keydown', (e) => {
    const a = KEYMAP[e.code];
    if (a) { if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (!e.repeat) input.press(a); }
  });
  window.addEventListener('keyup', (e) => { const a = KEYMAP[e.code]; if (a) input.release(a); });
  window.addEventListener('blur', () => input.down.clear());
  canvas.addEventListener('mousedown', (e) => {
    if (input.touch) return;
    if (!input.locked && input.enabled) { requestLock(canvas); }
    if (e.button === 0) input.press('attack');
    if (e.button === 2) input.press('block');
    if (e.button === 1) { input.press('shoot'); e.preventDefault(); }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) input.release('attack');
    if (e.button === 2) input.release('block');
    if (e.button === 1) input.release('shoot');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    // якщо pointer lock недоступний (наприклад, у вбудованому фреймі) — огляд просто рухом миші
    if (!input.locked && !(input.noLock && input.enabled)) return;
    input.lookX += e.movementX * input.sens;
    input.lookY += e.movementY * input.sens;
  });
  document.addEventListener('pointerlockerror', () => { input.noLock = true; });
  document.addEventListener('pointerlockchange', () => {
    const was = input.locked;
    input.locked = document.pointerLockElement === canvas;
    if (was && !input.locked && input.enabled) onPauseRequest && onPauseRequest();
  });
  initTouch(canvas);
}

export function requestLock(canvas) {
  if (input.noLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { input.noLock = true; }); } catch (e) { input.noLock = true; }
}
export function exitLock() { try { document.exitPointerLock(); } catch (e) { /* */ } }

function initTouch(canvas) {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const tl = document.getElementById('touch');
  if (!isTouch || !tl) return;
  input.touch = true;
  document.body.classList.add('touch');
  const joyZone = document.getElementById('joyZone'), base = document.getElementById('joyBase'), knob = document.getElementById('joyKnob');
  let joyId = null, jx = 0, jy = 0;
  joyZone.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0]; joyId = t.identifier; jx = t.clientX; jy = t.clientY;
    base.style.left = knob.style.left = jx + 'px'; base.style.top = knob.style.top = jy + 'px';
    base.classList.add('on'); knob.classList.add('on'); input.joy.active = true; e.preventDefault();
  }, { passive: false });
  const lookZone = document.getElementById('lookZone');
  let lookId = null, lx = 0, ly = 0;
  lookZone.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lookId = t.identifier; lx = t.clientX; ly = t.clientY; e.preventDefault(); }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        let dx = t.clientX - jx, dy = t.clientY - jy; const l = Math.hypot(dx, dy), m = 55;
        if (l > m) { dx = (dx / l) * m; dy = (dy / l) * m; }
        knob.style.left = jx + dx + 'px'; knob.style.top = jy + dy + 'px';
        input.joy.x = dx / m; input.joy.y = -dy / m;
        if (l > m * 0.95) input.down.add('sprint'); else input.down.delete('sprint');
      } else if (t.identifier === lookId) {
        input.lookX += (t.clientX - lx) * 2.2 * input.sens; input.lookY += (t.clientY - ly) * 2.2 * input.sens; lx = t.clientX; ly = t.clientY;
      }
    }
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; input.joy.active = false; input.joy.x = input.joy.y = 0; base.classList.remove('on'); knob.classList.remove('on'); input.down.delete('sprint'); }
      if (t.identifier === lookId) lookId = null;
    }
  };
  window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
  tl.querySelectorAll('[data-act]').forEach((b) => {
    const a = b.dataset.act;
    b.addEventListener('touchstart', (e) => { input.press(a); b.classList.add('down'); e.preventDefault(); e.stopPropagation(); }, { passive: false });
    const up = (e) => { input.release(a); b.classList.remove('down'); e.preventDefault(); };
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
  });
}
