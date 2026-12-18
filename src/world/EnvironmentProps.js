import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, TAU, lerp, smoothstep, clamp } from '../core/utils.js';
import { getTextures, canvasTexture } from './textures.js';

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

function alignCylinder(geo, from, to) {
  _v.subVectors(to, from);
  const len = _v.length();
  _q.setFromUnitVectors(UP, _v.clone().normalize());
  _m.compose(new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5), _q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(_m);
  return geo;
}

function shaded(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// ---------------------------------------------------------------------------
// Vegetation geometry templates
// ---------------------------------------------------------------------------
function makeLeafBladeGeo(len, width, lift, droop, fold = 0.22) {
  const segs = 7;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = len * t;
    const y = lift * Math.sin(t * Math.PI * 0.55) - droop * t * t;
    const w = width * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.06)), 0.65);
    pos.push(-w / 2, y - fold * w, z);
    pos.push(0, y + 0.02, z);
    pos.push(w / 2, y - fold * w, z);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3, d = (i + 1) * 3;
    idx.push(a, d, a + 1, a + 1, d, d + 1);
    idx.push(a + 1, d + 1, a + 2, a + 2, d + 1, d + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // simple uvs
  const uv = [];
  for (let i = 0; i <= segs; i++) { const t = i / segs; uv.push(0, t, 0.5, t, 1, t); }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export function makePalmTemplates() {
  const rand = mulberry32(4242);
  const templates = [];
  for (let v = 0; v < 3; v++) {
    const height = 6.2 + v * 1.3;
    const bend = (v - 1) * 1.35 + (rand() - 0.5) * 0.6;
    const segs = 9;
    const trunkParts = [];
    let prev = new THREE.Vector3(0, -0.4, 0);
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const y = -0.4 + height * t;
      const x = bend * t * t;
      const cur = new THREE.Vector3(x, y, 0);
      const r0 = lerp(0.34, 0.15, (i - 1) / segs), r1 = lerp(0.34, 0.15, t);
      const dir = new THREE.Vector3().subVectors(cur, prev);
      const len = dir.length();
      _q.setFromUnitVectors(UP, dir.clone().normalize());
      _m.compose(new THREE.Vector3().addVectors(prev, cur).multiplyScalar(0.5), _q, new THREE.Vector3(1, len, 1));
      // cylinder constructed unit height, scale Y to len
      const c2 = new THREE.CylinderGeometry(r1, r0 * 1.08, 1, 7, 1);
      c2.applyMatrix4(_m);
      trunkParts.push(c2);
      prev = cur;
    }
    // coconuts
    for (let k = 0; k < 3; k++) {
      const c = new THREE.SphereGeometry(0.19, 6, 4);
      c.translate(bend + Math.cos(k * 2.1) * 0.3, height - 0.35, Math.sin(k * 2.1) * 0.3);
      trunkParts.push(c);
    }
    const trunk = mergeGeometries(trunkParts, false);
    const top = new THREE.Vector3(bend, height, 0);
    const leaves = [];
    const leafCount = 10;
    for (let i = 0; i < leafCount; i++) {
      const a = (i / leafCount) * TAU + rand() * 0.35;
      const len = 3.6 + rand() * 1.5 - (i % 3) * 0.25;
      const lift = 0.8 + rand() * 0.7;
      const droop = 1.9 + rand() * 1.2;
      const blade = makeLeafBladeGeo(len, 0.82 + rand() * 0.25, lift, droop, 0.24);
      // rotate around Y; pitch a bit based on lift
      const m = new THREE.Matrix4().makeRotationY(a);
      blade.applyMatrix4(m);
      blade.translate(top.x, top.y, top.z);
      leaves.push(blade);
    }
    // crown bulb
    const bulb = new THREE.SphereGeometry(0.32, 6, 5);
    bulb.translate(top.x, top.y, top.z);
    const leafGeo = mergeGeometries(leaves, false);
    templates.push({ trunk, leaves: leafGeo, bulb, top });
  }
  return templates;
}

export function makeBroadleafTemplates() {
  const templates = [];
  for (let v = 0; v < 2; v++) {
    const h = 3.2 + v * 1.1;
    const trunkParts = [];
    const trunk = new THREE.CylinderGeometry(0.26, 0.46, h, 7, 3);
    trunk.translate(0, h / 2 - 0.2, 0);
    trunkParts.push(trunk);
    // branches
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + v;
      const b = new THREE.CylinderGeometry(0.1, 0.2, 2.4, 5);
      _q.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(a) * 0.65, 0.75, Math.sin(a) * 0.65).normalize());
      _m.compose(new THREE.Vector3(Math.cos(a) * 0.75, h - 0.7, Math.sin(a) * 0.75), _q, new THREE.Vector3(1, 1, 1));
      b.applyMatrix4(_m);
      trunkParts.push(b);
    }
    const trunkGeo = mergeGeometries(trunkParts, false);
    // canopy blobs
    const blobs = [];
    const defs = [
      [0, h + 1.6, 0, 2.5], [1.7, h + 0.7, 0.4, 1.8], [-1.5, h + 0.9, -0.6, 1.9],
      [0.4, h + 1.0, 1.7, 1.7], [-0.5, h + 2.6, -0.3, 1.7],
    ];
    for (const [x, y, z, r] of defs) {
      const g = new THREE.IcosahedronGeometry(r, 1);
      const p = g.attributes.position;
      const rand = mulberry32(55 + Math.floor(x * 10 + y * 7));
      for (let i = 0; i < p.count; i++) {
        const s = 0.82 + rand() * 0.36;
        p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.85, p.getZ(i) * s);
      }
      g.translate(x, y, z);
      g.deleteAttribute('uv');
      blobs.push(g);
    }
    const canopyGeo = mergeGeometries(blobs.map(b => { b.deleteAttribute('uv'); return b; }), false);
    canopyGeo.computeVertexNormals();
    templates.push({ trunk: trunkGeo, canopy: canopyGeo, height: h + 3.5 });
  }
  return templates;
}

export function makePineTemplates() {
  const templates = [];
  for (let v = 0; v < 2; v++) {
    const h = 5 + v * 1.6;
    const trunk = new THREE.CylinderGeometry(0.16, 0.36, h, 6);
    trunk.translate(0, h / 2 - 0.2, 0);
    const layers = [];
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const r = lerp(2.3, 0.8, t);
      const ch = lerp(2.6, 1.9, t);
      const cone = new THREE.ConeGeometry(r, ch, 8, 1);
      cone.translate(0, h * 0.42 + i * h * 0.18 + ch * 0.3, 0);
      layers.push(cone);
    }
    const coneGeo = mergeGeometries(layers, false);
    templates.push({ trunk, canopy: coneGeo });
  }
  return templates;
}

export function makeDeadTreeGeo() {
  const rand = mulberry32(897);
  const parts = [];
  function branch(from, dir, len, r0, depth) {
    const to = from.clone().addScaledVector(dir, len);
    const g = new THREE.CylinderGeometry(r0 * 0.62, r0, len, 5, 1);
    alignCylinder(g, from, to);
    parts.push(g);
    if (depth <= 0) return;
    const n = depth === 2 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const nd = dir.clone().add(new THREE.Vector3((rand() - 0.5) * 1.5, 0.35 + rand() * 0.4, (rand() - 0.5) * 1.5)).normalize();
      branch(to, nd, len * (0.58 + rand() * 0.2), r0 * 0.58, depth - 1);
    }
  }
  branch(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0.12, 1, 0.05).normalize(), 3.0, 0.32, 2);
  return mergeGeometries(parts, false);
}

export function makeGrassClumpGeo() {
  const parts = [];
  const rand = mulberry32(777);
  for (let i = 0; i < 6; i++) {
    const a = rand() * TAU, h = 0.35 + rand() * 0.45, w = 0.05 + rand() * 0.04;
    const lean = (rand() - 0.5) * 0.25;
    const px = Math.cos(a) * 0.16, pz = Math.sin(a) * 0.16;
    const dx = -Math.sin(a) * w, dz = Math.cos(a) * w;
    const g = new THREE.BufferGeometry();
    const verts = new Float32Array([
      px - dx, 0, pz - dz, px + dx, 0, pz + dz, px + lean, h, pz + lean,
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    g.setIndex([0, 1, 2]);
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts, false);
}

export function makeRockGeometries() {
  const out = [];
  for (let v = 0; v < 4; v++) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    const rand = mulberry32(300 + v * 47);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const s = 0.74 + rand() * 0.48;
      p.setXYZ(i, x * s * (1 + v * 0.08), y * s * (0.72 + v * 0.12), z * s);
    }
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Instanced foliage for one island
// ---------------------------------------------------------------------------
export function createFoliage(island, mats, heightAt, avoidPoints = []) {
  const group = new THREE.Group();
  const rand = mulberry32(island.seed * 137 + 9);
  const biome = island.biome;
  const R = island.R;
  const cx = island.cx, cz = island.cz;

  const inAvoid = (x, z, pad = 0) => {
    for (const a of avoidPoints) {
      const dx = x - a.x, dz = z - a.z;
      if (dx * dx + dz * dz < (a.r + pad) * (a.r + pad)) return true;
    }
    // keep clear of dock corridor
    const dx = x - island.shorePoint.x, dz = z - island.shorePoint.z;
    const s = dx * island.out.x + dz * island.out.z;
    const t = dx * island.right.x + dz * island.right.z;
    if (s > -18 && s < 60 && Math.abs(t) < 7.5) return true;
    return false;
  };
  const sample = (minH, maxH, maxDist = 0.82) => {
    for (let tries = 0; tries < 24; tries++) {
      const a = rand() * TAU, d = Math.sqrt(rand()) * R * maxDist;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < minH || h > maxH) continue;
      if (inAvoid(x, z, 1.5)) continue;
      const hx = heightAt(x + 1.2, z) - h, hz = heightAt(x, z + 1.2) - h;
      if (Math.hypot(hx, hz) > 1.05) continue;
      return { x, z, y: h };
    }
    return null;
  };

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // --- Palms (tropical / outposts / rocky) ---
  const palmDensity = biome === 'frost' || biome === 'volcanic' || biome === 'swamp' ? 0 : biome === 'black_sand' ? 20 : biome === 'cursed' ? 14 : 24;
  if (palmDensity > 0) {
    const templates = sharedPalmTemplates();
    const counts = [0, 0, 0];
    const instances = [[], [], []];
    for (let i = 0; i < palmDensity; i++) {
      const p = sample(1.1, biome === 'volcanic' ? 16 : 12, 0.84);
      if (!p) continue;
      const v = Math.floor(rand() * 3);
      const s = 0.8 + rand() * 0.48;
      const rot = rand() * TAU;
      const tiltX = (rand() - 0.5) * 0.14, tiltZ = (rand() - 0.5) * 0.14;
      instances[v].push({ ...p, s, rot, tiltX, tiltZ });
      counts[v]++;
    }
    for (let v = 0; v < 3; v++) {
      if (!counts[v]) continue;
      const t = templates[v];
      const trunkIM = new THREE.InstancedMesh(t.trunk, mats.bark, counts[v]);
      const leafMat = biome === 'cursed' ? mats.leafCursed : biome === 'black_sand' ? mats.leafDark : mats.leaf;
      const leafIM = new THREE.InstancedMesh(t.leaves, leafMat, counts[v]);
      trunkIM.castShadow = true; trunkIM.receiveShadow = true;
      leafIM.castShadow = true; leafIM.receiveShadow = false;
      instances[v].forEach((inst, idx) => {
        dummy.position.set(inst.x, inst.y - 0.05, inst.z);
        dummy.rotation.set(inst.tiltX, inst.rot, inst.tiltZ);
        dummy.scale.setScalar(inst.s);
        dummy.updateMatrix();
        trunkIM.setMatrixAt(idx, dummy.matrix);
        leafIM.setMatrixAt(idx, dummy.matrix);
        tmpColor.setHSL(0.27 + (rand() - 0.5) * 0.05, 0.32 + rand() * 0.14, 0.56 + rand() * 0.16);
        leafIM.setColorAt(idx, tmpColor);
      });
      leafIM.instanceColor.needsUpdate = true;
      trunkIM.frustumCulled = false; leafIM.frustumCulled = false;
      group.add(trunkIM, leafIM);
    }
  }

  // --- Broadleaf jungle trees ---
  const broadDensity = biome === 'lush' ? 26 : biome === 'black_sand' ? 8 : biome === 'cursed' ? 12 : biome === 'swamp' ? 8 : 0;
  if (broadDensity > 0) {
    const templates = sharedBroadleafTemplates();
    for (let v = 0; v < templates.length; v++) {
      const list = [];
      for (let i = 0; i < broadDensity / 2; i++) {
        const p = sample(2.2, 20, 0.86);
        if (p) list.push({ ...p, s: 0.75 + rand() * 0.6, rot: rand() * TAU });
      }
      if (!list.length) continue;
      const t = templates[v];
      const trunkIM = new THREE.InstancedMesh(t.trunk, mats.bark, list.length);
      const canopyIM = new THREE.InstancedMesh(t.canopy, biome === 'cursed' ? mats.leafCursed : mats.leafDark, list.length);
      trunkIM.castShadow = true; canopyIM.castShadow = true; canopyIM.receiveShadow = true;
      list.forEach((inst, idx) => {
        dummy.position.set(inst.x, inst.y - 0.1, inst.z);
        dummy.rotation.set(0, inst.rot, 0);
        dummy.scale.setScalar(inst.s);
        dummy.updateMatrix();
        trunkIM.setMatrixAt(idx, dummy.matrix); canopyIM.setMatrixAt(idx, dummy.matrix);
        tmpColor.setHSL(0.28 + (rand() - 0.5) * 0.06, 0.36 + rand() * 0.14, 0.48 + rand() * 0.16);
        canopyIM.setColorAt(idx, tmpColor);
      });
      canopyIM.instanceColor.needsUpdate = true;
      trunkIM.frustumCulled = false; canopyIM.frustumCulled = false;
      group.add(trunkIM, canopyIM);
    }
  }

  // --- Pines / frost trees ---
  if (biome === 'frost' || biome === 'rocky') {
    const templates = sharedPineTemplates();
    const density = biome === 'frost' ? 34 : 12;
    for (let v = 0; v < templates.length; v++) {
      const list = [];
      for (let i = 0; i < density / 2; i++) {
        const p = sample(1.8, biome === 'frost' ? 40 : 16, 0.86);
        if (p) list.push({ ...p, s: 0.75 + rand() * 0.65, rot: rand() * TAU });
      }
      if (!list.length) continue;
      const t = templates[v];
      const trunkIM = new THREE.InstancedMesh(t.trunk, mats.barkDark, list.length);
      const canopyIM = new THREE.InstancedMesh(t.canopy, biome === 'frost' ? mats.leafFrost : mats.leafDark, list.length);
      trunkIM.castShadow = true; canopyIM.castShadow = true;
      list.forEach((inst, idx) => {
        dummy.position.set(inst.x, inst.y - 0.1, inst.z);
        dummy.rotation.set(0, inst.rot, 0);
        dummy.scale.set(inst.s, inst.s * (0.9 + rand() * 0.3), inst.s);
        dummy.updateMatrix();
        trunkIM.setMatrixAt(idx, dummy.matrix); canopyIM.setMatrixAt(idx, dummy.matrix);
        tmpColor.setHSL(biome === 'frost' ? 0.48 : 0.33, 0.2, biome === 'frost' ? 0.72 + rand() * 0.14 : 0.42 + rand() * 0.14);
        canopyIM.setColorAt(idx, tmpColor);
      });
      canopyIM.instanceColor.needsUpdate = true;
      trunkIM.frustumCulled = false; canopyIM.frustumCulled = false;
      group.add(trunkIM, canopyIM);
    }
  }

  // --- Dead trees ---
  const deadCount = biome === 'swamp' ? 18 : biome === 'volcanic' ? 16 : biome === 'skull' ? 14 : biome === 'cursed' ? 10 : biome === 'rocky' ? 6 : 0;
  if (deadCount > 0) {
    const deadGeo = sharedDeadTreeGeo();
    const list = [];
    for (let i = 0; i < deadCount; i++) {
      const p = sample(1.2, 30, 0.85);
      if (p) list.push({ ...p, s: 0.7 + rand() * 0.75, rot: rand() * TAU });
    }
    if (list.length) {
      const im = new THREE.InstancedMesh(deadGeo, biome === 'volcanic' || biome === 'skull' ? mats.rockDark : mats.barkDark, list.length);
      im.castShadow = true;
      list.forEach((inst, idx) => {
        dummy.position.set(inst.x, inst.y, inst.z);
        dummy.rotation.set((rand() - 0.5) * 0.12, inst.rot, (rand() - 0.5) * 0.12);
        dummy.scale.setScalar(inst.s);
        dummy.updateMatrix(); im.setMatrixAt(idx, dummy.matrix);
      });
      im.frustumCulled = false;
      group.add(im);
    }
  }

  // --- Rocks ---
  const rockGeos = sharedRockGeos();
  const rockCount = biome === 'volcanic' || biome === 'skull' ? 30 : biome === 'rocky' ? 30 : 18;
  for (let g = 0; g < rockGeos.length; g++) {
    const list = [];
    for (let i = 0; i < Math.ceil(rockCount / 4); i++) {
      const p = sample(-0.4, 45, 0.95);
      if (p) list.push({ ...p, s: 0.35 + Math.pow(rand(), 2) * 2.2, rot: rand() * TAU, sy: 0.55 + rand() * 0.5 });
    }
    if (!list.length) continue;
    const mat = biome === 'volcanic' || biome === 'skull' ? mats.rockVolcanic : biome === 'frost' ? mats.rock : (g % 2 ? mats.rock : mats.rockDark);
    const im = new THREE.InstancedMesh(rockGeos[g], mat, list.length);
    im.castShadow = true; im.receiveShadow = true;
    list.forEach((inst, idx) => {
      dummy.position.set(inst.x, inst.y - 0.1 * inst.s, inst.z);
      dummy.rotation.set((rand() - 0.5) * 0.3, inst.rot, (rand() - 0.5) * 0.3);
      dummy.scale.set(inst.s, inst.s * inst.sy, inst.s);
      dummy.updateMatrix(); im.setMatrixAt(idx, dummy.matrix);
    });
    im.frustumCulled = false;
    group.add(im);
  }

  // --- Grass clumps / flowers ---
  const grassCount = ['lush', 'black_sand', 'rocky', 'frost', 'swamp', 'cursed', 'skull'].includes(biome) ? (biome === 'lush' ? 320 : biome === 'volcanic' ? 0 : 170) : 0;
  if (grassCount > 0) {
    const geo = sharedGrassGeo();
    const list = [];
    for (let i = 0; i < grassCount; i++) {
      const p = sample(biome === 'frost' ? 1.2 : 1.7, 26, 0.88);
      if (p) list.push(p);
    }
    if (list.length) {
      const grassMat = biome === 'frost' ? mats.leafFrost : biome === 'cursed' ? mats.leafCursed : mats.leafLight;
      const im = new THREE.InstancedMesh(geo, grassMat, list.length);
      im.receiveShadow = true;
      list.forEach((inst, idx) => {
        dummy.position.set(inst.x, inst.y, inst.z);
        dummy.rotation.set(0, rand() * TAU, 0);
        dummy.scale.setScalar(0.7 + rand() * 0.9);
        dummy.updateMatrix(); im.setMatrixAt(idx, dummy.matrix);
        tmpColor.setHSL(0.26 + (rand() - 0.5) * 0.08, 0.36, 0.55 + rand() * 0.2);
        im.setColorAt(idx, tmpColor);
      });
      im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      group.add(im);
    }
  }
  return group;
}

let _shared = null;
function shared() {
  if (!_shared) {
    _shared = {
      palms: makePalmTemplates(),
      broad: makeBroadleafTemplates(),
      pines: makePineTemplates(),
      dead: makeDeadTreeGeo(),
      rocks: makeRockGeometries(),
      grass: makeGrassClumpGeo(),
    };
  }
  return _shared;
}
export const sharedPalmTemplates = () => shared().palms;
export const sharedBroadleafTemplates = () => shared().broad;
export const sharedPineTemplates = () => shared().pines;
export const sharedDeadTreeGeo = () => shared().dead;
export const sharedRockGeos = () => shared().rocks;
export const sharedGrassGeo = () => shared().grass;
