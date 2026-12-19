// Exports gameplay-accurate island heightmaps and layout metadata for the Blender
// terrain pipeline (heightAt in src/world/islands.js stays the single source of truth).
// Usage: node tools/export-island-heightmaps.mjs [--grid 513] [--out assets/source/islands]
import { createIslands, BIOME_COLORS, ISLAND_DEFS } from '../src/world/islands.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const N = Math.max(65, parseInt(arg('--grid', '513'), 10) | 0);
const outDir = resolve(arg('--out', 'assets/source/islands'));
const SPAN_FACTOR = 2.68;

export function scatterAvoidSpots(isl) {
  const spots = [];
  const add = (x, z, r, kind) => spots.push({ x: +x.toFixed(2), z: +z.toFixed(2), r, kind });
  add(isl.plaza.x, isl.plaza.z, 20, 'plaza');
  if (isl.arena) add(isl.arena.x, isl.arena.z, 25, 'arena');
  for (const c of isl.campSpots) add(c.x, c.z, 10, 'camp');
  for (const d of isl.digSpots) add(d.x, d.z, 3, 'dig');
  if (isl.lighthouseSite) add(isl.lighthouseSite.x, isl.lighthouseSite.z, 9, 'lighthouse');

  // Decorations placed by World.decorateIsland / outpost huts.
  const dirAt = (bearing) => ({ x: Math.sin(bearing), z: -Math.cos(bearing) });
  if (isl.id === 'sunken_temple') {
    for (const [angOff, dist] of [[1.75, 0.52], [-1.8, 0.58], [2.5, 0.45]]) {
      const d = dirAt(isl.dockAngle + angOff);
      add(isl.cx + d.x * isl.R * dist, isl.cz + d.z * isl.R * dist, 9, 'ruin');
    }
  }
  if (isl.id === 'quiet_cove') {
    const d = dirAt(isl.dockAngle + 2.2);
    add(isl.cx + d.x * isl.R * 0.5, isl.cz + d.z * isl.R * 0.5, 8, 'ruin');
  }
  if (['blood_reef', 'frost_fang', 'skull_island', 'outcast_lighthouse'].includes(isl.id)) {
    const count = isl.id === 'blood_reef' ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const b = isl.dockAngle + (i === 0 ? 1.35 : i === 1 ? -1.15 : 2.3);
      const d = dirAt(b);
      const dist = isl.R * (0.88 + i * 0.04);
      add(isl.cx + d.x * dist, isl.cz + d.z * dist, 7, 'wreck');
    }
  }
  if (isl.id === 'skull_island') {
    for (let i = 0; i < 5; i++) {
      const d = dirAt(isl.dockAngle + 1.1 + i * 0.5);
      add(isl.cx + d.x * isl.R * 0.7, isl.cz + d.z * isl.R * 0.7, 5, 'rib');
    }
  }
  if (isl.outpost) {
    const hub = isl.plaza, out = isl.out, right = isl.right;
    if (isl.id === 'black_sand') {
      add(hub.x - right.x * 13.5 - out.x * 2.5, hub.z - right.z * 13.5 - out.z * 2.5, 6, 'hut');
    } else {
      add(hub.x + right.x * 13.5 - out.x * 3, hub.z + right.z * 13.5 - out.z * 3, 6, 'hut');
      add(hub.x - right.x * 14 - out.x * 2, hub.z - right.z * 14 - out.z * 2, 6, 'hut');
    }
  }
  return spots;
}

function exportIsland(isl, meta, gridN) {
  const span = isl.R * SPAN_FACTOR;
  const half = span / 2;
  const heights = new Float32Array(gridN * gridN);
  let min = Infinity, max = -Infinity;
  for (let iz = 0; iz < gridN; iz++) {
    const lz = -half + (iz / (gridN - 1)) * span;
    const wz = isl.cz + lz;
    const row = iz * gridN;
    for (let ix = 0; ix < gridN; ix++) {
      const lx = -half + (ix / (gridN - 1)) * span;
      const h = isl.heightAt(isl.cx + lx, wz);
      heights[row + ix] = Number.isFinite(h) ? h : -24.5;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  const heightFile = `island_${isl.id}_height.bin`;
  writeFileSync(join(outDir, heightFile), Buffer.from(heights.buffer));
  meta.islands.push({
    id: isl.id,
    name: isl.name,
    epithet: isl.epithet,
    biome: isl.biome,
    seed: isl.seed,
    R: isl.R,
    peak: isl.peak,
    dockAngle: isl.dockAngle,
    cx: isl.cx,
    cz: isl.cz,
    span: +span.toFixed(6),
    half: +half.toFixed(6),
    out: { x: +isl.out.x.toFixed(6), z: +isl.out.z.toFixed(6) },
    right: { x: +isl.right.x.toFixed(6), z: +isl.right.z.toFixed(6) },
    rShore: +isl.rShore.toFixed(3),
    shorePoint: { x: +isl.shorePoint.x.toFixed(3), z: +isl.shorePoint.z.toFixed(3) },
    plaza: { x: +isl.plaza.x.toFixed(3), z: +isl.plaza.z.toFixed(3), y: isl.plaza.y, r: isl.plaza.r },
    dockEnd: { x: +isl.dockEnd.x.toFixed(3), z: +isl.dockEnd.z.toFixed(3), y: isl.dockEnd.y },
    dockMid: { x: +isl.dockMid.x.toFixed(3), z: +isl.dockMid.z.toFixed(3), y: isl.dockMid.y },
    pier: { sStart: isl.pier.sStart, sEnd: isl.pier.sEnd, halfW: isl.pier.halfW, y: isl.pier.y },
    anchor: { x: +isl.anchor.x.toFixed(3), z: +isl.anchor.z.toFixed(3), yaw: isl.anchor.yaw },
    hub: isl.hub,
    spawnPoint: isl.spawnPoint,
    arena: isl.arena ? { x: isl.arena.x, z: isl.arena.z, y: isl.arena.y, r: isl.arena.r } : null,
    campSpots: isl.campSpots.map(c => ({ x: +c.x.toFixed(2), z: +c.z.toFixed(2), y: +c.y.toFixed(2), r: c.r })),
    digSpots: isl.digSpots.map(d => ({ x: +d.x.toFixed(2), z: +d.z.toFixed(2), r: d.r })),
    lighthouseSite: isl.lighthouseSite
      ? { x: isl.lighthouseSite.x, z: isl.lighthouseSite.z, y: isl.lighthouseSite.y } : null,
    flattenSpots: isl.flattenSpots.map(s => ({ x: s.x, z: s.z, r0: s.r0, r1: s.r1, y: s.y })),
    avoidSpots: scatterAvoidSpots(isl),
    dockCorridor: {
      shorePoint: isl.shorePoint, out: isl.out, right: isl.right,
      sMin: -18, sMax: 60, halfWidth: 7.5,
    },
    isOutpost: !!isl.outpost,
    hasBoss: !!isl.boss,
    hasVolcano: !!isl.volcano,
    hasTemple: !!isl.temple,
    isFinal: !!isl.final,
    biomeColors: BIOME_COLORS[isl.biome] || BIOME_COLORS.lush,
    heightFile,
    stats: { min: +min.toFixed(3), max: +max.toFixed(3) },
  });
  return { id: isl.id, min, max };
}

export function exportAll(opts = {}) {
  const n = opts.grid || N;
  const dir = opts.outDir || outDir;
  mkdirSync(dir, { recursive: true });
  const islands = createIslands();
  const meta = {
    version: 1,
    exportedAt: new Date().toISOString(),
    source: 'src/world/islands.js (createIslands().heightAt)',
    grid: {
      N: n,
      spanFactor: SPAN_FACTOR,
      layout: 'row-major iz*N+ix; lx = -half + ix/(N-1)*span; lz = -half + iz/(N-1)*span; world = (cx+lx, cz+lz)',
      binary: 'float32 little-endian, height in meters (Y up)',
      uv0: 'tiling UV in meters: u = lx, v = lz',
      uv1: 'unique UV 0..1: u = (lx+half)/span, v = (lz+half)/span',
    },
    defsCount: ISLAND_DEFS.length,
    islands: [],
  };
  const t0 = Date.now();
  for (const isl of islands) {
    const r = exportIsland(isl, meta, n);
    console.log(`${r.id.padEnd(20)} N=${n} h=[${r.min.toFixed(2)}, ${r.max.toFixed(2)}]`);
  }
  writeFileSync(join(dir, 'islands.json'), JSON.stringify(meta, null, 1));
  console.log(`wrote ${meta.islands.length} heightmaps + islands.json to ${dir} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  exportAll({ grid: N, outDir });
}
