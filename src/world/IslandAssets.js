import * as THREE from 'three';
import { mulberry32 } from '../core/utils.js';
import {
  createTerrainMaterial, TERRAIN_LAYERS, BIOME_TERRAIN_PALETTE,
} from './TerrainMaterial.js';

// ---------------------------------------------------------------------------
// Vite asset discovery. Glob imports keep missing/un-generated assets harmless:
// if a glob matches nothing the loader falls back to the procedural world and
// never requests non-existent URLs (no 404 / console.error in smoke tests).
// ---------------------------------------------------------------------------
const TERRAIN_MODELS = import.meta.glob('../../assets/models/islands/island_*_terrain.glb', { query: '?url', import: 'default', eager: true });
const PROP_MODELS = import.meta.glob('../../assets/models/islands/props/*.glb', { query: '?url', import: 'default', eager: true });
const SCATTER_FILES = import.meta.glob('../../assets/models/islands/scatter/island_*_scatter.json', { query: '?raw', import: 'default', eager: true });
const ISLAND_TEX_WEBP = import.meta.glob('../../assets/textures/terrain/islands/*.webp', { query: '?url', import: 'default', eager: true });
const ISLAND_TEX_PNG = import.meta.glob('../../assets/textures/terrain/islands/*.png', { query: '?url', import: 'default', eager: true });
const RUNTIME_TEX_WEBP = import.meta.glob('../../assets/textures/terrain/runtime/*.webp', { query: '?url', import: 'default', eager: true });
const RUNTIME_TEX_PNG = import.meta.glob('../../assets/textures/terrain/runtime/*.png', { query: '?url', import: 'default', eager: true });
const STD_TEX_WEBP = import.meta.glob('../../assets/textures/terrain/runtime/standard/*.webp', { query: '?url', import: 'default', eager: true });
const STD_TEX_PNG = import.meta.glob('../../assets/textures/terrain/runtime/standard/*.png', { query: '?url', import: 'default', eager: true });

function byStem(globObj) {
  const out = {};
  for (const path of Object.keys(globObj)) {
    const base = path.slice(path.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    out[dot > 0 ? base.slice(0, dot) : base] = globObj[path];
  }
  return out;
}

const TERRAIN_URLS = byStem(TERRAIN_MODELS);
const PROP_URLS = byStem(PROP_MODELS);
const SCATTER_URLS = byStem(SCATTER_FILES);
const ISLAND_TEX_URLS = byStem({ ...ISLAND_TEX_PNG, ...ISLAND_TEX_WEBP });
const RUNTIME_URLS = byStem({ ...RUNTIME_TEX_PNG, ...RUNTIME_TEX_WEBP });
const STD_URLS = byStem({ ...STD_TEX_PNG, ...STD_TEX_WEBP });

export const TERRAIN_LOD_DISTANCE = 430;
const TERRAIN_LOD_HYSTERESIS = 25;
const SMALL_PROP_HIDE_DISTANCE = 190;
// Baked island maps are authored against the Blender UVs; the glTF exporter flips V,
// so with flipY=false texture v matches the exporter-flipped uv1 (matches Blender bake).
const ISLAND_MAP_FLIP_Y = false;

// Linear multiplier tints for props per biome (vertexColors/instanceColor multiply).
const PROP_TINTS = {
  lush: { leaf: [1.00, 1.00, 1.00], rock: [1.00, 1.00, 1.00], wood: [1.00, 1.00, 1.00], shell: [1.00, 1.00, 1.00], glow: [1.00, 1.00, 1.00] },
  black_sand: { leaf: [0.78, 0.86, 0.68], rock: [0.66, 0.65, 0.64], wood: [0.78, 0.74, 0.68], shell: [0.90, 0.88, 0.84], glow: [1.00, 0.96, 0.9] },
  swamp: { leaf: [0.72, 0.80, 0.55], rock: [0.74, 0.76, 0.72], wood: [0.72, 0.68, 0.58], shell: [0.90, 0.88, 0.80], glow: [1.00, 0.95, 0.88] },
  volcanic: { leaf: [0.50, 0.46, 0.38], rock: [0.54, 0.52, 0.52], wood: [0.62, 0.58, 0.54], shell: [0.80, 0.78, 0.76], glow: [1.00, 0.90, 0.78] },
  cursed: { leaf: [0.72, 0.95, 0.86], rock: [0.78, 0.88, 0.86], wood: [0.78, 0.80, 0.74], shell: [0.88, 0.96, 0.94], glow: [0.96, 1.00, 0.98] },
  skull: { leaf: [0.66, 0.66, 0.62], rock: [0.74, 0.72, 0.72], wood: [0.66, 0.64, 0.62], shell: [0.86, 0.84, 0.82], glow: [1.00, 0.92, 0.82] },
  rocky: { leaf: [0.88, 0.97, 0.78], rock: [1.00, 0.98, 0.94], wood: [0.95, 0.90, 0.82], shell: [1.00, 0.98, 0.94], glow: [1.00, 1.00, 1.00] },
  frost: { leaf: [0.78, 0.90, 0.92], rock: [0.88, 0.94, 1.00], wood: [0.80, 0.84, 0.88], shell: [0.96, 0.98, 1.00], glow: [1.00, 0.98, 0.95] },
};

export function createAssetStats() {
  return {
    ready: false,
    loaded: 0,
    errors: 0,
    missing: 0,
    terrainLoaded: 0,
    terrainTris: 0,
    propsLoaded: 0,
    propMeshes: 0,
    propInstances: 0,
    propsTris: 0,
    scatterLoaded: 0,
    textures: 0,
    drawCallsEstimate: 0,
  };
}

let _gltfLoaderClass = null;
async function getGLTFLoaderClass() {
  if (!_gltfLoaderClass) {
    const mod = await import('three/addons/loaders/GLTFLoader.js');
    _gltfLoaderClass = mod.GLTFLoader;
  }
  return _gltfLoaderClass;
}

function triCountOf(geo) {
  if (!geo) return 0;
  const idx = geo.index;
  if (idx) return idx.count / 3;
  const pos = geo.attributes && geo.attributes.position;
  return pos ? pos.count / 3 : 0;
}

function isIdentityMatrix(m) {
  const e = m.elements;
  return Math.abs(e[0] - 1) < 1e-4 && Math.abs(e[1]) < 1e-4 && Math.abs(e[2]) < 1e-4 && Math.abs(e[3]) < 1e-4 &&
    Math.abs(e[4]) < 1e-4 && Math.abs(e[5] - 1) < 1e-4 && Math.abs(e[6]) < 1e-4 && Math.abs(e[7]) < 1e-4 &&
    Math.abs(e[8]) < 1e-4 && Math.abs(e[9]) < 1e-4 && Math.abs(e[10] - 1) < 1e-4 && Math.abs(e[11]) < 1e-4 &&
    Math.abs(e[12]) < 1e-4 && Math.abs(e[13]) < 1e-4 && Math.abs(e[14]) < 1e-4 && Math.abs(e[15] - 1) < 1e-4;
}

function ensureWhiteColor(geo) {
  if (geo.attributes.color) return;
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3).fill(1);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function ensurePropGeometry(geo) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const pos = geo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) * 0.5;
      uv[i * 2 + 1] = pos.getZ(i) * 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  ensureWhiteColor(geo);
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  return geo;
}

// ---------------------------------------------------------------------------
// LOD helpers (shared by World.update and renderer-driven LOD controllers)
// ---------------------------------------------------------------------------
export function updateTerrainLodLevel(isl, camera, threshold = TERRAIN_LOD_DISTANCE) {
  if (!isl || !camera || !isl.terrain || !isl.terrainLod1) return;
  const cp = camera.position;
  const dx = isl.cx - cp.x, dz = isl.cz - cp.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  const cur = isl._terrainLodFar === true;
  const far = cur ? dist > threshold - TERRAIN_LOD_HYSTERESIS : dist > threshold;
  if (far !== cur || isl._terrainLodInit !== true) {
    isl._terrainLodFar = far;
    isl._terrainLodInit = true;
    isl.terrain.visible = !far;
    isl.terrainLod1.visible = far;
  }
}

export function updateIslandPropLOD(isl, camera) {
  const entries = isl && isl._propLOD;
  if (!entries || !camera) return;
  const cp = camera.position;
  const dx = isl.cx - cp.x, dz = isl.cz - cp.z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.hideDist > 0 && dist > e.hideDist) {
      if (!e.hidden) {
        e.hidden = true;
        e.init = false;
        e.far = false;
        for (let j = 0; j < e.lod0.length; j++) e.lod0[j].visible = false;
        if (e.lod1) for (let j = 0; j < e.lod1.length; j++) e.lod1[j].visible = false;
      }
      continue;
    }
    if (e.hidden) e.hidden = false;
    if (e.lod1) {
      const cur = e.far === true;
      const far = e.init === true ? (cur ? dist > e.lodDist - 20 : dist > e.lodDist) : dist > e.lodDist;
      if (far !== cur || e.init !== true) {
        e.far = far;
        e.init = true;
        for (let j = 0; j < e.lod0.length; j++) e.lod0[j].visible = !far;
        for (let j = 0; j < e.lod1.length; j++) e.lod1[j].visible = far;
      }
    } else {
      for (let j = 0; j < e.lod0.length; j++) {
        if (!e.lod0[j].visible) e.lod0[j].visible = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Asset loader
// ---------------------------------------------------------------------------
class AssetLoader {
  constructor(world, anisotropy) {
    this.world = world;
    this.stats = world.assetStats;
    this.anisotropy = anisotropy;
    this.textureLoader = new THREE.TextureLoader();
    this.texCache = new Map();
  }

  async tex(url, opts, label = 'tex') {
    const srgb = !!opts.srgb;
    const flipY = opts.flipY !== false;
    const wrap = opts.wrap !== false;
    const key = `${url}|${srgb ? 's' : 'n'}|${flipY ? 'f' : 'u'}|${wrap ? 'r' : 'c'}`;
    let p = this.texCache.get(key);
    if (!p) {
      p = this._loadTexture(url, { srgb, flipY, wrap, label }).catch((err) => {
        this.texCache.delete(key);
        throw err;
      });
      this.texCache.set(key, p);
    }
    return p;
  }

  async _loadTexture(url, opts) {
    const tex = await this.textureLoader.loadAsync(url);
    tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = opts.wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.flipY = opts.flipY;
    tex.anisotropy = this.anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.name = opts.label;
    tex.needsUpdate = true;
    this.stats.textures++;
    this.stats.loaded++;
    this.world._terrainAssetTextures.push(tex);
    return tex;
  }

  async loadTex(url, opts, label) {
    if (!url) return null;
    try {
      return await this.tex(url, opts, label);
    } catch (err) {
      this.stats.errors++;
      console.warn(`[IslandAssets] texture failed: ${label || url}`, err?.message || err);
      return null;
    }
  }
}

function findPropTex(layer, kind) {
  const key = `${layer}_${kind}`;
  if (STD_URLS[key]) return STD_URLS[key];
  if (RUNTIME_URLS[key]) return RUNTIME_URLS[key];
  if (kind === 'rough') {
    const alt = `${layer}_roughness`;
    if (STD_URLS[alt]) return STD_URLS[alt];
    if (RUNTIME_URLS[alt]) return RUNTIME_URLS[alt];
  }
  return null;
}

function gradePropMaterial(mat, sat = 1, tint = [1, 1, 1], gain = 1) {
  if (!mat) return mat;
  if (sat === 1 && gain === 1 && tint[0] === 1 && tint[1] === 1 && tint[2] === 1) return mat;
  const tag = `${mat.name || 'm'}-${sat}-${gain}-${tint.join('_')}`;
  const chunk = `#include <map_fragment>\n{ float gLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); diffuseColor.rgb = mix( vec3( gLum ), diffuseColor.rgb, ${sat.toFixed(3)} ) * vec3( ${tint.map(v => v.toFixed(3)).join(', ')} ) * ${gain.toFixed(3)}; }`;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', chunk);
  };
  mat.customProgramCacheKey = () => 'prop-grade-' + tag;
  return mat;
}

async function buildPropMaterials(loader, mats = {}) {
  const stdCache = new Map();
  async function stdMat(layer, opts = {}, cacheKey = layer) {
    if (stdCache.has(cacheKey)) return stdCache.get(cacheKey);
    const p = (async () => {
      const { color = '#8a8578', roughness = 0.9, metalness = 0.0, side = THREE.FrontSide, fallbackLayer = null } = opts;
      const albedoUrl = findPropTex(layer, 'albedo') || (fallbackLayer ? findPropTex(fallbackLayer, 'albedo') : null);
      const normalUrl = findPropTex(layer, 'normal') || (fallbackLayer ? findPropTex(fallbackLayer, 'normal') : null);
      const roughUrl = findPropTex(layer, 'rough') || (fallbackLayer ? findPropTex(fallbackLayer, 'rough') : null);
      let map = albedoUrl ? await loader.loadTex(albedoUrl, { srgb: true, wrap: true }, `${layer}_albedo`) : null;
      let normalMap = normalUrl ? await loader.loadTex(normalUrl, { srgb: false, wrap: true }, `${layer}_normal`) : null;
      let roughnessMap = roughUrl ? await loader.loadTex(roughUrl, { srgb: false, wrap: true }, `${layer}_rough`) : null;
      if (!map) {
        const ar = RUNTIME_URLS[`${layer}_albedo_rough`] || (fallbackLayer ? RUNTIME_URLS[`${fallbackLayer}_albedo_rough`] : null);
        if (ar) map = await loader.loadTex(ar, { srgb: true, wrap: true }, `${layer}_packed_albedo`);
      }
      if (!normalMap) {
        const na = RUNTIME_URLS[`${layer}_normal_ao`] || (fallbackLayer ? RUNTIME_URLS[`${fallbackLayer}_normal_ao`] : null);
        if (na) normalMap = await loader.loadTex(na, { srgb: false, wrap: true }, `${layer}_packed_normal`);
      }
      if (!map && !normalMap) {
        return new THREE.MeshStandardMaterial({
          name: layer, color: new THREE.Color(color), roughness, metalness, side, vertexColors: true,
        });
      }
      return new THREE.MeshStandardMaterial({
        name: layer,
        map,
        normalMap,
        roughnessMap,
        color: map ? 0xffffff : new THREE.Color(color),
        roughness: roughnessMap ? 1.0 : roughness,
        metalness,
        side,
        vertexColors: true,
      });
    })();
    stdCache.set(cacheKey, p);
    return p;
  }

  const leafMat = gradePropMaterial(await stdMat('leaf', { color: '#6f9d52', roughness: 0.78, side: THREE.DoubleSide }, 'leaf'), 1.18, [0.78, 1.16, 0.72], 1.12);
  const grassMat = gradePropMaterial(await stdMat('leaf', { color: '#7fa95a', roughness: 0.88, side: THREE.DoubleSide }, 'grass'), 1.16, [0.80, 1.14, 0.72], 1.08);
  const leafClusterAlbedo = findPropTex('leaf_cluster', 'albedo');
  const leafClusterNormal = findPropTex('leaf_cluster', 'normal');
  const lcMap = leafClusterAlbedo ? await loader.loadTex(leafClusterAlbedo, { srgb: true, wrap: false }, 'leaf_cluster_albedo') : null;
  const lcNormal = leafClusterNormal ? await loader.loadTex(leafClusterNormal, { srgb: false, wrap: false }, 'leaf_cluster_normal') : null;
  const leafAlphaMat = new THREE.MeshStandardMaterial({
    name: 'mat_leaf_alpha',
    map: lcMap,
    normalMap: lcNormal,
    color: lcMap ? 0xffffff : new THREE.Color('#4f7d3c'),
    alphaTest: lcMap ? 0.45 : 0.0,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
    transparent: false,
    vertexColors: true,
  });
  gradePropMaterial(leafAlphaMat, 1.14, [0.80, 1.14, 0.74], 1.08);

  const bark = gradePropMaterial(await stdMat('bark', { color: '#5c4936', roughness: 0.92 }, 'bark'), 0.85, [1.0, 0.95, 0.88], 0.98);
  const palmBark = gradePropMaterial(await stdMat('palm_bark', { color: '#8b7050', roughness: 0.90 }, 'palm_bark'), 0.82, [1.02, 0.97, 0.9], 1.02);
  const rock = gradePropMaterial(await stdMat('rock', { color: '#7c786f', roughness: 0.92 }, 'rock'), 0.35, [1.25, 1.20, 1.12], 1.05);
  const rockMoss = gradePropMaterial(await stdMat('moss', { color: '#6f7d5a', roughness: 0.94 }, 'moss'), 0.70, [0.78, 1.02, 0.72], 0.92);
  const pebble = gradePropMaterial(await stdMat('gravel', { color: '#8f897c', roughness: 0.95, fallbackLayer: 'rock' }, 'gravel'), 0.70, [1.08, 1.05, 0.98], 1.05);
  const shell = new THREE.MeshStandardMaterial({ name: 'mat_shell', color: new THREE.Color('#e7dfd0'), roughness: 0.42, metalness: 0.04, vertexColors: true });
  const coconut = new THREE.MeshStandardMaterial({ name: 'mat_coconut', color: new THREE.Color('#5a3c22'), roughness: 0.86, vertexColors: true });
  const fallback = new THREE.MeshStandardMaterial({ name: 'mat_default', color: new THREE.Color('#888278'), roughness: 0.9, vertexColors: true });

  // Outpost / structure slots (reuse the procedural canvas wood maps from World materials).
  const deckMat = mats.deck || null;
  const deckDarkMat = mats.deckDark || null;
  const crateMat = mats.crate || null;
  const canvasWood = (name, src, color, roughness) => {
    const m = new THREE.MeshStandardMaterial({
      name,
      color: new THREE.Color(color),
      map: src && src.map ? src.map : null,
      bumpMap: src && src.bumpMap ? src.bumpMap : null,
      bumpScale: src && src.bumpScale ? src.bumpScale : 1.0,
      roughness,
      metalness: src && Number.isFinite(src.metalness) ? src.metalness : 0.02,
      vertexColors: true,
    });
    return m;
  };
  const plankMat = canvasWood('mat_plank', deckMat || crateMat, '#f5e7cd', 0.84);
  const plankDarkMat = canvasWood('mat_plank_dark', deckDarkMat || deckMat, '#cbbba6', 0.88);
  const roofMat = canvasWood('mat_roof', deckDarkMat || crateMat, '#a8947a', 0.94);
  const metalMat = new THREE.MeshStandardMaterial({
    name: 'mat_metal',
    color: new THREE.Color(mats.iron ? mats.iron.color : '#3a3d42'),
    roughness: 0.46,
    metalness: 0.82,
    vertexColors: true,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    name: 'mat_brass',
    color: new THREE.Color('#c79a45'),
    roughness: 0.34,
    metalness: 0.9,
    vertexColors: true,
  });
  const ropeMat = new THREE.MeshStandardMaterial({
    name: 'mat_rope',
    color: new THREE.Color('#b09468'),
    roughness: 0.95,
    metalness: 0.0,
    vertexColors: true,
  });
  const clothRedMat = new THREE.MeshStandardMaterial({
    name: 'mat_cloth_red',
    color: new THREE.Color('#9c352b'),
    roughness: 0.94,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const clothCreamMat = new THREE.MeshStandardMaterial({
    name: 'mat_cloth_cream',
    color: new THREE.Color('#d8c29a'),
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    name: 'mat_glow',
    color: new THREE.Color('#ffd08a'),
    emissive: new THREE.Color('#ff9a3e'),
    emissiveIntensity: 2.8,
    roughness: 0.35,
    metalness: 0.0,
    vertexColors: true,
  });
  const flowerMat = new THREE.MeshStandardMaterial({
    name: 'mat_flower',
    color: new THREE.Color('#d4473f'),
    roughness: 0.8,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  return {
    mat_bark: bark,
    mat_bark_palm: palmBark,
    mat_wood: bark,
    mat_leaf: leafMat,
    mat_leaf_alpha: leafAlphaMat,
    mat_grass: grassMat,
    mat_rock: rock,
    mat_rock_moss: rockMoss,
    mat_pebble: pebble,
    mat_shell: shell,
    mat_coconut: coconut,
    mat_plank: plankMat,
    mat_plank_dark: plankDarkMat,
    mat_roof: roofMat,
    mat_metal: metalMat,
    mat_brass: brassMat,
    mat_rope: ropeMat,
    mat_cloth_red: clothRedMat,
    mat_cloth_cream: clothCreamMat,
    mat_glow: glowMat,
    mat_flower: flowerMat,
    mat_default: fallback,
  };
}

export function materialForProp(key, slot, materials) {
  if (!materials) return null;
  if (slot === 'mat_bark') {
    return key.startsWith('tree_palm') ? materials.mat_bark_palm : materials.mat_bark;
  }
  if (slot === 'mat_wood') return materials.mat_wood || materials.mat_bark;
  return materials[slot] || materials.mat_default;
}

// Build a placeable prop Group from the already-loaded LOD0 GLB parts (no extra GLTF load).
// opts: { x, y, z, ry, scale (number|[x,y,z]), castShadow, receiveShadow, parent }
export function instantiateProp(world, key, opts = {}) {
  const asset = world && world.propAssets ? world.propAssets[key] : null;
  const materials = world ? world.propMaterials : null;
  if (!asset || !asset.lod0 || !asset.lod0.length || !materials) return null;
  const group = new THREE.Group();
  group.name = key;
  for (let i = 0; i < asset.lod0.length; i++) {
    const part = asset.lod0[i];
    const mat = materialForProp(key, part.slot, materials);
    if (!mat) continue;
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.name = key + '_' + part.slot;
    mesh.castShadow = opts.castShadow !== false;
    mesh.receiveShadow = opts.receiveShadow !== false;
    group.add(mesh);
  }
  if (!group.children.length) return null;
  const sc = opts.scale ?? 1;
  if (Array.isArray(sc)) group.scale.set(sc[0], sc[1], sc[2]);
  else if (sc && typeof sc === 'object') group.scale.set(sc.x ?? 1, sc.y ?? 1, sc.z ?? 1);
  else group.scale.setScalar(sc);
  group.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
  group.rotation.y = opts.ry || opts.rotationY || 0;
  if (opts.parent) opts.parent.add(group);
  return group;
}

function slotCategory(slot) {
  if (slot === 'mat_leaf' || slot === 'mat_leaf_alpha' || slot === 'mat_grass') return 'leaf';
  if (slot === 'mat_rock' || slot === 'mat_rock_moss' || slot === 'mat_pebble') return 'rock';
  if (slot === 'mat_shell' || slot === 'mat_flower') return 'shell';
  if (slot === 'mat_glow') return 'glow';
  return 'wood';
}

function propConfig(key) {
  const isSmall = key.startsWith('grass_clump') || key.startsWith('grass_tall') || key.startsWith('plant_fern') ||
    key.startsWith('prop_shell') || key.startsWith('prop_pebbles');
  let sink = 0.05;
  if (key.startsWith('tree_')) sink = 0.12;
  else if (key.startsWith('rock_boulder')) sink = 0.12;
  else if (key.startsWith('rock_cluster')) sink = 0.10;
  else if (key.startsWith('rock_cliff')) sink = 0.15;
  else if (key.startsWith('prop_driftwood')) sink = 0.07;
  else if (key.startsWith('grass_clump') || key.startsWith('grass_tall')) sink = 0.025;
  else if (key.startsWith('plant_fern') || key.startsWith('plant_bush')) sink = 0.05;
  else if (key.startsWith('prop_shell')) sink = 0.02;
  else if (key.startsWith('prop_pebbles')) sink = 0.025;
  else if (key.startsWith('outpost_')) sink = 0.12;
  else if (key.startsWith('prop_')) sink = 0.03;
  return {
    sink,
    cast: !isSmall,
    receive: !(key.startsWith('grass_clump') || key.startsWith('grass_tall') || key.startsWith('prop_shell') || key.startsWith('prop_pebbles')),
    hideDist: isSmall ? SMALL_PROP_HIDE_DISTANCE : 0,
  };
}

function extractProp(scene, key) {
  if (!scene) return { key, lod0: null, lod1: null };
  scene.updateMatrixWorld(true);
  const invScene = new THREE.Matrix4();
  const sceneIdentity = isIdentityMatrix(scene.matrixWorld);
  if (!sceneIdentity) invScene.copy(scene.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const collect = (root) => {
    if (!root) return null;
    const parts = [];
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      let geo = o.geometry;
      if (sceneIdentity) rel.copy(o.matrixWorld);
      else rel.multiplyMatrices(invScene, o.matrixWorld);
      if (!isIdentityMatrix(rel)) {
        geo = geo.clone();
        geo.applyMatrix4(rel);
      }
      ensurePropGeometry(geo);
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      const slot = (mat && mat.name) || 'mat_rock';
      parts.push({ slot, geometry: geo });
    });
    return parts.length ? parts : null;
  };
  let root0 = scene.getObjectByName(key + '_lod0');
  let root1 = scene.getObjectByName(key + '_lod1');
  let lod0 = collect(root0);
  let lod1 = collect(root1);
  if (!lod0) lod0 = collect(scene);
  if (lod1 && root1 === root0) lod1 = null;
  return { key, lod0, lod1 };
}

function buildIslandProps(world, isl, scatterRaw, props, materials, stats) {
  let data;
  try {
    data = typeof scatterRaw === 'string' ? JSON.parse(scatterRaw) : scatterRaw;
  } catch (err) {
    stats.errors++;
    console.warn(`[IslandAssets] scatter parse failed: ${isl.id}`, err?.message || err);
    return null;
  }
  if (!data || typeof data !== 'object') return null;

  const group = new THREE.Group();
  group.name = 'foliage_' + isl.id;
  group.position.set(isl.cx, 0, isl.cz);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const rand = mulberry32(isl.seed * 977 + 13);
  const biome = isl.biome;
  const tintSet = PROP_TINTS[biome] || PROP_TINTS.lush;
  const lodDist = Math.max(260, isl.R * 2.2 + 120);
  const propLOD = [];
  let totalInstances = 0;
  let imCount = 0;
  let tris = 0;

  const keys = Object.keys(data);
  for (let ki = 0; ki < keys.length; ki++) {
    const key = keys[ki];
    const entries = data[key];
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const asset = props[key];
    if (!asset || !asset.lod0) continue;
    const cfg = propConfig(key);
    const entriesData = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e || typeof e !== 'object') continue;
      const rawS = Number.isFinite(e.s) ? e.s : (Number.isFinite(e.scale) ? e.scale : 1);
      const s = Math.max(0.02, Math.min(8, rawS));
      const lx = Number.isFinite(e.x) ? e.x : 0;
      const lz = Number.isFinite(e.z) ? e.z : 0;
      let y = Number.isFinite(e.y) ? e.y : isl.heightAt(isl.cx + lx, isl.cz + lz);
      if (!Number.isFinite(y)) y = 0;
      const ry = Number.isFinite(e.ry) ? e.ry : 0;
      dummy.position.set(lx, y - cfg.sink * s, lz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      entriesData.push({ matrix: dummy.matrix.clone(), v: rand(), w: rand() });
    }
    if (!entriesData.length) continue;
    const count = entriesData.length;
    const lodDefs = [{ parts: asset.lod0, lod: 0, list: [] }];
    if (asset.lod1) lodDefs.push({ parts: asset.lod1, lod: 1, list: [] });

    for (let li = 0; li < lodDefs.length; li++) {
      const def = lodDefs[li];
      for (let pi = 0; pi < def.parts.length; pi++) {
        const part = def.parts[pi];
        if (!part.geometry) continue;
        const mat = materialForProp(key, part.slot, materials);
        const im = new THREE.InstancedMesh(part.geometry, mat, count);
        im.name = `${key}_${part.slot}_lod${def.lod}`;
        const cat = slotCategory(part.slot);
        const baseTint = tintSet[cat] || tintSet.wood;
        for (let i = 0; i < count; i++) {
          const ed = entriesData[i];
          im.setMatrixAt(i, ed.matrix);
          const vb = 0.86 + ed.v * 0.22;
          if (cat === 'leaf') {
            const vr = 0.90 + ed.w * 0.18;
            const vg = 0.88 + ed.v * 0.22;
            const vb2 = 0.82 + ed.w * 0.16;
            color.setRGB(baseTint[0] * vr * vb, baseTint[1] * vg * vb, baseTint[2] * vb2 * vb);
          } else {
            color.setRGB(baseTint[0] * vb, baseTint[1] * vb, baseTint[2] * vb);
          }
          im.setColorAt(i, color);
        }
        im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.castShadow = cfg.cast;
        im.receiveShadow = cfg.receive;
        im.frustumCulled = true;
        if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere();
        im.computeBoundingSphere();
        if (def.lod === 1) im.visible = false;
        group.add(im);
        def.list.push(im);
        imCount++;
        if (def.lod === 0) tris += triCountOf(part.geometry) * count;
      }
    }
    if (lodDefs[0].list.length === 0) continue;
    propLOD.push({
      lod0: lodDefs[0].list,
      lod1: lodDefs.length > 1 && lodDefs[1].list.length ? lodDefs[1].list : null,
      lodDist,
      hideDist: cfg.hideDist,
      far: false,
      hidden: false,
      init: false,
    });
    totalInstances += count;
  }

  if (imCount === 0) return null;
  return { group, propLOD, instances: totalInstances, meshes: imCount, tris: Math.round(tris) };
}

function createTerrainLOD1(isl, material) {
  const segs = 40;
  const span = isl.R * 2.68;
  const half = span / 2;
  const n = segs + 1;
  const count = n * n;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const uv1s = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  const indices = new Uint32Array(segs * segs * 6);
  let p = 0;
  for (let iz = 0; iz < n; iz++) {
    const lz = -half + (iz / segs) * span;
    for (let ix = 0; ix < n; ix++) {
      const lx = -half + (ix / segs) * span;
      const h = isl.heightAt(isl.cx + lx, isl.cz + lz);
      positions[p * 3] = lx;
      positions[p * 3 + 1] = h;
      positions[p * 3 + 2] = lz;
      uvs[p * 2] = lx;
      uvs[p * 2 + 1] = lz;
      uv1s[p * 2] = (lx + half) / span;
      uv1s[p * 2 + 1] = (lz + half) / span;
      colors[p * 3] = 1; colors[p * 3 + 1] = 1; colors[p * 3 + 2] = 1;
      p++;
    }
  }
  let k = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv1s, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'terrain_' + isl.id + '_lod1';
  mesh.position.set(isl.cx, 0, isl.cz);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.visible = false;
  return mesh;
}

function prepareTerrainGeometry(meshNode, isl, scene) {
  let geo = meshNode.geometry;
  scene.updateMatrixWorld(true);
  const rel = new THREE.Matrix4();
  if (isIdentityMatrix(scene.matrixWorld)) rel.copy(meshNode.matrixWorld);
  else rel.multiplyMatrices(new THREE.Matrix4().copy(scene.matrixWorld).invert(), meshNode.matrixWorld);
  if (!isIdentityMatrix(rel)) {
    geo = geo.clone();
    geo.applyMatrix4(rel);
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const span = isl.R * 2.68;
  const half = span / 2;
  if (!geo.attributes.uv) {
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i);
      uv[i * 2 + 1] = pos.getZ(i);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  if (!geo.attributes.uv1) {
    const uv1 = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv1[i * 2] = (pos.getX(i) + half) / span;
      uv1[i * 2 + 1] = (pos.getZ(i) + half) / span;
    }
    geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  }
  ensureWhiteColor(geo);
  geo.computeBoundingSphere();
  return geo;
}

function installTerrain(world, isl, gltf, splat, baked, layerAR, layerNA, stats) {
  const scene = gltf.scene || (gltf.scenes && gltf.scenes[0]);
  if (!scene) throw new Error('GLB has no scene');
  scene.updateMatrixWorld(true);
  let meshNode = scene.getObjectByName('terrain_' + isl.id);
  if (!meshNode) {
    meshNode = null;
    scene.traverse((o) => { if (!meshNode && o.isMesh && o.geometry) meshNode = o; });
  }
  if (!meshNode || !meshNode.geometry) throw new Error('terrain mesh node not found');
  const geometry = prepareTerrainGeometry(meshNode, isl, scene);

  const material = createTerrainMaterial({
    biome: isl.biome,
    splat,
    bakedNA: baked,
    layerAR,
    layerNA,
    palette: BIOME_TERRAIN_PALETTE[isl.biome] || BIOME_TERRAIN_PALETTE.lush,
  });

  const terrainMesh = new THREE.Mesh(geometry, material);
  terrainMesh.name = 'terrain_' + isl.id;
  terrainMesh.position.set(isl.cx, 0, isl.cz);
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;
  terrainMesh.frustumCulled = true;

  const old = isl.terrain;
  if (old && old.parent) old.parent.remove(old);
  if (old && old.geometry && old.geometry !== geometry) old.geometry.dispose();

  const lod1 = createTerrainLOD1(isl, material);

  // Custom LOD controller: Three's renderer calls update(camera) before drawing
  // children, so LOD stays correct even when a test/script moves the camera
  // without calling World.update; World.update calls the same function too.
  const ctl = new THREE.LOD();
  ctl.levels.length = 0;
  ctl.autoUpdate = true;
  ctl.name = 'terrain_lod_' + isl.id;
  ctl.add(terrainMesh);
  ctl.add(lod1);
  ctl.update = (camera) => updateTerrainLodLevel(isl, camera);
  ctl.raycast = () => {};
  isl.group.add(ctl);

  isl.terrain = terrainMesh;
  isl.terrainLod1 = lod1;
  isl.terrainSource = 'blender';
  isl._terrainLodCtl = ctl;
  isl._terrainLodInit = false;
  isl._terrainLodFar = false;

  stats.terrainLoaded++;
  stats.terrainTris += Math.round(triCountOf(geometry));
}

export async function loadIslandAssets(world) {
  const stats = world.assetStats || (world.assetStats = createAssetStats());
  try {
    const renderer = world.renderer;
    const maxAniso = Math.max(1, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    const anisotropy = Math.min(8, maxAniso);
    const loader = new AssetLoader(world, anisotropy);

    const layerUrls = {};
    let layersOk = true;
    for (const layer of TERRAIN_LAYERS) {
      const ar = RUNTIME_URLS[`${layer}_albedo_rough`];
      const na = RUNTIME_URLS[`${layer}_normal_ao`];
      layerUrls[layer] = { ar, na };
      if (!ar || !na) layersOk = false;
    }

    const terrainJobs = [];
    for (const isl of world.islands) {
      const id = isl.id;
      const glb = TERRAIN_URLS[`island_${id}_terrain`];
      const splat = ISLAND_TEX_URLS[`island_${id}_splat`];
      const baked = ISLAND_TEX_URLS[`island_${id}_normal_ao`];
      if (glb && splat && baked) terrainJobs.push({ isl, glb, splat, baked });
      else if (glb || splat || baked) stats.missing++;
    }
    if (terrainJobs.length && !layersOk) {
      console.warn('[IslandAssets] terrain layer textures incomplete, procedural terrain kept');
      stats.missing += terrainJobs.length;
      terrainJobs.length = 0;
    }

    const scatterJobs = [];
    for (const isl of world.islands) {
      const raw = SCATTER_URLS[`island_${isl.id}_scatter`];
      if (raw !== undefined) scatterJobs.push({ isl, raw });
    }
    const propKeys = Object.keys(PROP_URLS);
    const haveProps = propKeys.length > 0 && scatterJobs.length > 0;

    if (!terrainJobs.length && !scatterJobs.length) {
      stats.ready = true;
      console.warn('[IslandAssets] Blender island assets not found, procedural fallback active');
      return stats;
    }

    const GLTFLoader = terrainJobs.length || haveProps ? await getGLTFLoaderClass() : null;
    const gltfLoader = GLTFLoader ? new GLTFLoader() : null;

    if (terrainJobs.length) {
      const layerAR = {};
      const layerNA = {};
      const jobs = [];
      for (const layer of TERRAIN_LAYERS) {
        jobs.push(loader.loadTex(layerUrls[layer].ar, { srgb: false, wrap: true, flipY: true }, `${layer}_albedo_rough`)
          .then((t) => { if (t) layerAR[layer] = t; }));
        jobs.push(loader.loadTex(layerUrls[layer].na, { srgb: false, wrap: true, flipY: true }, `${layer}_normal_ao`)
          .then((t) => { if (t) layerNA[layer] = t; }));
      }
      await Promise.all(jobs);
      if (TERRAIN_LAYERS.some((l) => !layerAR[l] || !layerNA[l])) {
        console.warn('[IslandAssets] some terrain layer textures failed, procedural terrain kept');
        stats.missing += terrainJobs.length;
        terrainJobs.length = 0;
      } else {
        await Promise.all(terrainJobs.map(async (job) => {
          try {
            const splatP = loader.loadTex(job.splat, { srgb: false, clamp: true, flipY: ISLAND_MAP_FLIP_Y }, `island_${job.isl.id}_splat`);
            const bakedP = loader.loadTex(job.baked, { srgb: false, clamp: true, flipY: ISLAND_MAP_FLIP_Y }, `island_${job.isl.id}_normal_ao`);
            const gltfP = gltfLoader.loadAsync(job.glb);
            const [splat, baked, gltf] = await Promise.all([splatP, bakedP, gltfP]);
            stats.loaded++;
            if (!splat || !baked) { stats.missing++; return; }
            installTerrain(world, job.isl, gltf, splat, baked, layerAR, layerNA, stats);
          } catch (err) {
            stats.errors++;
            stats.missing++;
            console.warn(`[IslandAssets] terrain ${job.isl.id} failed`, err?.message || err);
          }
        }));
      }
    }

    if (haveProps) {
      const propAssets = {};
      await Promise.all(propKeys.map(async (key) => {
        try {
          const gltf = await gltfLoader.loadAsync(PROP_URLS[key]);
          stats.loaded++;
          const parts = extractProp(gltf.scene, key);
          if (!parts.lod0) { stats.missing++; return; }
          propAssets[key] = parts;
          stats.propsLoaded++;
        } catch (err) {
          stats.errors++;
          console.warn(`[IslandAssets] prop ${key} failed`, err?.message || err);
        }
      }));
      if (Object.keys(propAssets).length) {
        const materials = await buildPropMaterials(loader, world.mats);
        world.propAssets = propAssets;
        world.propMaterials = materials;
        for (const job of scatterJobs) {
          const res = buildIslandProps(world, job.isl, job.raw, propAssets, materials, stats);
          if (!res) { stats.missing++; continue; }
          const old = job.isl.foliage;
          if (old && old.parent) old.parent.remove(old);
          const ctl = new THREE.LOD();
          ctl.levels.length = 0;
          ctl.autoUpdate = true;
          ctl.name = 'foliage_lod_' + job.isl.id;
          ctl.update = (camera) => updateIslandPropLOD(job.isl, camera);
          ctl.raycast = () => {};
          ctl.add(res.group);
          job.isl.group.add(ctl);
          job.isl._foliageLodCtl = ctl;
          job.isl._propLOD = res.propLOD;
          job.isl.foliage = res.group;
          stats.scatterLoaded++;
          stats.loaded++;
          stats.propMeshes += res.meshes;
          stats.propInstances += res.instances;
          stats.propsTris += res.tris;
        }
      }
    }
  } catch (err) {
    stats.errors++;
    console.warn('[IslandAssets] load failed', err?.message || err);
  }

  let dc = 0;
  for (const isl of world.islands) {
    if (isl.terrainSource === 'blender') dc += 2;
    if (isl._propLOD) {
      for (let i = 0; i < isl._propLOD.length; i++) {
        const e = isl._propLOD[i];
        dc += e.lod0.length + (e.lod1 ? e.lod1.length : 0);
      }
    }
  }
  stats.drawCallsEstimate = dc;
  stats.ready = true;
  return stats;
}
