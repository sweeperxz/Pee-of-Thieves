import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, lerp, clamp, mulberry32, dirFromBearing } from '../core/utils.js';
import { getTextures, canvasTexture } from './textures.js';

// Small merged-geometry builder: accumulates geometries per material
export class Builder {
  constructor(mats) {
    this.mats = mats;
    this.parts = new Map();
  }
  add(key, geo, matrix) {
    if (geo.index) geo = geo.toNonIndexed();
    if (matrix) geo.applyMatrix4(matrix);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(geo);
    return this;
  }
  box(key, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
    return this.add(key, g, m);
  }
  cyl(key, rTop, rBot, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
    return this.add(key, g, m);
  }
  sphere(key, r, x, y, z, sx = 1, sy = 1, sz = 1, detail = 0) {
    const g = detail > 0 ? new THREE.SphereGeometry(r, 12, 9) : new THREE.IcosahedronGeometry(r, 1);
    g.scale(sx, sy, sz); g.translate(x, y, z);
    return this.add(key, g, null);
  }
  torus(key, R, tube, radSeg, tubSeg, x, y, z, rx = 0, ry = 0, rz = 0, arc = Math.PI * 2) {
    const g = new THREE.TorusGeometry(R, tube, tubSeg || 8, radSeg || 16, arc);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
    return this.add(key, g, m);
  }
  build(group, cast = true, receive = true) {
    for (const [key, list] of this.parts) {
      const mat = this.mats[key];
      if (!mat) { console.warn('Builder: missing material', key); continue; }
      const merged = mergeGeometries(list, false);
      if (!merged) { console.warn('Builder: merge failed for', key); continue; }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

const signCache = new Map();
function signTexture(text, sub = '') {
  const k = text + sub;
  if (signCache.has(k)) return signCache.get(k);
  const tex = canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#3d2817'; ctx.fillRect(0, 0, w, h);
    const rand = mulberry32(text.length * 31 + 7);
    for (let i = 0; i < 30; i++) {
      ctx.strokeStyle = `rgba(${rand() > 0.5 ? '255,220,170' : '20,10,5'},${0.05 + rand() * 0.1})`;
      ctx.lineWidth = 1 + rand() * 3; ctx.beginPath();
      const y = rand() * h; ctx.moveTo(0, y); ctx.bezierCurveTo(w * 0.3, y + 8, w * 0.6, y - 8, w, y + 3); ctx.stroke();
    }
    ctx.strokeStyle = '#c8994a'; ctx.lineWidth = 10; ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.strokeStyle = '#6d4a22'; ctx.lineWidth = 3; ctx.strokeRect(26, 26, w - 52, h - 52);
    ctx.fillStyle = '#f2d38c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${text.length > 11 ? 54 : 66}px Georgia, "Times New Roman", serif`;
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 4;
    ctx.fillText(text, w / 2, h / 2 + (sub ? -12 : 6));
    if (sub) { ctx.font = 'italic 26px Georgia, serif'; ctx.fillStyle = '#c9a86b'; ctx.fillText(sub, w / 2, h / 2 + 46); }
  }, { clamp: true });
  signCache.set(k, tex);
  return tex;
}

function makeGlowSprite(tex, color, scale, opacity = 0.85) {
  const mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(scale);
  return s;
}

// ---------------------------------------------------------------------------
// Dock
// ---------------------------------------------------------------------------
export function buildDock(island, mats, heightAt) {
  const T = getTextures();
  const group = new THREE.Group();
  group.position.set(island.shorePoint.x, 0, island.shorePoint.z);
  group.rotation.y = -island.dockAngle;
  const b = new Builder(mats);
  const pier = island.pier;
  const deckTop = pier.y;
  // deck segments, slightly irregular for a hand-built pier
  const segLen = 4.4;
  for (let s = pier.sStart; s < pier.sEnd; s += segLen) {
    const len = Math.min(segLen - 0.08, pier.sEnd - s);
    const z = -(s + len / 2);
    const x = (((s * 13) % 7) - 3) * 0.025;
    b.box('deckDark', pier.halfW * 2, 0.16, len, x, deckTop - 0.08, z, 0, (((s * 7) % 3) - 1) * 0.008, 0);
  }
  // side beams
  for (const sx of [-1, 1]) {
    b.box('trimWood', 0.28, 0.32, pier.sEnd - pier.sStart, sx * (pier.halfW - 0.1), deckTop - 0.3, -(pier.sStart + pier.sEnd) / 2);
  }
  // support posts + rope rails
  const postStep = 5;
  for (let s = 1; s <= pier.sEnd; s += postStep) {
    for (const sx of [-1, 1]) {
      const t = sx * (pier.halfW - 0.16);
      const wx = island.shorePoint.x + island.out.x * s + island.right.x * t;
      const wz = island.shorePoint.z + island.out.z * s + island.right.z * t;
      const bottom = Math.min(-1.5, heightAt(wx, wz) - 0.8);
      const top = deckTop + 1.1;
      b.cyl('trimWood', 0.16, 0.21, top - bottom, 7, t, (top + bottom) / 2, -s);
      // cross brace under deck
      if (s + postStep <= pier.sEnd && s > 0) {
        // handled by top rope below
      }
    }
    // cross beam under deck
    b.box('trimWood', pier.halfW * 2.1, 0.22, 0.24, 0, deckTop - 0.32, -s);
  }
  // rope rails as thin cylinders (top + mid)
  for (const sx of [-1, 1]) {
    const t = sx * (pier.halfW - 0.16);
    for (let s = 1; s < pier.sEnd; s += postStep) {
      const len = Math.min(postStep, pier.sEnd - s);
      const y = deckTop + 1.02;
      b.cyl('rope', 0.035, 0.035, len, 5, t, y, -(s + len / 2), Math.PI / 2, 0, 0);
      b.cyl('rope', 0.03, 0.03, len, 5, t, y - 0.42, -(s + len / 2), Math.PI / 2, 0, 0);
    }
  }
  // lantern post at the end (right side)
  {
    const t = pier.halfW - 0.25, s = pier.sEnd - 1.0;
    b.cyl('trimWood', 0.11, 0.14, 3.5, 7, t, deckTop + 1.75, -s);
    b.box('trimWood', 0.7, 0.1, 0.1, t - 0.28, deckTop + 3.45, -s);
  }
  // crates & barrels on the pier near shore
  b.box('crate', 0.9, 0.9, 0.9, -1.35, deckTop + 0.45, 3.6, 0, 0.2, 0);
  b.box('crate', 0.65, 0.65, 0.65, -1.2, deckTop + 1.22, 3.5, 0, -0.15, 0);
  b.cyl('wood', 0.42, 0.36, 0.95, 10, 1.4, deckTop + 0.47, 4.8);
  b.cyl('darkMetal', 0.44, 0.44, 0.06, 10, 1.4, deckTop + 0.78, 4.8);
  b.cyl('darkMetal', 0.44, 0.44, 0.06, 10, 1.4, deckTop + 0.18, 4.8);
  b.build(group, true, true);

  // lantern glow
  const lx = pier.halfW - 0.67, lz = -(pier.sEnd - 1.0), ly = deckTop + 3.05;
  const lg = new THREE.Group();
  const lb = new Builder(mats);
  lb.box('iron', 0.28, 0.05, 0.28, 0, 0.26, 0);
  lb.box('iron', 0.28, 0.05, 0.28, 0, -0.2, 0);
  lb.box('lanternGlow', 0.2, 0.4, 0.2, 0, 0.03, 0);
  for (const [dx, dz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) lb.box('iron', 0.035, 0.46, 0.035, dx, 0.03, dz);
  lb.build(lg, false, false);
  lg.position.set(lx, ly, lz);
  lg.add(makeGlowSprite(T.glow, 0xffb060, 2.6, 0.7));
  group.add(lg);
  group.userData.lantern = lg;
  return group;
}

// ---------------------------------------------------------------------------
// Outpost stations
// ---------------------------------------------------------------------------
function orientToCenter(obj, pos, hub) {
  obj.position.set(pos.x, pos.y, pos.z);
  obj.rotation.y = Math.atan2(hub.x - pos.x, hub.z - pos.z);
}

function makeLantern(mats, T, color = 0xffb060, scale = 2.4) {
  const g = new THREE.Group();
  const b = new Builder(mats);
  b.box('iron', 0.26, 0.05, 0.26, 0, 0.24, 0);
  b.box('iron', 0.26, 0.05, 0.26, 0, -0.2, 0);
  b.box('lanternGlow', 0.19, 0.38, 0.19, 0, 0.02, 0);
  for (const [dx, dz] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) b.box('iron', 0.03, 0.44, 0.03, dx, 0.02, dz);
  b.torus('iron', 0.1, 0.02, 10, 5, 0, 0.33, 0, 0, 0, 0);
  b.build(g, false, false);
  g.add(makeGlowSprite(T.glow, color, scale, 0.65));
  return g;
}

export function buildStations(island, mats) {
  const group = new THREE.Group();
  const T = getTextures();
  const hub = island.plaza;
  const stations = [];

  // ---- Contract board ----
  {
    const g = new THREE.Group();
    const b = new Builder(mats);
    for (const x of [-1.25, 1.25]) {
      b.box('trimWood', 0.18, 3.0, 0.18, x, 1.5, 0);
      b.box('trimWood', 0.34, 0.24, 0.5, x, 0.12, 0);
    }
    b.box('trimWood', 2.9, 1.75, 0.14, 0, 2.05, 0);
    // little shingled roof
    b.box('woodDark', 3.3, 0.12, 0.95, 0, 3.08, 0.15, 0.22, 0, 0);
    b.box('woodDark', 3.3, 0.12, 0.95, 0, 3.08, -0.15, -0.22, 0, 0);
    b.cyl('trimWood', 0.06, 0.08, 1.3, 5, 1.25, 3.55, -0.1);
    b.box('trimWood', 0.55, 0.07, 0.07, 0.95, 3.85, -0.1);
    // parchment sheets on the sides
    for (const [x, y, r] of [[-0.98, 2.1, 0.08], [0.98, 2.0, -0.1], [0.86, 1.55, 0.05]]) {
      b.box('wax', 0.36, 0.46, 0.025, x, y, 0.09, 0, 0, r);
    }
    b.build(g, true, true);
    const faceMat = new THREE.MeshStandardMaterial({ map: signTexture('КОНТРАКТЫ', 'Морской совет'), roughness: 0.86 });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 1.25), faceMat);
    face.position.set(0, 2.08, 0.081);
    g.add(face);
    const lantern = makeLantern(mats, T);
    lantern.position.set(0.95, 3.35, -0.1);
    g.add(lantern);
    orientToCenter(g, island.hub.board, hub);
    group.add(g);
    stations.push({ type: 'board', name: 'Доска контрактов', pos: new THREE.Vector3(island.hub.board.x, island.hub.board.y, island.hub.board.z), radius: 3.4, obj: g });
  }

  // ---- Armory ----
  {
    const g = new THREE.Group();
    const b = new Builder(mats);
    // backboard + frame
    b.box('trimWood', 2.5, 2.18, 0.16, 0, 1.75, -0.05);
    b.box('woodDark', 2.9, 0.18, 0.6, 0, 2.86, 0);
    for (const x of [-1.35, 1.35]) { b.box('trimWood', 0.2, 2.9, 0.2, x, 1.45, -0.02); }
    // crossed swords on the board
    for (const dir of [-1, 1]) {
      b.box('steel', 0.085, 1.75, 0.035, dir * 0.15, 1.95, 0.06, 0, 0, dir * 0.62);
      b.box('brass', 0.34, 0.07, 0.08, dir * 0.05 + dir * -0.48, 1.23, 0.07, 0, 0, dir * 0.62 + Math.PI / 2);
      b.box('woodDark', 0.07, 0.44, 0.06, dir * -0.68, 0.95, 0.07, 0, 0, dir * -0.62);
    }
    // pistol silhouette on the board
    b.box('steel', 0.75, 0.11, 0.05, 0.72, 2.35, 0.07, 0, 0, 0.06);
    b.box('woodDark', 0.13, 0.42, 0.09, 0.39, 2.12, 0.07, 0, 0, -0.38);
    // table with chest
    b.box('trimWood', 2.7, 0.14, 0.95, 0, 0.95, 0.65);
    for (const x of [-1.15, 1.15]) b.box('trimWood', 0.16, 0.9, 0.5, x, 0.48, 0.65);
    b.box('iron', 0.5, 0.05, 0.7, -0.8, 0.86, 0.65);
    b.box('steel', 0.26, 0.04, 0.6, -0.8, 0.9, 0.65);
    // small chest
    b.box('chestWood', 0.72, 0.4, 0.5, 0.55, 1.22, 0.68);
    b.box('chestGold', 0.76, 0.07, 0.54, 0.55, 1.43, 0.68);
    b.box('chestGold', 0.78, 0.08, 0.54, 0.55, 1.06, 0.68);
    b.build(g, true, true);
    // sign
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.5), new THREE.MeshStandardMaterial({ map: signTexture('ОРУЖЕЙНАЯ', ''), roughness: 0.85 }));
    sign.position.set(0, 3.22, 0.08); g.add(sign);
    const lantern = makeLantern(mats, T, 0xffc070, 2.2);
    lantern.position.set(-1.05, 2.35, 0.65); g.add(lantern);
    orientToCenter(g, island.hub.armory, hub);
    group.add(g);
    stations.push({ type: 'armory', name: 'Оружейная', pos: new THREE.Vector3(island.hub.armory.x, island.hub.armory.y, island.hub.armory.z), radius: 3.7, obj: g });
  }

  // ---- Shipwright ----
  {
    const g = new THREE.Group();
    const b = new Builder(mats);
    // workbench
    b.box('trimWood', 2.4, 0.16, 0.95, -0.9, 0.95, 0.45);
    for (const x of [-1.95, 0.15]) { b.box('trimWood', 0.18, 0.9, 0.7, x, 0.47, 0.45); }
    b.box('iron', 0.35, 0.22, 0.3, -1.45, 1.14, 0.5);
    b.box('woodDark', 0.95, 0.05, 0.22, -0.65, 1.05, 0.5, 0, 0.25, 0);
    // boat frame ribs (half-hull under construction)
    for (let i = 0; i < 4; i++) {
      const z = 0.9 + i * 0.55;
      const scale = 1 - Math.abs(i - 1.3) * 0.13;
      b.torus('woodLight', 1.15 * scale, 0.085, 16, 6, 0.55, 0.72, z, 0, 0, 0, Math.PI);
    }
    b.box('trimWood', 0.22, 0.24, 3.4, 0.55, 0.44, 1.78);
    for (const z of [0.45, 3.1]) { b.box('trimWood', 2.1, 0.2, 0.32, 0.55, 0.22, z); }
    // planks leaning + crates + barrel
    b.box('woodLight', 0.28, 2.3, 0.08, -1.9, 1.2, -0.1, 0.25, 0, 0.12);
    b.box('woodLight', 0.3, 2.0, 0.08, -1.55, 1.05, -0.16, 0.3, 0, 0.18);
    b.box('crate', 0.85, 0.85, 0.85, 1.65, 0.43, 0.1, 0, 0.3, 0);
    b.cyl('wood', 0.42, 0.37, 0.95, 10, 1.75, 0.48, 1.25);
    b.cyl('darkMetal', 0.44, 0.44, 0.06, 10, 1.75, 0.82, 1.25);
    b.cyl('darkMetal', 0.44, 0.44, 0.06, 10, 1.75, 0.16, 1.25);
    // anchor leaning on frame
    b.cyl('iron', 0.06, 0.06, 1.9, 6, 2.15, 1.0, -0.25, 0, 0, 0.22);
    b.torus('iron', 0.42, 0.065, 12, 6, 2.12, 0.2, -0.25, 0, 0.06, Math.PI * 0.22, Math.PI);
    b.torus('iron', 0.12, 0.045, 10, 5, 1.95, 1.92, -0.25);
    b.box('iron', 0.62, 0.07, 0.07, 2.15, 1.65, -0.25, 0, 0, 0.2);
    // lantern post
    b.cyl('trimWood', 0.08, 0.1, 3.2, 6, -0.25, 1.6, -0.2);
    b.box('trimWood', 0.65, 0.08, 0.08, -0.02, 3.14, -0.2);
    b.build(g, true, true);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.55), new THREE.MeshStandardMaterial({ map: signTexture('ВЕРФЬ', ''), roughness: 0.85 }));
    sign.position.set(0.3, 3.36, -0.12); g.add(sign);
    const lantern = makeLantern(mats, T, 0xffb060, 2.2);
    lantern.position.set(0.28, 2.78, -0.2); g.add(lantern);
    orientToCenter(g, island.hub.shipwright, hub);
    group.add(g);
    stations.push({ type: 'shipwright', name: 'Верфь', pos: new THREE.Vector3(island.hub.shipwright.x, island.hub.shipwright.y, island.hub.shipwright.z), radius: 3.9, obj: g });
  }

  return { group, stations };
}

// ---------------------------------------------------------------------------
// Skeleton camp
// ---------------------------------------------------------------------------
export function buildCamp(camp, island, mats, index = 0) {
  const T = getTextures();
  const group = new THREE.Group();
  group.position.set(camp.x, camp.y, camp.z);
  const b = new Builder(mats);
  const rand = mulberry32(island.seed * 31 + index * 97 + 5);
  const rot = rand() * TAU;

  // A-frame tent
  const tw = 3.0, th = 2.25, td = 3.4;
  b.box('clothTent', tw, 0.07, td + 0.4, -tw * 0.28, th * 0.58, 0, 0, 0, 0.92);
  b.box('clothTentDark', tw, 0.07, td + 0.4, tw * 0.28, th * 0.58, 0, 0, 0, -0.92);
  // poles
  for (const z of [-td / 2, td / 2]) {
    b.cyl('woodDark', 0.06, 0.07, 2.7, 5, 0, 1.28, z);
  }
  b.cyl('woodDark', 0.055, 0.055, 3.3, 5, 0, 2.46, 0, Math.PI / 2, 0, 0);
  // back cloth
  b.box('clothTentDark', 1.7, 1.9, 0.05, 0, 0.95, -td / 2 - 0.05, 0, 0.2, 0);

  // campfire
  const fireLocal = new THREE.Vector3(3.2, 0.0, 1.1);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    b.sphere('rockDark', 0.2 + rand() * 0.09, fireLocal.x + Math.cos(a) * 0.62, 0.12, fireLocal.z + Math.sin(a) * 0.62, 1, 0.7, 1);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.3;
    b.cyl('barkDark', 0.08, 0.09, 1.05, 6, fireLocal.x + Math.cos(a) * 0.16, 0.24, fireLocal.z + Math.sin(a) * 0.16, Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
  }
  // skull pikes
  for (const [px, pz, ph] of [[-3.3, 2.2, 2.1], [3.6, -1.8, 1.8], [-1.8, -3.0, 2.35]]) {
    b.cyl('woodDark', 0.07, 0.1, ph, 6, px, ph / 2, pz);
    b.sphere('boneAged', 0.24, px, ph + 0.2, pz, 0.92, 1.0, 1.08);
    b.box('boneAged', 0.26, 0.16, 0.22, px, ph - 0.02, pz + 0.02);
    b.box('boneAged', 0.18, 0.08, 0.2, px, ph + 0.04, pz + 0.06);
  }
  // supplies
  b.box('crate', 0.85, 0.75, 0.85, -2.7, 0.38, -0.8, 0, 0.4, 0);
  b.cyl('wood', 0.38, 0.34, 0.9, 9, 2.1, 0.45, -2.1);
  b.cyl('darkMetal', 0.4, 0.4, 0.055, 9, 2.1, 0.77, -2.1);
  // scattered bones
  for (let i = 0; i < 6; i++) {
    const a = rand() * TAU, d = 1.4 + rand() * 2.6;
    b.cyl('boneAged', 0.045, 0.055, 0.35 + rand() * 0.3, 5, Math.cos(a) * d, 0.07, Math.sin(a) * d, Math.PI / 2, rand() * 3, 0);
  }
  // tattered banners on poles
  for (const [px, pz] of [[-4.2, -1.2], [1.8, 3.8]]) {
    b.cyl('trimWood', 0.06, 0.08, 3.6, 5, px, 1.8, pz);
    b.box('clothRed', 0.06, 1.25, 0.62, px, 2.8, pz + 0.34, 0, 0, 0);
  }
  b.build(group, true, true);
  group.rotation.y = rot;

  // flames (separate so they can flicker)
  const flame = new THREE.Group();
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.25, 0.28), transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const fm = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.05, 6, 1), flameMat);
  fm.position.y = 0.72; flame.add(fm);
  const fm2 = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.75, 5, 1), flameMat);
  fm2.position.set(0.16, 0.65, 0.1); fm2.rotation.z = -0.25; flame.add(fm2);
  const glow = makeGlowSprite(T.glow, 0xff8a3a, 4.2, 0.65);
  glow.position.y = 0.75; flame.add(glow);
  // rotate fire offset into world-local of group
  const fr = fireLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), rot);
  flame.position.copy(fr);
  group.add(flame);
  group.userData.fire = new THREE.Vector3(camp.x + fr.x, camp.y + 0.9, camp.z + fr.z);
  group.userData.flame = flame;
  return group;
}

// ---------------------------------------------------------------------------
// Boss arena
// ---------------------------------------------------------------------------
export function buildArena(island, mats) {
  const T = getTextures();
  const a = island.arena;
  const group = new THREE.Group();
  const b = new Builder(mats);
  const boss = island.boss;
  const auraColor = new THREE.Color(boss.aura);
  const out = island.out;

  // circular stone platform
  b.cyl('stoneDark', a.r + 0.8, a.r + 1.4, 0.7, 36, 0, a.y - 0.36, 0);
  b.cyl('stone', a.r - 0.2, a.r + 0.1, 0.16, 36, 0, a.y + 0.02, 0);
  // inner pattern ring
  b.torus('stoneDark', a.r - 2.6, 0.14, 40, 5, 0, a.y + 0.12, 0, Math.PI / 2, 0, 0);

  // approach direction in local coords: face +out. Simpler: compute local rotation for whole arena group from yaw of out.
  // Build local with +Z pointing toward dock approach.
  const north = new THREE.Vector3(0, 0, -1); // back of arena (away from approach)

  // pillars around
  const pillarAngles = [];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * TAU;
    // leave an opening toward +Z (approach)
    if (Math.abs(Math.atan2(Math.sin(ang - Math.PI / 2), Math.cos(ang - Math.PI / 2))) < 0.42) continue;
    pillarAngles.push(ang);
  }
  const flamePositions = [];
  pillarAngles.forEach((ang, i) => {
    const r = a.r - 1.9;
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    const broken = (i + island.seed) % 4 === 0;
    const h = broken ? 2.3 : 5.6;
    b.box('stoneDark', 1.45, 0.45, 1.45, x, a.y + 0.22, z, 0, -ang, 0);
    b.box('stone', 1.08, h, 1.08, x, a.y + 0.45 + h / 2, z, 0, -ang, 0);
    if (!broken) {
      b.box('stoneDark', 1.45, 0.42, 1.45, x, a.y + 0.45 + h + 0.2, z, 0, -ang, 0);
    } else {
      b.box('stone', 0.8, 0.5, 0.9, x + 0.15, a.y + 0.45 + h + 0.15, z + 0.1, 0.3, -ang + 0.4, 0.2);
    }
    if (broken) flamePositions.push(new THREE.Vector3(x, a.y + 0.75 + h, z));
  });
  // braziers at 4 diagonal points
  for (const ang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
    const r = a.r - 4.2;
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    if (Math.abs(ang - Math.PI / 2) < 0.5) continue;
    b.cyl('iron', 0.62, 0.3, 0.5, 10, x, a.y + 1.05, z);
    b.cyl('iron', 0.16, 0.24, 1.0, 7, x, a.y + 0.55, z);
    b.cyl('iron', 0.45, 0.55, 0.12, 10, x, a.y + 0.1, z);
    b.sphere('lanternGlow', 0.3, x, a.y + 1.25, z, 1.1, 0.4, 1.1);
    flamePositions.push(new THREE.Vector3(x, a.y + 1.35, z));
  }

  // central altar/arch behind the boss (local -Z)
  const backZ = -(a.r - 5.2);
  let tombLocal = null;
  if (island.final) {
    // Giant stone skull mausoleum
    const bx = 0, bz = backZ - 3.8;
    // steps
    for (let i = 0; i < 3; i++) b.box('stoneDark', 9.5 - i * 1.2, 0.32, 3.4 - i * 0.4, bx, a.y + 0.16 + i * 0.3, bz + 3.4 - i * 0.25);
    const baseY = a.y + 0.9;
    // cranium
    b.sphere('stone', 6.2, bx, baseY + 6.1, bz, 1.06, 0.98, 0.82, 1);
    // cheekbones + jaw
    b.sphere('stone', 2.6, bx - 3.5, baseY + 3.4, bz + 2.3, 1.0, 1.0, 0.9, 1);
    b.sphere('stone', 2.6, bx + 3.5, baseY + 3.4, bz + 2.3, 1.0, 1.0, 0.9, 1);
    b.box('stone', 5.6, 2.6, 3.2, bx, baseY + 1.5, bz + 2.3);
    b.box('stone', 4.2, 1.0, 3.0, bx, baseY + 0.55, bz + 2.9);
    // brow ridge
    b.box('stoneDark', 7.6, 0.85, 1.5, bx, baseY + 7.1, bz + 3.9, -0.16, 0, 0);
    // nose cavity
    b.box('voidRock', 1.5, 1.9, 0.6, bx, baseY + 4.2, bz + 4.95, 0, 0, 0.78);
    // teeth (hanging from jaw)
    for (let i = -3; i <= 3; i++) {
      const th = i % 2 === 0 ? 0.95 : 0.7;
      b.box('boneAged', 0.62, th, 0.45, bx + i * 0.79, baseY + 2.72 - th * 0.5, bz + 4.95);
    }
    // doorway (dark recess)
    b.box('voidRock', 3.0, 4.2, 0.8, bx, baseY + 2.35, bz + 4.1);
    b.box('stoneDark', 0.7, 4.9, 1.4, bx - 1.95, baseY + 2.45, bz + 3.95);
    b.box('stoneDark', 0.7, 4.9, 1.4, bx + 1.95, baseY + 2.45, bz + 3.95);
    b.box('stoneDark', 4.8, 0.8, 1.5, bx, baseY + 4.95, bz + 3.95);
    tombLocal = new THREE.Vector3(bx, a.y + 0.5, bz + 7.6);
  } else if (island.temple) {
    // Obelisk + glowing rune circle
    b.box('stoneDark', 4.2, 0.6, 1.8, 0, a.y + 0.3, backZ);
    b.box('stone', 1.3, 6.8, 1.3, 0, a.y + 4.0, backZ);
    b.cyl('stoneDark', 0.1, 0.95, 1.3, 4, 0, a.y + 8.0, backZ, 0, Math.PI / 4, 0);
    b.box('crystal', 0.16, 4.2, 1.38, 0, a.y + 4.1, backZ);
    b.box('lanternGlow', 0.5, 0.5, 0.2, 0, a.y + 6.4, backZ);
  } else {
    // Fortress arch with skull motif + banners
    for (const x of [-2.7, 2.7]) {
      b.box('stoneDark', 1.5, 6.4, 1.5, x, a.y + 3.2, backZ);
      b.box('stone', 1.86, 0.5, 1.86, x, a.y + 0.3, backZ);
      b.box('stone', 1.86, 0.5, 1.86, x, a.y + 6.35, backZ);
    }
    b.box('stoneDark', 7.6, 1.3, 1.5, 0, a.y + 6.9, backZ);
    b.sphere('boneAged', 1.0, 0, a.y + 5.9, backZ + 0.5, 1.0, 1.05, 0.6);
    for (const x of [-0.4, 0.4]) b.sphere('voidRock', 0.25, x, a.y + 6.0, backZ + 1.02, 1, 1.1, 0.5);
    b.box('boneAged', 0.62, 0.4, 0.5, 0, a.y + 5.35, backZ + 0.65);
    // throne-like plinth
    b.box('stoneDark', 3.2, 0.5, 2.2, 0, a.y + 0.25, backZ + 1.8);
  }

  b.build(group, true, true);

  // skull eyes glow (final boss)
  if (island.final) {
    const bz = backZ - 3.8, baseY = a.y + 0.9;
    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.18, 0.05, 0.04) });
    for (const sx of [-1, 1]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(1.75, 16, 12), new THREE.MeshBasicMaterial({ color: 0x030303 }));
      socket.scale.set(1.05, 0.85, 0.55);
      socket.position.set(sx * 2.45, baseY + 5.6, bz + 4.55);
      socket.rotation.y = sx * -0.22;
      group.add(socket);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), eyeMat);
      eye.position.set(sx * 2.35, baseY + 5.5, bz + 5.25);
      group.add(eye);
      group.userData['eye' + (sx < 0 ? 'L' : 'R')] = eye;
    }
    group.userData.eyeMat = eyeMat;
  }

  // flame sprites colored by boss aura
  const flames = [];
  const glowColor = island.final ? 0xff3b2e : new THREE.Color(boss.aura).getHex();
  for (const p of flamePositions) {
    const sp = makeGlowSprite(T.glow, glowColor, 3.2, 0.8);
    sp.position.copy(p).add(new THREE.Vector3(0, 0.4, 0));
    group.add(sp);
    // actual flame cone
    const fm = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.1, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(glowColor).multiplyScalar(2.4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    fm.position.copy(p).add(new THREE.Vector3(0, 0.35, 0));
    group.add(fm);
    flames.push({ sprite: sp, cone: fm, base: p.clone(), phase: Math.random() * 10 });
  }

  // place & orient arena group: local +Z points toward island.out
  group.position.set(a.x, 0, a.z);
  group.rotation.y = Math.atan2(out.x, out.z);
  group.userData.center = new THREE.Vector3(a.x, a.y, a.z);
  group.userData.flames = flames;
  group.userData.brazierPositions = flamePositions.map(p => p.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y).add(group.position));
  if (tombLocal) {
    tombLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y).add(group.position);
    group.userData.tombPos = tombLocal;
  }
  // boss spawn in world: center shifted slightly toward back
  const bossLocal = new THREE.Vector3(0, 0, -2.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), group.rotation.y);
  group.userData.bossSpawn = new THREE.Vector3(a.x + bossLocal.x, a.y, a.z + bossLocal.z);
  return group;
}

// ---------------------------------------------------------------------------
// Lighthouse
// ---------------------------------------------------------------------------
export function buildLighthouse(site, mats) {
  const T = getTextures();
  const g = new THREE.Group();
  g.position.set(site.x, site.y, site.z);
  const b = new Builder(mats);
  const H = 24;
  b.cyl('stoneDark', 4.0, 4.8, 1.2, 14, 0, 0.3, 0);
  // striped tower in segments
  const segs = 6;
  for (let i = 0; i < segs; i++) {
    const y0 = 0.9 + (i / segs) * (H - 2), y1 = 0.9 + ((i + 1) / segs) * (H - 2);
    const r0 = lerp(3.4, 2.25, i / segs), r1 = lerp(3.4, 2.25, (i + 1) / segs);
    b.cyl(i % 2 === 0 ? 'wax' : 'clothRed', r1, r0, y1 - y0, 16, 0, (y0 + y1) / 2, 0);
  }
  // gallery
  b.cyl('stoneDark', 3.15, 2.6, 0.4, 18, 0, H - 0.85, 0);
  b.torus('iron', 3.05, 0.06, 28, 5, 0, H + 0.25, 0, Math.PI / 2, 0, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    b.cyl('iron', 0.04, 0.04, 1.1, 4, Math.cos(a) * 3.0, H - 0.1, Math.sin(a) * 3.0);
  }
  // lantern room
  b.cyl('iron', 1.95, 1.95, 0.35, 12, 0, H - 0.4, 0);
  b.cyl('glassWarm', 1.75, 1.75, 2.6, 12, 0, H + 1.25, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    b.box('iron', 0.1, 2.65, 0.1, Math.cos(a) * 1.76, H + 1.25, Math.sin(a) * 1.76);
  }
  b.cyl('stoneDark', 2.5, 1.9, 0.35, 14, 0, H + 2.7, 0);
  b.cyl('iron', 0.1, 2.4, 2.2, 14, 0, H + 3.9, 0);
  b.cyl('brass', 0.04, 0.07, 1.6, 5, 0, H + 5.7, 0);
  // door at base
  b.box('woodDark', 1.2, 2.1, 0.3, 0, 1.8, 3.25);
  b.build(g, true, true);
  const glow = makeGlowSprite(T.glow, 0xffd28a, 10, 0.75);
  glow.position.set(0, H + 1.3, 0); g.add(glow);
  // rotating beams
  const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.5, 0.9), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const beams = new THREE.Group();
  beams.position.y = H + 1.3;
  for (const s of [0, Math.PI]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(6, 95, 16, 1, true), beamMat);
    cone.rotation.z = Math.PI / 2; cone.position.x = s === 0 ? 47.5 : -47.5; cone.rotation.y = 0;
    if (s !== 0) { cone.rotation.z = -Math.PI / 2; cone.rotation.x = Math.PI; }
    beams.add(cone);
  }
  g.add(beams);
  g.userData.beams = beams; g.userData.beamMat = beamMat; g.userData.lightPos = new THREE.Vector3(site.x, site.y + H + 1.3, site.z);
  g.userData.glow = glow;
  return g;
}

// ---------------------------------------------------------------------------
// Volcano decoration
// ---------------------------------------------------------------------------
export function buildVolcanoLava(island, mats, heightAt) {
  const rand = mulberry32(island.seed * 77 + 3);
  const b = new Builder(mats);
  const group = new THREE.Group();
  // lava streams down a few directions that don't hit the arena
  const dirs = [island.dockAngle + 1.5, island.dockAngle - 1.45, island.dockAngle + Math.PI];
  let count = 0;
  for (const baseAng of dirs) {
    let r = island.arena ? island.arena.r + 2.5 : island.R * 0.2;
    const maxR = island.R * 0.78;
    let offset = (rand() - 0.5) * 0.3;
    for (let step = 0; step < 24 && r < maxR; step++) {
      const ang = baseAng + offset;
      const dir = dirFromBearing(ang);
      const x = island.cx + dir.x * r, z = island.cz + dir.z * r;
      const y = heightAt(x, z);
      if (y < 0.5) break;
      const w = 0.7 + (1 - step / 24) * 0.9 + rand() * 0.4;
      const len = island.R * 0.05;
      const g = new THREE.BoxGeometry(w, 0.22, len);
      g.rotateY(-ang + Math.PI / 2 + (rand() - 0.5) * 0.25);
      g.translate(x, y + 0.07, z);
      b.add('lava', g, null);
      if (step % 4 === 0) {
        const g2 = new THREE.IcosahedronGeometry(0.55 + rand() * 0.5, 0);
        g2.scale(1.4, 0.5, 1.4);
        g2.translate(x + (rand() - 0.5) * 2, y + 0.1, z + (rand() - 0.5) * 2);
        b.add('lava', g2, null);
        count++;
      }
      r += len * 0.78; offset += (rand() - 0.5) * 0.18;
    }
  }
  b.build(group, false, true);
  group.userData.lavaPositions = [];
  // a glowing lava pool on the rim near the dock side-left
  return group;
}

// ---------------------------------------------------------------------------
// Shipwreck
// ---------------------------------------------------------------------------
export function buildShipwreck(mats, seed = 1) {
  const rand = mulberry32(seed * 13 + 4);
  const g = new THREE.Group();
  const b = new Builder(mats);
  // ribs of a broken hull
  for (let i = 0; i < 7; i++) {
    const z = -3 + i * 1.0;
    const sc = 1 - Math.abs(i - 3) * 0.11;
    b.torus('barkDark', 2.4 * sc, 0.16, 14, 6, 0, 0.4, z, 0, 0, 0, Math.PI);
    b.box('barkDark', 0.26, 3.3 * sc, 0.3, -2.4 * sc, 1.5 * sc, z);
  }
  b.box('barkDark', 0.32, 0.32, 8.2, 0, 0.2, 0.2);
  b.box('woodDark', 0.35, 0.35, 7.4, 0.1, 2.4, 0.3, 0.1, 0, 0.12);
  // broken mast
  b.cyl('barkDark', 0.22, 0.34, 6.5, 8, 0.4, 2.3, -0.5, 0.18, 0, -0.38);
  b.cyl('barkDark', 0.25, 0.25, 3.2, 8, 1.7, 4.1, 0.4, 0.3, 0.2, 1.25);
  // tattered sail
  b.box('clothTentDark', 2.6, 0.06, 1.8, -1.9, 1.1, 2.5, 0.45, 0.4, 0.22);
  b.build(g, true, true);
  return g;
}

// ---------------------------------------------------------------------------
// Treasure chest & cargo crate
// ---------------------------------------------------------------------------
export function buildChest(mats) {
  const T = getTextures();
  const g = new THREE.Group();
  const b = new Builder(mats);
  b.box('chestWood', 1.05, 0.55, 0.7, 0, 0.3, 0);
  for (const x of [-0.4, 0.4]) b.box('chestGold', 0.11, 0.58, 0.74, x, 0.3, 0);
  b.box('chestGold', 1.08, 0.08, 0.74, 0, 0.59, 0);
  b.box('chestGold', 0.2, 0.26, 0.1, 0, 0.55, 0.38);
  b.build(g, true, true);
  // lid group pivoting at back top edge
  const lid = new THREE.Group();
  lid.position.set(0, 0.61, -0.34);
  const lb = new Builder(mats);
  lb.box('chestWood', 1.05, 0.3, 0.7, 0, 0.13, 0.35);
  for (const x of [-0.4, 0.4]) lb.box('chestGold', 0.11, 0.32, 0.74, x, 0.13, 0.35);
  lb.cyl('chestWood', 0.35, 0.35, 1.05, 12, 0, 0.2, 0.35, 0, 0, Math.PI / 2);
  lb.build(lid, true, true);
  g.add(lid);
  // gold pile inside
  const gold = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 6, 0, TAU, 0, Math.PI / 2), mats.chestGold);
  gold.scale.set(1.25, 0.55, 0.8); gold.position.y = 0.52; gold.visible = false;
  g.add(gold);
  // glow
  const glow = makeGlowSprite(T.glow, 0xffca60, 2.4, 0.55);
  glow.position.y = 0.7; glow.visible = false; g.add(glow);
  g.userData.lid = lid; g.userData.gold = gold; g.userData.glow = glow;
  return g;
}

export function buildCargoCrate(mats) {
  const T = getTextures();
  const g = new THREE.Group();
  const b = new Builder(mats);
  b.box('crate', 0.9, 0.72, 0.9, 0, 0.36, 0);
  for (const y of [0.16, 0.58]) {
    b.box('darkMetal', 0.95, 0.07, 0.95, 0, y, 0);
  }
  b.box('rope', 0.1, 0.76, 0.94, 0, 0.37, 0);
  b.box('rope', 0.94, 0.76, 0.1, 0, 0.37, 0);
  b.build(g, true, true);
  // seal / stamp
  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 12), mats.clothRed);
  seal.rotation.x = Math.PI / 2; seal.position.set(0.22, 0.4, 0.48); g.add(seal);
  const glow = makeGlowSprite(T.glow, 0xffd070, 1.9, 0.55);
  glow.position.y = 0.8; g.add(glow);
  g.userData.glow = glow;
  return g;
}

// Ghost pirate (boatswain Bill / NPC)
export function buildGhostNPC(mats) {
  const T = getTextures();
  const g = new THREE.Group();
  const b = new Builder(mats);
  // torso / coat
  b.cyl('ghostDark', 0.42, 0.62, 1.25, 10, 0, 1.25, 0);
  b.sphere('ghostDark', 0.44, 0, 1.88, 0, 1.25, 0.6, 0.85);
  // head
  b.sphere('ghost', 0.27, 0, 2.2, 0, 0.95, 1.05, 0.95, 1);
  // tricorn hat
  b.cyl('ghostDark', 0.46, 0.5, 0.1, 3, 0, 2.48, 0, 0, 0, 0);
  b.cyl('ghostDark', 0.25, 0.32, 0.24, 8, 0, 2.42, 0);
  // arms
  b.cyl('ghostDark', 0.12, 0.16, 0.85, 6, -0.55, 1.42, 0.05, 0, 0, -0.35);
  b.cyl('ghostDark', 0.12, 0.16, 0.85, 6, 0.55, 1.42, 0.05, 0, 0, 0.35);
  b.sphere('ghost', 0.13, -0.72, 1.03, 0.08);
  b.sphere('ghost', 0.13, 0.72, 1.03, 0.08);
  // lower wisp (tapers off instead of legs)
  b.cyl('ghost', 0.12, 0.52, 1.3, 10, 0, 0.1, 0.05);
  b.build(g, false, false);
  // eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 3.0, 2.8) });
  for (const x of [-0.1, 0.1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
    e.position.set(x, 2.23, 0.24); g.add(e);
  }
  const glow = makeGlowSprite(T.glow, 0x66ffe6, 2.6, 0.5);
  glow.position.y = 1.7; g.add(glow);
  g.userData.glow = glow;
  return g;
}

// Ruined arch / stone pillars decorative on non-arena islands
export function buildRuin(mats, seed = 1) {
  const rand = mulberry32(seed * 17 + 8);
  const g = new THREE.Group();
  const b = new Builder(mats);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 2.2;
    const h = 3 + rand() * 3.5;
    b.box('stoneDark', 0.95, 0.35, 0.95, x, 0.17, 0);
    b.cyl('stone', 0.34, 0.4, h, 9, x, 0.35 + h / 2, 0, (rand() - 0.5) * 0.08, 0, (rand() - 0.5) * 0.08);
    if (i < 3) b.box('stoneDark', 1.0, 0.3, 1.0, x, 0.35 + h + 0.1, 0, 0, rand() * 0.2, 0);
  }
  b.box('stoneDark', 5.2, 0.5, 1.0, -1.6, 5.8, 0, 0, 0, 0.05);
  b.build(g, true, true);
  return g;
}

// Market stall / outpost hut for atmosphere
export function buildOutpostHut(mats, variant = 0) {
  const g = new THREE.Group();
  const b = new Builder(mats);
  b.box('trimWood', 4.2, 2.6, 3.4, 0, 1.3, 0);
  b.box('deckDark', 4.6, 0.25, 3.8, 0, 2.72, 0);
  // roof (two slopes)
  const roofMat = variant ? 'clothRed' : 'clothTent';
  b.box(roofMat, 5.2, 0.12, 2.6, 0, 4.0, -1.22, -0.62, 0, 0);
  b.box(roofMat, 5.2, 0.12, 2.6, 0, 4.0, 1.22, 0.62, 0, 0);
  // door & window
  b.box('woodDark', 1.1, 2.0, 0.12, 0.6, 1.0, 1.72);
  b.box('glassWarm', 0.8, 0.8, 0.1, -1.15, 1.55, 1.72);
  b.box('trimWood', 1.0, 0.12, 0.16, -1.15, 2.0, 1.73);
  b.box('trimWood', 1.0, 0.12, 0.16, -1.15, 1.1, 1.73);
  b.build(g, true, true);
  const glow = makeGlowSprite(getTextures().glow, 0xffb060, 2.0, 0.45);
  glow.position.set(-1.15, 1.55, 1.95); g.add(glow);
  return g;
}
