import * as THREE from 'three';

export const WEAPONS = [
  { id: 'rifle',   name: 'АК-74М',   dmg: 27, rpm: 620, mag: 30, reserve: 150, reload: 2.3, spread: 0.010, adsSpread: 0.0025, recoil: 0.014, pellets: 1, auto: true,  adsFov: 60, hip: [0.15, -0.13, -0.28], ads: [0, -0.05, -0.24] },
  { id: 'smg',     name: 'МП-5',     dmg: 19, rpm: 820, mag: 30, reserve: 180, reload: 1.9, spread: 0.016, adsSpread: 0.005,  recoil: 0.009, pellets: 1, auto: true,  adsFov: 62, hip: [0.15, -0.128, -0.28], ads: [0, -0.047, -0.24] },
  { id: 'shotgun', name: 'ДРОБОВИК', dmg: 12, rpm: 80,  mag: 6,  reserve: 36,  reload: 2.6, spread: 0.050, adsSpread: 0.036,  recoil: 0.055, pellets: 9, auto: false, adsFov: 66, hip: [0.15, -0.13, -0.28], ads: [0, -0.048, -0.24] },
  { id: 'sniper',  name: 'СВД',      dmg: 95, rpm: 50,  mag: 5,  reserve: 25,  reload: 2.8, spread: 0.050, adsSpread: 0.0002, recoil: 0.07,  pellets: 1, auto: false, adsFov: 16, hip: [0.15, -0.13, -0.28], ads: [0, -0.05, -0.26], scope: true },
];

const metal = new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.5, metalness: 0.25 });
const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.65, metalness: 0.15 });
const wood = new THREE.MeshStandardMaterial({ color: 0x6b4429, roughness: 0.7, metalness: 0.0 });
const glove = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.9 });
const flashMat = new THREE.MeshBasicMaterial({ color: 0xffdc8c, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

function bx(parent, w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}
function cyl(parent, r, len, m, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// Усі моделі дивляться в -Z, початок координат — приблизно руків'я.
export function buildViewModel(id, pal) {
  const g = new THREE.Group();
  const sleeve = new THREE.MeshStandardMaterial({ color: pal.vest, roughness: 0.9 });
  const stripe = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.6 });
  let muzzleZ = -0.8;

  if (id === 'rifle') {
    bx(g, 0.06, 0.09, 0.4, metal, 0, 0, -0.1);
    bx(g, 0.062, 0.07, 0.27, wood, 0, -0.008, -0.42);
    cyl(g, 0.012, 0.34, metal, 0, 0.012, -0.72);
    bx(g, 0.032, 0.026, 0.22, metal, 0, 0.05, -0.46);
    bx(g, 0.012, 0.045, 0.012, metal, 0, 0.055, -0.86);
    bx(g, 0.03, 0.03, 0.03, metal, 0, 0.065, -0.02);
    bx(g, 0.045, 0.17, 0.08, metal, 0, -0.12, -0.2, 0.28);
    bx(g, 0.04, 0.1, 0.05, dark, 0, -0.08, 0.07, -0.3);
    bx(g, 0.05, 0.1, 0.26, wood, 0, -0.02, 0.3);
    bx(g, 0.052, 0.012, 0.1, stripe, 0, 0.037, -0.42);
    cyl(g, 0.018, 0.06, dark, 0, 0.012, -0.9);
    muzzleZ = -0.96;
  } else if (id === 'smg') {
    bx(g, 0.056, 0.085, 0.36, dark, 0, 0, -0.08);
    bx(g, 0.06, 0.06, 0.2, dark, 0, -0.005, -0.34);
    cyl(g, 0.014, 0.18, metal, 0, 0.01, -0.54);
    bx(g, 0.034, 0.2, 0.05, metal, 0, -0.14, -0.16);
    bx(g, 0.04, 0.1, 0.05, dark, 0, -0.08, 0.07, -0.3);
    bx(g, 0.03, 0.06, 0.24, dark, 0, -0.01, 0.28);
    bx(g, 0.012, 0.04, 0.012, metal, 0, 0.05, -0.54);
    bx(g, 0.058, 0.012, 0.1, stripe, 0, 0.044, -0.1);
    muzzleZ = -0.66;
  } else if (id === 'shotgun') {
    bx(g, 0.06, 0.09, 0.3, metal, 0, 0, -0.05);
    cyl(g, 0.017, 0.7, metal, 0, 0.02, -0.55);
    cyl(g, 0.015, 0.55, metal, 0, -0.016, -0.48);
    bx(g, 0.065, 0.06, 0.22, wood, 0, -0.036, -0.46);
    bx(g, 0.04, 0.1, 0.05, dark, 0, -0.08, 0.07, -0.3);
    bx(g, 0.055, 0.11, 0.3, wood, 0, -0.025, 0.3, 0.1);
    bx(g, 0.012, 0.03, 0.012, metal, 0, 0.045, -0.9);
    bx(g, 0.064, 0.012, 0.1, stripe, 0, 0.047, -0.05);
    muzzleZ = -0.92;
  } else {
    bx(g, 0.05, 0.085, 0.34, dark, 0, 0, -0.08);
    cyl(g, 0.013, 0.7, metal, 0, 0.012, -0.62);
    bx(g, 0.05, 0.06, 0.3, wood, 0, -0.02, -0.38);
    bx(g, 0.04, 0.1, 0.05, dark, 0, -0.08, 0.07, -0.3);
    bx(g, 0.05, 0.12, 0.3, wood, 0, -0.02, 0.28, 0.08);
    bx(g, 0.04, 0.14, 0.06, metal, 0, -0.1, -0.14, 0.2);
    // оптика
    cyl(g, 0.03, 0.3, dark, 0, 0.09, -0.12);
    cyl(g, 0.036, 0.04, metal, 0, 0.09, -0.29);
    cyl(g, 0.036, 0.04, metal, 0, 0.09, 0.05);
    bx(g, 0.02, 0.04, 0.03, metal, 0, 0.055, -0.12);
    bx(g, 0.05, 0.012, 0.08, stripe, 0, 0.04, -0.4);
    muzzleZ = -1.0;
  }

  // руки: права — на руків'ї, ліва — під цівкою
  const arms = new THREE.Group();
  g.add(arms);
  const lz = id === 'shotgun' ? -0.46 : id === 'smg' ? -0.34 : id === 'sniper' ? -0.4 : -0.42;
  bx(arms, 0.07, 0.075, 0.12, glove, 0.0, -0.11, 0.05);
  bx(arms, 0.06, 0.06, 0.5, sleeve, 0.06, -0.24, 0.3, 0.42, 0.0, -0.1);
  bx(arms, 0.076, 0.076, 0.12, glove, 0.0, -0.075, lz);
  bx(arms, 0.065, 0.065, 0.55, sleeve, -0.1, -0.2, lz + 0.35, 0.3, 0.18, 0.1);
  bx(arms, 0.064, 0.016, 0.2, stripe, 0.058, -0.205, 0.44, 0.42, 0, -0.1);

  const flash = new THREE.Group();
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), flashMat);
  const p2 = p1.clone(); p2.rotation.z = Math.PI / 2;
  const p3 = p1.clone(); p3.rotation.y = Math.PI / 2;
  flash.add(p1, p2, p3);
  flash.position.set(0, 0.01, muzzleZ - 0.08);
  flash.visible = false;
  g.add(flash);

  g.visible = false;
  return { group: g, flash, muzzleZ, arms };
}
