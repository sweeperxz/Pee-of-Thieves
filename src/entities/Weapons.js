import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp, TAU, randRange } from '../core/utils.js';

// ---------------------------------------------------------------------------
// Weapon catalogue
// ---------------------------------------------------------------------------
export const WEAPONS = [
  {
    id: 'sabre', slot: 1, type: 'melee',
    name: 'Сабля-швабра', short: 'Сабля',
    desc: 'Верная швабра, перекованная в абордажную саблю. Быстрые взмахи, третий удар в серии — сокрушительный.',
    damage: [34, 34, 54], range: 3.3, cooldown: 0.42, swingTime: 0.46,
    skins: [
      { id: 'standard', name: 'Походная швабра', price: 0, desc: 'Потёртая рукоять помнит немало палуб.',
        colors: { blade: { color: '#c3c9cf', metalness: 0.85, roughness: 0.32 }, guard: { color: '#c79a45', metalness: 0.9, roughness: 0.34 }, grip: { color: '#5a3a22', metalness: 0.05, roughness: 0.8 }, accent: { color: '#a4824e', metalness: 0.0, roughness: 0.95 } } },
      { id: 'abyss', name: 'Швабра глубин', price: 240, desc: 'Покрыта солью и ракушками. Пахнет штормом.',
        colors: { blade: { color: '#5f948b', metalness: 0.8, roughness: 0.5, emissive: '#0c2f2c', emissiveIntensity: 0.5 }, guard: { color: '#9c7a3a', metalness: 0.85, roughness: 0.45 }, grip: { color: '#28403d', metalness: 0.1, roughness: 0.8 }, accent: { color: '#3f8072', metalness: 0.0, roughness: 0.9 } } },
      { id: 'gold', name: 'Золотая швабра', price: 560, desc: 'Даже фитили завидуют такому блеску.',
        colors: { blade: { color: '#f4c84f', metalness: 1.0, roughness: 0.16, emissive: '#3a2600', emissiveIntensity: 0.35 }, guard: { color: '#ffe07a', metalness: 1.0, roughness: 0.14 }, grip: { color: '#6b2a1e', metalness: 0.1, roughness: 0.6 }, accent: { color: '#e9bd55', metalness: 0.85, roughness: 0.4 } } },
      { id: 'ghost', name: 'Швабра призрака', price: 840, desc: 'Светится холодным огнём Мертвецов.',
        colors: { blade: { color: '#9af4ea', metalness: 0.5, roughness: 0.2, emissive: '#37d8cc', emissiveIntensity: 1.5 }, guard: { color: '#6fe0d6', metalness: 0.7, roughness: 0.3, emissive: '#2ab5ad', emissiveIntensity: 0.9 }, grip: { color: '#1d3636', metalness: 0.1, roughness: 0.8 }, accent: { color: '#c9fff8', metalness: 0.1, roughness: 0.7, emissive: '#5fe8dc', emissiveIntensity: 0.8 } } },
    ],
  },
  {
    id: 'pistol', slot: 2, type: 'ranged',
    name: 'Кремнёвый пистоль', short: 'Пистоль',
    desc: 'Один точный выстрел. Попадание в череп наносит повышенный урон.',
    damage: 58, headMult: 1.65, range: 85, cooldown: 1.15, spread: 0.0035, pellets: 1, muzzleSpeed: 1,
    skins: [
      { id: 'standard', name: 'Флотский пистоль', price: 0, desc: 'Надёжен, пока не отсырел порох.',
        colors: { wood: { color: '#5c3b21', metalness: 0.05, roughness: 0.72 }, metal: { color: '#3b3e43', metalness: 0.9, roughness: 0.4 }, accent: { color: '#bb8d44', metalness: 0.9, roughness: 0.34 } } },
      { id: 'black', name: 'Чёрный клинок', price: 200, desc: 'Воронёная сталь не выдаст вас в ночи.',
        colors: { wood: { color: '#262220', metalness: 0.1, roughness: 0.65 }, metal: { color: '#131518', metalness: 0.95, roughness: 0.3 }, accent: { color: '#848b94', metalness: 0.95, roughness: 0.25 } } },
      { id: 'admiral', name: 'Адмиральский', price: 480, desc: 'Трофей с флагмана. Стреляет так же гордо, как выглядит.',
        colors: { wood: { color: '#5e261a', metalness: 0.1, roughness: 0.55 }, metal: { color: '#e6b84c', metalness: 1.0, roughness: 0.18, emissive: '#2a1c00', emissiveIntensity: 0.3 }, accent: { color: '#fff0b8', metalness: 1.0, roughness: 0.12 } } },
      { id: 'ghost', name: 'Призрачный выстрел', price: 760, desc: 'Пули из иного мира не ведают промаха.',
        colors: { wood: { color: '#1e3538', metalness: 0.1, roughness: 0.7 }, metal: { color: '#86efe2', metalness: 0.6, roughness: 0.22, emissive: '#2f9e97', emissiveIntensity: 0.9 }, accent: { color: '#d2fffa', metalness: 0.5, roughness: 0.2, emissive: '#57d8ce', emissiveIntensity: 0.8 } } },
    ],
  },
  {
    id: 'blunderbuss', slot: 3, type: 'cone',
    name: 'Мушкетон', short: 'Мушкетон',
    desc: 'Заряд картечи в упор. Сметает толпу скелетов на близкой дистанции.',
    damage: 15, range: 19, cooldown: 1.6, spread: 0.105, pellets: 9, headMult: 1.25,
    skins: [
      { id: 'standard', name: 'Корабельный мушкетон', price: 0, desc: 'Громкий аргумент в абордаже.',
        colors: { wood: { color: '#6b4526', metalness: 0.05, roughness: 0.75 }, metal: { color: '#4b4e54', metalness: 0.9, roughness: 0.42 }, accent: { color: '#c79a45', metalness: 0.9, roughness: 0.34 } } },
      { id: 'copper', name: 'Медный гром', price: 260, desc: 'Раструб из меди гудит, как штормовой колокол.',
        colors: { wood: { color: '#4a2c19', metalness: 0.08, roughness: 0.7 }, metal: { color: '#b86e3c', metalness: 0.95, roughness: 0.32 }, accent: { color: '#efb173', metalness: 0.95, roughness: 0.26 } } },
      { id: 'kraken', name: 'Гнев Кракена', price: 580, desc: 'В раструбе мерцает осколок глаза глубин.',
        colors: { wood: { color: '#34190f', metalness: 0.1, roughness: 0.6 }, metal: { color: '#e9ba50', metalness: 1.0, roughness: 0.2, emissive: '#2a1c00', emissiveIntensity: 0.3 }, accent: { color: '#3fd6c8', metalness: 0.3, roughness: 0.25, emissive: '#1fa89c', emissiveIntensity: 1.1 } } },
      { id: 'abyss', name: 'Дыхание бездны', price: 820, desc: 'Каждый выстрел — шёпот утонувших.',
        colors: { wood: { color: '#162b2f', metalness: 0.1, roughness: 0.7 }, metal: { color: '#8ff0e2', metalness: 0.6, roughness: 0.22, emissive: '#2fbdb4', emissiveIntensity: 0.95 }, accent: { color: '#c4fcf6', metalness: 0.4, roughness: 0.2, emissive: '#5ce2d8', emissiveIntensity: 0.9 } } },
    ],
  },
];

// ---------------------------------------------------------------------------
// Viewmodel builders
// ---------------------------------------------------------------------------
function mkMat(rough = 0.6, metal = 0.2) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough, metalness: metal });
  m.envMapIntensity = 0.25;
  return m;
}

let _woodTex = null;
function getWoodTex() {
  if (_woodTex) return _woodTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const gr = ctx.createLinearGradient(0, 0, 128, 0);
  gr.addColorStop(0, '#ead8ba'); gr.addColorStop(0.42, '#fff8e8'); gr.addColorStop(0.58, '#f0e0c4'); gr.addColorStop(1, '#dfcaa6');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, 128, 128);
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 80; i++) {
    ctx.strokeStyle = `rgba(${55 + rnd() * 35},${32 + rnd() * 24},${16 + rnd() * 14},${0.08 + rnd() * 0.2})`;
    ctx.lineWidth = 0.6 + rnd() * 1.8;
    const x = rnd() * 128;
    ctx.beginPath(); ctx.moveTo(x, 0);
    for (let y = 0; y <= 128; y += 16) ctx.lineTo(x + Math.sin(y * 0.08 + i * 0.7) * 2.5, y);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  _woodTex = t;
  return t;
}

let _fixedMats = null;
function fixedMats() {
  if (_fixedMats) return _fixedMats;
  _fixedMats = {
    skin: new THREE.MeshStandardMaterial({ color: '#cf9165', roughness: 0.72, metalness: 0.02 }),
    skinShade: new THREE.MeshStandardMaterial({ color: '#ac744f', roughness: 0.78, metalness: 0.02 }),
    sleeve: new THREE.MeshStandardMaterial({ color: '#d8c6a0', roughness: 0.94 }),
    cuff: new THREE.MeshStandardMaterial({ color: '#5b452f', roughness: 0.88 }),
    leather: new THREE.MeshStandardMaterial({ color: '#4c3524', roughness: 0.82 }),
    leatherDark: new THREE.MeshStandardMaterial({ color: '#2d2118', roughness: 0.86 }),
    flint: new THREE.MeshStandardMaterial({ color: '#3a3f44', roughness: 0.5, metalness: 0.1 }),
    bore: new THREE.MeshBasicMaterial({ color: 0x050505, side: THREE.DoubleSide }),
  };
  return _fixedMats;
}

function addLimb(parent, ax, ay, az, dx, dy, dz, len, rStart, rEnd, mat, radial = 10) {
  const geo = new THREE.CylinderGeometry(rEnd, rStart, len, radial);
  const m = new THREE.Mesh(geo, mat);
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  m.position.set(ax + dir.x * len / 2, ay + dir.y * len / 2, az + dir.z * len / 2);
  parent.add(m);
  return m;
}

function addForearm(parent, F, wx, wy, wz, dx, dy, dz) {
  const d = new THREE.Vector3(dx, dy, dz).normalize();
  const cuffLen = 0.075;
  addLimb(parent, wx, wy, wz, d.x, d.y, d.z, cuffLen, 0.058, 0.066, F.cuff, 10);
  const sx = wx + d.x * cuffLen * 0.6, sy = wy + d.y * cuffLen * 0.6, sz = wz + d.z * cuffLen * 0.6;
  addLimb(parent, sx, sy, sz, d.x, d.y, d.z, 0.46, 0.062, 0.09, F.sleeve, 12);
  const roll = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.015, 6, 14), F.sleeve);
  roll.position.set(sx + d.x * 0.035, sy + d.y * 0.035, sz + d.z * 0.035);
  roll.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
  parent.add(roll);
}

function addGunHand(parent, F) {
  const hand = new THREE.Group();
  hand.position.set(0.0, -0.115, 0.095);
  hand.rotation.x = -0.82; // align local Y with the angled grip
  parent.add(hand);
  // back of the hand / palm sits on the far-right side of the grip
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), F.skin);
  palm.position.set(0.03, -0.012, 0.018);
  palm.scale.set(0.62, 1.02, 0.95);
  hand.add(palm);
  const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.075, 3, 8), F.skinShade);
  back.position.set(0.042, 0.03, 0.006);
  back.rotation.z = 0.12;
  hand.add(back);
  // four fingers curling around the camera-facing left/back side of the grip
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0195, 0.086, 3, 8), i === 0 ? F.skin : F.skinShade);
    f.position.set(-0.034 + i * 0.005, -0.056 + i * 0.039, 0.008);
    f.rotation.x = Math.PI / 2;
    f.rotation.z = 0.12;
    hand.add(f);
  }
  // thumb laid over the top-back of the grip
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.075, 3, 8), F.skin);
  thumb.position.set(-0.014, 0.05, 0.036);
  thumb.rotation.set(1.15, 0, -0.5);
  hand.add(thumb);
  // trigger finger
  const index = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.062, 3, 8), F.skin);
  index.position.set(-0.02, 0.055, -0.06);
  index.rotation.set(0.95, 0.2, 1.1);
  hand.add(index);
  return hand;
}

function addSabreHand(parent, F) {
  const hand = new THREE.Group();
  hand.position.set(0, -0.005, 0.095);
  parent.add(hand);
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), F.skin);
  palm.position.set(0.04, -0.026, 0.01);
  palm.scale.set(0.62, 0.95, 1.05);
  hand.add(palm);
  const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.08, 3, 8), F.skinShade);
  back.position.set(0.045, 0.022, 0.02);
  back.rotation.x = Math.PI / 2;
  hand.add(back);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0155, 0.072, 3, 6), F.skinShade);
    f.position.set(0.0, -0.03, -0.02 + i * 0.036);
    f.rotation.z = Math.PI / 2;
    hand.add(f);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.065, 3, 6), F.skin);
  thumb.position.set(-0.022, 0.032, 0.075);
  thumb.rotation.set(0.25, 0, 0.5);
  hand.add(thumb);
  return hand;
}

function buildSabre() {
  const g = new THREE.Group();
  const F = fixedMats();
  const roleMats = { blade: mkMat(0.22, 0.96), guard: mkMat(0.3, 0.92), grip: mkMat(0.78, 0.05), accent: mkMat(0.95, 0.0) };
  roleMats.blade.envMapIntensity = 0.14;
  roleMats.guard.envMapIntensity = 0.35;
  // wrapped grip (mop handle)
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.24, 12), roleMats.grip);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(0, 0, 0.1);
  g.add(grip);
  for (let i = 0; i < 5; i++) {
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.0285, 0.0065, 6, 14), F.leatherDark);
    wrap.position.set(0, 0, 0.015 + i * 0.042);
    g.add(wrap);
  }
  // pommel
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), roleMats.guard);
  pommel.position.set(0, 0.004, 0.235); pommel.scale.set(1, 0.92, 0.9);
  g.add(pommel);
  // brass cup guard + quillon + knuckle bow
  const guard = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12, 0, TAU, 0, Math.PI * 0.6), roleMats.guard);
  guard.position.set(0, -0.008, -0.04);
  guard.rotation.x = Math.PI / 2;
  guard.scale.set(1, 0.7, 1.0);
  g.add(guard);
  const guardRing = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.013, 8, 22), roleMats.guard);
  guardRing.position.set(0, -0.004, -0.045);
  g.add(guardRing);
  const quillon = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.17, 8), roleMats.guard);
  quillon.rotation.z = Math.PI / 2;
  quillon.position.set(0, -0.022, -0.045);
  g.add(quillon);
  const knuckle = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.01, 6, 18, Math.PI), roleMats.guard);
  knuckle.position.set(0, -0.015, 0.085);
  knuckle.rotation.set(0, Math.PI / 2, Math.PI);
  g.add(knuckle);
  // mop bristle tuft under guard
  const tuft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.072, 0.2, 10, 2), roleMats.accent);
  tuft.position.set(0, -0.105, -0.075);
  tuft.rotation.x = 0.55;
  g.add(tuft);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 6, 12), roleMats.guard);
  collar.position.set(0, -0.042, -0.052); collar.rotation.x = 0.9;
  g.add(collar);
  // curved sabre blade: swept diamond cross-section along a rising spine
  {
    const N = 20, len = 0.78, curve = 0.2, rootW = 0.095, tipW = 0.014, thick = 0.022;
    const rings = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const z = -(0.015 + len * t);
      const y = curve * Math.pow(t, 1.85) + 0.004;
      let w = lerp(rootW, tipW, Math.pow(t, 1.3));
      if (t > 0.82) w *= Math.max(0.04, 1 - Math.pow((t - 0.82) / 0.18, 1.7) * 0.96);
      const th = thick * (1 - 0.72 * t);
      rings.push([
        [0, y + w * 0.58, z],
        [th * 0.5, y - w * 0.05, z],
        [0, y - w * 0.42, z],
        [-th * 0.5, y - w * 0.05, z],
      ]);
    }
    const pos = [];
    const tri = (a, b, c) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < N; i++) {
      const A = rings[i], B = rings[i + 1];
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        tri(A[k], A[k2], B[k]);
        tri(A[k2], B[k2], B[k]);
      }
    }
    const L = rings[N];
    const tipPt = [0, curve + 0.014, -(0.015 + len) - 0.045];
    for (let k = 0; k < 4; k++) tri(L[k], L[(k + 1) % 4], tipPt);
    const bladeGeo = new THREE.BufferGeometry();
    bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bladeGeo.computeVertexNormals();
    const blade = new THREE.Mesh(bladeGeo, roleMats.blade);
    blade.rotation.z = -0.9;
    g.add(blade);
    // forged fuller strip along the spine
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.012, len * 0.55), roleMats.accent);
    ridge.position.set(0.03, 0.02, -0.23);
    ridge.rotation.set(0.12, 0, -0.9);
    g.add(ridge);
  }
  // hand + arm holding the grip
  addSabreHand(g, F);
  addForearm(g, F, 0.055, -0.035, 0.165, 0.36, -0.42, 0.83);
  g.scale.setScalar(0.9);
  g.userData.roleMats = roleMats;
  g.userData.muzzle = null;
  return g;
}

// Side-profile extrusion: points are [forwardDistance, height]; mesh is centred on X.
function extrudeProfile(points, depth, bevel = 0.007) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2); // profile forward -> -Z, thickness -> X
  return geo;
}

function buildGunBase(roleMats, long = false) {
  const g = new THREE.Group();
  const F = fixedMats();
  const wood = roleMats.wood, metal = roleMats.metal, accent = roleMats.accent;
  const barrelY = 0.058;
  const breechZ = 0.045;

  // ---- stock with curved pirate pistol grip / fore-end ----
  const stockPts = long ? [
    [0.50, 0.04], [0.50, -0.012], [0.1, -0.022], [0.02, -0.05], [-0.05, -0.072],
    [-0.085, -0.135], [-0.13, -0.215], [-0.205, -0.225], [-0.24, -0.165], [-0.225, -0.085],
    [-0.15, -0.038], [-0.06, 0.004], [-0.008, 0.028], [0.08, 0.045],
  ] : [
    [0.31, 0.035], [0.31, -0.004], [0.07, -0.014], [0.0, -0.044], [-0.04, -0.062],
    [-0.08, -0.122], [-0.122, -0.2], [-0.195, -0.212], [-0.23, -0.16], [-0.218, -0.085],
    [-0.148, -0.036], [-0.058, 0.004], [-0.008, 0.028], [0.06, 0.042],
  ];
  g.add(new THREE.Mesh(extrudeProfile(stockPts, 0.052, 0.006), wood));

  // brass butt plate
  const butt = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.19, 0.028), accent);
  butt.position.set(0, -0.15, 0.222);
  butt.rotation.x = 0.3;
  g.add(butt);

  // ---- barrel (octagonal iron, muzzle at -Z) ----
  const barrelLen = long ? 0.66 : 0.5;
  const rBreech = long ? 0.03 : 0.022;
  const rMuzzle = long ? 0.026 : 0.017;
  const bGeo = new THREE.CylinderGeometry(rMuzzle, rBreech, barrelLen, 10, 1);
  bGeo.rotateX(-Math.PI / 2); // top radius -> muzzle (-Z)
  const barrel = new THREE.Mesh(bGeo, metal);
  barrel.position.set(0, barrelY, breechZ - barrelLen / 2);
  g.add(barrel);
  const barrelEndZ = breechZ - barrelLen;

  // muzzle hardware
  let muzzleZ;
  if (long) {
    // flared blunderbuss bell
    const flareLen = 0.2;
    const flareGeo = new THREE.CylinderGeometry(0.088, 0.03, flareLen, 16, 1, true);
    flareGeo.rotateX(-Math.PI / 2);
    const flare = new THREE.Mesh(flareGeo, metal);
    const fz = barrelEndZ - flareLen / 2 + 0.03;
    flare.position.set(0, barrelY, fz);
    g.add(flare);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.013, 8, 20), accent);
    rim.position.set(0, barrelY, fz - flareLen / 2);
    g.add(rim);
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.082, 16), F.bore);
    bore.position.set(0, barrelY, fz - flareLen / 2 + 0.03);
    g.add(bore);
    muzzleZ = fz - flareLen / 2 - 0.02;
  } else {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.024, 0.04, 12, 1, true), accent);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, barrelY, barrelEndZ - 0.005);
    g.add(ring);
    const muzzleCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.02, 10), accent);
    muzzleCap.rotation.x = Math.PI / 2;
    muzzleCap.position.set(0, barrelY, barrelEndZ - 0.015);
    g.add(muzzleCap);
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.019, 12), F.bore);
    bore.position.set(0, barrelY, barrelEndZ - 0.027);
    g.add(bore);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.028, 0.022), accent);
    sight.position.set(0, barrelY + rMuzzle + 0.008, barrelEndZ + 0.07);
    g.add(sight);
    muzzleZ = barrelEndZ - 0.04;
  }

  // brass barrel bands
  const bandZ = long ? [0.18, 0.42, 0.68] : [0.26];
  for (const f of bandZ) {
    const z = breechZ - barrelLen * f;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(rBreech + 0.004, rBreech + 0.004, 0.028, 10), accent);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, barrelY, z);
    g.add(band);
  }

  // ramrod under barrel
  const rodLen = long ? 0.56 : 0.33;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, rodLen, 6), wood);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(0, 0.008, breechZ - rodLen / 2 - 0.02);
  g.add(rod);
  const rodTip = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 6), accent);
  rodTip.rotation.x = Math.PI / 2;
  rodTip.position.set(0, 0.008, breechZ - rodLen - 0.03);
  g.add(rodTip);

  // ---- flintlock mechanism on the right side (+X) ----
  const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.062, 0.165), metal);
  lockPlate.position.set(-0.036, 0.01, -0.01);
  g.add(lockPlate);
  const pan = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.014, 0.042), accent);
  pan.position.set(-0.047, 0.034, -0.035);
  g.add(pan);
  const frizzen = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.056, 0.024), accent);
  frizzen.position.set(-0.047, 0.058, -0.068);
  frizzen.rotation.x = -0.3;
  g.add(frizzen);
  // cock / hammer with flint
  const cock = new THREE.Group();
  cock.position.set(-0.05, 0.028, 0.048);
  g.add(cock);
  const cockArm = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.07, 0.024), metal);
  cockArm.position.set(0, 0.032, 0.016);
  cockArm.rotation.x = -0.55;
  cock.add(cockArm);
  const cockNeck = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.042, 0.022), metal);
  cockNeck.position.set(0, 0.066, 0.0);
  cockNeck.rotation.x = 0.35;
  cock.add(cockNeck);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.02, 0.04), metal);
  jaw.position.set(0, 0.085, -0.012);
  jaw.rotation.x = 0.35;
  cock.add(jaw);
  const flint = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.016, 0.018), F.flint);
  flint.position.set(0, 0.084, 0.006);
  flint.rotation.x = 0.35;
  cock.add(flint);
  const screw = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), accent);
  screw.position.set(-0.05, 0.012, 0.052);
  g.add(screw);

  // trigger guard + trigger
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 14), accent);
  guard.rotation.y = Math.PI / 2;
  guard.scale.set(0.92, 0.75, 1);
  guard.position.set(0, -0.072, 0.018);
  g.add(guard);
  const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.048, 0.014), metal);
  trigger.position.set(0, -0.06, 0.012);
  trigger.rotation.x = -0.25;
  g.add(trigger);

  // ---- hand + forearm ----
  addGunHand(g, F);
  addForearm(g, F, 0.03, -0.155, 0.155, 0.36, -0.44, 0.82);

  // muzzle marker (used for flashes/smoke)
  const m = new THREE.Object3D();
  m.position.set(0, barrelY, muzzleZ - 0.02);
  g.add(m);
  g.userData.muzzle = m;
  g.scale.setScalar(0.95);
  return g;
}

function buildPistol() {
  const roleMats = { wood: mkMat(0.72, 0.05), metal: mkMat(0.38, 0.92), accent: mkMat(0.32, 0.92) };
  roleMats.wood.map = getWoodTex();
  roleMats.metal.envMapIntensity = 0.12;
  const g = buildGunBase(roleMats, false);
  g.userData.roleMats = roleMats;
  return g;
}

function buildBlunderbuss() {
  const roleMats = { wood: mkMat(0.75, 0.05), metal: mkMat(0.4, 0.92), accent: mkMat(0.32, 0.92) };
  roleMats.wood.map = getWoodTex();
  roleMats.metal.envMapIntensity = 0.12;
  const g = buildGunBase(roleMats, true);
  g.userData.roleMats = roleMats;
  return g;
}

const BASE_POSE = {
  sabre: { pos: new THREE.Vector3(0.33, -0.23, -0.48), rot: new THREE.Euler(0.2, 0.4, 0.36) },
  pistol: { pos: new THREE.Vector3(0.29, -0.1, -0.46), rot: new THREE.Euler(0.02, 0.24, -0.05) },
  blunderbuss: { pos: new THREE.Vector3(0.3, -0.1, -0.44), rot: new THREE.Euler(0.02, 0.22, -0.05) },
};

export class WeaponSystem {
  constructor(game, camera) {
    this.game = game;
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.name = 'viewmodel';
    camera.add(this.root);
    this.views = {};
    const builders = { sabre: buildSabre, pistol: buildPistol, blunderbuss: buildBlunderbuss };
    for (const w of WEAPONS) {
      const vg = builders[w.id]();
      vg.visible = false;
      vg.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 30; o.castShadow = false; o.receiveShadow = false; } });
      this.root.add(vg);
      this.views[w.id] = { group: vg, weapon: w, roleMats: vg.userData.roleMats, muzzle: vg.userData.muzzle };
    }
    this.current = 0;
    this.skinByWeapon = { sabre: 'standard', pistol: 'standard', blunderbuss: 'standard' };
    this.hidden = false;
    this.cooldown = 0;
    this.reloadTotal = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.swingT = -1;
    this.swingDone = true;
    this.swingCombo = 0;
    this.kick = 0;
    this.reloadSfxPlayed = false;
    this.swayX = 0; this.swayY = 0;
    this.equipAnim = 0;
    this.swimT = 0;
    this.aimT = 0;
    this.time = 0;
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this.setWeapon(0, true);
    this.applyAllSkins();
  }

  get weapon() { return WEAPONS[this.current]; }
  get skin() {
    const w = this.weapon;
    return w.skins.find(s => s.id === this.skinByWeapon[w.id]) || w.skins[0];
  }

  setHidden(h) {
    this.hidden = h;
    this.root.visible = !h;
    if (h) { this.swingT = -1; this.swingDone = true; }
  }

  setWeapon(idx, silent = false) {
    idx = clamp(idx | 0, 0, WEAPONS.length - 1);
    if (idx === this.current && !silent) return;
    this.current = idx;
    for (const w of WEAPONS) this.views[w.id].group.visible = (w === this.weapon);
    this.swingT = -1; this.swingDone = true;
    this.equipAnim = 1;
    this.combo = 0; this.comboTimer = 0;
    if (!silent) this.game.audio?.play('reload');
  }

  applyAllSkins() {
    for (const w of WEAPONS) {
      const view = this.views[w.id];
      const skin = w.skins.find(s => s.id === this.skinByWeapon[w.id]) || w.skins[0];
      for (const [role, mat] of Object.entries(view.roleMats)) {
        const c = skin.colors[role] || skin.colors[Object.keys(skin.colors)[0]];
        mat.color.set(c.color);
        // viewmodel sits in the camera's shadow; lift the albedo so wood/iron stay readable
        mat.color.multiplyScalar(role === 'wood' ? 2.4 : role === 'metal' ? 1.8 : role === 'grip' ? 1.4 : role === 'blade' ? 0.9 : 1.15);
        if (role === 'metal') { mat.color.r *= 1.12; mat.color.b *= 0.84; }
        mat.metalness = role === 'metal' ? Math.min(c.metalness ?? 0.5, 0.55)
          : role === 'blade' ? Math.min(c.metalness ?? 0.5, 0.45)
          : (c.metalness ?? 0.5);
        mat.roughness = role === 'blade' ? Math.max(c.roughness ?? 0.35, 0.44) : (c.roughness ?? 0.5);
        if (role === 'metal') mat.envMapIntensity = 0.14;
        else if (role === 'blade') mat.envMapIntensity = 0.05;
        if (c.emissive) { mat.emissive.set(c.emissive); mat.emissiveIntensity = c.emissiveIntensity ?? 0.8; }
        else { mat.emissive.set('#000000'); mat.emissiveIntensity = 0; }
        mat.needsUpdate = true;
      }
    }
  }

  equipSkin(weaponId, skinId) {
    this.skinByWeapon[weaponId] = skinId;
    this.applyAllSkins();
  }

  // Called on primary action (mouse down / tap)
  trigger() {
    if (this.hidden) return false;
    const w = this.weapon;
    const audio = this.game.audio, fx = this.game.effects;
    if (w.type === 'melee') {
      if (this.swingT >= 0 && this.swingT < w.swingTime * 0.62) return false;
      if (this.comboTimer <= 0) this.combo = 0; else this.combo = (this.combo + 1) % 3;
      this.comboTimer = 1.05;
      this.swingCombo = this.combo;
      this.swingT = 0;
      this.swingDone = false;
      audio?.play('swing');
      return true;
    }
    // firearms
    if (this.cooldown > 1e-4) { audio?.play('empty'); return false; }
    this.fireGun(w);
    return true;
  }

  fireGun(w) {
    const camera = this.camera, audio = this.game.audio, fx = this.game.effects, combat = this.game.combat;
    const origin = camera.getWorldPosition(this._v1).clone();
    const dir = camera.getWorldDirection(this._v2).clone();
    const isBlunder = w.type === 'cone';
    const muzzlePos = this.views[w.id].muzzle ? this.views[w.id].muzzle.getWorldPosition(new THREE.Vector3()) : origin.clone().addScaledVector(dir, 0.6);
    let totalDmg = 0, anyHit = false, anyHead = false, anyKill = false;
    const pellets = w.pellets;
    for (let p = 0; p < pellets; p++) {
      const d = dir.clone();
      const spread = w.spread * (isBlunder ? Math.sqrt(Math.random()) : 1);
      if (spread > 0) {
        const a = Math.random() * TAU, r = spread;
        // build orthonormal basis
        const up = Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        const right = new THREE.Vector3().crossVectors(d, up).normalize();
        const up2 = new THREE.Vector3().crossVectors(right, d).normalize();
        d.addScaledVector(right, Math.cos(a) * r).addScaledVector(up2, Math.sin(a) * r).normalize();
      }
      const res = combat.rayShot(origin, d, w.range);
      if (res && res.enemy) {
        anyHit = true;
        if (res.headshot) anyHead = true;
        const dmg = w.damage * (res.headshot ? (w.headMult || 1) : 1);
        totalDmg += dmg;
        const out = res.enemy.takeDamage(dmg, res.point, d, { headshot: res.headshot, source: w.id });
        if (out && out.killed) anyKill = true;
      } else if (res && res.point) {
        // world impacts for a few pellets only
        if (!isBlunder || p % 3 === 0) {
          if (res.water) fx?.splash(res.point.x, res.point.y, res.point.z, 5, 0.8);
          else { fx?.dust(res.point.x, res.point.y, res.point.z, 3, [0.55, 0.5, 0.42]); fx?.sparks(res.point.x, res.point.y, res.point.z, 3, [1, 0.8, 0.5], 2.2); }
        }
      }
    }
    if (anyHit) {
      audio?.play(isBlunder ? 'hit' : 'skeletonHit');
    }
    audio?.play(isBlunder ? 'blunderbuss' : 'pistol');
    fx?.muzzleSmoke(muzzlePos.x, muzzlePos.y, muzzlePos.z, dir.x, dir.z);
    if (!isBlunder) fx?.flash(muzzlePos.x, muzzlePos.y, muzzlePos.z, 0xffd28a, 1.8, 0.06);
    if (isBlunder) {
      // big muzzle cone fire flash
      fx?.flash(muzzlePos.x + dir.x * 0.3, muzzlePos.y + dir.y * 0.3, muzzlePos.z + dir.z * 0.3, 0xffb45a, 3.2, 0.1);
      fx?.sparks(muzzlePos.x, muzzlePos.y, muzzlePos.z, 8, [1, 0.7, 0.3], 5);
    }
    this.kick = 1;
    this.cooldown = w.cooldown;
    this.reloadTotal = w.cooldown;
    this.reloadSfxPlayed = false;
    this.game.onWeaponFired?.(w, { anyHit, anyHead, anyKill, damage: totalDmg });
  }

  update(dt, state = {}) {
    this.time += dt;
    const w = this.weapon;
    const view = this.views[w.id];
    this.cooldown = Math.max(0, this.cooldown - dt);
    // reload sound cue near end
    if (!this.reloadSfxPlayed && this.cooldown > 0 && this.cooldown < this.reloadTotal * 0.42 && this.reloadTotal > 0.5) {
      this.reloadSfxPlayed = true;
      if (!this.hidden && w.type !== 'melee') this.game.audio?.play('reload');
    }
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
    this.kick = damp(this.kick, 0, 10, dt);
    this.equipAnim = damp(this.equipAnim, 0, 7, dt);

    // melee swing progress (3 smooth arcs: forehand cut, backhand cut, overhead chop)
    let sx0 = 0, sy0 = 0, sz0 = 0, srx = 0, sry = 0, srz = 0;
    if (this.swingT >= 0) {
      this.swingT += dt;
      const t = clamp(this.swingT / w.swingTime, 0, 1);
      if (!this.swingDone && t >= 0.32) {
        this.swingDone = true;
        this.doMeleeHit(w);
      }
      const k = this.swingCombo;
      const wind = smoothstep(0.0, 0.2, t) * (1 - smoothstep(0.2, 0.42, t));
      const slash = smoothstep(0.16, 0.44, t) * (1 - smoothstep(0.66, 1.0, t));
      const follow = smoothstep(0.34, 0.58, t) * (1 - smoothstep(0.62, 1.0, t));
      if (k === 0) {
        sx0 = 0.08 * wind + 0.16 * slash - 0.1 * follow;
        sy0 = 0.1 * wind - 0.14 * slash - 0.04 * follow;
        sz0 = 0.07 * wind - 0.22 * slash;
        srx = -0.55 * wind + 1.35 * slash;
        sry = -0.5 * wind + 0.95 * slash;
        srz = -0.55 * wind - 1.05 * slash + 0.35 * follow;
      } else if (k === 1) {
        sx0 = -0.16 * wind + 0.22 * slash - 0.06 * follow;
        sy0 = -0.06 * wind + 0.1 * slash;
        sz0 = 0.05 * wind - 0.2 * slash;
        srx = -0.35 * wind + 1.0 * slash;
        sry = 0.7 * wind - 1.15 * slash;
        srz = 0.65 * wind + 1.1 * slash - 0.4 * follow;
      } else {
        sx0 = -0.02 * wind + 0.02 * slash;
        sy0 = 0.26 * wind - 0.24 * slash;
        sz0 = 0.08 * wind - 0.28 * slash;
        srx = -0.95 * wind + 1.75 * slash;
        sry = 0.3 * wind - 0.2 * slash;
        srz = 0.32 * wind - 0.3 * slash;
      }
      if (this.swingT >= w.swingTime) { this.swingT = -1; this.swingDone = true; }
    }

    // Equip / stow animation (1 -> 0)
    const eq = this.equipAnim;
    const eqCurve = eq * eq;
    // Sway & bob
    const s = state;
    const bob = s.bobAmp ?? 0;
    const bp = s.bobPhase ?? 0;
    const swayTX = clamp(-(s.lookDX || 0) * 0.0006, -0.04, 0.04);
    const swayTY = clamp((s.lookDY || 0) * 0.0006, -0.035, 0.035);
    this.swayX = damp(this.swayX, swayTX, 9, dt);
    this.swayY = damp(this.swayY, swayTY, 9, dt);
    this.swimT = damp(this.swimT, s.swimming ? (s.submerged ? 1 : 0.6) : 0, 4, dt);

    const base = BASE_POSE[w.id];
    const g = view.group;
    const t = this.time;
    const breathe = Math.sin(t * 1.35);
    const swim = this.swimT;
    let px = base.pos.x + this.swayX + Math.sin(bp) * 0.016 * bob - eqCurve * 0.06;
    let py = base.pos.y + this.swayY - Math.abs(Math.cos(bp)) * 0.018 * bob
      + breathe * 0.004 * (1 - bob * 0.5) - eqCurve * 0.3 - swim * 0.06;
    let pz = base.pos.z + eqCurve * 0.05;
    let rx = base.rot.x + this.swayY * 1.1 + breathe * 0.008 - eqCurve * 0.5 + swim * 0.12;
    let ry = base.rot.y + this.swayX * 1.5 + Math.sin(t * 0.7) * 0.006;
    let rz = base.rot.z + Math.sin(bp) * 0.028 * bob + Math.sin(t * 0.9 + 0.7) * 0.012 + eqCurve * 0.35 - swim * 0.09;

    // airborne drag
    if (s.falling) { py -= 0.035; rx += 0.1; }

    if (w.type !== 'melee') {
      // recoil kick: back, muzzle up, slight roll
      pz += this.kick * 0.11;
      rx += this.kick * 0.3;
      py += this.kick * 0.025;
      rz += this.kick * 0.05;
      // reload: dip, cant the muzzle, wobble and settle back
      if (this.cooldown > 0 && this.reloadTotal > 0.05) {
        const rp = clamp(1 - this.cooldown / this.reloadTotal, 0, 1);
        const env = Math.sin(Math.min(1, rp * 1.1) * Math.PI);
        const settle = Math.sin(clamp((rp - 0.82) / 0.18, 0, 1) * Math.PI) * 0.35;
        py -= env * 0.085 - settle * 0.03;
        px -= env * 0.04;
        rx -= env * 0.36 - settle * 0.12;
        rz += env * 0.5 + Math.sin(rp * 22) * 0.02 * env;
        ry -= env * 0.12;
      }
    } else {
      px += sx0; py += sy0; pz += sz0;
      rx += srx; ry += sry; rz += srz;
    }
    // sprint sway
    if (s.sprinting) { rz += -0.14; rx += 0.07; py -= 0.02; px += Math.sin(bp) * 0.02; }
    // optional aim pose (reserved for an aim state)
    this.aimT = damp(this.aimT, s.aiming ? 1 : 0, 10, dt);
    if (this.aimT > 0.001) {
      const a = this.aimT;
      px = lerp(px, 0.07, a); py = lerp(py, -0.02, a); pz = lerp(pz, -0.14, a);
      rx = lerp(rx, 0, a); ry = lerp(ry, 0, a); rz = lerp(rz, 0, a);
    }
    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz, 'YXZ');
  }

  doMeleeHit(w) {
    const game = this.game;
    const camera = this.camera;
    const origin = camera.getWorldPosition(this._v1).clone();
    const dir = camera.getWorldDirection(this._v2).clone();
    const dmg = w.damage[this.swingCombo] ?? w.damage[0];
    const res = game.combat.melee(origin, dir, w.range, dmg, { source: 'sabre', heavy: this.swingCombo === 2 });
    if (res && res.hit) {
      game.effects?.flash(res.point.x, res.point.y, res.point.z, 0xfff0c0, 1.6, 0.09);
    }
    game.onMeleeSwing?.(res);
  }

  // Debug / telemetry for HUD
  getHudState() {
    const w = this.weapon, sk = this.skin;
    return {
      slot: w.slot, name: w.name, skinName: sk.name, type: w.type,
      cooldown: this.cooldown, reloadTotal: this.reloadTotal,
      reloading: this.cooldown > 0.02,
      combo: this.combo,
    };
  }
}
