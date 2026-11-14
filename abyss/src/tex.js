// Процедурні текстури, намальовані в canvas (без зовнішніх файлів).
import * as THREE from 'three';
import { makeNoise, rng, clamp } from './util.js';

const cache = {};
function make(key, size, painter, srgb = true) {
  if (cache[key]) return cache[key];
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  painter(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache[key] = t;
  return t;
}

// заповнює пікселі через функцію (x,y)->[r,g,b]
function pixels(g, s, fn) {
  const img = g.createImageData(s, s);
  const d = img.data;
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const c = fn(x, y);
      const i = (y * s + x) * 4;
      d[i] = clamp(c[0], 0, 255); d[i + 1] = clamp(c[1], 0, 255); d[i + 2] = clamp(c[2], 0, 255); d[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
}
// безшовний шум: змішування чотирьох зсувів
function tileNoise(n, x, y, s, sc, o = 4) {
  const u = x / s, v = y / s;
  const a = n.fbm(x * sc, y * sc, o), b = n.fbm((x - s) * sc, y * sc, o);
  const c = n.fbm(x * sc, (y - s) * sc, o), d = n.fbm((x - s) * sc, (y - s) * sc, o);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

// Кам'яна кладка для стін данжу
export function stoneWall() {
  return make('wall', 512, (g, s) => {
    const n = makeNoise(11), r = rng(5);
    pixels(g, s, (x, y) => {
      const k = tileNoise(n, x, y, s, 0.03) * 0.5 + tileNoise(n, x, y, s, 0.12, 2) * 0.3;
      const v = 62 + k * 60;
      return [v * 1.02, v * 0.96, v * 0.9];
    });
    // нерівні блоки
    g.strokeStyle = 'rgba(12,10,9,.75)';
    let y = 0;
    while (y < s) {
      const h = 40 + r() * 34;
      let x = -r() * 60;
      while (x < s) {
        const w = 60 + r() * 70;
        g.lineWidth = 2 + r() * 2.5;
        g.beginPath();
        g.moveTo(x + r() * 4, y + r() * 4);
        g.lineTo(x + w + r() * 4, y + r() * 3);
        g.lineTo(x + w + r() * 3, y + h);
        g.stroke();
        x += w;
      }
      y += h;
    }
    // мох і потьоки
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(${40 + r() * 20},${55 + r() * 20},${40},${0.08 + r() * 0.1})`;
      g.beginPath(); g.ellipse(r() * s, r() * s, 6 + r() * 26, 4 + r() * 12, r() * 3, 0, 7); g.fill();
    }
  });
}

export function stoneFloor() {
  return make('floor', 512, (g, s) => {
    const n = makeNoise(21), r = rng(9);
    pixels(g, s, (x, y) => {
      const k = tileNoise(n, x, y, s, 0.025) * 0.6 + tileNoise(n, x, y, s, 0.2, 2) * 0.25;
      const v = 52 + k * 55;
      return [v, v * 0.95, v * 0.9];
    });
    g.strokeStyle = 'rgba(8,7,6,.8)';
    const cells = 4, cs = s / cells;
    for (let i = 0; i < cells; i++)
      for (let j = 0; j < cells; j++) {
        g.lineWidth = 2 + r() * 2;
        const j1 = () => (r() - 0.5) * 8;
        g.beginPath();
        g.moveTo(i * cs + j1(), j * cs + j1());
        g.lineTo((i + 1) * cs + j1(), j * cs + j1());
        g.lineTo((i + 1) * cs + j1(), (j + 1) * cs + j1());
        g.stroke();
      }
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(10,8,8,${0.3 + r() * 0.4})`;
      g.lineWidth = 1;
      g.beginPath();
      let x = r() * s, y = r() * s;
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

// Попелиста земля пустищ
export function ashGround() {
  return make('ground', 512, (g, s) => {
    const n = makeNoise(31), r = rng(3);
    pixels(g, s, (x, y) => {
      const k = tileNoise(n, x, y, s, 0.02) * 0.6 + tileNoise(n, x, y, s, 0.15, 2) * 0.3;
      const moss = clamp(tileNoise(n, x + 900, y, s, 0.012) * 2.2, 0, 1);
      const v = 70 + k * 50;
      return [v * 1.0 - moss * 18, v * 0.92 + moss * 6, v * 0.82 - moss * 10];
    });
    for (let i = 0; i < 900; i++) {
      const x = r() * s, y = r() * s;
      g.fillStyle = r() < 0.5 ? 'rgba(30,26,22,.5)' : 'rgba(150,140,125,.25)';
      g.fillRect(x, y, 1 + r() * 2, 1 + r() * 2);
    }
    // сухі травинки
    for (let i = 0; i < 260; i++) {
      const x = r() * s, y = r() * s;
      g.strokeStyle = `rgba(${90 + r() * 40},${85 + r() * 30},${50},.55)`;
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y - 4 - r() * 6); g.stroke();
    }
  });
}

export function bark() {
  return make('bark', 256, (g, s) => {
    const n = makeNoise(41);
    pixels(g, s, (x, y) => {
      const k = n.fbm(x * 0.15, y * 0.012, 3) * 0.7 + n(x * 0.5, y * 0.05) * 0.3;
      const v = 48 + k * 50;
      return [v * 1.05, v * 0.92, v * 0.8];
    });
  });
}

export function wood() {
  return make('wood', 256, (g, s) => {
    const n = makeNoise(51);
    pixels(g, s, (x, y) => {
      const k = Math.sin(y * 0.18 + n.fbm(x * 0.02, y * 0.05, 3) * 6) * 0.5 + 0.5;
      const v = 70 + k * 40 + n(x * 0.3, y * 0.3) * 10;
      return [v * 1.1, v * 0.82, v * 0.58];
    });
  });
}

export function rust() {
  return make('rust', 256, (g, s) => {
    const n = makeNoise(61);
    pixels(g, s, (x, y) => {
      const k = tileNoise(n, x, y, s, 0.05);
      const r2 = clamp(k * 2 + 0.3, 0, 1);
      return [70 + r2 * 70, 60 + r2 * 30, 52 + r2 * 5];
    });
  });
}

// стіна з тріщинами — підказка таємного проходу
export function crackedWall() {
  return make('crack', 512, (g, s) => {
    const base = stoneWall().image;
    g.drawImage(base, 0, 0, s, s);
    const r = rng(77);
    g.shadowColor = 'rgba(160,110,255,1)';
    g.shadowBlur = 10;
    g.strokeStyle = 'rgba(190,150,255,.9)';
    for (let i = 0; i < 6; i++) {
      g.lineWidth = 2 + r() * 2;
      g.beginPath();
      let x = s * 0.5 + (r() - 0.5) * 80, y = s * 0.2 + r() * 40;
      g.moveTo(x, y);
      for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 70; y += 20 + r() * 30; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

// руни на табличках і вівтарях
export function runes() {
  return make('runes', 256, (g, s) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
    const r = rng(99);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineCap = 'round';
    for (let row = 0; row < 5; row++)
      for (let col = 0; col < 4; col++) {
        const cx = 36 + col * 60, cy = 30 + row * 48;
        g.beginPath();
        g.moveTo(cx + (r() - 0.5) * 30, cy - 16);
        for (let k = 0; k < 3; k++) g.lineTo(cx + (r() - 0.5) * 34, cy + (r() - 0.5) * 34);
        g.stroke();
      }
  }, false);
}

// м'яка кругла пляма для частинок і світіння
export function glowDot() {
  return make('glow', 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, false);
}

// небо з розломом
export function skyTex() {
  return make('sky', 1024, (g, s) => {
    const gr = g.createLinearGradient(0, 0, 0, s);
    gr.addColorStop(0, '#0b0a12');
    gr.addColorStop(0.35, '#1d1626');
    gr.addColorStop(0.5, '#4a3236');
    gr.addColorStop(0.56, '#5d3f38');
    gr.addColorStop(1, '#1a1412');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    const r = rng(4);
    // хмари
    for (let i = 0; i < 160; i++) {
      const y = s * (0.3 + r() * 0.25);
      g.fillStyle = `rgba(${20 + r() * 30},${16 + r() * 20},${24 + r() * 20},${0.15 + r() * 0.2})`;
      g.beginPath(); g.ellipse(r() * s, y, 40 + r() * 120, 6 + r() * 16, 0, 0, 7); g.fill();
    }
    // тріщина-розлом у небі
    g.shadowColor = '#b46bff'; g.shadowBlur = 30;
    g.strokeStyle = 'rgba(220,180,255,.95)';
    for (let pass = 0; pass < 2; pass++) {
      g.lineWidth = pass ? 2 : 6;
      g.beginPath();
      let x = s * 0.62, y = s * 0.08;
      g.moveTo(x, y);
      const rr2 = rng(12);
      for (let k = 0; k < 14; k++) {
        x += (rr2() - 0.5) * 50; y += 14 + rr2() * 10;
        g.lineTo(x, y);
        if (rr2() < 0.3) { g.moveTo(x, y); g.lineTo(x + (rr2() - 0.5) * 60, y + rr2() * 20); g.moveTo(x, y); }
      }
      g.stroke();
    }
  });
}
