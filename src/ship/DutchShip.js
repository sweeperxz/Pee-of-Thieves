import * as THREE from 'three';
import { clamp } from '../core/utils.js';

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
  wheelZ: 5.00,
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

export async function loadDutchShipAsset() {
  // Dynamic import keeps GLTFLoader out of the main bundle.
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(DUTCH_SHIP_URL);
  return gltf.scene;
}

/**
 * Replace the procedural ship exterior with the Dutch GLB while keeping the game's
 * dynamic extras (flag, pennant, lantern glows) and ship refs contract intact.
 */
export function applyDutchShipVisual(refs, mats, renderer, asset) {
  // Keep only dynamic extras; hide procedural hull/decks/masts/sails/wheel/upgrades.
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
  if (wheel) wheel.visible = false;

  const visual = new THREE.Group();
  visual.name = 'dutchShip';
  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  asset.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const isSails = o.name === 'dutch_ship_medium_sails';
    if (isSails) o.castShadow = false; // avoid self-shadowing the cloth underside
    const list = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (!m) continue;
      if (m.name === 'dutch_ship_medium_sails') {
        // Alpha texture cuts torn holes in the cloth: alpha-test keeps depth sorting simple.
        m.transparent = false;
        m.alphaTest = 0.5;
        m.depthWrite = true;
        m.side = THREE.DoubleSide;
        m.metalness = 0;
        // Cloth is translucent: re-emit the albedo a bit so the shadowed underside is not black.
        m.emissive = new THREE.Color(0xffffff);
        m.emissiveMap = m.map;
        m.emissiveIntensity = 0.34;
      }
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) {
        if (m[key]) m[key].anisotropy = maxAniso;
      }
      m.needsUpdate = true;
    }
  });
  visual.add(asset);

  // Stern flagpole + finial for the game's stern flag (the model has no flagpole above the taffrail).
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 4.4, 7), mats.trimWood);
  pole.position.set(0, 7.95, 10.12);
  pole.castShadow = true;
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mats.brass);
  finial.position.set(0, 10.2, 10.12);
  visual.add(pole, finial);
  refs.root.add(visual);

  // Re-point the kept dynamic extras to the Dutch geometry.
  const [flag, pen] = refs.flags;
  if (flag) flag.mesh.position.set(0.07, 9.05, 10.12);
  if (pen) pen.mesh.position.set(0.06, 22.95, 1.0); // mainmast top (model Z = +1.0, top y ≈ 22.66)
  // Order matches the procedural lanternGlows array: [centre, port, starboard].
  const glowPos = [[0, 6.25, 9.6], [-1.7, 5.55, 10.15], [1.7, 5.55, 10.15]];
  refs.lanternGlows.forEach((g, i) => { if (glowPos[i]) g.position.set(...glowPos[i]); });

  refs.dutchVisual = true;
  refs.dutchRoot = visual;
  refs.dutchSails = asset.getObjectByName('dutch_ship_medium_sails') || null;
  refs.helm = DUTCH_HELM;
  refs.deckProfile = DUTCH_DECK;
  refs.wheelCenter = new THREE.Vector3(DUTCH_HELM.wheelX, DUTCH_HELM.deckY, DUTCH_HELM.wheelZ);
  refs.colliders = [
    { x: 0, z: 1.0, r: 0.5 },  // mainmast
    { x: 0, z: 3.0, r: 0.5 },  // deck house / capstan
  ];
  refs.sails = [];
  refs.furled = [];
  refs.wheel = null;
  refs.upgradeVisuals = { wheelGilt: [], armor: null, cargo: null, sailTrim: [] };

  return visual;
}
