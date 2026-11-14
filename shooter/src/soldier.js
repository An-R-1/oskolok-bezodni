import * as THREE from 'three';

export const TEAMS = {
  red: {
    id: 'red', name: 'БАГРЯНІ', css: '#c8402f',
    vest: 0x7b221c, vest2: 0x4a1511, pants: 0x2b1c18, helmet: 0x45130f, accent: 0xc8402f,
  },
  blue: {
    id: 'blue', name: 'СИНІ', css: '#3f72d6',
    vest: 0x1c2f62, vest2: 0x101c40, pants: 0x0e1630, helmet: 0x0f1a3d, accent: 0x3f72d6,
  },
};

const geoCache = {};
function geo(w, h, d) {
  const k = w + ',' + h + ',' + d;
  return geoCache[k] || (geoCache[k] = new THREE.BoxGeometry(w, h, d));
}
const matCache = {};
function mat(color, rough = 0.85, metal = 0.05) {
  const k = color + ',' + rough + ',' + metal;
  return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true }));
}

const flashMat = new THREE.MeshBasicMaterial({
  color: 0xffd98a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
});

function nameSprite(name, css) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 10, 256, 44);
  g.font = 'bold 34px Oswald, Arial Narrow, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = css;
  g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(1.4, 0.35, 1);
  s.position.y = 2.2;
  return s;
}

export function createSoldier(teamId, name) {
  const T = TEAMS[teamId];
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  const add = (w, h, d, m, x, y, z, parent = g) => {
    const mesh = new THREE.Mesh(geo(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const vest = mat(T.vest), vest2 = mat(T.vest2), pants = mat(T.pants), helmet = mat(T.helmet);
  const skin = mat(0xb98f70), dark = mat(0x16171a, 0.6, 0.3), boots = mat(0x15110f);
  const accent = new THREE.MeshStandardMaterial({ color: T.accent, roughness: 0.7, flatShading: true });

  // ноги
  const mkLeg = (x) => {
    const p = new THREE.Group();
    p.position.set(x, 0.88, 0);
    add(0.21, 0.78, 0.25, pants, 0, -0.42, 0, p);
    add(0.23, 0.16, 0.34, boots, 0, -0.8, -0.04, p);
    add(0.23, 0.14, 0.27, vest2, 0, -0.5, -0.02, p); // наколінники
    g.add(p);
    return p;
  };
  const legL = mkLeg(-0.14), legR = mkLeg(0.14);

  // тулуб
  const body = new THREE.Group();
  g.add(body);
  add(0.54, 0.6, 0.31, vest, 0, 1.17, 0, body);
  add(0.4, 0.36, 0.1, vest2, 0, 1.2, -0.19, body);       // бронеплита
  add(0.12, 0.08, 0.04, accent, 0, 1.34, -0.25, body);   // нашивка команди
  add(0.56, 0.1, 0.33, dark, 0, 0.9, 0, body);            // пояс
  add(0.4, 0.44, 0.2, helmet, 0, 1.2, 0.25, body);        // рюкзак
  add(0.44, 0.06, 0.2, accent, 0, 1.44, 0.25, body);

  // голова
  add(0.22, 0.24, 0.24, skin, 0, 1.6, 0, body);
  add(0.235, 0.12, 0.255, dark, 0, 1.54, 0.005, body);    // балаклава
  add(0.3, 0.13, 0.33, helmet, 0, 1.74, 0.005, body);     // шолом
  add(0.32, 0.04, 0.12, vest2, 0, 1.69, -0.18, body);     // козирок
  add(0.26, 0.06, 0.03, dark, 0, 1.62, -0.125, body);     // окуляри

  // руки (тримають зброю вперед)
  const mkArm = (x, rz) => {
    const p = new THREE.Group();
    p.position.set(x, 1.4, -0.02);
    p.rotation.x = 1.35;
    p.rotation.z = rz;
    add(0.14, 0.52, 0.15, vest, 0, -0.26, 0, p);
    add(0.12, 0.12, 0.12, dark, 0, -0.55, 0, p);
    body.add(p);
    return p;
  };
  const armR = mkArm(0.35, -0.12), armL = mkArm(-0.35, 0.42);

  // зброя
  const gun = new THREE.Group();
  gun.position.set(0.1, 1.27, -0.38);
  add(0.07, 0.11, 0.62, dark, 0, 0, 0, gun);
  add(0.06, 0.07, 0.3, mat(0x5a3a22), 0, -0.01, -0.4, gun);
  add(0.04, 0.17, 0.08, dark, 0, -0.13, -0.06, gun);
  add(0.05, 0.1, 0.28, mat(0x5a3a22), 0, -0.02, 0.4, gun);
  add(0.025, 0.025, 0.3, dark, 0, 0.0, -0.7, gun);
  body.add(gun);

  // дульне полум'я
  const flash = new THREE.Group();
  const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), flashMat);
  const f2 = f1.clone(); f2.rotation.z = Math.PI / 2;
  const f3 = f1.clone(); f3.rotation.y = Math.PI / 2;
  flash.add(f1, f2, f3);
  flash.position.set(0.1, 1.27, -1.15);
  flash.visible = false;
  body.add(flash);

  const nameTag = nameSprite(name, T.css);
  g.add(nameTag);

  return { group: g, body, legL, legR, armL, armR, flash, nameTag };
}
