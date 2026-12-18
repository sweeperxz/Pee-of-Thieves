import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder } from '../world/Structures.js';
import { canvasTexture, getTextures } from '../world/textures.js';
import { clamp, lerp, TAU } from '../core/utils.js';

// Hull cross-sections from stern (+) to bow (-). forward = -Z
export const HULL_SECTIONS = [
  { z: 11.4, w: 3.35, top: 4.95, bot: -0.75 },
  { z: 9.8, w: 3.95, top: 4.88, bot: -1.25 },
  { z: 7.6, w: 4.22, top: 4.72, bot: -1.6 },
  { z: 5.0, w: 4.3, top: 4.42, bot: -1.8 },
  { z: 4.25, w: 4.3, top: 3.68, bot: -1.85 },
  { z: 2.0, w: 4.32, top: 3.46, bot: -1.9 },
  { z: -1.5, w: 4.25, top: 3.35, bot: -1.95 },
  { z: -5.0, w: 3.9, top: 3.35, bot: -1.9 },
  { z: -8.0, w: 3.25, top: 3.55, bot: -1.7 },
  { z: -10.2, w: 2.45, top: 3.95, bot: -1.25 },
  { z: -11.8, w: 1.55, top: 4.35, bot: -0.5 },
  { z: -12.8, w: 0.72, top: 4.62, bot: 0.4 },
  { z: -13.3, w: 0.14, top: 4.85, bot: 1.2 },
];

export function sampleSection(z) {
  const S = HULL_SECTIONS;
  if (z >= S[0].z) return S[0];
  if (z <= S[S.length - 1].z) return S[S.length - 1];
  for (let i = 0; i < S.length - 1; i++) {
    const a = S[i], b = S[i + 1];
    if (z <= a.z && z >= b.z) {
      const t = (a.z - z) / (a.z - b.z);
      return { w: lerp(a.w, b.w, t), top: lerp(a.top, b.top, t), bot: lerp(a.bot, b.bot, t) };
    }
  }
  return S[0];
}
export function hullHalfWidth(z) { return sampleSection(z).w; }
export function hullTop(z) { return sampleSection(z).top; }

function buildHullGeometry() {
  const cols = 15;
  const S = HULL_SECTIONS;
  const rows = S.length;
  const pos = [], uv = [], idx = [];
  for (let r = 0; r < rows; r++) {
    const s = S[r];
    for (let c = 0; c < cols; c++) {
      const a = (c / (cols - 1)) * 2 - 1; // -1 port, +1 starboard
      const absA = Math.abs(a);
      // fuller bilge with rounded sides
      const y = s.bot + (s.top - s.bot) * Math.pow(1 - Math.pow(absA, 2.55), 0.5);
      const x = s.w * a * (0.96 + 0.04 * (1 - absA));
      pos.push(x, y, s.z);
      uv.push((s.z + 14) / 15 * 2.2, (c / (cols - 1)) * 1.35);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildHullBand(zA, zB, yOff0, yOff1, matKey, expand = 0.04) {
  // ribbon strip following hull sides between heights relative to top? Used for decorative wales
  const rows = 14, cols = 5;
  const pos = [], uv = [], idx = [];
  const zMin = Math.min(zA, zB), zMax = Math.max(zA, zB);
  for (let r = 0; r < rows; r++) {
    const z = lerp(zMin, zMax, r / (rows - 1));
    const s = sampleSection(z);
    for (let c = 0; c < cols; c++) {
      const a = lerp(-1, 1, c / (cols - 1));
      const absA = Math.abs(a);
      const yn = Math.pow(1 - Math.pow(Math.min(absA, 0.995), 2.55), 0.5); // 0 bottom .. 1 top
      const y = yOff0 + (yOff1 - yOff0) * (c / (cols - 1)); // not used; simpler side band
      void y;
      const yy = s.bot + (s.top - s.bot) * yn;
      void yy;
      // approximate outward x on hull at a given y fraction from bottom
      const frac = lerp(yOff0, yOff1, c / (cols - 1)); // 0 bottom .. 1 top
      const inner = Math.pow(Math.max(0, 1 - Math.pow(frac, 1 / 0.5)), 1 / 2.55);
      const x = s.w * Math.sign(a) * (Math.abs(a) === 0 ? 0 : 1) * inner * (0.96 + 0.04 * (1 - inner)) + Math.sign(a) * expand;
      pos.push(x, s.bot + (s.top - s.bot) * frac, z);
      uv.push((z + 14) / 4, c / (cols - 1));
    }
  }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function buildDeckStrip(z0, z1, y, margin, mat, uScale = 2.2) {
  // z0 < z1 (z0 toward bow), width follows hull
  const rows = Math.max(2, Math.ceil((z1 - z0) / 0.8));
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    const z = lerp(z0, z1, r / rows);
    const w = Math.max(0.1, sampleSection(z).w - margin);
    pos.push(-w, y, z, w, y, z);
    uv.push(-w / uScale, z / uScale, w / uScale, z / uScale);
    if (r < rows) {
      const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

function buildInnerBulwark(z0, z1, deckYFn, side, mat) {
  // ribbon from deck edge to hull top, facing inward
  const rows = 28;
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    const z = lerp(z0, z1, r / rows);
    const s = sampleSection(z);
    const innerX = (s.w - 0.18) * side;
    const dy = deckYFn(z);
    const topY = s.top - 0.12;
    pos.push(innerX, dy, z, innerX, topY, z);
    uv.push(z / 2.2, 0, z / 2.2, (topY - dy) / 2.2);
    if (r < rows) {
      const a = r * 2, b = a + 1, c = a + 2, d = a + 3;
      if (side > 0) idx.push(a, b, c, c, b, d); else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

function makeSailGeo(width, height, bulge, cols = 12, rows = 9) {
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const x = (u - 0.5) * width * (0.96 + 0.04 * Math.sin(v * Math.PI));
      const y = -v * height;
      // billow toward +Z, strongest mid sail and center, pinned at edges
      const side = 1 - Math.pow((u - 0.5) * 2, 2) * 0.82;
      const bottom = Math.pow(v, 0.72);
      const z = bulge * bottom * side + Math.sin(u * Math.PI * 3) * 0.06 * bulge * bottom;
      pos.push(x, y, z);
      uv.push(u, 1 - v);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * stride + c, b = a + 1, d = a + stride, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Quad gaff sail on mizzen (plane YZ, bulge along +X)
function makeGaffSailGeo(topZ0, topZ1, botZ0, botZ1, h, bulge) {
  const cols = 8, rows = 8;
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const z = lerp(lerp(topZ0, topZ1, u), lerp(botZ0, botZ1, u), v);
      const y = -v * h;
      const bell = bulge * Math.pow(v, 0.7) * (1 - Math.pow((u - 0.5) * 2, 2) * 0.75);
      pos.push(bell, y, z);
      uv.push(u, 1 - v);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * stride + c, b = a + 1, d = a + stride, e = d + 1;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function makeFlagMaterial(map, uTimeUniform, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map, color: opts.color || '#ffffff', roughness: 0.9, side: THREE.DoubleSide,
    transparent: !!opts.transparent, alphaTest: 0.0,
  });
  if (!opts.noWave) {
    const uWindAmp = opts.uWindAmp || { value: 1 };
    mat.userData.uWindAmp = uWindAmp;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTimeUniform;
      shader.uniforms.uWindAmp = uWindAmp;
      shader.vertexShader = 'uniform float uTime;\nuniform float uWindAmp;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float flagW = uv.x;
        float wave = sin(position.x * 3.4 - uTime * 6.2 + position.y * 1.8) * 0.22 + sin(position.x * 7.1 - uTime * 9.3 + position.y * 2.7) * 0.08;
        transformed.z += wave * flagW * flagW * uWindAmp;
        transformed.y += sin(position.x * 2.6 - uTime * 5.2) * 0.10 * flagW * uWindAmp;`
      );
    };
    mat.customProgramCacheKey = () => 'flagwave' + (opts.transparent ? 't' : '');
  }
  return mat;
}

export function buildShipModel(mats) {
  const T = getTextures();
  const root = new THREE.Group();
  root.name = 'shipModel';
  const refs = {
    root, sails: [], flags: [], furled: [], upgradeVisuals: {}, colliders: [],
  };
  const uTime = { value: 0 };
  refs.uTime = uTime;

  // HULL
  const hullMat = mats.hull.clone();
  hullMat.side = THREE.DoubleSide;
  hullMat.bumpScale = 1.6;
  const hull = new THREE.Mesh(buildHullGeometry(), hullMat);
  hull.castShadow = true; hull.receiveShadow = true;
  root.add(hull);
  refs.hull = hull;

  // decorative wale bands (dark) near top
  const waleDark = hullMat.clone(); waleDark.color.set('#3b2a1c');
  for (const band of [buildHullBand(-12.8, 11.3, 0.86, 0.95, 'wale', 0.05)]) {
    const m = new THREE.Mesh(band, waleDark);
    m.castShadow = false; m.receiveShadow = true;
    root.add(m);
  }
  // painted crimson/gold sheer stripe just under the wale
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#8a2c24', roughness: 0.62, metalness: 0.12 });
  const stripe = new THREE.Mesh(buildHullBand(-11.8, 11.3, 0.79, 0.84, 'stripe', 0.06), stripeMat);
  root.add(stripe);

  // Keel & stem post
  {
    const b = new Builder(mats);
    b.box('trimWood', 0.32, 0.6, 25.5, 0, -1.95, -0.8);
    // stem post curving up at bow
    b.box('trimWood', 0.38, 5.4, 0.5, 0, 3.1, -13.32, -0.16, 0, 0);
    b.build(root, true, true);
  }

  // STERN TRANSOM + GALLERY
  {
    const b = new Builder(mats);
    const sw = 3.4;
    b.box('hull', sw * 2, 5.4, 0.3, 0, 2.1, 11.32);
    // upper stern cabin (above quarterdeck)
    b.box('trimWood', 6.9, 1.9, 0.35, 0, 4.02, 11.35);
    b.box('trimWood', 7.3, 0.25, 0.5, 0, 5.08, 11.38);
    b.box('trimWood', 6.8, 0.18, 1.15, 0, 3.02, 11.75);
    // stern rail
    for (let i = -4; i <= 4; i++) b.cyl('trimWood', 0.055, 0.065, 1.15, 5, i * 0.84, 3.65, 12.28);
    b.box('trimWood', 7.0, 0.16, 0.22, 0, 4.26, 12.28);
    // gilded trim lines
    b.box('brass', 7.05, 0.12, 0.1, 0, 5.03, 11.55);
    b.box('brass', 6.6, 0.1, 0.1, 0, 3.09, 11.66);
    // vertical pilasters
    for (const x of [-3.35, -2.25, -1.12, 0, 1.12, 2.25, 3.35]) {
      b.box('trimWood', 0.14, 1.85, 0.2, x, 4.02, 11.56);
    }
    b.build(root, true, true);
    // windows
    const winMat = mats.glassWarm;
    for (const x of [-2.8, -1.68, -0.56, 0.56, 1.68, 2.8]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.05, 0.06), winMat);
      win.position.set(x, 4.06, 11.555);
      root.add(win);
    }
    // name plate
    const nameTex = canvasTexture(512, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#e8c06a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 60px Georgia, serif';
      ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 6;
      ctx.fillText('МОРСКАЯ ШВАБРА', w / 2, h / 2 + 4);
    }, { clamp: true });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshBasicMaterial({ map: nameTex, transparent: true }));
    plate.position.set(0, 5.55, 11.54); // above stern
    void plate;
  }

  // DECKS
  const deckYMain = 2.05, deckYQuarter = 3.05, deckYFore = 2.6;
  const floorMainFn = (z) => deckYMain;
  root.add(buildDeckStrip(-9.3, 4.25, deckYMain, 0.2, mats.deck));
  root.add(buildDeckStrip(4.25, 11.25, deckYQuarter, 0.2, mats.deck));
  // quarterdeck front bulkhead sides + header
  {
    const b = new Builder(mats);
    const innerW = sampleSection(4.25).w - 0.22;
    const gap = 1.05;
    const partW = innerW - gap;
    for (const s of [-1, 1]) {
      b.box('trimWood', partW, 1.02, 0.18, s * (gap + partW / 2), deckYMain + 0.51, 4.26);
      // panel details
      b.box('trimWood', partW - 0.25, 0.12, 0.24, s * (gap + partW / 2), deckYMain + 0.95, 4.27);
    }
    // balustrade rails on quarterdeck sides of stairs opening
    for (const s of [-1, 1]) {
      const x1 = s * (gap + 0.15), x2 = s * (innerW - 0.25);
      const cx = (x1 + x2) / 2, len = Math.abs(x2 - x1);
      b.box('trimWood', len, 0.13, 0.2, cx, deckYQuarter + 0.88, 4.36);
      b.box('trimWood', len, 0.09, 0.12, cx, deckYQuarter + 0.44, 4.36);
      const posts = Math.max(2, Math.round(len / 0.55));
      for (let i = 0; i <= posts; i++) {
        b.box('trimWood', 0.11, 0.9, 0.11, lerp(x1, x2, i / posts), deckYQuarter + 0.45, 4.36);
      }
    }
    b.build(root, true, true);
  }
  // forecastle deck (decorative) + raised bow bulkhead
  {
    root.add(buildDeckStrip(-12.8, -9.3, deckYFore, 0.22, mats.deckDark));
    const b = new Builder(mats);
    const w = sampleSection(-9.3).w - 0.25;
    b.box('trimWood', 2 * w, 0.55, 0.18, 0, deckYMain + 0.29, -9.3);
    b.box('trimWood', 2 * w + 0.3, 0.1, 0.26, 0, deckYFore + 0.84, -9.3);
    b.build(root, true, true);
  }
  // inner bulwarks
  root.add(buildInnerBulwark(-10.8, 4.25, () => deckYMain, -1, mats.trimWood));
  root.add(buildInnerBulwark(-10.8, 4.25, () => deckYMain, 1, mats.trimWood));
  root.add(buildInnerBulwark(4.25, 11.25, () => deckYQuarter, -1, mats.trimWood));
  root.add(buildInnerBulwark(4.25, 11.25, () => deckYQuarter, 1, mats.trimWood));
  // cap rail + posts using Builder
  {
    const b = new Builder(mats);
    for (let z = -10.4; z <= 11.1; z += 1.1) {
      const s = sampleSection(z);
      for (const side of [-1, 1]) {
        const x = side * (s.w - 0.13);
        b.box('trimWood', 0.32, 0.16, 1.16, x, s.top - 0.06, z - 0.55, 0, 0, side * -0.05);
      }
    }
    // little posts inside quarterdeck edges for hand rail? keep clean
    b.build(root, true, true);
  }

  // STAIRS (visual) main→quarterdeck
  {
    const b = new Builder(mats);
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const topY = deckYMain + ((i + 1) / steps) * (deckYQuarter - deckYMain);
      const z = 1.75 + (i + 0.5) * (2.5 / steps);
      b.box('trimWood', 2.06, 0.14, 2.5 / steps + 0.1, 0, topY - 0.07, z);
    }
    for (const sx of [-1, 1]) {
      b.box('trimWood', 0.16, 0.3, 2.95, sx * 1.1, (deckYMain + deckYQuarter) / 2 + 0.1, 3.0, 0.38, 0, 0);
    }
    b.build(root, true, true);
  }

  // DECK DETAILS: grating, capstan, cannons, barrels, crates
  {
    const b = new Builder(mats);
    // hatch grating at z=0.8
    b.box('woodDark', 2.2, 0.06, 1.5, 0, deckYMain + 0.04, 0.95);
    for (let i = -5; i <= 5; i++) b.box('trimWood', 0.09, 0.08, 1.45, i * 0.19, deckYMain + 0.085, 0.95);
    for (let i = -3; i <= 3; i++) b.box('trimWood', 2.15, 0.075, 0.085, 0, deckYMain + 0.09, 0.95 + i * 0.2);
    // capstan
    b.cyl('trimWood', 0.42, 0.52, 0.95, 12, 0, deckYMain + 0.48, -2.85);
    b.cyl('trimWood', 0.56, 0.56, 0.16, 12, 0, deckYMain + 0.98, -2.85);
    b.cyl('darkMetal', 0.6, 0.6, 0.1, 12, 0, deckYMain + 0.62, -2.85);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4;
      b.cyl('trimWood', 0.045, 0.055, 1.45, 6, Math.cos(a) * 0.5, deckYMain + 0.86, -2.85 + Math.sin(a) * 0.5, Math.PI / 2, 0, -a + Math.PI / 2);
    }
    // CANNONS 3 per side on main deck
    refs.colliders.push({ x: 0, z: -0.6, r: 0.62 }, { x: 0, z: -6.4, r: 0.6 }, { x: 0, z: 8.6, r: 0.55 }, { x: 0, z: -2.85, r: 0.78 }, { x: 0, z: 5.72, r: 0.62 }, { x: 0, z: 4.55, r: 0.52 });
    for (const side of [-1, 1]) {
      for (const z of [-4.4, -1.55, 1.3]) {
        const x = side * 3.28;
        // carriage
        b.box('trimWood', 0.85, 0.18, 0.95, x, deckYMain + 0.48, z);
        b.box('trimWood', 0.7, 0.42, 0.14, x, deckYMain + 0.72, z + 0.36);
        b.box('trimWood', 0.7, 0.3, 0.14, x, deckYMain + 0.66, z - 0.36);
        for (const dz of [-0.35, 0.35]) {
          b.cyl('trimWood', 0.24, 0.24, 0.14, 10, x - side * 0.12, deckYMain + 0.25, z + dz, 0, 0, Math.PI / 2);
        }
        // barrel
        b.cyl('darkMetal', 0.15, 0.185, 1.75, 10, x + side * 0.22, deckYMain + 0.7, z, 0, 0, side * Math.PI / 2);
        b.cyl('iron', 0.205, 0.205, 0.16, 10, x + side * 0.96, deckYMain + 0.7, z, 0, 0, side * Math.PI / 2);
        b.cyl('iron', 0.19, 0.19, 0.1, 10, x + side * 0.25, deckYMain + 0.7, z, 0, 0, side * Math.PI / 2);
        refs.colliders.push({ x, z, r: 0.72 });
      }
    }
    // barrels & crates near bow and stern (outside main walking lane / against rails)
    const clutter = [
      ['barrel', -2.4, deckYMain, -7.6, 0], ['barrel', -2.85, deckYMain, -7.0, 0], ['crate', 2.5, deckYMain, -7.8, 0.3],
      ['crate', 2.85, deckYMain, -6.9, -0.2], ['barrel', 2.75, deckYQuarter, 9.8, 0], ['barrel', 2.3, deckYQuarter, 10.3, 0],
      ['crate', -2.7, deckYQuarter, 9.9, 0.35], ['crate', -2.2, deckYQuarter, 10.3, -0.1],
    ];
    for (const [kind, x, fy, z, rot] of clutter) {
      if (kind === 'barrel') {
        b.cyl('wood', 0.36, 0.3, 0.88, 10, x, fy + 0.44, z);
        b.cyl('darkMetal', 0.38, 0.38, 0.055, 10, x, fy + 0.72, z);
        b.cyl('darkMetal', 0.38, 0.38, 0.055, 10, x, fy + 0.2, z);
      } else {
        b.box('crate', 0.78, 0.74, 0.78, x, fy + 0.37, z, 0, rot, 0);
      }
      refs.colliders.push({ x, z, r: 0.58 });
    }
    // coiled ropes
    for (const [x, y, z] of [[-1.9, deckYMain, 3.4], [1.5, deckYQuarter, 5.2]]) {
      for (let k = 0; k < 3; k++) b.torus('rope', 0.34 - k * 0.04, 0.065, 14, 6, x, y + 0.07 + k * 0.1, z, Math.PI / 2, 0, 0);
    }
    // ship's bell at bow bulkhead
    b.box('trimWood', 0.14, 0.9, 0.14, 0, deckYMain + 0.45, -8.9);
    b.cyl('brass', 0.1, 0.22, 0.32, 12, 0, deckYMain + 0.92, -8.82);
    b.build(root, true, true);
    refs.capstan = { x: 0, z: -2.85 };
  }

  // MASTS & SPARS
  const mastPositions = { main: -0.6, fore: -6.4, mizzen: 8.6 };
  refs.mastPositions = mastPositions;
  {
    const b = new Builder(mats);
    // MAIN MAST
    b.cyl('trimWood', 0.28, 0.44, 13.4, 10, 0, deckYMain + 6.7, mastPositions.main);
    b.cyl('trimWood', 0.1, 0.28, 10.2, 9, 0, deckYMain + 13.3 + 4.7, mastPositions.main);
    for (const y of [4.2, 8.0, 11.8, 15.0, 18.0, 21.5]) {
      b.cyl('iron', 0.36, 0.36, 0.14, 10, 0, y + (y > 14 ? 0.9 : 0) + (y > 14 ? 0.6 : 0), mastPositions.main);
    }
    // crow's nest platform
    const nestY = 16.1;
    b.cyl('trimWood', 1.2, 1.35, 0.16, 14, 0, nestY, mastPositions.main);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      b.box('trimWood', 0.09, 0.72, 0.12, Math.cos(a) * 1.14, nestY + 0.38, mastPositions.main + Math.sin(a) * 1.14, 0, -a, 0);
    }
    b.torus('trimWood', 1.16, 0.055, 18, 5, 0, nestY + 0.76, mastPositions.main, Math.PI / 2, 0, 0);
    // yards main
    b.cyl('trimWood', 0.13, 0.14, 13.2, 8, 0, 12.75, mastPositions.main + 0.28, 0, 0, Math.PI / 2);
    b.cyl('trimWood', 0.09, 0.11, 9.4, 8, 0, 21.25, mastPositions.main + 0.24, 0, 0, Math.PI / 2);
    for (const x of [-6.3, -3.2, 3.2, 6.3]) b.cyl('iron', 0.17, 0.17, 0.12, 8, x, 12.75, mastPositions.main + 0.28, 0, 0, Math.PI / 2);
    for (const x of [-4.4, -2.2, 2.2, 4.4]) b.cyl('iron', 0.13, 0.13, 0.1, 8, x, 21.25, mastPositions.main + 0.24, 0, 0, Math.PI / 2);
    // mast top cap + pennant pole
    b.cyl('brass', 0.08, 0.12, 0.5, 8, 0, 24.75, mastPositions.main);
    b.sphere('brass', 0.16, 0, 25.05, mastPositions.main);

    // FORE MAST
    const fz = mastPositions.fore;
    b.cyl('trimWood', 0.23, 0.37, 10.6, 10, 0, deckYMain + 5.3, fz);
    b.cyl('trimWood', 0.08, 0.23, 7.4, 9, 0, deckYMain + 10.5 + 3.6, fz);
    for (const y of [4.0, 7.0, 10.0, 13.0, 16.5]) b.cyl('iron', 0.3, 0.3, 0.12, 9, 0, y + 1.0, fz);
    // fore yards
    b.cyl('trimWood', 0.115, 0.125, 11.4, 8, 0, 11.3, fz + 0.25, 0, 0, Math.PI / 2);
    b.cyl('trimWood', 0.08, 0.095, 8.2, 8, 0, 17.2, fz + 0.22, 0, 0, Math.PI / 2);
    for (const x of [-5.4, -2.7, 2.7, 5.4]) b.cyl('iron', 0.15, 0.15, 0.1, 8, x, 11.3, fz + 0.25, 0, 0, Math.PI / 2);
    b.sphere('brass', 0.14, 0, 19.45, fz);

    // MIZZEN MAST (on quarterdeck)
    const mz = mastPositions.mizzen;
    b.cyl('trimWood', 0.19, 0.3, 11.0, 10, 0, deckYQuarter + 5.5, mz);
    b.cyl('trimWood', 0.07, 0.19, 4.3, 8, 0, deckYQuarter + 10.7 + 2.0, mz);
    for (const y of [deckYQuarter + 2.4, deckYQuarter + 6.0, deckYQuarter + 9.8]) b.cyl('iron', 0.28, 0.28, 0.12, 9, 0, y, mz);
    // gaff & boom
    b.cyl('trimWood', 0.085, 0.1, 4.8, 8, 0.0, deckYQuarter + 10.8, mz + 2.0, Math.PI / 2 - 0.28, 0, 0);
    b.cyl('trimWood', 0.085, 0.1, 4.3, 8, 0, deckYQuarter + 3.15, mz + 1.95, Math.PI / 2 - 0.04, 0, 0);
    b.sphere('brass', 0.12, 0, 17.45, mz);

    // BOWSPRIT
    b.cyl('trimWood', 0.13, 0.26, 10.2, 9, 0, 5.36, -17.35, -0.2, 0, 0);
    b.cyl('trimWood', 0.06, 0.11, 4.4, 7, 0, 6.28, -21.7, -0.18, 0, 0);
    b.cyl('iron', 0.28, 0.28, 0.2, 9, 0, 4.9, -14.9, -0.2, 0, 0);
    b.build(root, true, true);
  }

  // SAILS
  function addSquareSail({ width, height, bulge, yardY, mastZ, mat, name, zOff = 0.38, withTrim = false, em = null, emPos = null }) {
    const mesh = new THREE.Mesh(makeSailGeo(width, height, bulge), mat);
    mesh.position.set(0, yardY, mastZ + zOff);
    mesh.castShadow = true; mesh.receiveShadow = false;
    mesh.name = name;
    if (withTrim) {
      const trimGroup = new THREE.Group();
      for (const f of [0.18, 0.5, 0.82]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(width * (0.985 - Math.abs(f - 0.5) * 0.05), 0.07, 0.05), mats.brass);
        trim.position.set(0, -height * f, bulge * 0.55);
        trimGroup.add(trim);
      }
      trimGroup.visible = false;
      mesh.add(trimGroup);
      refs.upgradeVisuals.sailTrim = refs.upgradeVisuals.sailTrim || [];
      refs.upgradeVisuals.sailTrim.push(trimGroup);
    }
    root.add(mesh);
    refs.sails.push({ mesh, mat, baseWidth: width, height, yardY, mastZ, amount: 0 });
    // furled roll
    const rollMat = new THREE.MeshStandardMaterial({ color: '#cbb98f', roughness: 0.95 });
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, width * 0.96, 10), rollMat);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, yardY - 0.16, mastZ + zOff + 0.06);
    roll.visible = false; roll.castShadow = true;
    root.add(roll);
    refs.furled.push(roll);
    return mesh;
  }
  const M = mastPositions;
  addSquareSail({ width: 12.3, height: 6.6, bulge: 1.15, yardY: 12.66, mastZ: M.main, mat: mats.sailMain, name: 'mainLower', withTrim: true });
  addSquareSail({ width: 8.7, height: 5.35, bulge: 0.85, yardY: 21.15, mastZ: M.main, mat: mats.sailTop, name: 'mainTop', zOff: 0.38 });
  addSquareSail({ width: 10.6, height: 5.35, bulge: 0.95, yardY: 11.2, mastZ: M.fore, mat: mats.sailFore, name: 'foreLower', withTrim: true });
  addSquareSail({ width: 7.6, height: 4.35, bulge: 0.75, yardY: 17.1, mastZ: M.fore, mat: mats.sailTop, name: 'foreTop', zOff: 0.36 });
  // GAFF sail (mizzen)
  {
    const sailMat = mats.sailMizzen;
    const mesh = new THREE.Mesh(makeGaffSailGeo(0.15, 4.65, 0.0, 4.35, 7.45, 0.75), sailMat);
    mesh.position.set(0, deckYQuarter + 10.55, M.mizzen - 0.05);
    mesh.castShadow = true;
    root.add(mesh);
    refs.sails.push({ mesh, mat: sailMat, gaff: true, height: 7.45, amount: 0 });
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 4.4, 8), new THREE.MeshStandardMaterial({ color: '#cbb98f', roughness: 0.95 }));
    roll.rotation.x = Math.PI / 2; roll.position.set(0, deckYQuarter + 10.5, M.mizzen + 2.1);
    roll.visible = false; root.add(roll); refs.furled.push(roll);
  }
  // JIB sail (triangular, staysail between foremast and bowsprit)
  {
    const cols = 8, rows = 8;
    const pos = [], uv = [], idx = [];
    // triangle-ish quad: top at foremast ~16.8, tack at bowsprit ~6.1, clew near foredeck
    const top = new THREE.Vector3(0, 16.7, M.fore - 0.25);
    const tack = new THREE.Vector3(0.0, 6.35, -21.2);
    const clew = new THREE.Vector3(0.0, 5.4, M.fore - 0.7);
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        // parametric: from leech (top→clew) across to luff (top→tack)
        const leech = new THREE.Vector3().lerpVectors(top, clew, v);
        const luff = new THREE.Vector3().lerpVectors(top, tack, v);
        const p = new THREE.Vector3().lerpVectors(leech, luff, u);
        p.x += Math.sin(u * Math.PI) * 0.85 * v;
        pos.push(p.x, p.y, p.z);
        uv.push(u, 1 - v);
      }
    }
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = r * stride + c, b = a + 1, d = a + stride, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    // pivot at top for furling scale animation
    for (let i = 0; i < pos.length; i += 3) pos[i + 1] -= top.y;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mats.sailJib);
    mesh.position.set(0, top.y, 0);
    mesh.castShadow = true;
    root.add(mesh);
    refs.sails.push({ mesh, mat: mats.sailJib, jib: true, amount: 0 });
  }

  // RIGGING (lines)
  {
    const pts = [];
    const line = (a, b) => { pts.push(a.x, a.y, a.z, b.x, b.y, b.z); };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const mainTop = V(0, 24.2, M.main), mainMid = V(0, 16.2, M.main), mainLow = V(0, 12.8, M.main);
    const foreTop = V(0, 19.0, M.fore), foreMid = V(0, 11.4, M.fore);
    const mizTop = V(0, 17.2, M.mizzen), mizMid = V(0, 13.4, M.mizzen);
    const jibTip = V(0, 6.75, -22.6), bowTip = V(0, 4.9, -13.3);
    const stern = V(0, 5.1, 11.3);
    // stays
    line(foreTop, jibTip); line(foreTop, V(0, 5.2, -14.2));
    line(mainTop, foreTop); line(mainMid, V(0, 11.4, -6.4));
    line(mizTop, mainTop); line(mizMid, mainMid);
    line(mizTop, V(0, 5.2, 11.35)); line(mainTop, stern);
    line(foreMid, V(0, 4.9, -13.15));
    // shrouds & ratlines for main, fore, mizzen
    function shrouds(top, z, baseY, spreadZ = 1.5, count = 4, rungs = 8) {
      const topY = top.y;
      for (const side of [-1, 1]) {
        const anchors = [];
        for (let i = 0; i < count; i++) {
          const zz = z + (i - (count - 1) / 2) * 0.55 + (i % 2 ? 0.15 : -0.1);
          const s = sampleSection(zz);
          const x = side * (s.w - 0.04);
          const y = Math.max(s.top, baseY);
          const p = V(x, y, zz);
          anchors.push(p);
          line(top, p);
        }
        // ratlines between adjacent shroud pairs
        for (let i = 0; i < anchors.length - 1; i++) {
          for (let k = 1; k <= rungs; k++) {
            const t = (k / (rungs + 1)) * 0.82;
            const a = new THREE.Vector3().lerpVectors(top, anchors[i], t);
            const b = new THREE.Vector3().lerpVectors(top, anchors[i + 1], t);
            line(a, b);
          }
        }
      }
    }
    shrouds(V(0, 15.2, M.main), M.main, 3.7, 1.5, 4, 10);
    shrouds(V(0, 11.2, M.fore), M.fore, 3.5, 1.5, 3, 8);
    shrouds(V(0, 15.8, M.mizzen), M.mizzen, 4.9, 1.2, 3, 7);
    // braces from yard tips
    for (const sx of [-1, 1]) {
      line(V(sx * 6.55, 12.75, M.main + 0.28), V(sx * 4.2, 4.6, 9.2));
      line(V(sx * 5.6, 11.3, M.fore + 0.25), V(sx * 3.8, 3.6, 3.5));
      line(V(sx * 4.6, 21.25, M.main + 0.24), V(sx * 4.05, 16.1, M.main));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lineMat = new THREE.LineBasicMaterial({ color: 0x1d1611, transparent: true, opacity: 0.9 });
    const lines = new THREE.LineSegments(geo, lineMat);
    lines.frustumCulled = false;
    root.add(lines);
  }

  // WHEEL & BINNACLE
  {
    const wheelPos = new THREE.Vector3(0, deckYQuarter + 1.12, 5.72);
    refs.wheelCenter = wheelPos;
    // pedestal
    const b = new Builder(mats);
    b.box('trimWood', 0.72, 0.86, 0.5, 0, deckYQuarter + 0.43, 5.82);
    b.box('trimWood', 0.95, 0.14, 0.66, 0, deckYQuarter + 0.92, 5.78);
    b.box('trimWood', 0.86, 0.12, 0.58, 0, deckYQuarter + 0.08, 5.8);
    b.cyl('brass', 0.14, 0.16, 0.3, 10, 0, deckYQuarter + 1.12, 5.65, Math.PI / 2, 0, 0);
    // binnacle
    b.box('trimWood', 0.6, 0.95, 0.55, 0, deckYQuarter + 0.48, 4.55);
    b.box('brass', 0.5, 0.1, 0.45, 0, deckYQuarter + 1.0, 4.55);
    b.build(root, true, true);
    // compass glow on binnacle
    const compassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.2, 0.55) });
    const compass = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 16), compassMat);
    compass.position.set(0, deckYQuarter + 1.07, 4.55); root.add(compass);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#b8d8e0', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.35 }));
    glass.position.set(0, deckYQuarter + 1.07, 4.55); root.add(glass);

    // wheel group
    const wheel = new THREE.Group();
    wheel.position.copy(wheelPos);
    const wb = new Builder(mats);
    wb.torus('trimWood', 0.58, 0.055, 28, 8, 0, 0, 0, 0, 0, 0);
    wb.torus('brass', 0.58, 0.03, 28, 6, 0, 0, 0.045, 0, 0, 0);
    wb.cyl('trimWood', 0.07, 0.07, 0.16, 10, 0, 0, 0, Math.PI / 2, 0, 0);
    wb.sphere('brass', 0.13, 0, 0, 0.08, 1, 1, 0.7);
    const spokes = 8;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * TAU;
      // spokes in XY plane, rotate around Z
      const dx = Math.cos(a), dy = Math.sin(a);
      wb.cyl('trimWood', 0.03, 0.035, 1.1, 6, dx * 0.48, dy * 0.48, 0, 0, 0, a - Math.PI / 2);
      wb.cyl('trimWood', 0.035, 0.045, 0.24, 6, dx * 1.17, dy * 1.17, 0, 0, 0, a - Math.PI / 2);
      wb.sphere('brass', 0.05, dx * 1.3, dy * 1.3, 0);
    }
    wb.build(wheel, true, true);
    refs.upgradeVisuals.wheelGilt = [];
    // gilded outer ring overlay
    const gilt = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.035, 8, 32), mats.gold);
    gilt.visible = false; wheel.add(gilt);
    refs.upgradeVisuals.wheelGilt.push(gilt);
    root.add(wheel);
    refs.wheel = wheel;
  }

  // STERN LANTERNS + GLOWS
  {
    const b = new Builder(mats);
    const lanternPositions = [
      [0, deckYQuarter + 3.25, 5.25],
      [-3.1, 5.38, 11.2], [3.1, 5.38, 11.2],
    ];
    refs.lanternGlows = [];
    for (const [x, y, z] of lanternPositions) {
      // support post
      if (Math.abs(x) > 0.5) {
        b.cyl('trimWood', 0.07, 0.09, 2.7, 6, x, y - 0.75, z + 0.15);
        b.box('trimWood', 0.65, 0.08, 0.08, x - Math.sign(x) * 0.25, y + 0.52, z + 0.15);
      }
      b.box('iron', 0.28, 0.06, 0.28, x, y + 0.3, z);
      b.box('iron', 0.26, 0.06, 0.26, x, y - 0.2, z);
      b.box('lanternGlow', 0.2, 0.44, 0.2, x, y + 0.04, z);
      for (const [dx, dz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) {
        b.box('iron', 0.035, 0.5, 0.035, x + dx, y + 0.04, z + dz);
      }
      // rope hanger
      b.cyl('rope', 0.02, 0.02, 0.34, 4, x, y + 0.48, z);
    }
    b.build(root, true, true);
    const glowMat = new THREE.SpriteMaterial({ map: T.glow, color: 0xffb060, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (const [x, y, z] of lanternPositions) {
      const s = new THREE.Sprite(glowMat.clone());
      s.position.set(x, y + 0.04, z); s.scale.setScalar(2.2);
      root.add(s); refs.lanternGlows.push(s);
    }
  }

  // FIGUREHEAD (golden kraken)
  {
    const b = new Builder(mats);
    const bx = 0, by = 4.35, bz = -13.55;
    b.sphere('brass', 0.55, bx, by, bz - 0.1, 1.0, 1.1, 1.15, 1);
    b.sphere('brass', 0.36, bx, by - 0.15, bz - 0.75, 1.0, 1.0, 0.9, 1);
    // tentacles
    const curves = [
      [new THREE.Vector3(-0.35, by, bz), new THREE.Vector3(-1.0, by + 0.8, bz - 0.8), new THREE.Vector3(-1.3, by + 1.9, bz - 1.4), new THREE.Vector3(-0.5, by + 2.7, bz - 2.0)],
      [new THREE.Vector3(0.35, by, bz), new THREE.Vector3(1.0, by + 0.8, bz - 0.8), new THREE.Vector3(1.3, by + 1.9, bz - 1.4), new THREE.Vector3(0.5, by + 2.7, bz - 2.0)],
      [new THREE.Vector3(-0.25, by - 0.25, bz), new THREE.Vector3(-0.8, by - 0.7, bz - 0.9), new THREE.Vector3(-0.9, by - 0.4, bz - 1.8), new THREE.Vector3(-0.35, by + 0.2, bz - 2.5)],
      [new THREE.Vector3(0.25, by - 0.25, bz), new THREE.Vector3(0.8, by - 0.7, bz - 0.9), new THREE.Vector3(0.9, by - 0.4, bz - 1.8), new THREE.Vector3(0.35, by + 0.2, bz - 2.5)],
    ];
    for (const pts of curves) {
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.TubeGeometry(curve, 14, 0.14, 6, false);
      b.add('brass', tube, null);
    }
    b.build(root, true, true);
    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.4, 2.4) });
    for (const sx of [-0.22, 0.22]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), eyeMat);
      e.position.set(sx, by + 0.12, bz - 0.72); root.add(e);
    }
  }

  // FLAG at stern + pennant at main mast
  {
    // stern flagpole angled slightly
    const b = new Builder(mats);
    b.cyl('trimWood', 0.07, 0.11, 8.0, 7, 0, 7.05, 11.55, 0.16, 0, 0);
    b.sphere('brass', 0.13, 0, 11.02, 12.18);
    b.build(root, true, true);
    const flagGeo = new THREE.PlaneGeometry(3.2, 2.1, 18, 9);
    // hoist at x=0, fly toward +x
    flagGeo.translate(1.6, -1.05, 0);
    const flagMat = makeFlagMaterial(T.flag, uTime);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(0.08, 10.82, 12.14);
    flag.rotation.y = -Math.PI / 2 + 0.08; // local +X → +Z (toward stern)
    flag.castShadow = true;
    root.add(flag);
    refs.flags.push({ mesh: flag, mat: flagMat });

    // long mast pennant
    const penGeo = new THREE.PlaneGeometry(3.6, 0.5, 16, 2);
    penGeo.translate(1.8, 0, 0);
    // taper to point
    {
      const p = penGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const taper = clamp(1 - x / 3.6, 0.06, 1);
        p.setY(i, p.getY(i) * taper);
      }
      penGeo.computeVertexNormals();
    }
    const penMat = makeFlagMaterial(null, uTime, { color: '#a32a22' });
    const pen = new THREE.Mesh(penGeo, penMat);
    pen.position.set(0.06, 24.55, M.main);
    pen.rotation.y = -Math.PI / 2;
    root.add(pen);
    refs.flags.push({ mesh: pen, mat: penMat });
  }

  // UPGRADE VISUALS: copper armor belts, extra cargo
  {
    const armorMat = new THREE.MeshStandardMaterial({ color: '#b46b3b', roughness: 0.42, metalness: 0.85 });
    const armor = new THREE.Group();
    const b = new Builder({ ...mats, copperArmor: armorMat });
    for (const sx of [-1, 1]) {
      for (const z of [-5.5, -2.0, 1.5, 5.0]) {
        // plates sit on hull sides near waterline (approximate outward surface)
        const s = sampleSection(z);
        const frac = 0.32;
        const x = sx * (s.w * Math.pow(1 - Math.pow(frac, 2.0), 0.3) + 0.055);
        b.box('copperArmor', 0.08, 0.5, 2.1, x, s.bot + (s.top - s.bot) * 0.34, z, 0, 0, sx * 0.06);
      }
    }
    b.build(armor, false, true);
    armor.visible = false;
    root.add(armor);
    refs.upgradeVisuals.armor = armor;

    // extra cargo (hold upgrade)
    const cargo = new THREE.Group();
    const cb = new Builder(mats);
    const addCrate = (x, y, z, s = 0.72, rot = 0.2) => cb.box('crate', s, s, s, x, y + s / 2, z, 0, rot, 0);
    addCrate(-2.75, 2.05, -5.6, 0.72, 0.1);
    addCrate(-2.6, 2.05 + 0.72, -5.55, 0.58, -0.2);
    addCrate(2.7, 2.05, -4.6, 0.68, 0.3);
    addCrate(-2.85, 2.05, 3.2, 0.7, -0.1);
    addCrate(2.75, 3.05, 5.45, 0.62, 0.2);
    // extra gold chest on quarterdeck
    cb.box('chestWood', 0.8, 0.42, 0.52, 2.35, 3.05 + 0.21, 6.0, 0, 0.3, 0);
    cb.box('chestGold', 0.84, 0.07, 0.56, 2.35, 3.05 + 0.43, 6.0, 0, 0.3, 0);
    cb.build(cargo, true, true);
    cargo.visible = false;
    root.add(cargo);
    refs.upgradeVisuals.cargo = cargo;
  }

  return refs;
}
