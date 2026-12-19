import * as THREE from 'three';
import { Builder } from '../world/Structures.js';
import { clamp, TAU, mulberry32 } from '../core/utils.js';
import { canvasTexture, getTextures } from '../world/textures.js';
import { makeBillboard } from '../world/Billboard.js';

// Dutch ship visual (dutch_ship_medium_1k): bow = -Z, +Y up, metres, waterline y = 0.
// The GLB is exported from assets/models/dutch_ship_medium_1k.blend (rotated 180° around Z,
// WebP textures embedded); see Docs/ASSET_PIPELINE.md.
const DUTCH_SHIP_URL = new URL('../../assets/models/dutch_ship_medium_1k.glb', import.meta.url).href;

// Game-local helm layout tuned to the Dutch model: helmsman stands in front of the
// mizzen mast / quarterdeck bulkhead, behind the whipstaff, looking over the main deck.
const DUTCH_HELM = Object.freeze({
  deckY: 1.95,
  camX: 0,
  camY: 3.75,
  camZ: 5.30,
  standY: 1.95,
  standZ: 4.85,
  wheelX: 0,
  wheelY: 2.90,
  wheelZ: 4.00,
  boardLz: 5.15,
  exitLz: 5.15,
});

// Walkable main deck: from the forecastle step (z ≈ -3.45) to the quarterdeck bulkhead (z ≈ 5.62).
const DUTCH_DECK = Object.freeze({
  minZ: -3.45,
  maxZ: 5.62,
  deckY: 1.95,
  halfWidth: (z) => clamp(2.1 - Math.max(0, z) * 0.07, 1.5, 2.1),
});

// Procedural capstan on the starboard side of the main deck (clear of the longboat and masts).
const DUTCH_CAPSTAN = Object.freeze({
  x: 0.85,
  z: 1.75,
  y: 1.85,
  r: 0.45,
  camX: 0.95,
  camY: 3.65,
  camZ: 3.35,
  exitX: 1.3,
  exitZ: 2.75,
});

// Anchor hangs on the starboard bow; chain runs from the hawse ring down to the shackle.
const DUTCH_ANCHOR = Object.freeze({
  x: 2.3,
  z: -4.5,
  raisedY: 3.2,
  loweredY: -3.2,
  hawseX: 1.78,
  hawseY: 3.32,
  hawseZ: -4.5,
});

export async function loadDutchShipAsset() {
  // Dynamic import keeps GLTFLoader out of the main bundle.
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(DUTCH_SHIP_URL);
  return gltf.scene;
}

// Split the single sails mesh into connected cloth pieces (each sail), pivoted at its top
// edge (yard) so Ship can furl/unfurl them by scaling from the yard. The Dutch GLB yields
// 4 welded components (2 lower courses + 2 small topsail bundles), so each gets a pivot.
function splitDutchSails(sailsMesh) {
  const geo = sailsMesh.geometry;
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  const tan = geo.getAttribute('tangent');
  const idxAttr = geo.getIndex();
  const idx = idxAttr ? idxAttr.array : null;
  const count = pos.count;
  const triCount = idx ? Math.floor(idx.length / 3) : Math.floor(count / 3);

  // Weld by quantized position so UV/normal seams don't split one sail into sheets.
  const weld = new Int32Array(count);
  const keyToId = new Map();
  let wCount = 0;
  for (let i = 0; i < count; i++) {
    const k = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let id = keyToId.get(k);
    if (id === undefined) { id = wCount++; keyToId.set(k, id); }
    weld[i] = id;
  }
  const parent = new Int32Array(wCount);
  for (let i = 0; i < wCount; i++) parent[i] = i;
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  const vi = (t, k) => (idx ? idx[t * 3 + k] : t * 3 + k);
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
    union(weld[a], weld[b]);
    union(weld[a], weld[c]);
  }
  const groups = new Map();
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
    const r = find(weld[a]);
    let g = groups.get(r);
    if (!g) { g = []; groups.set(r, g); }
    g.push(a, b, c);
  }

  const group = new THREE.Group();
  group.name = 'dutchSails';
  group.position.copy(sailsMesh.position);
  group.quaternion.copy(sailsMesh.quaternion);
  group.scale.copy(sailsMesh.scale);
  const parts = [];
  let ci = 0;
  for (const verts of groups.values()) {
    const remap = new Map();
    const nPos = [];
    const nNrm = [];
    const nUv = [];
    const nTan = [];
    const nIdx = [];
    for (const v of verts) {
      let local = remap.get(v);
      if (local === undefined) {
        local = remap.size;
        remap.set(v, local);
        nPos.push(pos.getX(v), pos.getY(v), pos.getZ(v));
        if (nrm) nNrm.push(nrm.getX(v), nrm.getY(v), nrm.getZ(v));
        if (uv) nUv.push(uv.getX(v), uv.getY(v));
        if (tan) nTan.push(tan.getX(v), tan.getY(v), tan.getZ(v), tan.getW(v));
      }
      nIdx.push(local);
    }
    // Pivot at the top edge (max Y) of the component, centre of the top strip.
    let yMin = Infinity, yMax = -Infinity;
    for (let i = 1; i < nPos.length; i += 3) {
      if (nPos[i] < yMin) yMin = nPos[i];
      if (nPos[i] > yMax) yMax = nPos[i];
    }
    const h = Math.max(0.05, yMax - yMin);
    const stripMinY = yMax - Math.max(0.04, h * 0.05);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < nPos.length; i += 3) {
      if (nPos[i + 1] < stripMinY) continue;
      if (nPos[i] < minX) minX = nPos[i];
      if (nPos[i] > maxX) maxX = nPos[i];
      if (nPos[i + 2] < minZ) minZ = nPos[i + 2];
      if (nPos[i + 2] > maxZ) maxZ = nPos[i + 2];
    }
    if (!Number.isFinite(minX)) { minX = maxX = 0; minZ = maxZ = 0; }
    const px = (minX + maxX) * 0.5, py = yMax, pz = (minZ + maxZ) * 0.5;
    for (let i = 0; i < nPos.length; i += 3) {
      nPos[i] -= px; nPos[i + 1] -= py; nPos[i + 2] -= pz;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(nPos, 3));
    if (nrm) g.setAttribute('normal', new THREE.Float32BufferAttribute(nNrm, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(nUv, 2));
    if (tan) g.setAttribute('tangent', new THREE.Float32BufferAttribute(nTan, 4));
    g.setIndex(nIdx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, sailsMesh.material);
    mesh.name = `dutchSail_${ci}`;
    mesh.position.set(px, py, pz);
    mesh.castShadow = false;
    mesh.receiveShadow = sailsMesh.receiveShadow;
    group.add(mesh);
    parts.push({ mesh, pivot: new THREE.Vector3(px, py, pz), phase: ci * 1.9 + 0.4, height: h });
    ci++;
  }
  return { group, parts, source: sailsMesh };
}

// Warm cream canvas for the Dutch ship's sails (panels, seams, patches, woven grain).
function makeSailTexture(maxAniso = 8) {
  const S = 1024;
  const tex = canvasTexture(S, S, (ctx) => {
    const rand = mulberry32(7013);
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, '#f1eadb'); g.addColorStop(0.5, '#eae2d1'); g.addColorStop(1, '#ddd2ba');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    // vertical cloth panels with seams and stitching
    const panels = 8, pw = S / panels;
    for (let i = 0; i < panels; i++) {
      const x = i * pw;
      ctx.fillStyle = i % 2 ? 'rgba(255,248,232,0.07)' : 'rgba(122,104,76,0.06)';
      ctx.fillRect(x, 0, pw, S);
      ctx.fillStyle = 'rgba(108,94,68,0.34)'; ctx.fillRect(x - 1.5, 0, 3, S);
      ctx.fillStyle = 'rgba(255,250,238,0.22)'; ctx.fillRect(x + 2, 0, 1.5, S);
      ctx.strokeStyle = 'rgba(96,80,56,0.42)'; ctx.lineWidth = 2; ctx.setLineDash([9, 7]);
      ctx.beginPath(); ctx.moveTo(x + 8, 0); ctx.lineTo(x + 8, S); ctx.stroke(); ctx.setLineDash([]);
    }
    // horizontal reef bands
    for (const y of [S * 0.16, S * 0.4, S * 0.64, S * 0.88]) {
      ctx.fillStyle = 'rgba(118,102,76,0.2)'; ctx.fillRect(0, y, S, 13);
      ctx.fillStyle = 'rgba(255,250,238,0.2)'; ctx.fillRect(0, y + 13, S, 5);
      ctx.strokeStyle = 'rgba(92,76,52,0.38)'; ctx.lineWidth = 2; ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.moveTo(0, y + 6); ctx.lineTo(S, y + 6); ctx.stroke(); ctx.setLineDash([]);
    }
    // stitched patches
    for (let i = 0; i < 10; i++) {
      const w = 60 + rand() * 110, h = 50 + rand() * 90;
      const x = rand() * (S - w), y = rand() * (S - h);
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2); ctx.rotate((rand() - 0.5) * 0.14);
      ctx.fillStyle = rand() > 0.5 ? 'rgba(212,198,168,0.55)' : 'rgba(238,229,207,0.5)';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(102,86,60,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8); ctx.setLineDash([]);
      ctx.restore();
    }
    // stains & sun-bleached spots
    for (let i = 0; i < 28; i++) {
      const x = rand() * S, y = rand() * S, r = 30 + rand() * 120;
      const dark = rand() > 0.38;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, dark ? `rgba(118,102,74,${(0.05 + rand() * 0.08).toFixed(3)})` : `rgba(255,250,238,${(0.05 + rand() * 0.08).toFixed(3)})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // weave
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#6c5c42';
    for (let y = 0; y < S; y += 4) ctx.fillRect(0, y, S, 1);
    ctx.fillStyle = '#fff8e8';
    for (let x = 0; x < S; x += 4) ctx.fillRect(x, 0, 1, S);
    ctx.globalAlpha = 1;
    // cloth grain
    const img = ctx.getImageData(0, 0, S, S); const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rand() - 0.5) * 16;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 0.9));
    }
    ctx.putImageData(img, 0, 0);
    // hem shading
    const hem = ctx.createLinearGradient(0, S * 0.82, 0, S);
    hem.addColorStop(0, 'rgba(88,74,52,0)'); hem.addColorStop(1, 'rgba(88,74,52,0.26)');
    ctx.fillStyle = hem; ctx.fillRect(0, S * 0.82, S, S * 0.18);
  });
  tex.anisotropy = maxAniso;
  return tex;
}

// Deck cannon: iron barrel with brass rings on a wooden 4-wheel carriage. Local +X = outboard.
function buildCannonModel(mats) {
  const group = new THREE.Group();
  group.name = 'deckCannon';
  const b = new Builder(mats);
  // bed + cheeks + transoms
  b.box('trimWood', 1.02, 0.14, 0.64, -0.02, 0.4, 0);
  for (const sz of [-1, 1]) {
    b.box('trimWood', 0.94, 0.3, 0.09, -0.03, 0.6, sz * 0.28);
    b.box('trimWood', 0.34, 0.2, 0.09, -0.32, 0.79, sz * 0.28);
    b.box('trimWood', 0.28, 0.14, 0.09, 0.3, 0.49, sz * 0.28);
  }
  b.box('trimWood', 0.12, 0.34, 0.6, -0.47, 0.6, 0);
  b.box('trimWood', 0.1, 0.22, 0.6, 0.42, 0.51, 0);
  for (const x of [-0.3, 0.25]) b.cyl('iron', 0.03, 0.03, 0.66, 6, x, 0.62, 0, Math.PI / 2, 0, 0);
  // axles & four trucks
  for (const x of [-0.34, 0.34]) {
    b.cyl('iron', 0.045, 0.045, 0.78, 6, x, 0.22, 0, Math.PI / 2, 0, 0);
    for (const sz of [-1, 1]) {
      b.cyl('trimWood', 0.22, 0.22, 0.12, 12, x, 0.22, sz * 0.32, Math.PI / 2, 0, 0);
      b.cyl('iron', 0.075, 0.075, 0.14, 8, x, 0.22, sz * 0.32, Math.PI / 2, 0, 0);
    }
  }
  // rope coil beside the breech
  b.torus('rope', 0.19, 0.045, 12, 5, -0.56, 0.055, 0.08, Math.PI / 2, 0, 0);
  b.build(group, true, true);

  const barrel = new THREE.Group();
  barrel.name = 'cannonBarrel';
  const bb = new Builder(mats);
  const by = 0.82;
  // main tube (cylinder +Y mapped to +X via rz = -PI/2 → top radius at muzzle)
  bb.cyl('iron', 0.15, 0.205, 1.84, 14, 0.42, by, 0, 0, 0, -Math.PI / 2);
  bb.cyl('iron', 0.235, 0.225, 0.34, 14, -0.35, by, 0, 0, 0, -Math.PI / 2);
  bb.cyl('iron', 0.195, 0.15, 0.22, 14, 1.38, by, 0, 0, 0, -Math.PI / 2);
  bb.cyl('darkMetal', 0.105, 0.105, 0.03, 12, 1.5, by, 0, 0, 0, -Math.PI / 2);
  // cascabel & trunnions
  bb.sphere('iron', 0.1, -0.6, by, 0, 1, 1, 1);
  bb.cyl('iron', 0.07, 0.09, 0.16, 8, -0.53, by, 0, 0, 0, -Math.PI / 2);
  bb.cyl('iron', 0.085, 0.085, 0.7, 10, 0.05, by, 0, Math.PI / 2, 0, 0);
  // brass rings
  bb.torus('brass', 0.165, 0.03, 16, 6, 1.3, by, 0, 0, Math.PI / 2, 0);
  bb.torus('brass', 0.172, 0.028, 16, 6, 0.72, by, 0, 0, Math.PI / 2, 0);
  bb.torus('brass', 0.224, 0.036, 16, 6, -0.16, by, 0, 0, Math.PI / 2, 0);
  bb.torus('brass', 0.24, 0.03, 16, 6, -0.49, by, 0, 0, Math.PI / 2, 0);
  bb.torus('brass', 0.2, 0.022, 16, 6, 1.47, by, 0, 0, Math.PI / 2, 0);
  bb.build(barrel, true, true);
  group.add(barrel);
  return { group, barrel, muzzleLocal: new THREE.Vector3(1.5, by, 0) };
}

// Static deck dressing: lantern posts, barrels/crates, rope coils (merged once).
function buildDeckDecor(mats, spec) {
  const g = new THREE.Group();
  g.name = 'dutchDeckDecor';
  const b = new Builder(mats);
  const glowPts = [];
  for (const [x, z] of spec.lanterns) {
    const base = spec.deckY;
    const postH = 1.0;
    b.cyl('iron', 0.035, 0.05, postH, 6, x, base + postH / 2, z);
    b.cyl('iron', 0.09, 0.09, 0.035, 8, x, base + postH + 0.02, z);
    const ly = base + postH + 0.21;
    b.cyl('iron', 0.1, 0.085, 0.04, 8, x, ly - 0.14, z);
    b.cyl('iron', 0.04, 0.12, 0.085, 8, x, ly + 0.16, z);
    b.cyl('iron', 0.018, 0.018, 0.07, 5, x, ly + 0.24, z);
    b.box('lanternGlow', 0.13, 0.22, 0.13, x, ly, z);
    for (const dx of [-0.073, 0.073]) for (const dz of [-0.073, 0.073]) {
      b.box('iron', 0.02, 0.24, 0.02, x + dx, ly, z + dz);
    }
    b.box('iron', 0.18, 0.026, 0.18, x, ly - 0.12, z);
    b.box('iron', 0.18, 0.026, 0.18, x, ly + 0.12, z);
    glowPts.push([x, ly, z]);
  }
  for (const [x, z] of spec.barrels) {
    b.cyl('trimWood', 0.33, 0.28, 0.86, 12, x, spec.deckY + 0.43, z);
    b.cyl('iron', 0.345, 0.33, 0.06, 12, x, spec.deckY + 0.68, z);
    b.cyl('iron', 0.345, 0.33, 0.06, 12, x, spec.deckY + 0.2, z);
    b.cyl('woodDark', 0.29, 0.29, 0.04, 12, x, spec.deckY + 0.86, z);
  }
  for (const [x, z, rot] of spec.crates) {
    b.box('crate', 0.72, 0.68, 0.72, x, spec.deckY + 0.34, z, 0, rot, 0);
    b.box('trimWood', 0.76, 0.07, 0.76, x, spec.deckY + 0.69, z, 0, rot, 0);
  }
  for (const [x, z] of spec.ropes) {
    for (let k = 0; k < 3; k++) {
      b.torus('rope', 0.34 - k * 0.05, 0.062, 14, 6, x, spec.deckY + 0.065 + k * 0.1, z, Math.PI / 2, 0, 0);
    }
  }
  b.build(g, true, true);
  return { group: g, glowPts };
}

function buildHelmPedestal(visual, mats, helm) {
  const b = new Builder(mats);
  const z = helm.wheelZ + 0.14;
  b.box('trimWood', 0.34, 0.11, 0.3, 0, 1.86, z);
  b.box('trimWood', 0.17, helm.wheelY - 1.9, 0.16, 0, (helm.wheelY + 1.9) * 0.5, z);
  b.cyl('brass', 0.06, 0.07, 0.18, 10, 0, helm.wheelY, helm.wheelZ + 0.05, Math.PI / 2, 0, 0);
  const g = new THREE.Group();
  g.name = 'helmPedestal';
  b.build(g, true, true);
  visual.add(g);
}

function buildCapstan(visual, mats, cap) {
  const g = new THREE.Group();
  g.name = 'dutchCapstan';
  g.position.set(cap.x, cap.y, cap.z);
  const b = new Builder(mats);
  b.cyl('trimWood', 0.31, 0.35, 0.11, 12, 0, 0.055, 0);
  b.cyl('trimWood', 0.2, 0.25, 0.78, 12, 0, 0.5, 0);
  b.cyl('iron', 0.225, 0.265, 0.055, 12, 0, 0.24, 0);
  b.cyl('iron', 0.205, 0.24, 0.055, 12, 0, 0.65, 0);
  b.cyl('trimWood', 0.27, 0.27, 0.09, 12, 0, 0.92, 0);
  b.sphere('brass', 0.075, 0, 1.0, 0, 1, 0.8, 1);
  b.torus('rope', 0.26, 0.028, 14, 5, 0, 0.45, 0, Math.PI / 2, 0, 0);
  const spokes = 6;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU + 0.25;
    b.cyl('trimWood', 0.03, 0.038, 0.56, 6, Math.cos(a) * 0.44, 0.76, Math.sin(a) * 0.44, 0, Math.PI - a, Math.PI / 2);
    b.sphere('brass', 0.035, Math.cos(a) * 0.73, 0.76, Math.sin(a) * 0.73);
  }
  b.build(g, true, true);
  visual.add(g);
  return g;
}

function buildAnchor(visual, mats, info) {
  const anchor = new THREE.Group();
  anchor.name = 'dutchAnchor';
  anchor.position.set(info.x, info.raisedY, info.z);
  anchor.rotation.y = Math.PI / 2; // flat side faces outboard, arms fore/aft
  anchor.scale.setScalar(0.86);
  const b = new Builder(mats);
  // shackle ring at origin + shank + wooden stock + crown arms (lower semicircle) + flukes
  b.torus('iron', 0.1, 0.028, 12, 6, 0, -0.1, 0);
  b.box('iron', 0.1, 1.66, 0.09, 0, -1.02, 0);
  b.box('trimWood', 1.02, 0.09, 0.1, 0, -0.42, 0);
  b.box('iron', 0.14, 0.12, 0.14, 0, -0.42, 0);
  b.torus('iron', 0.6, 0.055, 14, 6, 0, -1.25, 0, 0, 0, Math.PI, Math.PI);
  b.box('iron', 0.26, 0.22, 0.05, 0.58, -1.24, 0, 0, 0, 0.62);
  b.box('iron', 0.26, 0.22, 0.05, -0.58, -1.24, 0, 0, 0, -0.62);
  b.build(anchor, true, true);
  visual.add(anchor);

  // Hawse ring on the hull side
  const hawse = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 6, 12), mats.iron);
  hawse.position.set(info.hawseX, info.hawseY, info.hawseZ);
  hawse.rotation.y = Math.PI / 2;
  visual.add(hawse);

  // Chain links (instanced; Ship positions them between hawse and shackle)
  const linkGeo = new THREE.TorusGeometry(0.07, 0.022, 5, 8);
  linkGeo.scale(0.78, 1.22, 1);
  const linkCount = 18;
  const chain = new THREE.InstancedMesh(linkGeo, mats.iron, linkCount);
  chain.name = 'dutchAnchorChain';
  chain.count = 0;
  chain.frustumCulled = false;
  chain.castShadow = false;
  visual.add(chain);

  return {
    group: anchor,
    chain,
    chainCount: linkCount,
    x: info.x,
    z: info.z,
    raisedY: info.raisedY,
    loweredY: info.loweredY,
    hawse: new THREE.Vector3(info.hawseX, info.hawseY, info.hawseZ),
  };
}

/**
 * Replace the procedural ship exterior with the Dutch GLB while keeping the game's
 * dynamic extras (flag, pennant, lantern glows) and ship refs contract intact.
 */
export function applyDutchShipVisual(refs, mats, renderer, asset) {
  // Keep only dynamic extras; hide procedural hull/decks/masts/sails/upgrades.
  const keep = new Set();
  for (const fl of refs.flags) keep.add(fl.mesh);
  for (const g of refs.lanternGlows) keep.add(g);
  const wheel = refs.wheel;
  for (const child of [...refs.root.children]) {
    if (child === wheel || keep.has(child)) continue;
    child.visible = false;
    // Free procedural geometry (unique per child); materials stay — they are shared via mats/World.
    child.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
  }
  const wheelGilt = wheel ? wheel.children.filter((c) => c.isMesh && c.material === mats.gold) : [];
  if (wheel) {
    wheel.visible = true;
    wheel.position.set(DUTCH_HELM.wheelX, DUTCH_HELM.wheelY, DUTCH_HELM.wheelZ);
    wheel.rotation.set(0, 0, 0);
    wheel.scale.setScalar(0.32);
  }

  const visual = new THREE.Group();
  visual.name = 'dutchShip';
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  let sailsMesh = null;
  const oldSailMats = new Set();
  asset.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const isSails = o.name === 'dutch_ship_medium_sails';
    if (isSails) {
      sailsMesh = o;
      o.castShadow = false; // avoid self-shadowing the cloth underside
    }
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (!m) continue;
      if (isSails || m.name === 'dutch_ship_medium_sails') { oldSailMats.add(m); continue; }
      // Poly Haven GLB ships without roughness/metalness maps: fix the PBR factors and warm the wood.
      if (m.isMeshStandardMaterial) {
        if (m.name === 'dutch_ship_medium_hull') {
          m.metalness = 0.04; m.roughness = 0.82;
          m.color.setRGB(1.22, 1.06, 0.84);
          m.envMapIntensity = 0.85;
        } else if (m.name === 'dutch_ship_medium_rigging') {
          m.metalness = 0.02; m.roughness = 0.86;
          m.color.setRGB(1.18, 1.04, 0.84);
          m.envMapIntensity = 0.85;
        } else {
          if ((m.metalness ?? 1) > 0.2) m.metalness = 0.05;
          if ((m.roughness ?? 1) < 0.6) m.roughness = 0.8;
        }
      }
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) {
        if (m[key]) m[key].anisotropy = maxAniso;
      }
      m.needsUpdate = true;
    }
  });
  // Cream canvas material shared by all sails (including the furled bundles).
  if (sailsMesh) {
    const sailMap = makeSailTexture(maxAniso);
    const creamSail = new THREE.MeshStandardMaterial({
      name: 'dutchSailCream',
      map: sailMap,
      color: 0xffffff,
      side: THREE.DoubleSide,
      roughness: 0.86,
      metalness: 0,
      emissive: new THREE.Color(0xffd7a2),
      emissiveMap: sailMap,
      emissiveIntensity: 0.3,
    });
    sailsMesh.material = creamSail;
    for (const m of oldSailMats) {
      try { if (m.map) m.map.dispose(); m.dispose(); } catch (e) { /* ignore */ }
    }
  }
  visual.add(asset);

  // Split the merged sails mesh into individual sails (pivoted at their yards).
  let dutchSailParts = [];
  let dutchSails = null;
  if (sailsMesh) {
    const split = splitDutchSails(sailsMesh);
    const parent = sailsMesh.parent || asset;
    parent.remove(sailsMesh);
    parent.add(split.group);
    sailsMesh.geometry.dispose();
    dutchSailParts = split.parts;
    dutchSails = split.group;
  }

  // Stern flagpole + finial for the game's stern flag (the model has no flagpole above the taffrail).
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 4.4, 7), mats.trimWood);
  pole.position.set(0, 7.95, 10.12);
  pole.castShadow = true;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.brass);
  finial.position.set(0, 10.2, 10.12);
  visual.add(pole, finial);

  // Helm wheel is kept from the procedural model, repositioned over the Dutch helm spot.
  if (wheel) {
    visual.add(wheel);
    buildHelmPedestal(visual, mats, DUTCH_HELM);
  }
  const capstanGroup = buildCapstan(visual, mats, DUTCH_CAPSTAN);
  const anchor = buildAnchor(visual, mats, DUTCH_ANCHOR);

  // Deck cannons: 3 per side between the helm stations and the forecastle; clear of the
  // mainmast (0, 1.0), capstan (0.85, 1.75) and the helm wheel (0, 4.0).
  const cannonSpecs = [[-1, -2.4], [-1, -1.3], [-1, -0.2], [1, -2.4], [1, -1.3], [1, -0.2]];
  const cannons = [];
  const sideIndex = { '-1': 0, '1': 0 };
  const deckColliders = [];
  for (const [side, z] of cannonSpecs) {
    const lx = side * (DUTCH_DECK.halfWidth(z) - 0.42);
    const built = buildCannonModel(mats);
    const obj = built.group;
    obj.position.set(lx, DUTCH_DECK.deckY, z);
    obj.rotation.y = side > 0 ? 0 : Math.PI; // local +X points outboard
    visual.add(obj);
    const index = sideIndex[String(side)]++;
    cannons.push({
      side, index, obj, lx, lz: z, recoil: 0, cooldown: 0,
      barrel: built.barrel, muzzleLocal: built.muzzleLocal,
    });
    deckColliders.push({ x: lx, z, r: 0.46 });
  }

  // Deck dressing: 6 lantern posts, a barrel & a crate on the quarterdeck, two rope coils.
  const decorSpec = {
    deckY: DUTCH_DECK.deckY,
    lanterns: [[-1.56, -3.1], [1.56, -3.1], [-1.62, 2.25], [1.62, 2.25], [-1.55, 4.35], [1.55, 4.35]],
    barrels: [[-1.42, 5.35]],
    crates: [[1.42, 5.35, 0.32]],
    ropes: [[-1.2, -3.15], [1.28, 2.85]],
  };
  // Own glass material so the lanterns glow subtly by day and brightly at night (Ship.syncTransform).
  const lanternGlass = mats.lanternGlow.clone();
  lanternGlass.color.setRGB(0.9, 0.45, 0.15);
  const decor = buildDeckDecor({ ...mats, lanternGlow: lanternGlass }, decorSpec);
  visual.add(decor.group);
  for (const [x, z] of decorSpec.lanterns) deckColliders.push({ x, z, r: 0.14 });
  deckColliders.push({ x: -1.42, z: 5.35, r: 0.34 });
  deckColliders.push({ x: 1.42, z: 5.35, r: 0.34 });

  refs.root.add(visual);

  // Re-point the kept dynamic extras to the Dutch geometry.
  const [flag, pen] = refs.flags;
  if (flag) flag.mesh.position.set(0.07, 9.05, 10.12);
  if (pen) pen.mesh.position.set(0.06, 22.95, 1.0); // mainmast top (model Z = +1.0, top y ≈ 22.66)
  // Order matches the procedural lanternGlows array: [centre, port, starboard].
  const glowPos = [[0, 6.25, 9.6], [-1.7, 5.55, 10.15], [1.7, 5.55, 10.15]];
  refs.lanternGlows.forEach((g, i) => { if (glowPos[i]) g.position.set(...glowPos[i]); });
  const T = getTextures();
  for (const [x, y, z] of decor.glowPts) {
    const sp = makeBillboard(T.glow, { color: 0xffb060, opacity: 0.55, scale: 1.0 });
    sp.position.set(x, y, z);
    visual.add(sp);
    refs.lanternGlows.push(sp);
  }

  refs.dutchVisual = true;
  refs.dutchRoot = visual;
  refs.dutchSails = dutchSails;
  refs.dutchSailParts = dutchSailParts;
  refs.helm = DUTCH_HELM;
  refs.deckProfile = DUTCH_DECK;
  refs.wheelCenter = new THREE.Vector3(DUTCH_HELM.wheelX, DUTCH_HELM.deckY, DUTCH_HELM.wheelZ);
  if (wheel) refs.wheel = wheel;
  refs.capstan = { ...DUTCH_CAPSTAN, group: capstanGroup };
  refs.anchor = anchor;
  refs.colliders = [
    { x: 0, z: 1.0, r: 0.5 },               // mainmast
    { x: 0, z: 3.0, r: 0.5 },               // deck house / whipstaff
    { x: DUTCH_CAPSTAN.x, z: DUTCH_CAPSTAN.z, r: DUTCH_CAPSTAN.r }, // capstan
    { x: DUTCH_HELM.wheelX, z: DUTCH_HELM.wheelZ, r: 0.26 },        // helm wheel pedestal
    ...deckColliders,                        // cannons, lantern posts, quarterdeck barrel & crate
  ];
  refs.cannons = cannons;
  refs.lanternGlass = lanternGlass;
  refs.sails = [];
  refs.furled = [];
  refs.upgradeVisuals = { wheelGilt, armor: null, cargo: null, sailTrim: [] };

  return visual;
}
