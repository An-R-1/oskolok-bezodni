import * as THREE from 'three';
import { rand } from './util.js';

export const ARENA = 40; // половина розміру арени, м

function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.repeat.set(rx, ry);
  return t;
}

function speckle(g, w, h, n, minA, maxA, light = false) {
  for (let i = 0; i < n; i++) {
    const v = light ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rand(minA, maxA)})`;
    const s = Math.random() < 0.9 ? 1 : 2;
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

function blotches(g, w, h, n, alpha) {
  for (let i = 0; i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, r = rand(10, 50);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() < 0.6;
    gr.addColorStop(0, `rgba(${dark ? '20,20,20' : '230,230,225'},${alpha})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

export function buildWorld(scene, { shadowSize = 2048 } = {}) {
  const colliders = [];

  // ---------- текстури ----------
  const groundTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7b7a75'; g.fillRect(0, 0, w, h);
    blotches(g, w, h, 40, 0.12);
    speckle(g, w, h, 9000, 0.05, 0.22);
    speckle(g, w, h, 5000, 0.04, 0.14, true);
    g.strokeStyle = 'rgba(30,30,30,0.5)'; g.lineWidth = 2;
    g.strokeRect(0, 0, w, h);
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    g.strokeStyle = 'rgba(20,20,20,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += rand(-18, 18); y += rand(-18, 18); g.lineTo(x, y); }
      g.stroke();
    }
  }, 17, 17);

  const concreteTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9a9994'; g.fillRect(0, 0, w, h);
    blotches(g, w, h, 18, 0.16);
    speckle(g, w, h, 3000, 0.05, 0.2);
    g.strokeStyle = 'rgba(40,40,40,0.55)'; g.lineWidth = 2;
    g.strokeRect(1, 1, w - 2, h - 2);
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  });

  const ribTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#b8b8b8'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(x, 0, 2, h);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x + 3, 0, 2, h);
    }
    blotches(g, w, h, 14, 0.2);
    speckle(g, w, h, 1500, 0.05, 0.25);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
  });
  const ribShort = ribTex.clone(); ribShort.repeat.set(0.4, 1); ribShort.needsUpdate = true;

  const woodTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#a07a4c'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = `rgba(0,0,0,${rand(0.05, 0.2)})`; g.fillRect(0, y, w, 16);
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, y, w, 1);
    }
    speckle(g, w, h, 800, 0.05, 0.25);
    g.strokeStyle = 'rgba(50,30,10,0.9)'; g.lineWidth = 8;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(6, 6); g.lineTo(w - 6, h - 6); g.moveTo(w - 6, 6); g.lineTo(6, h - 6); g.stroke();
  });

  const sandTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#a89a78'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * 16; x < w; x += 32) {
      g.fillStyle = `rgba(0,0,0,${rand(0.08, 0.25)})`; g.fillRect(x, y, 32, 16);
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.strokeRect(x, y, 32, 16);
    }
    speckle(g, w, h, 600, 0.05, 0.2);
  });

  const hazardTex = canvasTex(128, 32, (g, w, h) => {
    g.fillStyle = '#d6b52e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b1b1b';
    for (let x = -h; x < w + h; x += 32) {
      g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill();
    }
  });

  const M = (map, color = 0xffffff, rough = 0.9) => new THREE.MeshStandardMaterial({ map, color, roughness: rough, metalness: 0.02 });

  // ---------- освітлення ----------
  const hemi = new THREE.HemisphereLight(0xdfe8f2, 0x6a6258, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  sun.position.set(-32, 48, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -58; sc.right = 58; sc.top = 58; sc.bottom = -58; sc.near = 5; sc.far = 140;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  // ---------- небо ----------
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(480, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x5d7fa3) },
        hor: { value: new THREE.Color(0xdccfb9) },
        bot: { value: new THREE.Color(0x8a8478) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 top,hor,bot; varying vec3 vP;
        void main(){ float h=vP.y; vec3 c = h>0. ? mix(hor,top,pow(clamp(h,0.,1.),0.55)) : mix(hor,bot,clamp(-h*4.,0.,1.));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    })
  );
  scene.add(sky);
  scene.fog = new THREE.Fog(0xcdc3b0, 70, 210);

  // ---------- земля ----------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), M(groundTex, 0xffffff, 0.95));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---------- допоміжні ----------
  function addBox(cx, cz, w, d, h, mat, opt = {}) {
    const { y0 = 0, collide = true, kind = 'prop', topOverride } = opt;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, y0 + h / 2, cz);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
    if (collide) colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, top: topOverride ?? (y0 + h), kind });
    return mesh;
  }

  const tintOf = {
    rust: 0xa5502e, grey: 0x8b8f92, olive: 0x59644a, navy: 0x2a4378, blue: 0x3b64a8, red: 0xa83a2c, brick: 0x7d3027, sand: 0xb5a584,
  };

  function container(cx, cz, w, d, tint, stacked = false) {
    const alongX = w > d;
    const color = tintOf[tint] ?? tint;
    const long = M(ribTex, color, 0.7), short = M(ribShort, color, 0.7);
    const plain = M(null, color, 0.7);
    const mats = alongX ? [short, short, plain, plain, long, long] : [long, long, plain, plain, short, short];
    const h = 2.6;
    const mesh = addBox(cx, cz, w, d, h, mats, { topOverride: stacked ? h * 2 : h, kind: 'container' });
    if (stacked) {
      const color2 = tintOf[tint === 'rust' ? 'grey' : 'rust'];
      const l2 = M(ribTex, color2, 0.7), s2 = M(ribShort, color2, 0.7);
      const m2 = alongX ? [s2, s2, plain, plain, l2, l2] : [l2, l2, plain, plain, s2, s2];
      addBox(cx, cz, w, d, h, m2, { y0: h, collide: false });
    }
    return mesh;
  }

  const crateMat = M(woodTex, 0xffffff, 0.8);
  const crate = (cx, cz, s) => addBox(cx, cz, s, s, s, crateMat, { kind: 'crate' });
  const concreteMat = M(concreteTex, 0xb9b8b2, 0.95);
  const barrier = (cx, cz, w, d) => addBox(cx, cz, w, d, 1.1, concreteMat, { kind: 'barrier' });
  const sandMat = M(sandTex, 0xffffff, 1);
  const sandbag = (cx, cz, w, d) => addBox(cx, cz, w, d, 1.0, sandMat, { kind: 'barrier' });
  const wallH = (cx, cz, w, d, h = 5) => addBox(cx, cz, w, d, h, concreteMat, { kind: 'wall' });

  const barrelMats = [0x8a3226, 0x2f4c86, 0x4f5a3f, 0x777b7e].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.4 }));
  function barrel(cx, cz, i = 0) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 14), barrelMats[i % barrelMats.length]);
    m.position.set(cx, 0.55, cz);
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 14), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }));
    ring.position.set(cx, 0.55, cz); scene.add(ring);
    colliders.push({ minX: cx - 0.42, maxX: cx + 0.42, minZ: cz - 0.42, maxZ: cz + 0.42, top: 1.1, kind: 'barrel' });
  }

  // ---------- периметр ----------
  const E = ARENA;
  const wallMat = M(concreteTex, 0xa9a8a2, 0.95);
  concreteTex.repeat.set(1, 1);
  const perim = (cx, cz, w, d) => addBox(cx, cz, w, d, 6, wallMat, { kind: 'wall' });
  perim(0, -E - 0.4, 2 * E + 2, 0.8);
  perim(0, E + 0.4, 2 * E + 2, 0.8);
  perim(-E - 0.4, 0, 0.8, 2 * E);
  perim(E + 0.4, 0, 0.8, 2 * E);
  // верхні смуги-попередження на периметрі
  for (const [cx, cz, w, d] of [[0, -E, 2 * E, 0.9], [0, E, 2 * E, 0.9], [-E, 0, 0.9, 2 * E], [E, 0, 0.9, 2 * E]]) {
    const t = hazardTex.clone();
    t.needsUpdate = true;
    t.repeat.set(Math.max(w, d) / 2, 1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.5, d + 0.02), M(t, 0xffffff, 0.8));
    m.position.set(cx, 6.25, cz);
    scene.add(m);
  }

  // ---------- розмітка баз команд ----------
  function chevronTex(color) {
    return canvasTex(256, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = color;
      g.globalAlpha = 0.55;
      for (let x = -20; x < w + 40; x += 48) {
        g.beginPath();
        g.moveTo(x, 0); g.lineTo(x + 20, 0); g.lineTo(x + 20 + 30, h / 2); g.lineTo(x + 20, h); g.lineTo(x, h); g.lineTo(x + 30, h / 2);
        g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
    }, 4, 1);
  }
  function pad(z, color) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 10),
      new THREE.MeshStandardMaterial({ map: chevronTex(color), transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.02, z);
    m.receiveShadow = true;
    m.renderOrder = 1;
    scene.add(m);
    // рамка
    const fm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    for (const dz of [-5, 5]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(30, 0.25), fm);
      l.rotation.x = -Math.PI / 2; l.position.set(0, 0.025, z + dz); l.renderOrder = 2; scene.add(l);
    }
  }
  pad(-33, '#2f4f9a'); // сині
  pad(33, '#a8392b');  // червоні

  function banner(z, base, accent, flip) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 1024, 256);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 1024; i += 64) g.fillRect(i, 0, 32, 256);
    g.fillStyle = accent;
    for (let i = 0; i < 5; i++) {
      const cx = 100 + i * 206;
      g.beginPath();
      g.moveTo(cx - 60, 50); g.lineTo(cx, 110); g.lineTo(cx + 60, 50); g.lineTo(cx + 60, 100); g.lineTo(cx, 160); g.lineTo(cx - 60, 100);
      g.closePath(); g.fill();
      g.beginPath();
      g.moveTo(cx - 60, 130); g.lineTo(cx, 190); g.lineTo(cx + 60, 130); g.lineTo(cx + 60, 180); g.lineTo(cx, 240); g.lineTo(cx - 60, 180);
      g.closePath(); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 6.5), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
    m.position.set(0, 3.2, z);
    if (flip) m.rotation.y = Math.PI;
    scene.add(m);
  }
  banner(-E + 0.02, '#16255a', '#3f72d6', false);
  banner(E - 0.02, '#561812', '#c8402f', true);

  // ---------- карта (половина з z<0, дзеркалиться на z>0) ----------
  // z<0 — половина синіх, z>0 — червоних (дзеркальна)
  const place = (fn) => {
    for (const sgn of [-1, 1]) fn(sgn, sgn < 0 ? 'blue' : 'red');
  };

  place((s, team) => {
    const zz = (v) => (s < 0 ? v : -v);
    const A = team === 'blue' ? 'navy' : 'brick';
    const B = team === 'blue' ? 'blue' : 'red';

    // контейнери
    container(-22, zz(-31), 6.1, 2.4, A);
    container(22, zz(-31), 6.1, 2.4, 'rust');
    container(-9, zz(-24), 2.4, 6.1, 'grey');
    container(9, zz(-24), 2.4, 6.1, B);
    container(-29, zz(-20), 2.4, 6.1, 'rust');
    container(29, zz(-20), 2.4, 6.1, A);
    container(-20, zz(-14), 6.1, 2.4, 'grey');
    container(20, zz(-14), 6.1, 2.4, 'olive');
    container(-34, zz(-8), 6.1, 2.4, B, true);
    container(34, zz(-8), 6.1, 2.4, 'rust', true);

    // ящики
    crate(0, zz(-19), 2.2);
    crate(2.5, zz(-19.6), 1.4);
    crate(-1.6, zz(-20.2), 1.1);
    crate(-14, zz(-18), 1.6);
    crate(14, zz(-18), 1.6);
    crate(-3, zz(-31), 1.3);
    crate(3.6, zz(-30.4), 1.8);
    crate(-37, zz(-28), 2.0);
    crate(37, zz(-28), 2.0);
    crate(-15, zz(-9), 1.1);
    crate(15, zz(-9), 1.1);
    crate(-6.5, zz(-2.2), 1.6);
    crate(6.5, zz(-2.2), 1.6);
    crate(0, zz(-3.8), 1.2);

    // бар'єри та мішки з піском
    barrier(-13, zz(-11), 3.4, 0.8);
    barrier(13, zz(-11), 3.4, 0.8);
    barrier(-25, zz(-27), 0.8, 3.4);
    barrier(25, zz(-27), 0.8, 3.4);
    barrier(-5, zz(-9), 3.4, 0.8);
    barrier(5, zz(-9), 3.4, 0.8);
    sandbag(0, zz(-13), 4.2, 1.0);
    sandbag(-18, zz(-22), 3.0, 1.0);
    sandbag(18, zz(-22), 3.0, 1.0);
    sandbag(-26, zz(-1.5), 1.0, 4.0);
    sandbag(26, zz(-1.5), 1.0, 4.0);

    // бочки
    barrel(-4, zz(-15), 0); barrel(-4.9, zz(-15.3), 2); barrel(-3.5, zz(-16), 1);
    barrel(4, zz(-15), 1); barrel(4.9, zz(-15.3), 3); barrel(3.5, zz(-16), 0);
    barrel(31, zz(-30), 3); barrel(31.9, zz(-29.5), 0);
    barrel(-31, zz(-30), 2); barrel(-31.9, zz(-29.5), 1);
    barrel(-20, zz(-4), 0); barrel(20, zz(-4), 2);
  });

  // ---------- центральний склад ----------
  const W = 12; // половина ширини
  const D = 6;  // половина глибини
  // північна/південна стіни з проходом 6 м
  for (const zc of [-D, D]) {
    wallH(-7.5, zc, 9, 0.6);
    wallH(7.5, zc, 9, 0.6);
    // перемичка над дверима
    addBox(0, zc, 6, 0.6, 1.6, concreteMat, { y0: 3.4, collide: false });
  }
  // бічні стіни з проходом 4 м
  for (const xc of [-W, W]) {
    wallH(xc, -4, 0.6, 4);
    wallH(xc, 4, 0.6, 4);
    addBox(xc, 0, 0.6, 4, 1.6, concreteMat, { y0: 3.4, collide: false });
  }
  // дах
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 1.2, 0.5, 2 * D + 1.2), M(concreteTex, 0x777670, 0.9));
  roof.position.set(0, 5.25, 0);
  roof.castShadow = true; roof.receiveShadow = true;
  scene.add(roof);
  // опори всередині
  for (const [px, pz] of [[-4, 0], [4, 0]]) addBox(px, pz, 0.7, 0.7, 5, concreteMat, { kind: 'wall' });

  // ---------- силует міста за периметром ----------
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x8e97a1, roughness: 1, flatShading: true });
  const cityMat2 = new THREE.MeshStandardMaterial({ color: 0x7a7f84, roughness: 1, flatShading: true });
  for (let i = 0; i < 70; i++) {
    const ang = (i / 70) * Math.PI * 2 + rand(-0.03, 0.03);
    const r = rand(70, 105);
    const w = rand(8, 20), d = rand(8, 20), h = rand(14, 48);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), Math.random() < 0.5 ? cityMat : cityMat2);
    m.position.set(Math.cos(ang) * r, h / 2, Math.sin(ang) * r);
    m.rotation.y = rand(0, 1);
    scene.add(m);
  }
  // димарі/щогли
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.7, metalness: 0.4 });
  for (const [px, pz] of [[-38, -38], [38, -38], [-38, 38], [38, 38]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 9, 8), poleMat);
    p.position.set(px, 4.5, pz); p.castShadow = true; scene.add(p);
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
    head.position.set(px, 9.1, pz); scene.add(head);
  }

  // ---------- запити до світу ----------
  const STEP = 0.4;
  function isFree(x, z, margin = 0.8) {
    if (Math.abs(x) > E - 1 || Math.abs(z) > E - 1) return false;
    for (const c of colliders) {
      if (c.top < 0.5) continue;
      if (x > c.minX - margin && x < c.maxX + margin && z > c.minZ - margin && z < c.maxZ + margin) return false;
    }
    return true;
  }
  function groundHeight(x, z, y, r = 0.28) {
    let gh = 0;
    for (const c of colliders) {
      if (c.top > y + STEP || c.top <= gh) continue;
      if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) gh = c.top;
    }
    return gh;
  }

  return { colliders, isFree, groundHeight, STEP, E };
}
