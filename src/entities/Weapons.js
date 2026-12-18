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
  return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough, metalness: metal });
}

function buildSabre() {
  const g = new THREE.Group();
  const roleMats = { blade: mkMat(0.25, 0.95), guard: mkMat(0.34, 0.9), grip: mkMat(0.8, 0.05), accent: mkMat(0.95, 0.0) };
  // grip (mop handle)
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.22, 10), roleMats.grip);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(0, 0, 0.08);
  g.add(grip);
  // wrap rings
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.007, 6, 10), roleMats.accent);
    ring.position.set(0, 0, 0.02 + i * 0.045);
    g.add(ring);
  }
  // pommel
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), roleMats.guard);
  pommel.position.set(0, 0, 0.2); pommel.scale.set(1, 1, 0.85);
  g.add(pommel);
  // guard cup
  const guard = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10, 0, TAU, 0, Math.PI * 0.62), roleMats.guard);
  guard.position.set(0, -0.005, -0.045);
  guard.rotation.x = Math.PI / 2; // cup opening forward
  guard.scale.set(1, 0.72, 1);
  g.add(guard);
  const guardRing = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.011, 8, 18), roleMats.guard);
  guardRing.position.set(0, 0, -0.045);
  g.add(guardRing);
  const knuckle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 14, Math.PI), roleMats.guard);
  knuckle.position.set(0, -0.005, 0.015); knuckle.rotation.set(0, 0, Math.PI);
  g.add(knuckle);
  // mop bristle tuft under guard
  const tuft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.17, 9, 1), roleMats.accent);
  tuft.position.set(0, -0.09, -0.075);
  tuft.rotation.x = 0.55;
  g.add(tuft);
  // curved sabre blade: swept diamond cross-section along a rising spine
  {
    const N = 18, len = 0.8, curve = 0.095, rootW = 0.1, tipW = 0.016, thick = 0.02;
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
    const tipPt = [0, curve + 0.014, -(0.015 + len) - 0.04];
    for (let k = 0; k < 4; k++) tri(L[k], L[(k + 1) % 4], tipPt);
    const bladeGeo = new THREE.BufferGeometry();
    bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bladeGeo.computeVertexNormals();
    const blade = new THREE.Mesh(bladeGeo, roleMats.blade);
    blade.position.set(0, 0, 0);
    g.add(blade);
    // fuller ridge strip near the spine for a forged look
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, len * 0.55), roleMats.accent);
    ridge.position.set(0, 0.028, -0.26);
    ridge.rotation.x = 0.11;
    g.add(ridge);
  }
  g.userData.roleMats = roleMats;
  g.userData.muzzle = null;
  return g;
}

function buildPistolBase(roleMats, long = false) {
  const g = new THREE.Group();
  const scale = long ? 1.0 : 1.0;
  // stock / grip angled down-back
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.19, 0.075), roleMats.wood);
  grip.position.set(0, -0.085, 0.085); grip.rotation.x = 0.42;
  g.add(grip);
  const gripCap = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.05, 0.085), roleMats.accent);
  gripCap.position.set(0, -0.172, 0.128); gripCap.rotation.x = 0.42;
  g.add(gripCap);
  // stock body
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.075, long ? 0.34 : 0.2), roleMats.wood);
  stock.position.set(0, -0.006, 0.045);
  g.add(stock);
  // barrel
  const barrelLen = long ? 0.58 : 0.4;
  const barrelGeo = long
    ? new THREE.CylinderGeometry(0.05, 0.028, barrelLen, 14, 1)
    : new THREE.CylinderGeometry(0.025, 0.029, barrelLen, 12, 1);
  const barrel = new THREE.Mesh(barrelGeo, roleMats.metal);
  barrel.rotation.x = -Math.PI / 2;
  barrel.position.set(0, 0.034, 0.045 - barrelLen / 2 - 0.05);
  g.add(barrel);
  // muzzle ring
  const muzzle = new THREE.Mesh(new THREE.TorusGeometry(long ? 0.05 : 0.026, long ? 0.012 : 0.008, 8, 16), roleMats.accent);
  muzzle.position.set(0, 0.034, 0.045 - barrelLen - 0.045);
  g.add(muzzle);
  // bands along barrel
  for (const f of long ? [0.25, 0.55] : [0.5]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(long ? lerp(0.03, 0.05, f) : 0.03, 0.007, 6, 14), roleMats.accent);
    band.position.set(0, 0.034, 0.045 - barrelLen * f - 0.03);
    g.add(band);
  }
  // lock plate & hammer
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.055, long ? 0.12 : 0.09), roleMats.metal);
  lock.position.set(0.004, 0.02, long ? 0.12 : 0.14);
  g.add(lock);
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.028), roleMats.metal);
  hammer.position.set(0.036, 0.07, long ? 0.12 : 0.15); hammer.rotation.z = -0.45;
  g.add(hammer);
  const trigger = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 12, Math.PI), roleMats.accent);
  trigger.position.set(0, -0.04, 0.09); trigger.rotation.y = Math.PI / 2;
  g.add(trigger);
  if (long) {
    // ramrod under barrel
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, barrelLen * 0.92, 6), roleMats.wood);
    rod.rotation.x = Math.PI / 2; rod.position.set(0, -0.018, 0.045 - barrelLen / 2 - 0.05);
    g.add(rod);
    // second band
    const band2 = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.008, 6, 14), roleMats.accent);
    band2.position.set(0, 0.034, 0.045 - barrelLen * 0.84);
    g.add(band2);
    // flared crown
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.05, 0.05, 14, 1, true), roleMats.metal);
    crown.rotation.x = -Math.PI / 2; crown.position.set(0, 0.034, 0.045 - barrelLen - 0.075);
    g.add(crown);
  } else {
    // small front sight
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.025, 0.02), roleMats.accent);
    sight.position.set(0, 0.065, 0.045 - barrelLen - 0.02);
    g.add(sight);
  }
  // muzzle marker
  const m = new THREE.Object3D();
  m.position.set(0, 0.034, 0.045 - barrelLen - 0.09);
  g.add(m);
  g.userData.muzzle = m;
  return g;
}

function buildPistol() {
  const roleMats = { wood: mkMat(0.72, 0.05), metal: mkMat(0.4, 0.9), accent: mkMat(0.34, 0.9) };
  const g = buildPistolBase(roleMats, false);
  g.userData.roleMats = roleMats;
  return g;
}

function buildBlunderbuss() {
  const roleMats = { wood: mkMat(0.75, 0.05), metal: mkMat(0.42, 0.9), accent: mkMat(0.34, 0.9) };
  const g = buildPistolBase(roleMats, true);
  g.userData.roleMats = roleMats;
  return g;
}

const BASE_POSE = {
  sabre: { pos: new THREE.Vector3(0.33, -0.33, -0.5), rot: new THREE.Euler(0.2, 0.24, 0.4) },
  pistol: { pos: new THREE.Vector3(0.24, -0.24, -0.42), rot: new THREE.Euler(0.04, 0.1, 0.0) },
  blunderbuss: { pos: new THREE.Vector3(0.25, -0.27, -0.36), rot: new THREE.Euler(0.05, 0.12, 0.0) },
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
        mat.metalness = c.metalness ?? 0.5;
        mat.roughness = c.roughness ?? 0.5;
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
    this.kick = damp(this.kick, 0, 9, dt);
    this.equipAnim = damp(this.equipAnim, 0, 7, dt);

    // melee swing progress
    let swingOff = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };
    if (this.swingT >= 0) {
      this.swingT += dt;
      const t = clamp(this.swingT / w.swingTime, 0, 1);
      if (!this.swingDone && t >= 0.32) {
        this.swingDone = true;
        this.doMeleeHit(w);
      }
      const k = this.swingCombo;
      const wind = smoothstep(0, 0.2, t) * (1 - smoothstep(0.2, 0.46, t));
      const slash = smoothstep(0.18, 0.46, t) * (1 - smoothstep(0.62, 1.0, t));
      if (k === 0) {
        swingOff = { px: 0.06 * wind + 0.14 * slash, py: 0.1 * wind - 0.12 * slash, pz: 0.05 * wind - 0.2 * slash, rx: -0.5 * wind + 1.25 * slash, ry: -0.4 * wind + 0.8 * slash, rz: -0.5 * wind - 0.9 * slash };
      } else if (k === 1) {
        swingOff = { px: -0.14 * wind + 0.2 * slash, py: -0.08 * wind + 0.08 * slash, pz: 0.04 * wind - 0.18 * slash, rx: -0.3 * wind + 0.9 * slash, ry: 0.6 * wind - 1.0 * slash, rz: 0.6 * wind + 1.0 * slash };
      } else {
        swingOff = { px: -0.02 * wind + 0.02 * slash, py: 0.22 * wind - 0.2 * slash, pz: 0.06 * wind - 0.24 * slash, rx: -0.85 * wind + 1.55 * slash, ry: 0.25 * wind - 0.15 * slash, rz: 0.3 * wind - 0.25 * slash };
      }
      if (this.swingT >= w.swingTime) { this.swingT = -1; this.swingDone = true; }
    }

    // Equip / stow animation
    const eq = this.equipAnim;
    // Sway & bob
    const s = state;
    const bob = s.bobAmp ?? 0;
    const bp = s.bobPhase ?? 0;
    const swayTX = clamp(-(s.lookDX || 0) * 0.00055, -0.035, 0.035);
    const swayTY = clamp((s.lookDY || 0) * 0.00055, -0.03, 0.03);
    this.swayX = damp(this.swayX, swayTX, 9, dt);
    this.swayY = damp(this.swayY, swayTY, 9, dt);

    // apply to all views' base transform (only current visible)
    const base = BASE_POSE[w.id];
    const g = view.group;
    let px = base.pos.x + this.swayX + Math.sin(bp) * 0.014 * bob - eq * 0.12;
    let py = base.pos.y + this.swayY - Math.abs(Math.cos(bp)) * 0.016 * bob - eq * 0.22 + Math.sin(this.time * 1.5) * 0.0035 * (1 - bob * 0.6);
    let pz = base.pos.z;
    let rx = base.rot.x + this.swayY * 0.9;
    let ry = base.rot.y + this.swayX * 1.3;
    let rz = base.rot.z + Math.sin(bp) * 0.025 * bob;
    if (w.type !== 'melee') {
      // recoil kick
      pz += this.kick * 0.085;
      rx += this.kick * 0.26;
      py += this.kick * 0.02;
      // reload dip & wobble
      const rl = this.cooldown / Math.max(0.001, this.reloadTotal);
      if (this.cooldown > 0 && rl > 0.05) {
        const dip = Math.sin(clamp(1 - rl, 0, 1) * Math.PI) * 0.05;
        py -= dip; rz += Math.sin(clamp(1 - rl, 0, 1) * Math.PI) * 0.25; rx -= dip * 0.9;
      }
    } else {
      px += swingOff.px; py += swingOff.py; pz += swingOff.pz;
      rx += swingOff.rx; ry += swingOff.ry; rz += swingOff.rz;
    }
    // sprint sway
    if (s.sprinting) { rz += -0.12; rx += 0.06; }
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
