import * as THREE from 'three';
import { createIslands, pointOnDock, biomeColorSet } from './islands.js';
import { Ocean } from './Ocean.js';
import { waterHeight } from './WaterMath.js';
import { installOutpostKit, outpostHutLayout } from './OutpostKit.js';
import {
  loadIslandAssets, createAssetStats, updateTerrainLodLevel, updateIslandPropLOD, instantiateProp,
} from './IslandAssets.js';
import {
  createFoliage, sharedPalmTemplates, sharedBroadleafTemplates, sharedPineTemplates, sharedDeadTreeGeo, sharedRockGeos,
} from './EnvironmentProps.js';
import {
  Builder, buildDock, buildStations, buildCamp, buildArena, buildLighthouse, buildVolcanoLava,
  buildShipwreck, buildRuin, buildOutpostHut, buildGhostNPC, buildChest, buildCargoCrate,
} from './Structures.js';
import { getTextures, canvasTexture } from './textures.js';
import {
  fbm2D, valueNoise2D, clamp, lerp, smoothstep, TAU, mulberry32, hash2, bearingFromDir, dirFromBearing,
} from '../core/utils.js';

const HMIN = -26, HMAX = 96;
export const WORLD_MIN = -1850, WORLD_SIZE = 3700;

const BEACON_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BEACON_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
void main() {
  float h = 1.0 - vUv.y; // cylinder uv: v=1 top? flip so bottom=fade
  float base = smoothstep(0.0, 0.04, h) * pow(1.0 - clamp((vUv.y - 0.0), 0.0, 1.0), 0.0);
  float fade = pow(clamp(vUv.y, 0.0, 1.0), 2.2);
  float pulse = 0.75 + 0.25 * sin(uTime * 2.4 - vUv.y * 12.0);
  float edge = pow(1.0 - abs(sin(vUv.x * 3.14159)), 1.5);
  float a = fade * pulse * (0.45 + 0.55 * (1.0 - edge)) * 0.95;
  a += smoothstep(0.35, 0.0, vUv.y) * 0.35;
  gl_FragColor = vec4(uColor * (1.2 + 1.5 * fade), clamp(a, 0.0, 1.0));
}`;

export class World {
  constructor(scene, renderer, mats) {
    this.scene = scene;
    this.renderer = renderer;
    this.mats = mats;
    this.T = getTextures();
    this.islands = createIslands();
    this.islandById = new Map(this.islands.map(i => [i.id, i]));
    this.interactables = []; // {type, name, pos, radius, island, obj}
    this.obstacles = [];     // {x,z,r}
    this.glows = [];         // flame/flicker objects
    this.lanternSources = []; // point light sources
    this.lighthouseBeams = [];
    this.campfires = [];
    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'World';
    scene.add(this.worldGroup);

    scene.fog = new THREE.FogExp2(0x9bb8c9, 0.00045);

    this.buildHeightmap();
    this.ocean = new Ocean(scene, this.heightTexture);
    this.buildIslandsWorld();
    this.buildBeacon();
    this.buildLightPool();
    this.buildMarkers();

    // Blender terrain/props load asynchronously; procedural world stays playable
    // until (and if) the assets arrive.
    this._terrainAssetTextures = [];
    this.underwater = false;
    this._underwaterBlend = 0;
    this._underwaterFogColor = new THREE.Color('#0a7486');
    this._underwaterSkyColor = new THREE.Color('#0b6f80');
    this._underwaterFogDensity = 0.052;
    this._baseFogColor = new THREE.Color(0.4, 0.6, 0.8);
    this._baseFogDensity = 0.0004;
    this._lastTime = 0;
    this._skyDome = null;
    this._sceneRefsFound = false;
    this.propAssets = {};
    this.propMaterials = null;
    this.assetStats = createAssetStats();
    this.assetsReady = loadIslandAssets(this).then((stats) => {
      try {
        installOutpostKit(this);
      } catch (err) {
        console.warn('[OutpostKit] install failed', err?.message || err);
      }
      return stats;
    }).catch((err) => {
      this.assetStats.errors++;
      this.assetStats.ready = true;
      console.warn('[World] island assets load failed', err?.message || err);
      return this.assetStats;
    });

    // Renderer-driven underwater check: Three updates LOD objects before drawing,
    // so manual camera moves (QA screenshots, debug) still trigger underwater visuals.
    const uwCtl = new THREE.LOD();
    uwCtl.levels.length = 0;
    uwCtl.autoUpdate = true;
    uwCtl.name = 'underwater_ctl';
    uwCtl.update = (camera) => { this._updateUnderwater(0.1, this._lastTime, camera); };
    uwCtl.raycast = () => {};
    this.scene.add(uwCtl);
    this._underwaterCtl = uwCtl;
  }

  // -------------------------------------------------------------------------
  // Heightmap texture for ocean shallow water / foam
  // -------------------------------------------------------------------------
  buildHeightmap() {
    const S = 1024;
    const data = new Uint8Array(S * S * 4);
    const heights = new Float32Array(S * S).fill(HMIN);
    const toWorld = (i) => WORLD_MIN + (i / (S - 1)) * WORLD_SIZE;
    const toPix = (w) => clamp(Math.round(((w - WORLD_MIN) / WORLD_SIZE) * (S - 1)), 0, S - 1);
    for (const isl of this.islands) {
      const maxR = isl.R * 1.5;
      const x0 = toPix(isl.cx - maxR), x1 = toPix(isl.cx + maxR);
      const z0 = toPix(isl.cz - maxR), z1 = toPix(isl.cz + maxR);
      for (let iz = z0; iz <= z1; iz++) {
        const wz = toWorld(iz);
        const row = iz * S;
        for (let ix = x0; ix <= x1; ix++) {
          const wx = toWorld(ix);
          const h = isl.heightAt(wx, wz);
          if (h > heights[row + ix]) heights[row + ix] = h;
        }
      }
    }
    for (let i = 0; i < S * S; i++) {
      const h = clamp(heights[i], HMIN, HMAX);
      const n = Math.round(((h - HMIN) / (HMAX - HMIN)) * 65535);
      data[i * 4] = (n >> 8) & 255;
      data[i * 4 + 1] = n & 255;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    this.heightTexture = tex;
    this.heightData = heights;
  }

  // -------------------------------------------------------------------------
  // Build all islands
  // -------------------------------------------------------------------------
  buildIslandsWorld() {
    for (const isl of this.islands) {
      const group = new THREE.Group();
      group.name = 'island_' + isl.id;
      isl.group = group;
      this.worldGroup.add(group);

      // Terrain mesh
      const terrain = this.buildTerrain(isl);
      group.add(terrain);
      isl.terrain = terrain;
      isl.terrainSource = 'procedural';

      // Dock
      isl.dock = buildDock(isl, this.mats, isl.heightAt);
      group.add(isl.dock);
      if (isl.dock.userData.lantern) {
        this.lanternSources.push({
          pos: new THREE.Vector3(), color: 0xffa050, power: 28, range: 22, nightOnly: true, obj: isl.dock.userData.lantern, local: true,
        });
      }

      // Stations (all islands have board/armory/shipwright so upgrades & contracts are always accessible)
      const st = buildStations(isl, this.mats);
      group.add(st.group);
      isl.stations = st.stations;
      for (const s of isl.stations) {
        this.interactables.push({ type: s.type, name: s.name, pos: s.pos, radius: s.radius, island: isl, obj: s.obj });
      }

      // Arena
      if (isl.arena) {
        const ag = buildArena(isl, this.mats);
        group.add(ag);
        isl.arenaGroup = ag;
        for (const f of ag.userData.flames || []) {
          this.glows.push({ kind: 'arenaFlame', ...f });
        }
        for (const p of ag.userData.brazierPositions || []) {
          this.lanternSources.push({ pos: p.clone().add(new THREE.Vector3(0, 1.2, 0)), color: isl.final ? 0xff3b2e : new THREE.Color(isl.boss.aura).getHex(), power: 42, range: 26 });
        }
      }

      // Camps
      isl.campGroups = [];
      isl.campSpots.forEach((camp, i) => {
        const cg = buildCamp(camp, isl, this.mats, i);
        group.add(cg);
        isl.campGroups.push(cg);
        this.glows.push({ kind: 'camp', obj: cg.userData.flame, baseScale: 1, phase: Math.random() * 10 });
        if (cg.userData.fire) {
          this.campfires.push({ pos: cg.userData.fire, island: isl });
          this.lanternSources.push({ pos: cg.userData.fire, color: 0xff8a3a, power: 34, range: 24 });
        }
      });

      // Lighthouse
      if (isl.lighthouse && isl.lighthouseSite) {
        const lh = buildLighthouse(isl.lighthouseSite, this.mats);
        group.add(lh);
        isl.lighthouse = lh;
        this.lighthouseBeams.push(lh);
        this.obstacles.push({ x: isl.lighthouseSite.x, z: isl.lighthouseSite.z, r: 4.6, island: isl });
        this.lanternSources.push({ pos: lh.userData.lightPos.clone(), color: 0xffd28a, power: 60, range: 46, nightOnly: true });
      }

      // Outpost huts & decorations (procedural fallback until Blender kit loads)
      if (isl.outpost) {
        const hub = isl.plaza, out = isl.out, right = isl.right;
        const hutLayout = outpostHutLayout(isl);
        const fallbackHuts = [];
        for (const hd of hutLayout) {
          const hut = buildOutpostHut(this.mats, hd.variant);
          hut.position.set(hd.x, hd.y, hd.z);
          hut.rotation.y = hd.fallbackYaw;
          group.add(hut);
          fallbackHuts.push(hut);
          isl.hut = hut;
          this.obstacles.push({ x: hd.x, z: hd.z, r: hd.obstacleR, island: isl });
          const lx = hd.x + hd.frontX * 2.3 + hd.frontZ * 0.5;
          const lz = hd.z + hd.frontZ * 2.3 - hd.frontX * 0.5;
          this.lanternSources.push({ pos: new THREE.Vector3(lx, hd.y + 2.5, lz), color: 0xffb35a, power: 34, range: 21, nightOnly: true });
        }
        isl._fallbackHuts = fallbackHuts;
        // little fallback props: crates, barrels (removed when OutpostKit installs)
        const b = new Builder(this.mats);
        for (let i = 0; i < 4; i++) {
          const px = hub.x + right.x * (4 + i * 1.4) - out.x * (10 + (i % 2) * 0.6);
          const pz = hub.z + right.z * (4 + i * 1.4) - out.z * (10 + (i % 2) * 0.6);
          if (i % 2 === 0) b.box('crate', 0.85, 0.8, 0.85, px, 1.62 + 0.4, pz, 0, i * 0.5, 0);
          else b.cyl('wood', 0.4, 0.35, 0.95, 10, px, 1.62 + 0.48, pz);
        }
        const props = new THREE.Group();
        props.name = 'fallback_outpost_props';
        b.build(props, true, true);
        group.add(props);
        isl._fallbackOutpostProps = props;
        // Ghost boatswain on start island (also a few other outposts for flavor via interactable)
        if (isl.id === 'black_sand' || isl.id === 'quiet_cove') {
          const ghost = buildGhostNPC(this.mats);
          ghost.position.set(isl.hub.ghost.x, isl.hub.ghost.y, isl.hub.ghost.z);
          ghost.rotation.y = Math.atan2(hub.x - isl.hub.ghost.x, hub.z - isl.hub.ghost.z);
          group.add(ghost);
          isl.ghost = ghost;
          this.interactables.push({
            type: 'ghost', name: 'Дух боцмана Билла', pos: new THREE.Vector3(isl.hub.ghost.x, isl.hub.ghost.y, isl.hub.ghost.z),
            radius: 3.2, island: isl, obj: ghost,
          });
        }
      }

      // Volcano lava
      if (isl.volcano) {
        const lava = buildVolcanoLava(isl, this.mats, isl.heightAt);
        group.add(lava);
        isl.lava = lava;
      }

      // Ruins & wrecks & decorative props
      this.decorateIsland(isl, group);

      // Foliage
      const avoids = [
        { x: isl.plaza.x, z: isl.plaza.z, r: 20 },
        ...(isl.arena ? [{ x: isl.arena.x, z: isl.arena.z, r: 25 }] : []),
        ...isl.campSpots.map(c => ({ x: c.x, z: c.z, r: 10 })),
        ...isl.digSpots.map(d => ({ x: d.x, z: d.z, r: 3 })),
      ];
      if (isl.lighthouseSite) avoids.push({ x: isl.lighthouseSite.x, z: isl.lighthouseSite.z, r: 9 });
      const foliage = createFoliage(isl, this.mats, isl.heightAt, avoids);
      group.add(foliage);
      isl.foliage = foliage;
    }
  }

  decorateIsland(isl, group) {
    const hub = isl.plaza, out = isl.out, right = isl.right;
    // Ruins on some islands
    if (isl.id === 'sunken_temple') {
      for (const [angOff, dist, sc] of [[1.75, 0.52, 1.0], [-1.8, 0.58, 0.85], [2.5, 0.45, 0.8]]) {
        const d = dirFromBearing(isl.dockAngle + angOff);
        const x = isl.cx + d.x * isl.R * dist, z = isl.cz + d.z * isl.R * dist;
        const y = isl.heightAt(x, z);
        if (y > 1.5) {
          const ruin = buildRuin(this.mats, isl.seed + Math.floor(angOff * 10));
          ruin.position.set(x, y - 0.1, z);
          ruin.rotation.y = Math.atan2(hub.x - x, hub.z - z);
          ruin.scale.setScalar(sc);
          group.add(ruin);
        }
      }
    }
    if (isl.id === 'quiet_cove') {
      const d = dirFromBearing(isl.dockAngle + 2.2);
      const x = isl.cx + d.x * isl.R * 0.5, z = isl.cz + d.z * isl.R * 0.5;
      const y = isl.heightAt(x, z);
      const ruin = buildRuin(this.mats, 91);
      ruin.position.set(x, y - 0.2, z); ruin.rotation.y = 0.8; ruin.scale.setScalar(0.8);
      group.add(ruin);
    }
    // Shipwrecks
    if (['blood_reef', 'frost_fang', 'skull_island', 'outcast_lighthouse'].includes(isl.id)) {
      const count = isl.id === 'blood_reef' ? 3 : 1;
      for (let i = 0; i < count; i++) {
        const b = isl.dockAngle + (i === 0 ? 1.35 : i === 1 ? -1.15 : 2.3);
        const dir = dirFromBearing(b);
        const dist = isl.R * (0.88 + i * 0.04);
        const x = isl.cx + dir.x * dist, z = isl.cz + dir.z * dist;
        const y = this.heightAtOnIsland(isl, x, z);
        if (y < -0.8) continue;
        const wreck = buildShipwreck(this.mats, isl.seed + i * 17);
        wreck.position.set(x, Math.max(y, -0.15), z);
        wreck.rotation.set((i % 2 ? 0.09 : -0.06), isl.dockAngle + 1.2 + i * 0.8, i % 2 ? 0.18 : -0.14);
        group.add(wreck);
        if (y > 0.3) this.obstacles.push({ x, z, r: 3.8, island: isl });
      }
    }
    // Signal totems / bone piles on skull & bosses
    if (isl.id === 'skull_island') {
      for (let i = 0; i < 5; i++) {
        const bAng = isl.dockAngle + 1.1 + i * 0.5;
        const dir = dirFromBearing(bAng);
        const r = isl.R * 0.7;
        const x = isl.cx + dir.x * r, z = isl.cz + dir.z * r;
        const y = isl.heightAt(x, z);
        if (y > 2) {
          const sk = this.makeGiantRib(x, y, z);
          group.add(sk);
        }
      }
    }
  }

  makeGiantRib(x, y, z) {
    const b = new Builder(this.mats);
    for (let i = 0; i < 4; i++) {
      const a = 0.35 + i * 0.22;
      const R = 3.2 - i * 0.35;
      b.torus('boneAged', R, 0.22, 14, 6, 0, 0, i * 1.1, 0, 0.4, Math.PI * 0.1, Math.PI * 0.85);
    }
    const g = new THREE.Group();
    b.build(g, true, true);
    g.position.set(x, y - 0.3, z);
    g.rotation.y = Math.random() * Math.PI;
    return g;
  }

  heightAtOnIsland(isl, x, z) {
    return isl.heightAt(x, z);
  }

  buildTerrain(isl) {
    const span = isl.R * 2.68;
    const segs = Math.round(clamp(isl.R * 1.02, 96, 148));
    const n = segs + 1;
    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const heights = new Float32Array(n * n);
    const half = span / 2;
    for (let iz = 0; iz < n; iz++) {
      const lz = -half + (iz / segs) * span;
      for (let ix = 0; ix < n; ix++) {
        const lx = -half + (ix / segs) * span;
        const h = isl.heightAt(isl.cx + lx, isl.cz + lz);
        const idx = iz * n + ix;
        heights[idx] = h;
        positions[idx * 3] = lx; positions[idx * 3 + 1] = h; positions[idx * 3 + 2] = lz;
        uvs[idx * 2] = ix / segs; uvs[idx * 2 + 1] = iz / segs;
      }
    }
    // Colors
    const csRaw = biomeColorSet(isl.biome);
    const C = {
      sand: new THREE.Color(csRaw.sand), wet: new THREE.Color(csRaw.wet), grass: new THREE.Color(csRaw.grass),
      grass2: new THREE.Color(csRaw.grass2), rock: new THREE.Color(csRaw.rock), peak: new THREE.Color(csRaw.peak), path: new THREE.Color(csRaw.path),
    };
    const col = new THREE.Color(), tmp = new THREE.Color();
    const step = span / segs;
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const idx = iz * n + ix;
        const lx = positions[idx * 3], lz = positions[idx * 3 + 2];
        const wx = isl.cx + lx, wz = isl.cz + lz;
        const h = heights[idx];
        const hx = heights[iz * n + Math.min(ix + 1, n - 1)] - heights[iz * n + Math.max(ix - 1, 0)];
        const hz = heights[Math.min(iz + 1, n - 1) * n + ix] - heights[Math.max(iz - 1, 0) * n + ix];
        // slope over 2 cells
        const slope = Math.hypot(hx, hz) / (2 * step);
        const n1 = fbm2D(wx * 0.035, wz * 0.035, isl.seed + 41, 2);
        const n2 = valueNoise2D(wx * 0.21, wz * 0.21, isl.seed + 67);
        const n3 = valueNoise2D(wx * 0.9, wz * 0.9, isl.seed + 91);

        if (h < 0.6) {
          col.copy(C.wet).lerp(C.sand, smoothstep(0.05, 0.6, h));
          if (h < -0.4) col.multiplyScalar(0.8);
        } else {
          // sand → grass
          const sandTop = 1.35 + (n1 - 0.5) * 0.9;
          col.copy(C.sand);
          tmp.copy(C.grass).lerp(C.grass2, clamp(n1 * 0.7 + n2 * 0.5 - 0.1, 0, 1));
          const grassMix = smoothstep(sandTop - 0.55, sandTop + 0.45, h);
          col.lerp(tmp, grassMix);
          // rock on slopes
          const rockMix = smoothstep(0.5, 0.95, slope + (n2 - 0.5) * 0.12);
          tmp.copy(C.rock).multiplyScalar(0.86 + n2 * 0.28);
          col.lerp(tmp, rockMix);
          // high peaks
          const peakStart = isl.peak * (isl.biome === 'frost' ? 0.55 : 0.78);
          const peakMix = smoothstep(peakStart, isl.peak * 0.98 + 0.5, h + (n1 - 0.5) * 4);
          tmp.copy(C.peak);
          col.lerp(tmp, peakMix * (isl.biome === 'volcanic' ? 0.65 : 1));
          // ash / lava tint for volcanic
          if (isl.biome === 'volcanic') {
            col.lerp(new THREE.Color('#252222'), smoothstep(6, 24, h) * 0.35);
          }
          // hub paths & clearings
          const dp = Math.hypot(wx - isl.plaza.x, wz - isl.plaza.z);
          if (dp < 14.5) {
            tmp.copy(C.path).multiplyScalar(0.92 + n3 * 0.14);
            col.lerp(tmp, smoothstep(14.5, 9.5, dp) * 0.85);
          }
          for (const c of isl.campSpots) {
            const dc = Math.hypot(wx - c.x, wz - c.z);
            if (dc < 9) { tmp.copy(C.path).multiplyScalar(0.72); col.lerp(tmp, smoothstep(9, 4.5, dc) * 0.7); }
          }
          // subtle brightness variation
          const v = 0.88 + n2 * 0.16 + (n3 - 0.5) * 0.08;
          col.multiplyScalar(v);
        }
        if (h < -0.15) col.multiplyScalar(0.78);
        colors[idx * 3] = col.r; colors[idx * 3 + 1] = col.g; colors[idx * 3 + 2] = col.b;
      }
    }
    const indices = new Uint32Array(segs * segs * 6);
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
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mats.terrain);
    mesh.position.set(isl.cx, 0, isl.cz);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = 'terrain_' + isl.id;
    return mesh;
  }

  // -------------------------------------------------------------------------
  // Ground queries & obstacles
  // -------------------------------------------------------------------------
  groundInfo(x, z) {
    let best = null;
    for (const isl of this.islands) {
      const dx = x - isl.cx, dz = z - isl.cz;
      const maxR = isl.R * 1.48;
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
      // Dock first
      const dk = pointOnDock(isl, x, z);
      if (dk.on) {
        return { y: dk.y, surface: 'wood', island: isl, onDock: true, onGround: true };
      }
      const h = isl.heightAt(x, z);
      if (isl.arena) {
        const ad = Math.hypot(x - isl.arena.x, z - isl.arena.z);
        if (ad < isl.arena.r + 0.55) {
          const py = Math.max(h, isl.arena.y + 0.11);
          if (!best || py > best.y) best = { y: py, surface: 'stone', island: isl, onGround: true, onArena: true };
          continue;
        }
      }
      if (!best || h > best.y) {
        best = { y: h, surface: 'terrain', island: isl, onGround: h > 0.02, inWater: h <= 0.02, depth: -h };
      }
    }
    return best;
  }

  islandForPoint(x, z, margin = 1.22) {
    let best = null, bestD = Infinity;
    for (const isl of this.islands) {
      const d = Math.hypot(x - isl.cx, z - isl.cz);
      if (d < isl.R * margin && d < bestD) { best = isl; bestD = d; }
    }
    return best;
  }

  getIslandById(id) { return this.islandById.get(id); }
  getStartIsland() { return this.islandById.get('black_sand'); }
  getAssetStats() { return this.assetStats; }

  // Hook for GraphicsManager/TextureManager to re-apply preset anisotropy after
  // Blender terrain/prop textures load asynchronously.
  setIslandTextureAnisotropy(anisotropy) {
    const a = Math.max(1, Number(anisotropy) || 1);
    const list = this._terrainAssetTextures;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t && t.isTexture && t.anisotropy !== a) {
        t.anisotropy = a;
        t.needsUpdate = true;
      }
    }
  }

  // Find nearest dock-end to a world position
  nearestDock(x, z) {
    let best = null, bd = Infinity;
    for (const isl of this.islands) {
      const d = Math.hypot(x - isl.dockEnd.x, z - isl.dockEnd.z);
      if (d < bd) { bd = d; best = { island: isl, dist: d }; }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Beacon marker
  // -------------------------------------------------------------------------
  buildBeacon() {
    const geo = new THREE.CylinderGeometry(2.6, 1.1, 260, 16, 1, true);
    geo.translate(0, 130, 0);
    this.beaconMat = new THREE.ShaderMaterial({
      vertexShader: BEACON_VERT, fragmentShader: BEACON_FRAG,
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.75, 0.25) }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    this.beacon = new THREE.Mesh(geo, this.beaconMat);
    this.beacon.frustumCulled = false;
    this.beacon.renderOrder = 20;
    this.beacon.visible = false;
    this.scene.add(this.beacon);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.8, 0.6), fog: false }));
    gem.position.set(0, 48, 0);
    this.beaconGem = gem;
    this.beacon.add(gem);
  }

  setBeacon(pos, color = '#ffd166', visible = true) {
    this.beacon.visible = visible;
    if (!visible) return;
    this.beacon.position.set(pos.x, pos.y - 0.3, pos.z);
    this.beaconMat.uniforms.uColor.value.set(color).multiplyScalar(1.4);
    this.beaconGem.material.color.set(color).multiplyScalar(2.6);
  }

  // -------------------------------------------------------------------------
  // Light pool (always only 3 island point lights active near camera)
  // -------------------------------------------------------------------------
  buildLightPool() {
    this.poolLights = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff9a50, 0, 26, 1.8);
      l.castShadow = false;
      this.scene.add(l);
      this.poolLights.push(l);
    }
  }

  // -------------------------------------------------------------------------
  // Small map markers (buoys / ships bell?) - simple flags on alphas? Kept minimal
  // -------------------------------------------------------------------------
  buildMarkers() {
    // glowing buoys at world boundary (visual guide)
    const buoyGeo = new THREE.CylinderGeometry(0.5, 0.8, 1.8, 8);
    const buoyMat = new THREE.MeshStandardMaterial({ color: '#8a3a2a', roughness: 0.7 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const r = 1720;
      const m = new THREE.Mesh(buoyGeo, buoyMat);
      m.position.set(Math.cos(a) * r, 0.5, Math.sin(a) * r);
      this.scene.add(m);
    }
  }

  // Approximate displaced water surface height (matches Ocean vertex Gerstner waves).
  waterHeightAt(x, z, time) {
    const u = this.ocean ? this.ocean.uniforms : null;
    const windAngle = u ? u.uWindAngle.value : 0.4;
    const seaState = u ? u.uSeaState.value : 1.0;
    const gi = this.groundInfo(x, z);
    const seabed = gi ? gi.y : -25;
    return waterHeight(x, z, time, windAngle, seaState, seabed);
  }

  _findSceneRefs() {
    if (this._sceneRefsFound) return;
    this._sceneRefsFound = true;
    this.scene.traverse((o) => {
      if (o.name === 'SkyDome' && o.material && o.material.uniforms) this._skyDome = o;
    });
  }

  _updateUnderwater(dt, time, camera) {
    this._findSceneRefs();
    let under = false;
    if (camera && this.ocean) {
      const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
      const wh = this.waterHeightAt(cx, cz, time);
      if (this.underwater) under = cy <= wh + 0.03;
      else under = cy < wh - 0.08;
    }
    this.underwater = under;
    const target = under ? 1 : 0;
    const rate = under ? 8 : 5;
    this._underwaterBlend += (target - this._underwaterBlend) * Math.min(1, dt * rate);
    if (Math.abs(target - this._underwaterBlend) < 0.002) this._underwaterBlend = target;
    const uw = this._underwaterBlend;

    if (this._skyDome && this._skyDome.material && this._skyDome.material.uniforms) {
      const su = this._skyDome.material.uniforms;
      if (su.uUnderwater) su.uUnderwater.value = uw;
      if (su.uUnderwaterColor) su.uUnderwaterColor.value.copy(this._underwaterSkyColor);
    }
    if (this.scene.fog) {
      if (uw < 0.001) {
        // Sky.update wrote the normal fog just before World.update; remember it for surfacing.
        this._baseFogColor.copy(this.scene.fog.color);
        this._baseFogDensity = this.scene.fog.density;
      }
      this.scene.fog.color.copy(this._baseFogColor).lerp(this._underwaterFogColor, uw * 0.94);
      this.scene.fog.density = this._baseFogDensity + (this._underwaterFogDensity - this._baseFogDensity) * uw;
    }
    if (this.ocean) {
      const ou = this.ocean.uniforms;
      ou.uUnderwater.value = uw;
      if (this.scene.fog) {
        ou.uFogColor.value.copy(this.scene.fog.color);
        ou.uFogDensity.value = this.scene.fog.density;
      }
    }
    // seabed tint/caustics on all terrain materials
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i];
      const m = isl.terrain && isl.terrain.material;
      const tu = m && m.userData && m.userData.terrainUniforms;
      if (tu) {
        if (tu.uUnderwater) tu.uUnderwater.value = uw;
        if (tu.uTime) tu.uTime.value = time;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Update dynamic visuals
  // -------------------------------------------------------------------------
  update(dt, time, camera, nightFactor = 0) {
    this._lastTime = time;
    // terrain/prop LOD by camera distance (renderer-driven LOD controllers repeat
    // the same check before drawing, so manual camera moves stay correct too)
    if (camera && camera.position) {
      for (let i = 0; i < this.islands.length; i++) {
        const isl = this.islands[i];
        if (isl.terrainLod1) updateTerrainLodLevel(isl, camera);
        if (isl._propLOD) updateIslandPropLOD(isl, camera);
      }
    }
    this._updateUnderwater(dt, time, camera);
    // beacon animation
    if (this.beacon.visible) {
      this.beaconMat.uniforms.uTime.value = time;
      this.beaconGem.rotation.y += dt * 1.4;
      this.beaconGem.position.y = 48 + Math.sin(time * 1.6) * 1.5;
    }
    // camp & arena flames flicker
    for (const g of this.glows) {
      const f = 0.82 + 0.18 * Math.sin(time * 11 + (g.phase || 0)) + 0.06 * Math.sin(time * 23 + 1.3);
      if (g.kind === 'camp' && g.obj) {
        g.obj.scale.setScalar(0.88 + (f - 0.82) * 0.9);
      } else if (g.kind === 'arenaFlame') {
        if (g.sprite) { g.sprite.scale.setScalar(3.0 * f); }
        if (g.cone) { g.cone.scale.set(0.9 + (f - 0.8) * 0.8, 0.85 + f * 0.3, 0.9 + (f - 0.8) * 0.8); }
      }
    }
    // lighthouse beams at night
    for (const lh of this.lighthouseBeams) {
      const beams = lh.userData.beams;
      if (beams) {
        lh.userData.beamMat.opacity = nightFactor * 0.16;
        beams.rotation.y += dt * 0.45;
      }
      if (lh.userData.glow) lh.userData.glow.material.opacity = 0.28 + nightFactor * 0.65;
    }
    // sky update happens in Game, so update light pool using camera position & current night factor
    const cands = [];
    for (const src of this.lanternSources) {
      let p = src.pos;
      if (src.obj) {
        if (!p || src.local) { p = new THREE.Vector3(); src.obj.getWorldPosition(p); }
      }
      const d2 = p.distanceToSquared(camera.position);
      if (d2 < 55 * 55) cands.push({ src, p, d2 });
    }
    cands.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < this.poolLights.length; i++) {
      const l = this.poolLights[i];
      const c = cands[i];
      if (!c) { l.intensity = 0; continue; }
      const flick = 0.9 + 0.1 * Math.sin(time * 9 + i * 2.1);
      l.position.copy(c.p);
      l.color.set(c.src.color);
      l.distance = c.src.range || 24;
      const dayFade = c.src.nightOnly ? (0.35 + 0.65 * nightFactor) : (0.55 + 0.45 * nightFactor);
      l.intensity = c.src.power * flick * dayFade * (1 - smoothstep(38, 55, Math.sqrt(c.d2)));
    }
    // Update sky-driven ocean uniforms not here; Game calls ocean.update with sky data.
  }

  // Helpers used by gameplay
  // Place a named Blender prop (outpost_hut_a, prop_lantern_post_a, prop_barrel_a, ...) without reloading GLB.
  createPropModel(key, opts = {}) {
    return instantiateProp(this, key, opts);
  }
  createChest() { return buildChest(this.mats); }
  createCargoCrate() { return buildCargoCrate(this.mats); }
}
