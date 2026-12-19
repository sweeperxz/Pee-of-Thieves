import * as THREE from 'three';
import { getMaterials } from '../world/materials.js';

// ---------------------------------------------------------------------------
// Ship crew: stylised procedural pirates (helmsman, deckhand with mop, captain).
// Local space = ship.object (deck origin at the feet). No physics / colliders.
// ---------------------------------------------------------------------------

let _crewMats = null;
function crewMats(mats) {
  if (_crewMats) return _crewMats;
  const base = mats || getMaterials();
  const std = (o) => new THREE.MeshStandardMaterial(o);
  _crewMats = {
    skin: std({ color: '#d39a70', roughness: 0.72 }),
    skinShade: std({ color: '#b47f5a', roughness: 0.78 }),
    hair: std({ color: '#3a2517', roughness: 0.92 }),
    hairGrey: std({ color: '#6f665c', roughness: 0.92 }),
    eyeWhite: std({ color: '#f2ecdc', roughness: 0.4 }),
    eyeDark: std({ color: '#14100d', roughness: 0.4 }),
    shirt: std({ color: '#e7d9b9', roughness: 0.92 }),
    shirtShade: std({ color: '#cdbb96', roughness: 0.94 }),
    vest: std({ color: '#2b2522', roughness: 0.86 }),
    vestRed: std({ color: '#5a2a24', roughness: 0.88 }),
    pants: std({ color: '#2c3038', roughness: 0.92 }),
    pantsBrown: std({ color: '#3d3227', roughness: 0.92 }),
    sash: std({ color: '#8a2f25', roughness: 0.9 }),
    bandana: std({ color: '#b03a2e', roughness: 0.88 }),
    bandanaDark: std({ color: '#3a2c28', roughness: 0.9 }),
    leather: std({ color: '#4d3624', roughness: 0.82 }),
    boot: std({ color: '#2a1f17', roughness: 0.84 }),
    brass: base.brass,
    gold: base.gold,
    wood: base.wood,
    rope: base.rope,
    iron: base.iron,
    mopHead: std({ color: '#c9bfa4', roughness: 0.96 }),
    glass: std({ color: '#8fd0d8', roughness: 0.2, metalness: 0.2 }),
  };
  return _crewMats;
}

let _G = null;
function crewGeo() {
  if (_G) return _G;
  const limb = (len, rTop, rBot, seg = 10) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, seg);
    g.translate(0, -len / 2, 0);
    return g;
  };
  const g = {};
  g.torso = new THREE.CapsuleGeometry(0.19, 0.18, 4, 12);
  g.vest = new THREE.CylinderGeometry(0.205, 0.235, 0.42, 12, 1, true, -Math.PI * 0.72, Math.PI * 1.44);
  g.hip = new THREE.SphereGeometry(0.17, 12, 8);
  g.sash = new THREE.CylinderGeometry(0.2, 0.212, 0.13, 14, 1, true);
  g.belt = new THREE.CylinderGeometry(0.205, 0.212, 0.05, 14, 1, true);
  g.buckle = new THREE.BoxGeometry(0.075, 0.062, 0.024);
  g.collar = new THREE.BoxGeometry(0.04, 0.12, 0.022);
  g.chest = new THREE.SphereGeometry(0.08, 10, 8);
  // head
  g.head = new THREE.SphereGeometry(0.155, 16, 12);
  g.jaw = new THREE.SphereGeometry(0.078, 10, 8);
  g.nose = new THREE.SphereGeometry(0.032, 8, 6);
  g.ear = new THREE.SphereGeometry(0.032, 8, 6);
  g.eyeWhite = new THREE.SphereGeometry(0.024, 8, 6);
  g.pupil = new THREE.SphereGeometry(0.0115, 6, 5);
  g.brow = new THREE.BoxGeometry(0.075, 0.022, 0.028);
  g.hair = new THREE.SphereGeometry(0.158, 14, 10);
  g.beard = new THREE.SphereGeometry(0.108, 10, 8);
  g.mustache = new THREE.CapsuleGeometry(0.017, 0.05, 2, 6);
  g.band = new THREE.CylinderGeometry(0.163, 0.156, 0.085, 16, 1, true);
  g.bandKnot = new THREE.SphereGeometry(0.04, 8, 6);
  g.bandTail = new THREE.BoxGeometry(0.055, 0.16, 0.016);
  g.hatBrim = new THREE.CylinderGeometry(0.28, 0.305, 0.035, 16);
  g.hatCrown = new THREE.CylinderGeometry(0.13, 0.17, 0.14, 12);
  g.hatTrim = new THREE.TorusGeometry(0.29, 0.012, 6, 18);
  g.neck = new THREE.CylinderGeometry(0.065, 0.075, 0.12, 10);
  // limbs
  g.upperArm = limb(0.28, 0.078, 0.07);
  g.sleeveRoll = new THREE.TorusGeometry(0.072, 0.022, 7, 12);
  g.foreArm = limb(0.25, 0.058, 0.048);
  g.hand = new THREE.SphereGeometry(0.06, 10, 8);
  g.thumb = new THREE.CapsuleGeometry(0.02, 0.04, 2, 6);
  g.thigh = limb(0.42, 0.105, 0.088);
  g.shin = limb(0.42, 0.088, 0.075);
  g.knee = new THREE.SphereGeometry(0.09, 10, 8);
  g.bootCuff = new THREE.TorusGeometry(0.088, 0.024, 6, 12);
  g.foot = new THREE.CapsuleGeometry(0.058, 0.15, 3, 8);
  g.foot.rotateX(Math.PI / 2);
  // props
  g.mopShaft = new THREE.CylinderGeometry(0.019, 0.022, 1.5, 8);
  g.mopHead = new THREE.CylinderGeometry(0.06, 0.14, 0.24, 10, 2);
  g.mopCollar = new THREE.TorusGeometry(0.058, 0.02, 6, 12);
  g.scopeTube = new THREE.CylinderGeometry(0.03, 0.035, 0.26, 10);
  g.scopeRim = new THREE.TorusGeometry(0.036, 0.01, 6, 12);
  _G = g;
  return g;
}

function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

function buildPirate(M, G, opts = {}) {
  const {
    shirt = M.shirt, vest = M.vest, pants = M.pants, boot = M.boot, hair = M.hair,
    bandana = M.bandana, hat = false, beard = true, sash = M.sash, build = 1,
  } = opts;
  const root = new THREE.Group();
  const rig = { root };

  // ---- legs ----
  for (const s of [-1, 1]) {
    add(root, G.knee, pants, s * 0.105, 0.88, 0, 0, 0, 0, 1, 0.85, 0.95);
    add(root, G.thigh, pants, s * 0.105, 0.9, 0, 0, 0, s * -0.02, build, 1, 0.95);
    add(root, G.knee, boot, s * 0.11, 0.5, 0.0, 0, 0, 0, 1.0, 0.9, 1.0);
    add(root, G.shin, boot, s * 0.11, 0.52, 0, 0, 0, 0, build, 1, 1);
    add(root, G.bootCuff, boot, s * 0.11, 0.43, 0, Math.PI / 2, 0, 0);
    add(root, G.foot, boot, s * 0.11, 0.07, -0.05, 0, 0, 0, 1.0, 0.95, 1.1);
  }
  add(root, G.hip, pants, 0, 0.9, 0, 0, 0, 0, build * 1.05, 0.68, 0.78);

  // ---- torso (pivot at the waist) ----
  const torso = new THREE.Group();
  torso.position.y = 0.94;
  root.add(torso);
  rig.torso = torso;
  add(torso, G.torso, shirt, 0, 0.27, 0, 0, 0, 0, build * 1.08, 1, 0.74);
  add(torso, G.vest, vest, 0, 0.28, 0, 0, 0, 0, build * 1.04, 1, 0.78);
  // open collar: skin V + cream collar flaps
  add(torso, G.chest, M.skin, 0, 0.44, -0.132, 0, 0, 0, 0.85, 0.78, 0.38);
  add(torso, G.collar, shirt, -0.055, 0.465, -0.135, 0.05, 0.15, 0.55);
  add(torso, G.collar, shirt, 0.055, 0.465, -0.135, 0.05, -0.15, -0.55);
  // sash, belt and buckle
  add(torso, G.sash, sash, 0, 0.05, 0, 0, 0, 0.04, build * 1.03, 1, 0.77);
  add(torso, G.belt, M.leather, 0, 0.045, 0, 0, 0, 0.02, build * 1.06, 1, 0.80);
  add(torso, G.buckle, M.brass, 0, 0.045, -0.162);
  add(torso, G.neck, M.skin, 0, 0.57, 0.005);

  // ---- head ----
  const head = new THREE.Group();
  head.position.set(0, 0.67, 0);
  torso.add(head);
  rig.head = head;
  add(head, G.head, M.skin, 0, 0, 0, 0, 0, 0, 0.95, 1.04, 0.98);
  add(head, G.jaw, M.skin, 0, -0.078, -0.05, 0, 0, 0, 0.95, 0.7, 0.9);
  add(head, G.nose, M.skinShade, 0, -0.008, -0.152, 0, 0, 0, 0.85, 1.1, 1.2);
  add(head, G.ear, M.skin, -0.146, -0.005, 0.005, 0, 0, 0, 0.55, 1.0, 0.8);
  add(head, G.ear, M.skin, 0.146, -0.005, 0.005, 0, 0, 0, 0.55, 1.0, 0.8);
  for (const s of [-1, 1]) {
    add(head, G.eyeWhite, M.eyeWhite, s * 0.056, 0.032, -0.134, 0, 0, 0, 0.85, 0.9, 0.5);
    add(head, G.pupil, M.eyeDark, s * 0.056, 0.03, -0.148);
    add(head, G.brow, hair, s * 0.058, 0.082, -0.136, 0, 0, s * -0.16);
  }
  add(head, G.hair, hair, 0, 0.028, 0.032, 0, 0, 0, 0.99, 0.95, 0.99);
  if (beard) {
    add(head, G.beard, hair, 0, -0.105, -0.06, 0.08, 0, 0, 0.95, 1.05, 0.72);
    add(head, G.mustache, hair, -0.042, -0.052, -0.138, 0, 0, -0.25);
    add(head, G.mustache, hair, 0.042, -0.052, -0.138, 0, 0, 0.25);
  }
  // bandana wrap + knot
  add(head, G.band, bandana, 0, 0.086, 0.004, 0.07, 0, 0.03);
  add(head, G.bandKnot, bandana, 0.03, 0.092, 0.16);
  add(head, G.bandTail, bandana, 0.055, 0.005, 0.172, 0.22, 0, 0.32);
  add(head, G.bandTail, bandana, 0.0, 0.015, 0.176, 0.15, 0, -0.24, 0.85, 0.85, 1);
  if (hat) {
    add(head, G.hatBrim, M.vest, 0, 0.155, 0.0, -0.04, 0, 0.05, 1.05, 1.2, 1.05);
    add(head, G.hatCrown, M.vest, 0, 0.225, 0.0, -0.04, 0, 0.05, 0.95, 0.95, 0.95);
    add(head, G.hatTrim, M.gold, 0, 0.168, 0.0, Math.PI / 2 - 0.04, 0, 0, 1.02, 1.04, 1);
    add(head, G.buckle, M.gold, 0, 0.17, -0.26, 0.05, 0, 0, 0.8, 0.8, 0.6);
  }

  // ---- arms (shoulder -> elbow -> hand) ----
  const makeArm = (side) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.235 * build, 0.4, 0);
    torso.add(arm);
    add(arm, G.upperArm, shirt, 0, 0, 0, 0, 0, 0, build, 1, build);
    add(arm, G.sleeveRoll, shirt, 0, -0.265, 0, Math.PI / 2, 0, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    arm.add(elbow);
    add(elbow, G.foreArm, M.skin, 0, 0, 0, 0, 0, 0, build, 1, build);
    add(elbow, G.hand, M.skin, 0, -0.275, 0.0, 0, 0, 0, 0.92, 1.05, 1.1);
    add(elbow, G.thumb, M.skin, side * -0.05, -0.255, -0.02, 0, 0, side * 0.7);
    return { arm, elbow };
  };
  rig.armL = makeArm(-1);
  rig.armR = makeArm(1);
  rig.armL.arm.rotation.set(0.08, 0, 0.1);
  rig.armL.elbow.rotation.set(0.2, 0, 0);
  rig.armR.arm.rotation.set(0.08, 0, -0.1);
  rig.armR.elbow.rotation.set(0.2, 0, 0);
  return rig;
}

function buildMop(M, G) {
  const g = new THREE.Group();
  add(g, G.mopShaft, M.wood, 0, 0.82, 0);
  add(g, G.mopHead, M.mopHead, 0, 0.16, 0);
  add(g, G.mopCollar, M.rope, 0, 0.29, 0, Math.PI / 2, 0, 0);
  add(g, G.mopCollar, M.rope, 0, 0.31, 0, Math.PI / 2, 0, 0, 0.86, 0.86, 0.86);
  return g;
}

export function attachShipCrew(ship, game, mats) {
  const M = crewMats(mats);
  const G = crewGeo();
  const group = new THREE.Group();
  group.name = 'shipCrew';

  const h = ship.model?.helm;
  const wc = ship.model?.wheelCenter;
  const deckY = h ? h.deckY : 3.05;
  const wheelX = h ? h.wheelX : (wc ? wc.x : 0);
  const wheelZ = h ? h.wheelZ : (wc ? wc.z : 5.72);
  const standZ = h ? (h.wheelZ + 0.58) : (wheelZ + 0.8);

  // ---- helmsman at the wheel ----
  const helm = buildPirate(M, G, {
    shirt: M.shirt, vest: M.vest, pants: M.pants, bandana: M.bandana, hair: M.hair, beard: true, sash: M.sash,
  });
  helm.root.position.set(wheelX, deckY, standZ);
  helm.root.rotation.y = 0;
  helm.torso.rotation.x = -0.26;
  // both hands forward on the wheel rim (wheel centre is 0.95 m above deck)
  helm.armL.arm.rotation.set(1.16, 0, -0.2);
  helm.armL.elbow.rotation.set(0.2, 0, 0);
  helm.armR.arm.rotation.set(1.16, 0, 0.2);
  helm.armR.elbow.rotation.set(0.2, 0, 0);
  helm.head.rotation.x = 0.05;
  group.add(helm.root);

  // ---- deckhand with mop on the port side ----
  const mop = buildPirate(M, G, {
    shirt: M.shirt, vest: M.vestRed, pants: M.pantsBrown, bandana: M.bandanaDark, hair: M.hair, beard: true, sash: M.leather,
  });
  const mopX = h ? -1.42 : -1.15, mopZ = h ? 2.65 : 0.4;
  const mopDeckY = h ? deckY : 2.05;
  mop.root.position.set(mopX, mopDeckY, mopZ);
  mop.root.rotation.y = 1.15;
  mop.armR.arm.rotation.set(0.35, 0, -0.02);
  mop.armR.elbow.rotation.set(1.15, 0, 0);
  mop.armL.arm.rotation.set(0.08, 0, 0.16);
  mop.armL.elbow.rotation.set(0.35, 0, 0);
  const mopProp = buildMop(M, G);
  mopProp.position.set(0.33, 0.0, -0.3);
  mopProp.rotation.set(0.03, 0, 0.035);
  mop.root.add(mopProp);
  group.add(mop.root);

  // ---- captain near the bow rail ----
  const cap = buildPirate(M, G, {
    shirt: M.shirt, vest: M.vestRed, pants: M.pants, bandana: M.bandanaDark, hair: M.hairGrey, hat: true, beard: true, sash: M.sash,
  });
  const capX = h ? 1.02 : 0.95, capZ = h ? -2.78 : -5.2;
  const capDeckY = h ? deckY : 2.05;
  cap.root.position.set(capX, capDeckY, capZ);
  cap.root.rotation.y = -0.55;
  // hands resting near the belt / coat lapels
  cap.armL.arm.rotation.set(0.18, 0, 0.36);
  cap.armL.elbow.rotation.set(1.05, 0, -0.35);
  cap.armR.arm.rotation.set(0.12, 0, -0.34);
  cap.armR.elbow.rotation.set(0.95, 0, 0.35);
  group.add(cap.root);

  ship.object.add(group);

  const members = [
    { id: 'helmsman', name: 'Рулевой', group: helm.root, rig: helm },
    { id: 'deckhand', name: 'Матрос', group: mop.root, rig: mop },
    { id: 'captain', name: 'Капитан', group: cap.root, rig: cap },
  ];

  let _t = 0;
  function update(dt, time) {
    const t = time ?? (_t += dt);
    const p = game?.player;
    const atWheel = !!(p && p.mode === 'helm' && p.helmStation !== 'capstan');
    helm.root.visible = !atWheel;
    const rudder = ship.rudderAngle || 0;

    // helmsman: breathing, brace against the wheel, hands shift slightly with the rudder
    if (helm.root.visible) {
      helm.torso.rotation.x = -0.26 + Math.sin(t * 1.35) * 0.012;
      helm.torso.rotation.z = -rudder * 0.07 + Math.sin(t * 0.7) * 0.018;
      helm.armL.arm.rotation.z = -0.2 - rudder * 0.14;
      helm.armR.arm.rotation.z = 0.2 - rudder * 0.14;
      helm.head.rotation.y = Math.sin(t * 0.4) * 0.12 - rudder * 0.05;
      helm.head.rotation.x = 0.05 + Math.sin(t * 0.62) * 0.02;
    }

    // deckhand: leans on the mop, looks around the port side
    mop.torso.rotation.x = -0.04 + Math.sin(t * 1.2 + 1) * 0.012;
    mop.torso.rotation.z = Math.sin(t * 0.45) * 0.02;
    mop.head.rotation.y = Math.sin(t * 0.33 + 2) * 0.32;
    mop.head.rotation.x = 0.08 + Math.sin(t * 0.5) * 0.04;
    mop.armL.arm.rotation.x = 0.08 + Math.sin(t * 1.2) * 0.02;
    mopProp.rotation.z = 0.035 + Math.sin(t * 0.5) * 0.01;

    // captain: hands on belt, scans the horizon
    cap.torso.rotation.x = -0.02 + Math.sin(t * 1.1 + 3) * 0.012;
    cap.torso.rotation.y = Math.sin(t * 0.3 + 1) * 0.04;
    cap.head.rotation.y = Math.sin(t * 0.31 + 0.4) * 0.38;
    cap.head.rotation.x = -0.02 + Math.sin(t * 0.44) * 0.03;
  }

  return { group, members, update };
}
