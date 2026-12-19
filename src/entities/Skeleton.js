import * as THREE from 'three';
import { clamp, lerp, damp, smoothstep, TAU, wrapAngle, angleDelta, bearingFromDir, randRange, mulberry32 } from '../core/utils.js';
import { getMaterials } from '../world/materials.js';
import { getTextures } from '../world/textures.js';
import { Builder } from '../world/Structures.js';
import { makeBillboard } from '../world/Billboard.js';

// ---------------------------------------------------------------------------
// Shared geometry cache for skeleton parts
// ---------------------------------------------------------------------------
const G = {};
function limbGeo(len, rTop, rBot, seg = 7) {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, seg);
  g.translate(0, -len / 2, 0);
  return g;
}
function curvedBladeDown(len, rootW, tipW, thick, curve) {
  const N = 12, rings = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = -len * t;
    const zOff = curve * Math.pow(t, 1.8);
    let w = lerp(rootW, tipW, Math.pow(t, 1.25));
    if (t > 0.82) w *= Math.max(0.05, 1 - Math.pow((t - 0.82) / 0.18, 1.6) * 0.95);
    const th = thick * (1 - 0.7 * t);
    rings.push([
      [0, y, zOff - w * 0.56],
      [th * 0.5, y, zOff + w * 0.05],
      [0, y, zOff + w * 0.44],
      [-th * 0.5, y, zOff + w * 0.05],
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
  const tip = [0, -len - 0.03, curve];
  for (let k = 0; k < 4; k++) tri(L[k], L[(k + 1) % 4], tip);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
function initGeo() {
  if (G.ready) return;
  G.ready = true;
  // ---- bones ----
  G.thigh = limbGeo(0.45, 0.074, 0.058);
  G.shin = limbGeo(0.45, 0.058, 0.044);
  G.upperArm = limbGeo(0.32, 0.062, 0.05);
  G.foreArm = limbGeo(0.3, 0.05, 0.04);
  G.joint = new THREE.SphereGeometry(0.062, 8, 6);
  G.vertebra = new THREE.SphereGeometry(0.044, 8, 6);
  G.foot = new THREE.BoxGeometry(0.105, 0.055, 0.23);
  G.toe = new THREE.BoxGeometry(0.095, 0.035, 0.07);
  G.pelvis = new THREE.SphereGeometry(0.15, 12, 8);
  G.spine = new THREE.CylinderGeometry(0.042, 0.055, 0.56, 7);
  const ribArc = Math.PI * 1.34;
  G.rib = new THREE.TorusGeometry(0.16, 0.023, 5, 16, ribArc);
  G.rib.rotateZ(Math.PI / 2 - ribArc / 2);
  G.rib.rotateX(Math.PI / 2); // centred on the back (+Z), open at the chest (-Z)
  G.sternum = new THREE.BoxGeometry(0.058, 0.28, 0.03);
  G.clavicle = new THREE.CylinderGeometry(0.028, 0.034, 0.28, 6);
  G.neck = new THREE.CylinderGeometry(0.045, 0.056, 0.12, 7);
  // ---- skull ----
  G.skull = new THREE.SphereGeometry(0.175, 16, 12);
  G.brow = new THREE.BoxGeometry(0.115, 0.045, 0.055);
  G.cheek = new THREE.SphereGeometry(0.05, 8, 6);
  G.jawBone = new THREE.BoxGeometry(0.135, 0.045, 0.12);
  G.chin = new THREE.BoxGeometry(0.085, 0.05, 0.035);
  G.maxilla = new THREE.BoxGeometry(0.14, 0.05, 0.075);
  G.socket = new THREE.SphereGeometry(0.054, 10, 8);
  G.eye = new THREE.SphereGeometry(0.022, 8, 6);
  G.nostril = new THREE.SphereGeometry(0.017, 6, 5);
  G.tooth = new THREE.BoxGeometry(0.02, 0.038, 0.02);
  // ---- hands ----
  G.palm = new THREE.SphereGeometry(0.048, 8, 6);
  G.finger = new THREE.CapsuleGeometry(0.013, 0.05, 2, 5);
  // ---- cloth & gear ----
  G.waist = new THREE.CylinderGeometry(0.18, 0.205, 0.2, 10, 1, true);
  G.belt = new THREE.CylinderGeometry(0.198, 0.208, 0.065, 12, 1, true);
  G.buckle = new THREE.BoxGeometry(0.07, 0.06, 0.022);
  G.rag = new THREE.BoxGeometry(0.085, 0.3, 0.022);
  G.ragSmall = new THREE.BoxGeometry(0.06, 0.2, 0.02);
  G.vest = new THREE.CylinderGeometry(0.2, 0.235, 0.34, 10, 1, true, -Math.PI * 0.72, Math.PI * 1.44);
  G.strap = new THREE.BoxGeometry(0.055, 0.54, 0.022);
  G.pouch = new THREE.BoxGeometry(0.07, 0.085, 0.04);
  G.cuff = new THREE.CylinderGeometry(0.056, 0.07, 0.11, 8, 1, true);
  G.trouser = new THREE.CylinderGeometry(0.098, 0.118, 0.34, 9, 1, true);
  G.shinWrap = new THREE.CylinderGeometry(0.05, 0.06, 0.18, 8, 1, true);
  G.band = new THREE.CylinderGeometry(0.19, 0.184, 0.08, 14, 1, true);
  G.bandKnot = new THREE.SphereGeometry(0.045, 7, 6);
  G.bandTail = new THREE.BoxGeometry(0.06, 0.2, 0.018);
  G.hatBrim = new THREE.CylinderGeometry(0.3, 0.32, 0.035, 14);
  G.hatCrown = new THREE.CylinderGeometry(0.15, 0.19, 0.17, 10);
  G.pauldron = new THREE.SphereGeometry(0.2, 10, 8, 0, TAU, 0, Math.PI * 0.55);
  G.cape = new THREE.PlaneGeometry(0.85, 1.25, 4, 5);
  G.spike = new THREE.ConeGeometry(0.045, 0.2, 5);
  G.coatSkirt = new THREE.CylinderGeometry(0.2, 0.3, 0.5, 9, 1, true);
  G.armArmor = new THREE.CylinderGeometry(0.075, 0.09, 0.2, 8, 1, true);
  G.legCoat = new THREE.CylinderGeometry(0.075, 0.08, 0.36, 8, 1, true);
  G.epaulette = new THREE.BoxGeometry(0.19, 0.05, 0.15);
  // ---- weapons ----
  G.grip = new THREE.CylinderGeometry(0.028, 0.032, 0.2, 7);
  G.pommel = new THREE.SphereGeometry(0.042, 8, 6);
  G.guardCup = new THREE.SphereGeometry(0.072, 10, 7, 0, TAU, 0, Math.PI * 0.58);
  G.guardBar = new THREE.CylinderGeometry(0.014, 0.018, 0.21, 6);
  G.knuckle = new THREE.TorusGeometry(0.09, 0.011, 5, 12, Math.PI);
  G.cutlass = curvedBladeDown(0.78, 0.11, 0.016, 0.026, 0.14);
  G.blade = new THREE.BoxGeometry(0.022, 0.78, 0.075);
  G.bladeBig = new THREE.BoxGeometry(0.035, 1.45, 0.16);
  G.guard = new THREE.BoxGeometry(0.05, 0.22, 0.13);
  G.gunStock = new THREE.BoxGeometry(0.055, 0.11, 0.34);
  G.gunGrip = new THREE.BoxGeometry(0.06, 0.2, 0.08);
  G.gunButt = new THREE.BoxGeometry(0.064, 0.06, 0.03);
  G.gunBarrel = new THREE.CylinderGeometry(0.022, 0.028, 0.68, 10, 1);
  G.gunBarrel.rotateX(-Math.PI / 2);
  G.gunFlare = new THREE.CylinderGeometry(0.075, 0.03, 0.17, 12, 1, true);
  G.gunFlare.rotateX(-Math.PI / 2);
  G.gunRim = new THREE.TorusGeometry(0.075, 0.012, 6, 14);
  G.gunBand = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 10);
  G.gunBand.rotateX(-Math.PI / 2);
  G.gunLock = new THREE.BoxGeometry(0.025, 0.06, 0.12);
  G.gunHammer = new THREE.BoxGeometry(0.02, 0.07, 0.028);
}

let _skelMats = null;
function getSkelMats(mats) {
  if (_skelMats) return _skelMats;
  const T = getTextures();
  const std = (o) => new THREE.MeshStandardMaterial(o);
  _skelMats = {
    bone: std({ map: T.bone, color: '#f7eed8', roughness: 0.78 }),
    boneAged: std({ map: T.bone, color: '#e2d5b2', roughness: 0.84 }),
    teeth: std({ color: '#f6edd6', roughness: 0.5 }),
    cavity: std({ color: '#0a0807', roughness: 1.0 }),
    ragDark: std({ color: '#2e2a27', roughness: 0.94, side: THREE.DoubleSide }),
    ragBrown: std({ color: '#4a3a2c', roughness: 0.95, side: THREE.DoubleSide }),
    ragRed: std({ color: '#963024', roughness: 0.9, side: THREE.DoubleSide }),
    ragRedDark: std({ color: '#5c231c', roughness: 0.92, side: THREE.DoubleSide }),
    vest: std({ color: '#25211f', roughness: 0.88, side: THREE.DoubleSide }),
    leather: std({ color: '#4a3423', roughness: 0.82 }),
    leatherDark: std({ color: '#2a1e15', roughness: 0.88 }),
    rust: std({ color: '#8a6a55', roughness: 0.7, metalness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.2 }),
    iron: std({ color: '#6b6762', roughness: 0.55, metalness: 0.55, envMapIntensity: 0.22 }),
    brass: std({ color: '#c79a45', roughness: 0.38, metalness: 0.8, envMapIntensity: 0.35 }),
    wood: std({ color: '#5b4029', roughness: 0.85 }),
    woodDark: std({ color: '#3a2819', roughness: 0.9 }),
    gold: mats.gold,
  };
  return _skelMats;
}

const eyeMatCache = new Map();
function getSkeletonEyeMat(kind) {
  let m = eyeMatCache.get(kind);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: new THREE.Color(kind === 'gunner' ? '#ffb648' : '#5ff0d8').multiplyScalar(1.8) });
    eyeMatCache.set(kind, m);
  }
  return m;
}

const BOSS_CFG = {
  rotten: {
    meleeDmg: 20, speed: 3.2, slamRadius: 5.4, slamDmg: 26, specialCd: 7.0,
    summon: ['grunt', 'grunt'], summonAt: [0.66, 0.32], summonMax: 2,
  },
  ashen: {
    meleeDmg: 22, speed: 2.85, fireDmg: 18, specialCd: 6.2,
    summon: ['gunner', 'grunt'], summonAt: [0.62, 0.3], summonMax: 2,
  },
  temple: {
    meleeDmg: 17, speed: 3.0, boltDmg: 15, specialCd: 6.0,
    summon: ['gunner', 'gunner'], summonAt: [0.64, 0.3], summonMax: 2,
  },
  final: {
    meleeDmg: 27, speed: 3.55, slamRadius: 6.4, slamDmg: 30, boltDmg: 16, dashDmg: 24, specialCd: 5.2,
    summon: ['grunt', 'gunner', 'grunt'], summonAt: [0.74, 0.48, 0.2], summonMax: 3,
  },
};

const bossMatsCache = new Map();
function getBossLook(bossId, mats) {
  if (bossMatsCache.has(bossId)) return bossMatsCache.get(bossId);
  let look;
  if (bossId === 'rotten') {
    look = {
      coat: new THREE.MeshStandardMaterial({ color: '#3c4a2c', roughness: 0.9, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: '#7d8f4e', roughness: 0.7 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.7, 0.35) }),
      weaponMat: new THREE.MeshStandardMaterial({ color: '#59624a', roughness: 0.55, metalness: 0.7 }),
    };
  } else if (bossId === 'ashen') {
    look = {
      coat: new THREE.MeshStandardMaterial({ color: '#2c2320', roughness: 0.88, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: '#c25a22', roughness: 0.6, emissive: '#5a1a05', emissiveIntensity: 0.7 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.95, 0.22) }),
      weaponMat: new THREE.MeshStandardMaterial({ color: '#3a3230', roughness: 0.45, metalness: 0.8, emissive: '#ff5a14', emissiveIntensity: 1.3 }),
      lava: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 1.0, 0.25) }),
    };
  } else if (bossId === 'temple') {
    look = {
      coat: new THREE.MeshStandardMaterial({ color: '#1d3a3d', roughness: 0.85, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: '#2c7c78', roughness: 0.55, emissive: '#0d3f3d', emissiveIntensity: 0.8 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 2.0) }),
      weaponMat: new THREE.MeshStandardMaterial({ color: '#31595a', roughness: 0.5, metalness: 0.6 }),
      crystal: mats.crystal,
    };
  } else {
    look = {
      coat: new THREE.MeshStandardMaterial({ color: '#241a1c', roughness: 0.85, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ color: '#8f2a22', roughness: 0.55, metalness: 0.3, emissive: '#3a0a06', emissiveIntensity: 0.6 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.35, 0.25) }),
      weaponMat: new THREE.MeshStandardMaterial({ color: '#2b2628', roughness: 0.35, metalness: 0.9, emissive: '#c41f14', emissiveIntensity: 1.1 }),
      trimGold: mats.gold,
    };
  }
  bossMatsCache.set(bossId, look);
  return look;
}

// ---------------------------------------------------------------------------
// Skeleton entity
// ---------------------------------------------------------------------------
export class Skeleton {
  constructor(game, opts) {
    initGeo();
    this.game = game;
    this.mats = getMaterials();
    this.skelMats = getSkelMats(this.mats);
    const mats = this.mats;
    this.kind = opts.kind || 'grunt';          // grunt | gunner | boss
    this.bossId = opts.bossId || null;
    this.isBoss = this.kind === 'boss';
    this.cfg = this.isBoss ? BOSS_CFG[this.bossId] : null;
    const bossDef = this.isBoss ? this.game.world.getIslandById(opts.islandId)?.boss : null;
    this.scale = opts.scale || (this.isBoss ? (bossDef?.scale || 1.35) : 1.0);
    this.name = this.isBoss ? (bossDef?.name || 'Владыка Костей') : (this.kind === 'gunner' ? 'Канонир' : 'Скелет-пират');
    this.displayName = this.name;
    this.pos = new THREE.Vector3(opts.x, opts.y, opts.z);
    this.home = new THREE.Vector3(opts.x, opts.y, opts.z);
    this.homeIsland = opts.islandId || null;
    this.yaw = opts.yaw ?? Math.random() * TAU;
    this.maxHp = opts.hp ?? (this.isBoss ? (bossDef?.hp || 500) : (this.kind === 'gunner' ? 62 : 82));
    this.hp = this.maxHp;
    this.alive = true;
    this.aggro = !!opts.aggro;
    this.state = 'idle';
    this.stateT = 0;
    this.attackCd = 0.6 + Math.random() * 0.8;
    this.specialCd = 3.5;
    this.summonStage = 0;
    this.speed = this.cfg ? this.cfg.speed : (this.kind === 'gunner' ? 2.25 : 3.05);
    this.moveSpeed = 0;
    this.weaponAnim = 0; // 0..1 extra
    this.phase = Math.random() * 10;
    this.time = Math.random() * 10;
    this.hitFlash = 0;
    this.staggerT = 0;
    this.didHit = false;
    this.aimT = 0;
    this.leash = this.isBoss ? 30 : 46;
    this.aggroRange = opts.aggroRange || (this.isBoss ? 36 : 24);
    this.rangeMelee = (this.isBoss ? 2.6 : 1.95) * this.scale;
    this.dmgMelee = this.cfg ? this.cfg.meleeDmg : (this.kind === 'gunner' ? 9 : 14);
    this.summonedIds = opts.summonedBy ? true : false;
    this.summonedBy = opts.summonedBy || null;
    this.deadT = 0;
    this.removed = false;
    this.alertPlayed = false;
    this._tmp = new THREE.Vector3();
    this.bobY = 0;
    this.eyeMeshes = [];
    this.buildModel(opts);
    this.game.scene.add(this.root);
    this.syncModel(0, true);
    // spawn effect for bosses / summons
    if (this.isBoss) {
      this.game.effects?.soulBurst(this.pos.x, this.pos.y + 1.2 * this.scale, this.pos.z, 26, this.getAuraColor());
      this.game.effects?.smoke(this.pos.x, this.pos.y + 0.4, this.pos.z, 12, { color: [0.25, 0.28, 0.28], size: 1.6, rise: 1.2, life: 1.6, spread: 1.2, alpha: 0.55 });
    } else if (opts.summonedBy) {
      this.game.effects?.soulBurst(this.pos.x, this.pos.y + 0.8, this.pos.z, 12, [0.4, 1.5, 1.3]);
      this.aggro = true;
    }
  }

  getAuraColor() {
    if (!this.isBoss) return [0.4, 1.5, 1.3];
    const c = new THREE.Color(this.game.world.getIslandById(this.homeIsland)?.boss?.aura || '#7bd83a');
    return [c.r * 2.2, c.g * 2.2, c.b * 2.2];
  }

  // -------------------------------------------------------------------------
  buildModel(opts) {
    const SM = this.skelMats;
    const mats = this.mats;
    const isBoss = this.isBoss;
    const look = isBoss ? getBossLook(this.bossId, mats) : null;
    const root = new THREE.Group();
    root.position.copy(this.pos);
    this.root = root;

    const body = new THREE.Group();
    body.position.y = 0.95;
    root.add(body);
    this.body = body;

    const addMesh = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
      m.castShadow = true; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const boneMat = isBoss ? SM.bone : (this.kind === 'gunner' ? SM.boneAged : SM.bone);
    const clothMain = this.kind === 'gunner' ? SM.ragDark : (this.phase > 5 ? SM.ragBrown : SM.ragDark);
    const clothAccent = this.phase > 2.5 ? SM.ragRed : SM.ragRedDark;

    // ---- pelvis & waist ----
    addMesh(body, G.pelvis, boneMat, 0, 0.0, 0, 0, 0, 0, 1.02, 0.62, 0.72);
    addMesh(body, G.joint, boneMat, -0.145, -0.02, 0, 0, 0, 0, 0.85, 0.85, 0.85);
    addMesh(body, G.joint, boneMat, 0.145, -0.02, 0, 0, 0, 0, 0.85, 0.85, 0.85);
    if (isBoss) {
      addMesh(body, G.coatSkirt, look.coat, 0, -0.25, 0);
      addMesh(body, G.belt, look.trim, 0, 0.005, 0, 0, 0, 0, 1.03, 1, 0.95);
      addMesh(body, G.buckle, look.trimGold || look.trim, 0, 0.005, -0.19);
      if (this.bossId === 'rotten') {
        addMesh(body, G.rag, look.trim, -0.12, -0.36, 0.1, -0.12, 0.3, 0.15, 1.1, 0.9, 1);
        addMesh(body, G.ragSmall, look.coat, 0.15, -0.32, 0.06, -0.1, -0.4, -0.2);
      }
    } else {
      addMesh(body, G.waist, clothMain, 0, -0.11, 0, 0, 0, 0, 1, 1, 0.86);
      addMesh(body, G.belt, SM.leather, 0, 0.005, 0, 0, 0, 0, 1.02, 1, 0.9);
      addMesh(body, G.buckle, SM.brass, 0, 0.005, -0.185);
      addMesh(body, G.rag, clothAccent, -0.1, -0.25, -0.13, 0.1, 0.3, 0.12, 1, 0.9, 1);
      addMesh(body, G.rag, clothMain, 0.14, -0.25, -0.05, 0.05, -0.4, -0.2, 0.9, 0.8, 1);
      addMesh(body, G.ragSmall, clothMain, 0.02, -0.24, 0.17, -0.2, 0.1, 0.05, 1.1, 0.9, 1);
    }

    // ---- spine & ribcage ----
    const spine = new THREE.Group();
    spine.position.y = 0.08;
    body.add(spine);
    this.spine = spine;
    addMesh(spine, G.spine, boneMat, 0, 0.28, 0);
    for (let i = 0; i < 4; i++) addMesh(spine, G.vertebra, boneMat, 0, 0.08 + i * 0.13, 0.045, 0, 0, 0, 0.9, 0.9, 0.9);
    {
      const ribY = [0.12, 0.195, 0.27, 0.345, 0.415];
      const ribS = [0.78, 0.92, 1.0, 0.97, 0.86];
      for (let i = 0; i < ribY.length; i++) {
        addMesh(spine, G.rib, boneMat, 0, ribY[i], 0.01, 0, 0, 0, ribS[i], 1, ribS[i] * 0.82);
      }
    }
    addMesh(spine, G.sternum, boneMat, 0, 0.29, -0.128, 0.04, 0, 0);
    addMesh(spine, G.clavicle, boneMat, -0.135, 0.525, -0.025, 0, 0.18, 1.32);
    addMesh(spine, G.clavicle, boneMat, 0.135, 0.525, -0.025, 0, -0.18, -1.32);
    // shoulder ball joints
    addMesh(spine, G.joint, boneMat, -0.27, 0.52, 0, 0, 0, 0, 1.25, 1.08, 1.08);
    addMesh(spine, G.joint, boneMat, 0.27, 0.52, 0, 0, 0, 0, 1.25, 1.08, 1.08);

    // ---- torso clothing / armour ----
    if (isBoss) {
      addMesh(spine, new THREE.CylinderGeometry(0.26, 0.33, 0.5, 10, 1, true), look.coat, 0, 0.34, 0.02, 0, 0, 0, 1.1, 1, 0.85);
      addMesh(spine, G.pauldron, look.trim, -0.3, 0.56, 0, 0, 0, 0.25, 1.15, 0.9, 1.15);
      addMesh(spine, G.pauldron, look.trim, 0.3, 0.56, 0, 0, 0, -0.25, 1.15, 0.9, 1.15);
      if (this.bossId === 'final') {
        for (const s of [-1, 1]) {
          addMesh(spine, G.spike, look.trimGold, s * 0.4, 0.68, 0, 0, 0, s * -0.6, 1, 1.2, 1);
          addMesh(spine, G.epaulette, look.trimGold, s * 0.31, 0.645, 0, 0, 0, s * -0.2, 1, 1, 1);
        }
        addMesh(spine, G.eye, look.glow, 0, 0.35, -0.25, 0, 0, 0, 2.2, 2.2, 0.8);
      } else if (this.bossId === 'ashen') {
        addMesh(spine, G.ragSmall, look.lava, 0.09, 0.24, -0.245, 0, 0, 0.3, 0.8, 1.3, 1);
        addMesh(spine, G.ragSmall, look.lava, -0.11, 0.38, -0.235, 0, 0, -0.45, 0.7, 1.0, 1);
      } else if (this.bossId === 'temple') {
        for (const s of [-1, 1]) addMesh(spine, G.spike, look.crystal, s * 0.39, 0.67, 0.0, 0, 0, s * -0.35, 0.9, 1.1, 0.9);
      } else if (this.bossId === 'rotten') {
        addMesh(spine, G.rag, look.coat, -0.17, 0.06, -0.2, 0.1, 0.2, 0.2, 0.9, 0.9, 1);
      }
      const cape = addMesh(spine, G.cape, look.coat, 0, 0.12, 0.24, 0.22, 0, 0);
      this.cape = cape;
    } else if (this.kind === 'gunner') {
      addMesh(spine, G.vest, SM.vest, 0, 0.33, 0, 0, 0, 0, 1.0, 0.95, 0.86);
      addMesh(spine, G.strap, SM.leather, 0.0, 0.3, -0.145, 0, 0, 0.62, 1, 0.95, 1);
      addMesh(spine, G.pouch, SM.leatherDark, -0.11, 0.18, -0.16, 0.05, 0, 0.55);
      addMesh(spine, G.pouch, SM.leatherDark, 0.02, 0.29, -0.165, 0, 0, 0.55, 0.9, 0.9, 0.9);
      addMesh(spine, G.pouch, SM.leatherDark, 0.14, 0.4, -0.155, 0, 0, 0.55, 0.85, 0.85, 0.85);
    } else {
      addMesh(spine, G.vest, SM.ragBrown, 0, 0.32, 0, 0, 0, 0, 1.0, 0.95, 0.86);
      addMesh(spine, G.strap, SM.leather, 0.02, 0.31, -0.142, 0, 0, -0.58, 0.9, 0.9, 1);
      addMesh(spine, G.ragSmall, clothAccent, -0.27, 0.46, 0, 0.1, 0, -0.95, 0.9, 0.9, 0.6);
    }

    // ---- neck & head ----
    addMesh(spine, G.neck, boneMat, 0, 0.61, 0);
    const head = new THREE.Group();
    head.position.set(0, 0.72, 0);
    spine.add(head);
    this.head = head;
    addMesh(head, G.skull, boneMat, 0, 0.1, 0.012, 0, 0, 0, 1.0, 1.05, 1.1);
    addMesh(head, G.cheek, boneMat, -0.105, 0.02, -0.085, 0, 0, 0, 0.85, 0.62, 1.05);
    addMesh(head, G.cheek, boneMat, 0.105, 0.02, -0.085, 0, 0, 0, 0.85, 0.62, 1.05);
    addMesh(head, G.brow, boneMat, -0.062, 0.142, -0.125, -0.08, 0.12, 0.2);
    addMesh(head, G.brow, boneMat, 0.062, 0.142, -0.125, -0.08, -0.12, -0.2);
    const eyeGlow = isBoss ? look.glow : getSkeletonEyeMat(this.kind);
    this.eyeMat = eyeGlow;
    for (const sx of [-1, 1]) {
      addMesh(head, G.socket, SM.cavity, sx * 0.068, 0.092, -0.136, 0, 0, sx * 0.1, 0.98, 1.2, 0.56);
      const eye = addMesh(head, G.eye, eyeGlow, sx * 0.068, 0.088, -0.156);
      this.eyeMeshes.push(eye);
    }
    addMesh(head, G.nostril, SM.cavity, -0.012, 0.022, -0.168, 0, 0, 0.2, 0.85, 1.35, 0.5);
    addMesh(head, G.nostril, SM.cavity, 0.012, 0.022, -0.168, 0, 0, -0.2, 0.85, 1.35, 0.5);
    addMesh(head, G.maxilla, boneMat, 0, -0.032, -0.062, 0.06, 0, 0);
    for (let i = -2; i <= 2; i++) addMesh(head, G.tooth, SM.teeth, i * 0.028, -0.066, -0.132);
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.05, 0.0);
    head.add(jaw);
    this.jaw = jaw;
    addMesh(jaw, G.jawBone, boneMat, 0, -0.022, -0.03, 0.06, 0, 0);
    addMesh(jaw, G.chin, boneMat, 0, -0.03, -0.095);
    for (let i = -1; i <= 1; i++) addMesh(jaw, G.tooth, SM.teeth, i * 0.031, 0.004, -0.094, 0, 0, 0, 0.92, 0.85, 1);

    // ---- headgear ----
    const gear = opts.hat ?? Math.floor(Math.random() * 4);
    if (isBoss) {
      if (this.bossId === 'final') {
        addMesh(head, G.hatBrim, look.trim, 0, 0.26, 0, 0.08, 0, 0.08, 1.2, 1.25, 1.2);
        addMesh(head, G.hatCrown, look.coat, 0, 0.33, 0, 0.08, 0, 0.08, 1.0, 1.1, 1.0);
        addMesh(head, G.spike, look.trimGold, -0.15, 0.45, -0.02, 0, 0, 0.3, 1, 1.2, 1);
        addMesh(head, G.spike, look.trimGold, 0.15, 0.45, -0.02, 0, 0, -0.3, 1, 1.2, 1);
        addMesh(head, G.spike, look.trimGold, 0, 0.48, -0.02, 0, 0, 0, 1.1, 1.4, 1);
        addMesh(head, G.band, look.trim, 0, 0.16, 0.004, 0.08, 0, 0.04);
      } else if (this.bossId === 'rotten') {
        addMesh(head, G.band, look.coat, 0, 0.14, 0.005, 0.1, 0, 0);
        addMesh(head, G.hatBrim, look.trim, 0, 0.25, 0, -0.06, 0, 0.06, 1.22, 1.1, 1.22);
        addMesh(head, G.hatCrown, look.coat, 0, 0.33, 0, -0.06, 0, 0.06, 1.05, 1.1, 1.05);
        addMesh(head, G.spike, look.glow, 0, 0.42, 0.02, 0.1, 0, 0.1, 0.6, 0.7, 0.6);
      } else if (this.bossId === 'ashen') {
        addMesh(head, G.pauldron, look.weaponMat, 0, 0.2, 0, 0, 0, 0, 1.2, 1.15, 1.2);
        for (const s of [-1, 1]) addMesh(head, G.spike, look.trim, s * 0.2, 0.36, 0, 0, 0, s * -0.75, 1.4, 2.2, 1.4);
        addMesh(head, new THREE.BoxGeometry(0.24, 0.03, 0.03), look.lava, 0, 0.13, -0.16);
      } else {
        addMesh(head, G.band, look.trim, 0, 0.18, 0.004, 0.08, 0, 0);
        for (let i = -2; i <= 2; i++) {
          addMesh(head, G.spike, look.crystal, i * 0.075, 0.34 + (2 - Math.abs(i)) * 0.035, -0.02, 0, 0, i * -0.14, 0.85, 1.2 + (2 - Math.abs(i)) * 0.25, 0.85);
        }
      }
    } else if (gear === 0) {
      // red bandana with knot & tails
      addMesh(head, G.band, SM.ragRed, 0, 0.13, 0.005, 0.06, 0, 0.04);
      addMesh(head, G.bandKnot, SM.ragRed, 0.05, 0.14, 0.188);
      addMesh(head, G.bandTail, SM.ragRed, 0.085, 0.03, 0.2, 0.25, 0, 0.35);
      addMesh(head, G.bandTail, SM.ragRed, 0.01, 0.04, 0.205, 0.15, 0, -0.25, 0.8, 0.85, 1);
    } else if (gear === 1) {
      // dark tricorn with red sash
      addMesh(head, G.band, SM.ragRedDark, 0, 0.13, 0.005, 0.05, 0, 0.03);
      addMesh(head, G.hatBrim, SM.ragDark, 0, 0.26, 0, -0.04, 0, 0.06, 1.08, 1.1, 1.08);
      addMesh(head, G.hatCrown, SM.ragBrown, 0, 0.33, 0, -0.04, 0, 0.06, 0.95, 0.9, 0.95);
    } else if (gear === 2) {
      // rusty kettle helm + rag band
      addMesh(head, G.band, SM.ragDark, 0, 0.09, 0.004, 0.1, 0, 0.1);
      addMesh(head, G.pauldron, SM.iron, 0, 0.2, 0, 0, 0, 0, 1.02, 1.12, 1.05);
      addMesh(head, G.hatBrim, SM.iron, 0, 0.18, 0, 0, 0, 0, 0.64, 0.7, 0.64);
      addMesh(head, G.tooth, SM.iron, 0, 0.09, -0.185, 0, 0, 0, 2.3, 4.2, 1);
    } else {
      // dark headscarf
      addMesh(head, G.band, SM.ragDark, 0, 0.13, 0.005, 0.05, 0, -0.05);
      addMesh(head, G.bandKnot, SM.ragRed, -0.06, 0.145, 0.185);
      addMesh(head, G.bandTail, SM.ragDark, -0.09, 0.04, 0.195, 0.2, 0, 0.3);
    }

    // ---- arms ----
    const makeArm = (side) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.29, 0.52, 0);
      spine.add(arm);
      addMesh(arm, G.upperArm, boneMat, 0, 0, 0);
      if (!isBoss && this.phase > 3.2) addMesh(arm, G.cuff, clothMain, 0, -0.19, 0, 0, 0, 0, 1.02, 0.85, 1.02);
      const elbow = new THREE.Group();
      elbow.position.y = -0.32;
      arm.add(elbow);
      addMesh(elbow, G.joint, boneMat, 0, 0, 0, 0, 0, 0, 0.92, 0.92, 0.92);
      addMesh(elbow, G.foreArm, boneMat, 0, 0, 0);
      if (isBoss) addMesh(elbow, G.armArmor, look.trim, 0, -0.16, 0);
      else if (side > 0) addMesh(elbow, G.shinWrap, SM.leatherDark, 0, -0.2, 0, 0, 0, 0, 1.08, 0.9, 1.08);
      else if (this.kind === 'gunner') addMesh(elbow, G.cuff, SM.ragDark, 0, -0.21, 0);
      const hand = new THREE.Group();
      hand.position.y = -0.3;
      elbow.add(hand);
      addMesh(hand, G.joint, boneMat, 0, 0, 0, 0, 0, 0, 0.8, 0.8, 0.8);
      addMesh(hand, G.palm, boneMat, 0, -0.05, -0.005, 0, 0, 0, 0.95, 1.05, 0.55);
      for (let f = -1; f <= 1; f++) addMesh(hand, G.finger, boneMat, f * 0.024, -0.09, -0.02, 0.35, 0, f * 0.15);
      return { arm, elbow, hand };
    };
    const L = makeArm(-1), R = makeArm(1);
    this.armL = L; this.armR = R;
    L.arm.rotation.set(0.1, 0, -0.14); L.elbow.rotation.set(-0.25, 0, 0);
    R.arm.rotation.set(0.1, 0, 0.14); R.elbow.rotation.set(-0.25, 0, 0);

    // ---- legs ----
    const makeLeg = (side) => {
      const leg = new THREE.Group();
      leg.position.set(side * 0.115, -0.03, 0);
      body.add(leg);
      addMesh(leg, G.thigh, boneMat, 0, 0, 0);
      if (!isBoss) addMesh(leg, G.trouser, clothMain, 0, -0.15, 0, 0, 0, 0, 1.0, 0.92, 1.0);
      const knee = new THREE.Group();
      knee.position.y = -0.45;
      leg.add(knee);
      addMesh(knee, G.joint, boneMat, 0, 0, 0, 0, 0, 0, 0.95, 0.95, 0.95);
      addMesh(knee, G.shin, boneMat, 0, 0, 0);
      addMesh(knee, G.foot, boneMat, 0, -0.46, -0.055);
      addMesh(knee, G.toe, boneMat, 0, -0.47, -0.19);
      if (isBoss) addMesh(knee, G.legCoat, look.coat, 0, -0.26, 0);
      else if (this.phase > 4.5) addMesh(knee, G.shinWrap, clothMain, 0, -0.28, 0, 0, 0, 0, 1.0, 0.85, 1.0);
      return { leg, knee };
    };
    this.legL = makeLeg(-1); this.legR = makeLeg(1);

    // ---- weapon in right hand ----
    const weapon = new THREE.Group();
    R.hand.add(weapon);
    this.weaponGroup = weapon;
    this.muzzleLocal = new THREE.Object3D();
    if (isBoss) {
      if (this.bossId === 'rotten') {
        addMesh(weapon, G.grip, SM.woodDark, 0, -0.18, 0);
        addMesh(weapon, new THREE.BoxGeometry(0.06, 1.7, 0.1), look.weaponMat, 0, -1.25, 0);
        addMesh(weapon, new THREE.TorusGeometry(0.5, 0.075, 8, 16, Math.PI * 0.95), look.weaponMat, 0, -2.05, 0, 0, 0, Math.PI * 0.025 + Math.PI);
        for (const s of [-1, 1]) addMesh(weapon, G.spike, look.weaponMat, s * 0.5, -2.05, 0, 0, 0, s * -0.4, 1.2, 1.6, 1.2);
        addMesh(weapon, new THREE.SphereGeometry(0.11, 8, 6), look.glow, 0, -0.5, 0);
      } else if (this.bossId === 'ashen') {
        addMesh(weapon, G.grip, SM.iron, 0, -0.18, 0);
        addMesh(weapon, new THREE.BoxGeometry(0.3, 0.08, 0.16), SM.iron, 0, -0.36, 0);
        addMesh(weapon, G.bladeBig, look.weaponMat, 0, -1.12, -0.02);
        addMesh(weapon, new THREE.BoxGeometry(0.05, 1.25, 0.045), look.lava, 0, -1.1, 0.06);
        addMesh(weapon, new THREE.BoxGeometry(0.05, 1.25, 0.045), look.lava, 0, -1.1, -0.1);
      } else if (this.bossId === 'temple') {
        addMesh(weapon, new THREE.CylinderGeometry(0.035, 0.045, 2.3, 7), SM.woodDark, 0, -0.85, 0);
        addMesh(weapon, new THREE.TorusGeometry(0.16, 0.04, 6, 12), look.trim, 0, -1.92, 0, Math.PI / 2, 0, 0);
        addMesh(weapon, new THREE.OctahedronGeometry(0.2, 0), look.crystal, 0, -2.15, 0);
        addMesh(weapon, new THREE.SphereGeometry(0.11, 8, 6), look.glow, 0, -2.15, 0);
      } else {
        addMesh(weapon, G.grip, SM.gold, 0, -0.18, 0);
        addMesh(weapon, new THREE.BoxGeometry(0.36, 0.085, 0.17), SM.gold, 0, -0.37, 0);
        addMesh(weapon, G.bladeBig, look.weaponMat, 0, -1.12, -0.02, 0, 0, 0, 0.82, 1.02, 0.72);
        addMesh(weapon, new THREE.BoxGeometry(0.045, 1.0, 0.02), look.glow, 0, -1.05, 0.07);
      }
    } else if (this.kind === 'gunner') {
      // long blunderbuss
      addMesh(weapon, G.gunStock, SM.wood, 0, -0.075, 0.06, -0.04, 0, 0);
      addMesh(weapon, G.gunGrip, SM.wood, 0, -0.155, 0.175, 0.55, 0, 0);
      addMesh(weapon, G.gunButt, SM.brass, 0, -0.235, 0.235, 0.55, 0, 0);
      addMesh(weapon, G.gunBarrel, SM.iron, 0, -0.03, -0.24);
      addMesh(weapon, G.gunFlare, SM.iron, 0, -0.03, -0.665);
      addMesh(weapon, G.gunRim, SM.brass, 0, -0.03, -0.75);
      addMesh(weapon, G.gunBand, SM.brass, 0, -0.03, -0.14);
      addMesh(weapon, G.gunBand, SM.brass, 0, -0.03, -0.38);
      addMesh(weapon, G.gunLock, SM.iron, -0.042, 0.0, 0.02);
      addMesh(weapon, G.gunHammer, SM.iron, -0.05, 0.065, 0.055, -0.4, 0, 0);
      this.muzzleLocal.position.set(0, -0.03, -0.8);
    } else {
      // rusty cutlass with brass guard
      addMesh(weapon, G.grip, SM.leatherDark, 0, 0.0, 0);
      addMesh(weapon, G.pommel, SM.brass, 0, 0.105, 0);
      addMesh(weapon, G.guardCup, SM.brass, 0, -0.11, -0.005, Math.PI, 0, 0, 1.0, 0.82, 1.0);
      addMesh(weapon, G.guardBar, SM.brass, 0, -0.125, -0.025, 0, 0, Math.PI / 2);
      addMesh(weapon, G.knuckle, SM.brass, 0, 0.0, 0.075, 0, Math.PI / 2, Math.PI);
      addMesh(weapon, G.cutlass, SM.rust, 0, -0.12, 0);
      for (let i = 0; i < 3; i++) addMesh(weapon, G.guardBar, SM.brass, 0, -0.02 + i * 0.035, 0, 0, 0, Math.PI / 2, 1, 0.18, 1);
    }
    weapon.add(this.muzzleLocal);
    // orient weapon in hand so it points down-forward in idle
    weapon.rotation.set(-0.2, 0, -0.15);

    // Boss aura light (cheap sprite glow)
    if (isBoss) {
      const T = getTextures();
      const auraCol = new THREE.Color(this.game.world.getIslandById(this.homeIsland)?.boss?.aura || '#ff5533');
      const sp = makeBillboard(T.glow, { color: auraCol, opacity: 0.38, scale: 4.2 });
      sp.position.y = 1.2 * this.scale;
      root.add(sp);
      this.auraSprite = sp;
    }
    root.scale.setScalar(this.scale);
  }

  // Hit spheres in world coords
  getHitSpheres() {
    const s = this.scale, p = this.pos;
    if (this.isBoss) {
      return [
        { x: p.x, y: p.y + 1.82 * s, z: p.z, r: 0.34 * s, head: true },
        { x: p.x, y: p.y + 1.15 * s, z: p.z, r: 0.62 * s, head: false },
        { x: p.x, y: p.y + 0.55 * s, z: p.z, r: 0.5 * s, head: false },
      ];
    }
    return [
      { x: p.x, y: p.y + 1.74 * s, z: p.z, r: 0.27 * s, head: true },
      { x: p.x, y: p.y + 1.12 * s, z: p.z, r: 0.46 * s, head: false },
      { x: p.x, y: p.y + 0.5 * s, z: p.z, r: 0.4 * s, head: false },
    ];
  }

  centerPos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + 1.1 * this.scale, this.pos.z);
  }

  takeDamage(amount, hitPos, dir, opts = {}) {
    if (!this.alive) return { killed: false };
    const dmg = Math.max(1, Math.round(amount));
    this.hp -= dmg;
    this.hitFlash = 1;
    if (!this.aggro) this.aggro = true;
    const fx = this.game.effects;
    if (fx) {
      const hp = hitPos || this.centerPos(this._tmp);
      fx.floatText(opts.headshot ? `КРИТ ${dmg}` : `${dmg}`, new THREE.Vector3(hp.x, hp.y + 0.45, hp.z), opts.headshot ? '#ffd24a' : '#fff2d6', opts.headshot ? 1.25 : 1.0);
      fx.boneBurst(hp.x, hp.y - 0.2, hp.z, opts.headshot ? 4 : 2);
    }
    // knockback & stagger
    const kb = (this.isBoss ? 0.025 : 0.16) * (opts.heavy ? 1.8 : 1);
    if (dir && !this.isBoss) {
      const nx = this.pos.x + dir.x * kb, nz = this.pos.z + dir.z * kb;
      const gi = this.game.world.groundInfo(nx, nz);
      if (gi && gi.onGround && Math.abs(gi.y - this.pos.y) < 1.6) { this.pos.x = nx; this.pos.z = nz; }
    }
    if (!this.isBoss && this.state !== 'stagger' && (opts.heavy || Math.random() < 0.45 || dmg > 24)) {
      if (this.state === 'windup' || this.state === 'aim') this.cancelAttack();
      this.state = 'stagger'; this.stateT = opts.heavy ? 0.6 : 0.34;
    }
    if (this.hp <= 0) {
      this.die(dir, opts);
      return { killed: true, damage: dmg };
    }
    return { killed: false, damage: dmg };
  }

  cancelAttack() { this.state = 'chase'; this.stateT = 0; this.didHit = false; }

  die(dir, opts = {}) {
    this.alive = false;
    this.state = 'dead';
    this.deadT = 0;
    this.hp = 0;
    const fx = this.game.effects;
    const cy = this.pos.y + 1.0 * this.scale;
    if (fx) {
      fx.boneBurst(this.pos.x, cy - 0.4, this.pos.z, this.isBoss ? 26 : 9);
      fx.soulBurst(this.pos.x, cy, this.pos.z, this.isBoss ? 40 : 8, this.getAuraColor());
      if (this.isBoss) {
        fx.smoke(this.pos.x, cy, this.pos.z, 16, { color: [0.3, 0.3, 0.32], size: 2.0, rise: 1.6, life: 2.4, spread: 1.6, alpha: 0.55 });
      }
    }
    this.game.audio?.play('skelDeath');
    this.game.onSkeletonKilled?.(this, opts);
  }

  // -------------------------------------------------------------------------
  // Update: AI + animation
  // -------------------------------------------------------------------------
  update(dt, player) {
    this.time += dt;
    if (!this.alive) {
      this.deadT += dt;
      // fall & sink
      const k = clamp(this.deadT / 0.55, 0, 1);
      this.body.rotation.x = lerp(0, 1.35, smoothstep(0, 1, k));
      this.body.position.y = lerp(0.95, 0.4, k);
      this.root.position.y = this.pos.y - Math.max(0, this.deadT - 1.1) * 0.9;
      if (this.auraSprite) this.auraSprite.material.opacity = Math.max(0, 0.38 * (1 - this.deadT));
      if (this.deadT > 2.2) this.remove();
      return;
    }
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    const playerPos = player.getTargetPosition(this._tmp);
    const playerAlive = player.alive;
    const dx = playerPos.x - this.pos.x, dz = playerPos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const homedx = this.pos.x - this.home.x, homedz = this.pos.z - this.home.z;
    const homeDist = Math.hypot(homedx, homedz);

    // Aggro logic
    if (!this.aggro && playerAlive && dist < this.aggroRange) {
      // require line of sight-ish: for camps, player must be on same island terrain level
      if (Math.abs(playerPos.y - this.pos.y) < 9 || dist < 10) {
        this.aggro = true;
        if (!this.alertPlayed) { this.alertPlayed = true; this.game.audio?.play('empty'); }
      }
    }
    if (this.aggro && !this.isBoss && playerAlive && dist > 50 && this.state !== 'windup') {
      // lose aggro and return home
      this.aggro = false;
      this.state = 'return';
    }
    if (this.aggro && !playerAlive) {
      this.aggro = false; this.state = 'return';
    }

    let moving = false;
    let desiredYaw = this.yaw;

    if (this.state === 'idle') {
      // look toward player if close
      if (dist < this.aggroRange * 0.7) desiredYaw = Math.atan2(-dx, -dz);
    } else if (this.state === 'return') {
      const hd = Math.hypot(this.home.x - this.pos.x, this.home.z - this.pos.z);
      if (hd < 1.5) { this.state = 'idle'; this.hp = Math.min(this.maxHp, this.hp + 20); }
      else {
        desiredYaw = Math.atan2(-(this.home.x - this.pos.x), -(this.home.z - this.pos.z));
        this.moveToward(this.home.x, this.home.z, this.speed * 0.75, dt, homeDist > 90);
        moving = true;
      }
    } else if (this.aggro && playerAlive) {
      if (this.state === 'stagger') {
        this.stateT -= dt;
        if (this.stateT <= 0) this.state = 'chase';
      } else if (this.state === 'chase') {
        this.attackCd -= dt;
        this.specialCd -= dt;
        desiredYaw = Math.atan2(-dx, -dz);
        const bossPhase2 = this.isBoss && this.bossId === 'final' && this.hp < this.maxHp * 0.45;
        const speedMul = bossPhase2 ? 1.18 : 1;
        const keepHome = homeDist > this.leash && !this.isBoss;
        if (!keepHome) {
          if (this.isBoss) {
            this.updateBossChase(dt, player, dx, dz, dist, speedMul, playerPos);
          } else if (this.kind === 'gunner') {
            // ranged behaviour: keep distance, back off when close
            if (dist < 6.5) {
              const ax = this.pos.x - dx / Math.max(0.01, dist) * 2.4, az = this.pos.z - dz / Math.max(0.01, dist) * 2.4;
              this.moveToward(ax, az, this.speed * speedMul, dt);
              moving = true;
            } else if (dist > 17) {
              this.moveToward(playerPos.x, playerPos.z, this.speed * speedMul, dt);
              moving = true;
            }
            if (dist <= 2.3 && this.attackCd <= 0) {
              this.startWindup('melee', 0.42);
            } else if (dist <= 26 && dist > 3 && this.attackCd <= 0) {
              this.startWindup('aim', 0.62);
            }
          } else {
            // grunt melee
            if (dist > this.rangeMelee * 0.82) {
              this.moveToward(playerPos.x, playerPos.z, this.speed * (bossPhase2 ? speedMul : 1), dt);
              moving = true;
            }
            if (dist <= this.rangeMelee && this.attackCd <= 0) {
              this.startWindup('melee', 0.46);
            }
          }
        } else if (!keepHome) {
          // boss at home edge: hold
        }
        // Boss summon thresholds
        if (this.isBoss && this.cfg) {
          const thr = this.cfg.summonAt[this.summonStage];
          if (thr !== undefined && this.hp / this.maxHp <= thr && this.summonStage < this.cfg.summonMax) {
            this.summonMinions();
            this.summonStage++;
          }
        }
      } else if (this.state === 'windup') {
        desiredYaw = Math.atan2(-dx, -dz);
        this.stateT -= dt;
        if (this.stateT <= 0) {
          this.execAttack(player, playerPos, dx, dz, dist);
          this.state = 'recover';
          this.stateT = this.recoverTime;
        }
      } else if (this.state === 'special') {
        desiredYaw = Math.atan2(-dx, -dz);
        this.stateT -= dt;
        if (!this.didHit && this.stateT <= this.specialHitAt) {
          this.didHit = true;
          this.execSpecial(player, playerPos, dx, dz, dist);
        }
        if (this.stateT <= 0) {
          this.state = 'chase'; this.attackCd = 0.6; this.specialCd = this.cfg.specialCd * (this.hp < this.maxHp * 0.45 ? 0.72 : 1);
        }
      } else if (this.state === 'recover') {
        this.stateT -= dt;
        desiredYaw = Math.atan2(-dx, -dz);
        if (this.stateT <= 0) { this.state = 'chase'; }
      }
    }

    // Smooth yaw
    this.yaw += angleDelta(this.yaw, desiredYaw) * Math.min(1, dt * 8);

    if (moving) this.phase += dt * (this.moveSpeed || this.speed) * 2.6;
    this.moveSpeed = 0;

    // Ground follow
    const gi = this.game.world.groundInfo(this.pos.x, this.pos.z);
    if (gi) {
      const targetY = gi.y;
      if (Math.abs(targetY - this.pos.y) < 3.5) this.pos.y = damp(this.pos.y, targetY, 14, dt);
    } else {
      // over water/void: die? don't let skeletons walk into sea: revert handled in moveToward
    }

    this.animate(dt);
    this.syncModel(dt, false);
  }

  moveToward(tx, tz, speed, dt, force = false) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return;
    const step = Math.min(d, speed * dt);
    const nx = this.pos.x + (dx / d) * step, nz = this.pos.z + (dz / d) * step;
    // Don't walk into deep water or off cliffs
    const gi = this.game.world.groundInfo(nx, nz);
    if (!gi || gi.y < 0.25) return; // stop at waterline
    if (Math.abs(gi.y - this.pos.y) > 2.6 && !force) return; // don't climb steep walls
    this.pos.x = nx; this.pos.z = nz;
    this.moveSpeed = speed;
  }

  startWindup(kind, time) {
    this.state = 'windup'; this.stateT = time; this.windupKind = kind; this.didHit = false;
    this.recoverTime = kind === 'melee' ? (this.isBoss ? 0.75 : 0.55) : 0.5;
    if (kind === 'aim') this.aimT = 0;
  }

  startSpecial(time, hitAt) {
    if (this.state === 'special' || this.state === 'windup') return;
    this.state = 'special'; this.stateT = time; this.specialHitAt = hitAt; this.didHit = false;
  }

  execAttack(player, playerPos, dx, dz, dist) {
    const kind = this.windupKind;
    const audio = this.game.audio, fx = this.game.effects;
    if (kind === 'melee') {
      audio?.play('swing');
      const reach = this.rangeMelee + (this.isBoss ? 1.1 : 0.75);
      if (dist <= reach && Math.abs(playerPos.y - this.pos.y) < 3) {
        // angle check
        const fx2 = -Math.sin(this.yaw), fz2 = -Math.cos(this.yaw);
        const dot = (dx * fx2 + dz * fz2) / Math.max(0.001, dist);
        if (dot > 0.25) {
          this.game.hurtPlayer(this.dmgMelee, this.pos, 'melee');
          if (fx) fx.sparks(playerPos.x - dx / Math.max(0.01, dist) * 0.5, playerPos.y + 1.1, playerPos.z - dz / Math.max(0.01, dist) * 0.5, 5, [0.8, 0.85, 0.9], 2.2);
        }
      }
      // nick ground spark for bosses
      if (this.isBoss && fx) {
        const gx = this.pos.x - Math.sin(this.yaw) * 2.2, gz = this.pos.z - Math.cos(this.yaw) * 2.2;
        fx.dust(gx, this.pos.y + 0.2, gz, 6, [0.55, 0.5, 0.42]);
        fx.sparks(gx, this.pos.y + 0.3, gz, 8, [1, 0.75, 0.4], 3.5);
      }
      this.attackCd = this.isBoss ? 1.15 : 1.15 + Math.random() * 0.4;
    } else if (kind === 'aim') {
      audio?.play('pistol');
      const muzzle = this.getMuzzleWorld();
      const dirX = dx / Math.max(0.01, dist), dirZ = dz / Math.max(0.01, dist);
      if (fx) { fx.muzzleSmoke(muzzle.x, muzzle.y, muzzle.z, dirX, dirZ); fx.flash(muzzle.x, muzzle.y, muzzle.z, 0xffc46a, 1.5, 0.07); }
      // accuracy: chance to hit decreases with distance
      const acc = clamp(0.88 - dist * 0.022, 0.25, 0.85);
      if (Math.random() < acc) {
        this.game.hurtPlayer(this.isBoss ? (this.cfg.boltDmg || 14) : 11, this.pos, 'shot');
      } else if (fx) {
        // near miss spark
        fx.sparks(playerPos.x + randRange(-0.6, 0.6), playerPos.y + 1.2 + randRange(-0.3, 1), playerPos.z + randRange(-0.6, 0.6), 4, [1, 0.8, 0.5], 2);
      }
      this.attackCd = this.isBoss ? 1.9 : 2.3 + Math.random() * 0.8;
    }
    this.didHit = true;
  }

  // Boss-specific chase logic
  updateBossChase(dt, player, dx, dz, dist, speedMul, playerPos) {
    const cfg = this.cfg;
    const bid = this.bossId;
    // Special attacks
    if (this.specialCd <= 0) {
      const hpFrac = this.hp / this.maxHp;
      if (bid === 'rotten') {
        if (dist < 9) { this.startSpecial(1.05, 0.72); this.didSpecialKind = 'slam'; return; }
      } else if (bid === 'ashen') {
        if (dist > 5.5) { this.startSpecial(1.0, 0.68); this.didSpecialKind = 'fire'; return; }
        else if (dist < 8) { this.startSpecial(1.0, 0.68); this.didSpecialKind = 'slam'; return; }
      } else if (bid === 'temple') {
        if (dist < 7 && Math.random() < 0.5) { this.startSpecial(0.75, 0.45); this.didSpecialKind = 'blink'; return; }
        this.startSpecial(0.95, 0.62); this.didSpecialKind = 'bolts'; return;
      } else {
        // final boss: dash if far, slam if close, volley otherwise
        if (dist > 11) { this.startSpecial(0.95, 0.55); this.didSpecialKind = 'dash'; return; }
        if (dist < 7.5) { this.startSpecial(1.0, 0.68); this.didSpecialKind = 'slam'; return; }
        this.startSpecial(1.0, 0.62); this.didSpecialKind = hpFrac < 0.45 ? 'bolts2' : 'bolts'; return;
      }
      this.specialCd = 1.0;
    }
    // Movement / melee
    if (bid === 'temple') {
      // keep mid-range
      if (dist > 15) { this.moveToward(playerPos.x, playerPos.z, this.speed * speedMul, dt); }
      else if (dist < 7) {
        this.moveToward(this.pos.x - dx * 0.5, this.pos.z - dz * 0.5, this.speed * speedMul, dt);
      }
      if (dist <= 2.8 && this.attackCd <= 0) this.startWindup('melee', 0.42);
      else if (dist > 6 && dist < 30 && this.attackCd <= 0) this.startWindup('aim', 0.55);
    } else {
      if (dist > this.rangeMelee * 0.85) {
        this.moveToward(playerPos.x, playerPos.z, this.speed * speedMul, dt);
      }
      if (dist <= this.rangeMelee + 0.3 && this.attackCd <= 0) {
        this.startWindup('melee', bid === 'final' ? 0.4 : 0.5);
      }
    }
  }

  execSpecial(player, playerPos, dx, dz, dist) {
    const audio = this.game.audio, fx = this.game.effects, game = this.game;
    const cfg = this.cfg;
    const kind = this.didSpecialKind;
    const myPos = this.pos;
    if (kind === 'slam') {
      audio?.play('bossSlam');
      const r = cfg.slamRadius;
      const gy = this.pos.y;
      if (fx) {
        for (let i = 0; i < 3; i++) fx.foamBurst(myPos.x, gy + 0.2, myPos.z, 8, 0, [1, 1, 1], 0);
        fx.dust(myPos.x, gy + 0.3, myPos.z, 18, [0.55, 0.5, 0.44]);
        fx.sparks(myPos.x, gy + 0.4, myPos.z, 16, [1, 0.7, 0.3], 6);
      }
      // shockwave ring visual via projectiles? spawn ring particles
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TAU;
        const rx = myPos.x + Math.cos(a) * r * 0.8, rz = myPos.z + Math.sin(a) * r * 0.8;
        if (fx) fx.dust(rx, gy + 0.3, rz, 1, [0.7, 0.62, 0.5]);
      }
      game.camShake?.(clamp(0.55 - dist * 0.02, 0.1, 0.55));
      if (dist < r) {
        const falloff = 1 - clamp((dist - r * 0.5) / (r * 0.5), 0, 1) * 0.5;
        game.hurtPlayer(cfg.slamDmg * falloff, myPos, 'slam');
      }
    } else if (kind === 'fire') {
      audio?.play('blunderbuss');
      const n = 3;
      const my = this.getMuzzleWorld();
      for (let i = 0; i < n; i++) {
        const spread = (i - (n - 1) / 2) * 0.16;
        const tx = playerPos.x + dx * 0.0 + (-dz / Math.max(0.01, dist)) * spread * 5 + randRange(-1, 1);
        const tz = playerPos.z + (dx / Math.max(0.01, dist)) * spread * 5 + randRange(-1, 1);
        const sx = my.x, sz = my.z, sy = this.pos.y + 2.2 * this.scale;
        const ddx = tx - sx, ddz = tz - sz;
        const hd = Math.hypot(ddx, ddz);
        const flight = clamp(hd / 17, 0.45, 1.8);
        const vy = (0 - (sy - this.pos.y - 0.3)) / flight + 0.5 * 14 * flight;
        game.spawnProjectile({ x: sx, y: sy, z: sz, vx: ddx / flight, vy, vz: ddz / flight, gravity: 14, radius: 1.9, damage: cfg.fireDmg, color: '#ff7a22', kind: 'fire', life: 3.5, owner: this });
      }
    } else if (kind === 'bolts' || kind === 'bolts2') {
      audio?.play('zap');
      const count = kind === 'bolts2' ? 6 : 4;
      const my = this.getMuzzleWorld();
      const sy = this.pos.y + 2.0 * this.scale;
      const aimAng = Math.atan2(dx, dz); // toward player
      for (let i = 0; i < count; i++) {
        const off = (i - (count - 1) / 2) * 0.2;
        const a = aimAng + off;
        const sp = 15;
        game.spawnProjectile({
          x: my.x, y: sy, z: my.z, vx: Math.sin(a) * sp, vy: -1.2 + randRange(-0.4, 0.5), vz: Math.cos(a) * sp,
          gravity: 0.6, radius: 1.1, damage: cfg.boltDmg || 15, color: this.bossId === 'final' ? '#ff5533' : '#46e6d8', kind: 'soul', life: 3.2, owner: this,
        });
      }
      if (fx) fx.soulBurst(my.x, sy, my.z, 10, this.getAuraColor());
    } else if (kind === 'dash') {
      audio?.play('bossRoar');
      const targetX = playerPos.x - dx / Math.max(0.01, dist) * 1.5;
      const targetZ = playerPos.z - dz / Math.max(0.01, dist) * 1.5;
      // dash: hop toward target with trail
      const sx = this.pos.x, sz = this.pos.z;
      const ddx = targetX - sx, ddz = targetZ - sz;
      const dashLen = Math.min(dist, 14);
      const ex = sx + ddx / Math.max(0.01, dist) * dashLen, ez = sz + ddz / Math.max(0.01, dist) * dashLen;
      const gi = this.game.world.groundInfo(ex, ez);
      if (gi && gi.y > 0.3) { this.pos.x = ex; this.pos.z = ez; }
      if (fx) {
        for (let i = 0; i < 8; i++) fx.soulBurst(lerp(sx, this.pos.x, i / 8), this.pos.y + 1.0, lerp(sz, this.pos.z, i / 8), 3, [2.4, 0.5, 0.35]);
        fx.dust(this.pos.x, this.pos.y + 0.3, this.pos.z, 12, [0.5, 0.42, 0.4]);
      }
      const nd = Math.hypot(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
      if (nd < 3.6) this.game.hurtPlayer(cfg.dashDmg, this.pos, 'dash');
    } else if (kind === 'blink') {
      audio?.play('splash');
      if (fx) fx.soulBurst(this.pos.x, this.pos.y + 1.2, this.pos.z, 18, [0.4, 2.0, 1.8]);
      // teleport behind player (relative to their facing) or opposite side
      const ang = Math.random() * TAU;
      const d = 9;
      let nx = playerPos.x + Math.cos(ang) * d, nz = playerPos.z + Math.sin(ang) * d;
      const gi = this.game.world.groundInfo(nx, nz);
      if (!gi || gi.y < 0.4) { nx = this.pos.x; nz = this.pos.z; }
      this.pos.x = nx; this.pos.z = nz;
      if (gi) this.pos.y = gi.y;
      if (fx) fx.soulBurst(this.pos.x, this.pos.y + 1.2, this.pos.z, 18, [0.4, 2.0, 1.8]);
    }
  }

  summonMinions() {
    const cfg = this.cfg;
    const kinds = cfg.summon;
    const k = kinds[this.summonStage] || 'grunt';
    const n = k === 'grunt' && this.bossId === 'final' ? 2 : 1;
    this.game.audio?.play('summon');
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const r = 4.5 + Math.random() * 2.5;
      const x = this.pos.x + Math.cos(a) * r, z = this.pos.z + Math.sin(a) * r;
      const gi = this.game.world.groundInfo(x, z);
      const y = gi && gi.y > 0.2 ? gi.y : this.pos.y;
      this.game.spawnSkeleton({ kind: k, x, y, z, islandId: this.homeIsland, summonedBy: this });
    }
  }

  getMuzzleWorld(out = new THREE.Vector3()) {
    this.muzzleLocal.updateWorldMatrix(true, false);
    return this.muzzleLocal.getWorldPosition(out);
  }

  // -------------------------------------------------------------------------
  // Procedural animation
  // -------------------------------------------------------------------------
  animate(dt) {
    const L = this.armL, R = this.armR, legL = this.legL, legR = this.legR;
    const t = this.time;
    const moving = this.moveSpeed > 0.1;
    const bossPhase2 = this.isBoss && this.bossId === 'final' && this.hp < this.maxHp * 0.45;

    // Defaults for smooth blending
    let spineX = -0.06, spineY = Math.sin(t * 1.3) * 0.04, bodyY = 0, bodyZ = 0;
    let armLx = 0.12 + Math.sin(t * 1.4) * 0.05, armLz = -0.16, armRx = 0.12, armRz = 0.16;
    let elbL = -0.3, elbR = -0.3;
    let legLx = 0, legRx = 0, kneeL = 0, kneeR = 0;

    if (moving) {
      const p = this.phase;
      const amp = this.kind === 'gunner' ? 0.5 : 0.68;
      legLx = Math.sin(p) * amp; legRx = -Math.sin(p) * amp;
      kneeL = Math.max(0, -Math.sin(p - 0.5)) * 0.85; kneeR = Math.max(0, Math.sin(p - 0.5)) * 0.85;
      legL.knee.rotation.x = -kneeL; legR.knee.rotation.x = -kneeR;
      armLx = -Math.sin(p) * 0.5;
      spineX = -0.14; spineY = Math.sin(p) * 0.09;
      bodyY = Math.abs(Math.sin(p)) * 0.055;
      bodyZ = 0;
    } else {
      legL.knee.rotation.x = damp(legL.knee.rotation.x, 0, 10, dt);
      legR.knee.rotation.x = damp(legR.knee.rotation.x, 0, 10, dt);
    }
    legL.leg.rotation.x = damp(legL.leg.rotation.x, legLx, 14, dt);
    legR.leg.rotation.x = damp(legR.leg.rotation.x, legRx, 14, dt);

    // weapon poses
    let weaponX = -0.2;
    if (this.kind === 'gunner' && !this.isBoss) {
      // holds pistol up while chasing
      armRx = 0.95; elbR = -0.55; weaponX = 0;
    } else if (this.isBoss) {
      armRx = 0.85; elbR = -0.55; weaponX = 0.75;
      armLx = 0.25 + Math.sin(t * 1.1) * 0.08; armLz = -0.32;
      if (bossPhase2) {
        spineX = moving ? -0.22 : -0.12;
        bodyZ = Math.sin(t * 2.2) * 0.015;
      }
    }

    const st = this.state;
    if (st === 'windup') {
      const total = this.windupKind === 'aim' ? 0.62 : (this.isBoss ? 0.5 : 0.46);
      const k = 1 - clamp(this.stateT / total, 0, 1);
      if (this.windupKind === 'aim') {
        armRx = lerp(armRx, 1.52, smoothstep(0, 0.6, k));
        armRz = lerp(armRz, 0.05, k);
        elbR = lerp(elbR, -0.05, k);
        weaponX = 0;
        spineY = lerp(0, -0.2, k);
      } else {
        // overhead raise
        armRx = lerp(armRx, 2.55, smoothstep(0, 0.85, k));
        armRz = lerp(armRz, 0.35, k);
        elbR = lerp(elbR, -0.45, k);
        spineX = lerp(spineX, 0.16, k);
        weaponX = lerp(-0.2, -0.6, k);
      }
    } else if (st === 'recover' && this.windupKind === 'melee') {
      const total = this.recoverTime || 0.55;
      const k = clamp(1 - this.stateT / total, 0, 1);
      const strike = smoothstep(0, 0.25, k) * (1 - smoothstep(0.45, 1, k));
      armRx = lerp(2.5, 0.55, smoothstep(0, 0.22, k)) + 0.0;
      armRz = 0.15;
      elbR = -0.15;
      spineX = lerp(0.1, -0.38, smoothstep(0.05, 0.25, k));
      spineY = lerp(-0.15, 0.3, smoothstep(0, 0.25, k));
      weaponX = -0.15;
      void strike;
    } else if (st === 'recover' && this.windupKind === 'aim') {
      const k = clamp(1 - this.stateT / 0.5, 0, 1);
      const kick = Math.sin(clamp(k * 2.2, 0, 1) * Math.PI);
      armRx = 1.52 + kick * 0.25;
      weaponX = 0;
    } else if (st === 'stagger') {
      spineX = 0.32; spineY = Math.sin(t * 24) * 0.12;
      armLx = 0.6; armRx = 0.6; armRz = 0.6; armLz = -0.6;
    } else if (st === 'special') {
      const total = 1.0;
      const k = clamp(1 - this.stateT / total, 0, 1);
      const kind = this.didSpecialKind;
      if (kind === 'slam' || kind === 'dash') {
        const raise = smoothstep(0, 0.68, k) * (1 - smoothstep(0.68, 0.78, k));
        const smash = smoothstep(0.68, 0.78, k) * (1 - smoothstep(0.85, 1, k));
        armRx = 0.35 + raise * 2.5 + smash * 0.3;
        armLx = 0.2 + raise * 2.2;
        spineX = 0.1 + raise * 0.15 - smash * 0.6;
        weaponX = -0.2 - raise * 0.5;
      } else if (kind === 'fire' || kind === 'bolts' || kind === 'bolts2') {
        const raise = smoothstep(0, 0.5, k);
        armRx = lerp(0.35, 2.2, raise);
        armLx = lerp(0.2, 1.7, raise);
        elbR = -0.25; elbL = -0.25;
        spineX = lerp(-0.06, 0.12, raise);
        weaponX = -0.35;
      } else if (kind === 'blink') {
        bodyZ = Math.sin(k * 40) * 0.04 * (1 - k);
        armRx = 0.35 + Math.sin(k * Math.PI * 4) * 0.3;
        armLx = 0.2 - Math.sin(k * Math.PI * 4) * 0.3;
      }
    }

    // jaw chatter + eye flare (hit feedback)
    if (this.jaw) {
      const chatter = this.aggro && st !== 'idle' && st !== 'return';
      const open = chatter ? 0.16 + Math.sin(t * 11) * 0.09 : 0.025 + Math.sin(t * 1.7 + this.phase) * 0.02;
      this.jaw.rotation.x = lerp(this.jaw.rotation.x, -open, Math.min(1, dt * 12));
    }
    if (this.eyeMeshes.length) {
      const flare = 1 + this.hitFlash * 1.1 + ((st === 'windup' || st === 'special') ? 0.3 + Math.sin(t * 22) * 0.08 : 0);
      for (let i = 0; i < this.eyeMeshes.length; i++) this.eyeMeshes[i].scale.setScalar(flare);
    }

    const l = Math.min(1, dt * 14);
    this.spine.rotation.x = lerp(this.spine.rotation.x, spineX, l);
    this.spine.rotation.y = lerp(this.spine.rotation.y, spineY, l);
    this.body.position.y = 0.95 + bodyY;
    this.body.rotation.z = lerp(this.body.rotation.z, bodyZ, l);
    this.armL.arm.rotation.x = lerp(this.armL.arm.rotation.x, armLx, l);
    this.armL.arm.rotation.z = lerp(this.armL.arm.rotation.z, armLz, l);
    this.armL.elbow.rotation.x = lerp(this.armL.elbow.rotation.x, elbL, l);
    this.armR.arm.rotation.x = lerp(this.armR.arm.rotation.x, armRx, l);
    this.armR.arm.rotation.z = lerp(this.armR.arm.rotation.z, armRz, l);
    this.armR.elbow.rotation.x = lerp(this.armR.elbow.rotation.x, elbR, l);
    this.weaponGroup.rotation.x = lerp(this.weaponGroup.rotation.x, weaponX, l);
    // cape sway
    if (this.cape) this.cape.rotation.x = 0.22 + Math.sin(t * 2.2) * 0.08 + (moving ? 0.2 : 0);
    // eye glow pulse
    if (this.auraSprite) this.auraSprite.material.opacity = 0.3 + Math.sin(t * 3.1) * 0.1 + (bossPhase2 ? 0.12 : 0);
  }

  syncModel(dt, force) {
    if (this.removed) return;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    void dt; void force;
  }

  remove() {
    if (this.removed) return;
    this.removed = true;
    this.alive = false;
    this.game.scene.remove(this.root);
    this.root.traverse(o => {
      if (o.isSprite && o.material) o.material.dispose?.();
    });
  }
}

// ---------------------------------------------------------------------------
// Projectiles (boss fireballs & soul bolts)
// ---------------------------------------------------------------------------
export class Projectile {
  constructor(game, opts) {
    this.game = game;
    this.pos = new THREE.Vector3(opts.x, opts.y, opts.z);
    this.vx = opts.vx; this.vy = opts.vy; this.vz = opts.vz;
    this.gravity = opts.gravity ?? 0;
    this.radius = opts.radius ?? 1.2;
    this.damage = opts.damage ?? 15;
    this.kind = opts.kind || 'fire';
    this.life = opts.life ?? 3;
    this.age = 0;
    this.dead = false;
    this.trailT = 0;
    const color = new THREE.Color(opts.color || '#ff7a22');
    this.color = color;
    const col = color.clone().multiplyScalar(3.2);
    this.mat = new THREE.MeshBasicMaterial({ color: col, fog: false });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(this.kind === 'fire' ? 0.34 : 0.26, 1), this.mat);
    this.mesh.position.copy(this.pos);
    const T = getTextures();
    this.glow = makeBillboard(T.glow, { color, opacity: 0.85, scale: this.kind === 'fire' ? 3.2 : 2.2 });
    this.mesh.add(this.glow);
    game.scene.add(this.mesh);
  }

  update(dt, player) {
    if (this.dead) return;
    this.age += dt;
    if (this.age >= this.life) { this.explode(player, false); return; }
    this.vy -= this.gravity * dt;
    this.pos.x += this.vx * dt; this.pos.y += this.vy * dt; this.pos.z += this.vz * dt;
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.x += dt * 6; this.mesh.rotation.y += dt * 4;
    // trail
    this.trailT -= dt;
    const fx = this.game.effects;
    if (fx && this.trailT <= 0) {
      this.trailT = 0.035;
      const isFire = this.kind === 'fire';
      for (let i = 0; i < 2; i++) {
        fx.spark.spawn({
          x: this.pos.x + randRange(-0.12, 0.12), y: this.pos.y + randRange(-0.12, 0.12), z: this.pos.z + randRange(-0.12, 0.12),
          vx: randRange(-0.5, 0.5), vy: randRange(-0.2, 0.8), vz: randRange(-0.5, 0.5),
          gravity: isFire ? -0.8 : 0.2, drag: 1.5, life: 0.35 + Math.random() * 0.25,
          size0: isFire ? 0.34 : 0.26, size1: 0.03, r: this.color.r * 2.6, g: this.color.g * 2.2, b: this.color.b * 2.0,
          alpha: 0.9, fadeIn: 0.01, fadePow: 1.2, glow: true,
        });
      }
      if (isFire) fx.smoke(this.pos.x, this.pos.y, this.pos.z, 1, { color: [0.22, 0.18, 0.16], size: 0.7, rise: 0.6, life: 0.7, spread: 0.2, alpha: 0.3 });
    }
    // collide with player
    if (player.alive) {
      const tp = player.getTargetPosition(this._tp || (this._tp = new THREE.Vector3()));
      const d = Math.hypot(tp.x - this.pos.x, tp.y - this.pos.y, tp.z - this.pos.z);
      if (d < this.radius * 0.55 + 0.55) { this.explode(player, true); return; }
    }
    // collide with terrain / water
    const gi = this.game.world.groundInfo(this.pos.x, this.pos.z);
    const groundY = gi ? gi.y : -25;
    const waterY = gi && gi.surface === 'wood' ? -25 : this.game.ship ? this.game.ship.waterYAt(this.pos.x, this.pos.z) : 0;
    const surface = Math.max(groundY, waterY);
    if (this.pos.y <= surface + 0.1) {
      this.pos.y = surface + 0.2;
      this.explode(player, false);
    }
  }

  explode(player, direct) {
    if (this.dead) return;
    this.dead = true;
    this.game.scene.remove(this.mesh);
    this.mat.dispose();
    this.glow.material.dispose();
    const fx = this.game.effects;
    const isFire = this.kind === 'fire';
    if (fx) {
      if (isFire) {
        fx.flash(this.pos.x, this.pos.y + 0.4, this.pos.z, 0xff8a3a, 3.6, 0.16);
        fx.sparks(this.pos.x, this.pos.y + 0.3, this.pos.z, 18, [1, 0.55, 0.18], 5.5);
        fx.smoke(this.pos.x, this.pos.y + 0.4, this.pos.z, 8, { color: [0.22, 0.2, 0.19], size: 1.2, rise: 1.4, life: 1.1, spread: 0.8, alpha: 0.45 });
        fx.sparks(this.pos.x, this.pos.y, this.pos.z, 10, [1, 0.75, 0.3], 3);
      } else {
        fx.soulBurst(this.pos.x, this.pos.y, this.pos.z, 14, [this.color.r * 3, this.color.g * 3, this.color.b * 3]);
        fx.flash(this.pos.x, this.pos.y, this.pos.z, this.color.getHex(), 2.8, 0.14);
      }
    }
    this.game.audio?.play(isFire ? 'bossSlam' : 'zap');
    if (!direct && player.alive) {
      const tp = player.getTargetPosition(this._tv || (this._tv = new THREE.Vector3()));
      const d = Math.hypot(tp.x - this.pos.x, tp.y - this.pos.y, tp.z - this.pos.z);
      if (d < this.radius + 0.3) {
        const fall = 1 - clamp((d - this.radius * 0.4) / (this.radius * 0.7), 0, 1) * 0.5;
        this.game.hurtPlayer(this.damage * fall, this.pos, this.kind);
      }
      this.game.camShake?.(clamp(0.35 - d * 0.03, 0, 0.35));
    } else if (direct) {
      this.game.hurtPlayer(this.damage, this.pos, this.kind);
    }
  }
}
