import * as THREE from 'three';
import { getTextures, setMaxAnisotropy } from './textures.js';

let cache = null;

export function initMaterials(renderer) {
  if (cache) return cache;
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 8;
  setMaxAnisotropy(maxAniso);
  const T = getTextures();

  const std = (o) => new THREE.MeshStandardMaterial(o);

  const m = {};
  m.deck = std({ map: T.deck, bumpMap: T.deckBump, bumpScale: 1.2, roughness: 0.82, metalness: 0.02, color: '#ffffff' });
  m.deckDark = std({ map: T.deckDark, bumpMap: T.deckDarkBump, bumpScale: 1.0, roughness: 0.86, metalness: 0.02 });
  m.hull = std({ map: T.hull, bumpMap: T.hullBump, bumpScale: 1.5, roughness: 0.78, metalness: 0.03 });
  m.trim = std({ map: T.trimWood, bumpMap: T.trimWoodBump, bumpScale: 0.9, roughness: 0.72, metalness: 0.04 });
  m.trimWood = m.trim;
  m.crate = std({ map: T.crate, bumpMap: T.crateBump, bumpScale: 1.0, roughness: 0.85 });
  m.stone = std({ map: T.stone, bumpMap: T.detailBump, bumpScale: 1.4, roughness: 0.94 });
  m.stoneDark = std({ map: T.stone, color: '#6f6b68', roughness: 0.95 });
  m.iron = std({ color: '#2b2d30', roughness: 0.48, metalness: 0.85 });
  m.steel = std({ color: '#b9c2c9', roughness: 0.28, metalness: 0.95 });
  m.brass = std({ color: '#c79a45', roughness: 0.34, metalness: 0.9 });
  m.gold = std({ color: '#e7b94f', roughness: 0.24, metalness: 1.0 });
  m.darkMetal = std({ color: '#1b1b1d', roughness: 0.6, metalness: 0.7 });
  m.rope = std({ color: '#7a603e', roughness: 0.95 });
  m.wax = std({ color: '#e8d9b8', roughness: 0.6 });
  m.glassWarm = std({ color: '#ffb347', emissive: '#ff9a2e', emissiveIntensity: 2.2, roughness: 0.3 });
  m.glassWarmOff = std({ color: '#2b2a2c', roughness: 0.3, metalness: 0.2 });
  m.lanternGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.6, 0.55) });
  m.wood = std({ color: '#6b4a2e', roughness: 0.85 });
  m.woodDark = std({ color: '#3b2819', roughness: 0.9 });
  m.woodLight = std({ color: '#a47e50', roughness: 0.82 });
  m.leaf = std({ color: '#7cba6c', roughness: 0.85, side: THREE.DoubleSide });
  m.leafLight = std({ color: '#a8d27c', roughness: 0.85, side: THREE.DoubleSide });
  m.leafDark = std({ color: '#5d9a62', roughness: 0.85, side: THREE.DoubleSide });
  m.leafCursed = std({ color: '#55a79c', roughness: 0.8, side: THREE.DoubleSide });
  m.leafFrost = std({ color: '#b3ccc7', roughness: 0.85, side: THREE.DoubleSide });
  m.leafDead = std({ color: '#5a4a36', roughness: 0.92 });
  m.bark = std({ color: '#6b5239', roughness: 0.95 });
  m.barkDark = std({ color: '#3f3128', roughness: 0.95 });
  m.rock = std({ color: '#7a766e', roughness: 0.95, flatShading: true });
  m.rockDark = std({ color: '#454341', roughness: 0.95, flatShading: true });
  m.rockVolcanic = std({ color: '#2f2c2b', roughness: 0.92, flatShading: true });
  m.lava = std({ color: '#ff5a1a', emissive: '#ff3c08', emissiveIntensity: 4.5, roughness: 0.7 });
  m.crystal = std({ color: '#2bd8cf', emissive: '#19b6b0', emissiveIntensity: 1.5, roughness: 0.2, metalness: 0.1 });
  m.bone = std({ map: T.bone, roughness: 0.82, color: '#ece2c8' });
  m.boneAged = std({ map: T.bone, roughness: 0.86, color: '#b9ae93' });
  m.skullCloth = std({ color: '#32241e', roughness: 0.95, side: THREE.DoubleSide });
  m.skullClothRed = std({ color: '#5c231c', roughness: 0.92, side: THREE.DoubleSide });
  m.clothTent = std({ color: '#6a4c3b', roughness: 0.95, side: THREE.DoubleSide });
  m.clothTentDark = std({ color: '#39322d', roughness: 0.95, side: THREE.DoubleSide });
  m.clothRed = std({ color: '#8f2b22', roughness: 0.9, side: THREE.DoubleSide });
  m.sailMain = std({ map: T.sailMain, roughness: 0.92, side: THREE.DoubleSide, color: '#ffffff' });
  m.sailFore = std({ map: T.sailFore, roughness: 0.92, side: THREE.DoubleSide });
  m.sailTop = std({ map: T.sailTop, roughness: 0.92, side: THREE.DoubleSide });
  m.sailMizzen = std({ map: T.sailMizzen, roughness: 0.92, side: THREE.DoubleSide });
  m.sailJib = std({ map: T.sailJib, roughness: 0.92, side: THREE.DoubleSide });
  m.flag = std({ map: T.flag, roughness: 0.9, side: THREE.DoubleSide });
  m.terrain = std({ vertexColors: true, map: T.terrainDetail, bumpMap: T.detailBump, bumpScale: 1.3, roughness: 0.96, metalness: 0.0 });
  m.terrainNoMap = std({ vertexColors: true, roughness: 0.95 });
  m.chestWood = std({ color: '#5a3a1f', roughness: 0.7, metalness: 0.08 });
  m.chestGold = std({ color: '#e8b84a', roughness: 0.25, metalness: 1.0, emissive: '#3a2600', emissiveIntensity: 0.4 });
  m.ghost = std({ color: '#7fe9dd', emissive: '#3fd8cc', emissiveIntensity: 1.6, transparent: true, opacity: 0.62, roughness: 0.4, depthWrite: false });
  m.ghostDark = std({ color: '#163b3d', emissive: '#0e4646', emissiveIntensity: 0.7, transparent: true, opacity: 0.72, roughness: 0.6, depthWrite: false });
  m.glowGreen = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 2.4, 0.9) });
  m.glowTeal = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.2, 2.0) });
  m.glowRed = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.4, 0.25) });
  m.glowGold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.8, 0.5) });
  m.flowerRed = std({ color: '#c93d3d', roughness: 0.8 });
  m.flowerYellow = std({ color: '#e7c94a', roughness: 0.8 });
  m.flowerViolet = std({ color: '#9a6bd6', roughness: 0.8 });
  m.voidRock = std({ color: '#030303', roughness: 1.0, metalness: 0 });

  cache = m;
  return m;
}

export function getMaterials() {
  if (!cache) throw new Error('Materials not initialized');
  return cache;
}
