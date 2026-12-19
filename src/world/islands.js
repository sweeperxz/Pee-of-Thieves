import {
  TAU, clamp, lerp, smoothstep, dirFromBearing, yawFromBearing,
  fbm2D, snoise2D, hash2,
} from '../core/utils.js';

export const ISLAND_DEFS = [
  {
    id: 'black_sand', name: 'Чёрная Отмель', epithet: 'Пристань проклятых',
    cx: -260, cz: 380, R: 98, seed: 11, biome: 'black_sand', peak: 13, dockAngle: 0.62,
    outpost: true, boss: null, camps: 0, story: true,
  },
  {
    id: 'quiet_cove', name: 'Тихая Бухта', epithet: 'Уютное убежище',
    cx: 290, cz: 500, R: 108, seed: 23, biome: 'lush', peak: 19, dockAngle: 5.70,
    outpost: true, boss: null, camps: 0,
  },
  {
    id: 'rotten_fort', name: 'Гнилой Форт', epithet: 'Владения Капитана Гнилого Зуба',
    cx: -650, cz: -50, R: 124, seed: 37, biome: 'swamp', peak: 17, dockAngle: 1.49,
    outpost: false, camps: 2, forts: true,
    boss: {
      id: 'rotten', name: 'Капитан Гнилой Зуб', title: 'Владыка Костей Гнили',
      hp: 520, scale: 1.32, keyName: 'Ключ Гнили', keyColor: '#9be36b',
      lore: 'Его команда гнила заживо, но он всё ещё ждёт достойного соперника.',
      eye: '#b6ff4a', aura: '#7bd83a',
    },
  },
  {
    id: 'ashen_peak', name: 'Пепельный Пик', epithet: 'Обитель Владыки Угля',
    cx: 660, cz: -90, R: 136, seed: 41, biome: 'volcanic', peak: 52, dockAngle: 4.54,
    outpost: false, camps: 2, volcano: true,
    boss: {
      id: 'ashen', name: 'Владыка Уголь', title: 'Владыка Костей Пепла',
      hp: 650, scale: 1.42, keyName: 'Ключ Пепла', keyColor: '#ff9a3c',
      lore: 'Он сгорел в огне собственной кузни — и восстал из пепла, чтобы жечь чужие паруса.',
      eye: '#ff7a1a', aura: '#ff6a1f',
    },
  },
  {
    id: 'sunken_temple', name: 'Затонувший Храм', epithet: 'Жрица Топей не спит',
    cx: 10, cz: -470, R: 120, seed: 53, biome: 'cursed', peak: 26, dockAngle: 3.08,
    outpost: false, camps: 2, temple: true,
    boss: {
      id: 'temple', name: 'Жрица Топей', title: 'Владыка Костей Глубин',
      hp: 580, scale: 1.3, keyName: 'Ключ Глубин', keyColor: '#4be8d6',
      lore: 'Её песни слышны в тумане. Тот, кто подойдёт слишком близко, останется слушать навсегда.',
      eye: '#3dffe2', aura: '#2de0d0',
    },
  },
  {
    id: 'skull_island', name: 'Остров Черепа', epithet: 'Могила Костяного Когтя',
    cx: 0, cz: -1090, R: 142, seed: 67, biome: 'skull', peak: 38, dockAngle: 3.14,
    outpost: false, camps: 2, final: true, tomb: true,
    boss: {
      id: 'final', name: 'Адмирал Костяной Коготь', title: 'Проклятие Проклятых Морей',
      hp: 1350, scale: 1.62, keyName: null,
      lore: 'Тот, кто забрал твою команду, твой корабль и твою жизнь. Пора вернуть долг.',
      eye: '#ff3b30', aura: '#ff2d2d',
    },
  },
  {
    id: 'blood_reef', name: 'Кровавый Риф', epithet: 'Кладбище кораблей',
    cx: -980, cz: 620, R: 78, seed: 71, biome: 'rocky', peak: 15, dockAngle: 0.98,
    outpost: false, camps: 2,
  },
  {
    id: 'emerald_atoll', name: 'Изумрудный Атолл', epithet: 'Жемчужина южных морей',
    cx: 960, cz: 640, R: 96, seed: 83, biome: 'lush', peak: 12, dockAngle: 5.35,
    outpost: false, camps: 2,
  },
  {
    id: 'outcast_lighthouse', name: 'Маяк Изгоя', epithet: 'Свет для заблудших',
    cx: -960, cz: -640, R: 92, seed: 97, biome: 'rocky', peak: 27, dockAngle: 2.18,
    outpost: false, camps: 2, lighthouse: true,
  },
  {
    id: 'frost_fang', name: 'Ледяной Клык', epithet: 'Холодная смерть',
    cx: 950, cz: -740, R: 106, seed: 103, biome: 'frost', peak: 34, dockAngle: 4.05,
    outpost: false, camps: 3,
  },
];

export const BIOME_COLORS = {
  black_sand: { sand: '#8a7c6a', wet: '#4f473d', grass: '#55753c', grass2: '#6e8746', rock: '#5a564f', peak: '#77726a', path: '#7c6c55' },
  lush: { sand: '#e3cd98', wet: '#b39d6e', grass: '#4f8a35', grass2: '#6f9d43', rock: '#7b766b', peak: '#968f82', path: '#a98f67' },
  swamp: { sand: '#9d987a', wet: '#6c6a52', grass: '#52633b', grass2: '#3c4c2e', rock: '#585b54', peak: '#73766e', path: '#6f624c' },
  volcanic: { sand: '#3c3632', wet: '#27221f', grass: '#4a4737', grass2: '#36362d', rock: '#3b3835', peak: '#5b534d', path: '#4a413b' },
  cursed: { sand: '#b2a479', wet: '#7d7458', grass: '#3f6f5f', grass2: '#2e564c', rock: '#465855', peak: '#63756e', path: '#6e6a55' },
  skull: { sand: '#7b746c', wet: '#4d4844', grass: '#4b4a42', grass2: '#3b3a36', rock: '#34302f', peak: '#66605c', path: '#5e5853' },
  rocky: { sand: '#c9b58b', wet: '#9a8762', grass: '#5d7d49', grass2: '#789151', rock: '#77736a', peak: '#9a9488', path: '#9c8968' },
  frost: { sand: '#cfd8dc', wet: '#98a6ad', grass: '#8fa199', grass2: '#b1c0bc', rock: '#6d7a86', peak: '#eef4f8', path: '#a9b4b8' },
};

export const HOSTILE_ISLAND_IDS = ISLAND_DEFS.filter(d => !d.outpost).map(d => d.id);

// Terrain character per biome. All features live in rawHeight so CPU heightAt
// and a future Blender mesh built from the same formula stay in sync.
const TERRAIN_CFG = {
  black_sand: { dune: 0.22, cliff: 0.24, band: 0.17, ridge: 0.55, gully: 0.65, shoreRock: 0.10, rough: 0.95, asym: 0.16, peaks: 2 },
  lush:       { dune: 0.24, cliff: 0.24, band: 0.18, ridge: 0.55, gully: 0.85, shoreRock: 0.10, rough: 1.00, asym: 0.17, peaks: 2 },
  swamp:      { dune: 0.16, cliff: 0.30, band: 0.19, ridge: 0.60, gully: 0.95, shoreRock: 0.04, rough: 1.00, asym: 0.19, peaks: 2 },
  volcanic:   { dune: 0.14, cliff: 0.62, band: 0.12, ridge: 0.95, gully: 0.80, shoreRock: 0.95, rough: 1.35, asym: 0.20, peaks: 3 },
  cursed:     { dune: 0.18, cliff: 0.38, band: 0.17, ridge: 0.70, gully: 0.88, shoreRock: 0.28, rough: 1.05, asym: 0.18, peaks: 3 },
  skull:      { dune: 0.16, cliff: 0.70, band: 0.14, ridge: 0.95, gully: 0.78, shoreRock: 0.95, rough: 1.18, asym: 0.16, peaks: 4 },
  rocky:      { dune: 0.16, cliff: 0.68, band: 0.16, ridge: 0.92, gully: 0.75, shoreRock: 1.00, rough: 1.08, asym: 0.20, peaks: 3 },
  frost:      { dune: 0.15, cliff: 0.76, band: 0.14, ridge: 1.00, gully: 0.72, shoreRock: 0.95, rough: 1.12, asym: 0.16, peaks: 4 },
};

function makeTerrainCfg(isl) {
  const seed = isl.seed;
  const base = TERRAIN_CFG[isl.biome] || TERRAIN_CFG.lush;
  const soft = isl.outpost;
  const cfg = {
    dune: base.dune,
    cliff: base.cliff * (soft ? 0.55 : 1),
    band: base.band,
    ridge: base.ridge * (soft ? 0.6 : 1),
    gully: base.gully * (soft ? 0.75 : 1),
    shoreRock: base.shoreRock * (soft ? 0.35 : 1),
    rough: base.rough * (soft ? 0.85 : 1),
    asym: base.asym * (soft ? 0.6 : 1),
    peaks: [],
  };
  const addPeak = (ang, rad, sigR, sigT, amp) => {
    cfg.peaks.push({
      x: Math.sin(ang) * rad, z: -Math.cos(ang) * rad,
      sr: Math.sin(ang), cr: Math.cos(ang),
      ir2: 1 / (sigR * sigR), it2: 1 / (sigT * sigT), amp,
    });
  };
  const h = (i, k) => hash2(seed + i * 17, i + 1, k);
  const biome = isl.biome;
  if (isl.volcano) {
    // uneven crater rim peaks
    for (let i = 0; i < 3; i++) {
      const a = isl.dockAngle + Math.PI + (i - 1) * 1.55 + (h(i, 1) - 0.5) * 0.5;
      addPeak(a, 0.26 + (h(i, 2) - 0.5) * 0.05, 0.11, 0.09, 0.12 + h(i, 3) * 0.06);
    }
  } else if (isl.tomb) {
    // ribs around the central hollow
    for (let i = 0; i < 4; i++) {
      const a = isl.dockAngle + Math.PI * 0.5 + i * (TAU / 4) + (h(i, 1) - 0.5) * 0.35;
      addPeak(a, 0.34 + h(i, 2) * 0.08, 0.17, 0.07, 0.16 + h(i, 3) * 0.05);
    }
  } else if (biome === 'frost') {
    // jagged ice teeth
    for (let i = 0; i < 4; i++) {
      const a = isl.dockAngle + 0.8 + i * (TAU / 4) + (h(i, 1) - 0.5) * 0.5;
      addPeak(a, 0.26 + h(i, 2) * 0.2, 0.14, 0.055 + h(i, 3) * 0.03, 0.2 + h(i, 3) * 0.1);
    }
  } else {
    const count = soft ? 2 : base.peaks;
    const sigScale = soft ? 1.35 : 1;
    for (let i = 0; i < count; i++) {
      const spread = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2.1;
      const a = isl.dockAngle + Math.PI + spread + (h(i, 1) - 0.5) * 0.5;
      const rad = soft ? 0.28 + h(i, 2) * 0.12 : 0.28 + h(i, 2) * 0.2;
      const amp = soft ? 0.10 + h(i, 3) * 0.06 : 0.22 + h(i, 3) * 0.12;
      addPeak(a, rad, (0.16 + h(i, 4) * 0.06) * sigScale, (0.11 + h(i, 4) * 0.05) * sigScale, amp);
    }
  }
  return cfg;
}

function rawHeight(isl, wx, wz) {
  const dx = wx - isl.cx, dz = wz - isl.cz;
  const dist = Math.hypot(dx, dz);
  const d = dist / isl.R;
  if (d > 1.5) return -24.5;
  const ang = Math.atan2(dx, -dz);
  const seed = isl.seed;
  const cfg = isl._tcfg || (isl._tcfg = makeTerrainCfg(isl));
  // irregular shoreline with asymmetric lobes
  const wn = snoise2D(Math.cos(ang) * 1.35 + seed * 0.17, Math.sin(ang) * 1.35 - seed * 0.11, seed + 5);
  const bay = isl.bay ? -isl.bay.amp * Math.exp(-Math.pow((ang - isl.bay.angle) / 0.33, 2)) : 0;
  const lobes = 0.045 * Math.sin(ang * 2 + seed * 1.7) + 0.055 * Math.sin(ang * 3 + seed) + 0.03 * Math.sin(ang * 5 - seed * 2);
  const shoreF = Math.max(0.25, 1 + 0.17 * wn + lobes + 0.7 * bay);
  const dEff = d * shoreF;
  if (dEff >= 1.0) {
    // underwater slope completes by d = 1.5R, matching the heightAt contract
    const dShore = 1 / shoreF;
    const u = clamp((d - dShore) / Math.max(0.04, 1.5 - dShore), 0, 1);
    return -0.03 - 24.5 * smoothstep(0.0, 1.0, u) + 0.25 * Math.sin(dEff * 22 + seed) * smoothstep(0, 0.2, u) * (1 - u);
  }
  const inland = 1 - dEff; // 0 at shoreline, 1 center
  const ux = dx / isl.R, uz = dz / isl.R;
  // fade angular terms at the centre so the terrain stays smooth there
  const da = Math.atan2(Math.sin(ang - isl.dockAngle), Math.cos(ang - isl.dockAngle));
  const dockCalm = lerp(smoothstep(0.22, 0.55, Math.abs(da)), 1, smoothstep(0.36, 0.16, d));

  // gentle beach shelf then rising interior
  let h = 0.03 + 1.45 * smoothstep(0.0, 0.085, inland) + 0.55 * smoothstep(0.06, 0.2, inland);

  // beach dunes (kept out of the waterline crossing so rShore stays stable)
  const duneBand = smoothstep(0.02, 0.055, inland) * smoothstep(0.16, 0.075, inland);
  if (duneBand > 0.001) {
    const dn = fbm2D(ux * 13 + seed * 0.9, uz * 13 - seed * 1.1, seed + 31, 2);
    h += (dn - 0.5) * 2 * cfg.dune * duneBand;
  }

  const n = fbm2D(ux * 3.1 + seed * 0.37, uz * 3.1 - seed * 0.23, seed, 4);
  const n2 = fbm2D(ux * 7.0 - seed * 0.1, uz * 7.0 + seed * 0.4, seed + 19, 3);
  const peak = isl.peak;
  const interiorMask = smoothstep(0.03, 0.3, inland);

  // asymmetric massif: lobes by azimuth + off-centre secondary summits
  const dome = Math.pow(smoothstep(0.09, 0.9, inland), isl.volcano ? 1.05 : 1.32);
  const asym = 1 + cfg.asym * smoothstep(0.0, 0.35, d) * (0.62 * Math.sin(ang * 2 + seed * 1.7) + 0.38 * Math.sin(ang * 3 - seed * 0.9));
  let m = peak * dome * (0.58 + 0.40 * n) * asym;
  for (let i = 0; i < cfg.peaks.length; i++) {
    const pk = cfg.peaks[i];
    const px = ux - pk.x, pz = uz - pk.z;
    const along = px * pk.sr - pz * pk.cr;
    const across = px * pk.cr + pz * pk.sr;
    m += peak * pk.amp * Math.exp(-(along * along * pk.ir2 + across * across * pk.it2));
  }
  // winding crest lines
  const ridgeNet = 1 - Math.abs(2 * n2 - 1);
  m += peak * cfg.ridge * 0.2 * ridgeNet * ridgeNet * smoothstep(0.2, 0.85, inland);

  // cliff bands / terraces on the upland massif
  const cliffMask = smoothstep(0.16, 0.44, inland) * cfg.cliff;
  if (cliffMask > 0.001) {
    const band = Math.max(1.1, peak * cfg.band);
    const q = m / band;
    const qi = Math.floor(q);
    const frac = q - qi;
    const stepped = (qi + smoothstep(0.3, 0.7, frac)) * band;
    m = lerp(m, stepped, cliffMask);
  }

  // crater for volcano / hollow for skull
  if (isl.volcano) {
    const crater = smoothstep(0.23, 0.06, dEff);
    m -= peak * 0.34 * crater * (0.75 + 0.25 * n2);
    // raised rim
    m += peak * 0.10 * Math.exp(-Math.pow((dEff - 0.25) / 0.055, 2));
  }
  if (isl.tomb) {
    m -= 5.5 * smoothstep(0.2, 0.04, dEff);
  }

  const harbor = 0.35 + 0.65 * dockCalm;
  h += m * interiorMask * harbor + (n2 - 0.5) * 1.8 * cfg.rough * smoothstep(0.08, 0.45, inland);

  // erosion gullies & shallow valleys
  const gullyMask = smoothstep(0.18, 0.46, inland) * (0.35 + 0.65 * dockCalm);
  if (gullyMask > 0.001) {
    const ng = fbm2D(ux * 4.4 + seed * 0.61, uz * 4.4 - seed * 0.43, seed + 47, 3);
    const ridgeLine = 1 - Math.abs(2 * ng - 1);
    const gully = ridgeLine * ridgeLine;
    const broad = Math.max(0, 0.5 - ng) * 1.6;
    const depth = Math.min(2.6, (0.55 + peak * 0.045) * cfg.gully);
    h -= (0.68 * gully + 0.32 * broad) * depth * gullyMask;
  }

  // rocky outcrops / boulder ridges along the shore
  if (cfg.shoreRock > 0.01) {
    const rockBand = smoothstep(0.035, 0.085, inland) * smoothstep(0.26, 0.13, inland);
    if (rockBand > 0.001) {
      const rn = fbm2D(ux * 9.0 + seed * 0.83, uz * 9.0 - seed * 0.77, seed + 73, 2);
      const rockNet = 1 - Math.abs(2 * rn - 1);
      const rock = smoothstep(0.55, 0.9, rockNet);
      const amp = Math.min(2.8, 0.9 + peak * 0.045) * cfg.shoreRock;
      h += rock * amp * rockBand * dockCalm;
    }
  }
  return h;
}

function makeIsland(def) {
  const isl = {
    ...def,
    type: 'island',
    flattenSpots: [],
    campSpots: [],
    digSpots: [],
    waveCount: 0,
  };
  Object.defineProperty(isl, '_tcfg', { value: makeTerrainCfg(isl), writable: true });
  const out = dirFromBearing(isl.dockAngle);
  const right = dirFromBearing(isl.dockAngle + Math.PI / 2);
  isl.out = out;
  isl.right = right;

  // shoreline along dock direction (raw, before flattening)
  let rShore = isl.R;
  for (let r = isl.R * 0.55; r < isl.R * 1.32; r += 0.4) {
    const x = isl.cx + out.x * r, z = isl.cz + out.z * r;
    if (rawHeight(isl, x, z) < 0.22) { rShore = r; break; }
  }
  isl.rShore = rShore;
  isl.shorePoint = { x: isl.cx + out.x * rShore, z: isl.cz + out.z * rShore };

  // Plaza + pier
  const plazaDist = rShore - 15.5;
  isl.plaza = {
    x: isl.cx + out.x * plazaDist, z: isl.cz + out.z * plazaDist,
    y: 1.62, r: 12.5,
  };
  isl.flattenSpots.push({ x: isl.plaza.x, z: isl.plaza.z, r0: 11.5, r1: 21, y: 1.62 });
  const pierLen = 30;
  isl.pier = {
    sStart: -7, sEnd: pierLen, halfW: 2.25, y: 1.62,
    origin: { x: isl.shorePoint.x, z: isl.shorePoint.z },
  };
  isl.dockEnd = {
    x: isl.shorePoint.x + out.x * pierLen, z: isl.shorePoint.z + out.z * pierLen, y: 1.62,
  };
  isl.dockMid = {
    x: isl.shorePoint.x + out.x * 12, z: isl.shorePoint.z + out.z * 12, y: 1.62,
  };
  // Ship anchored alongside the pier, bow pointing clockwise along the shore
  const anchorDist = pierLen + 6.6;
  isl.anchor = {
    x: isl.shorePoint.x + out.x * anchorDist,
    z: isl.shorePoint.z + out.z * anchorDist,
    yaw: yawFromBearing(isl.dockAngle + Math.PI / 2),
  };
  isl.hub = {
    board: { x: isl.plaza.x + right.x * 7.2 + out.x * 1.2, z: isl.plaza.z + right.z * 7.2 + out.z * 1.2, y: 1.62 },
    armory: { x: isl.plaza.x - right.x * 7.2 + out.x * 1.2, z: isl.plaza.z - right.z * 7.2 + out.z * 1.2, y: 1.62 },
    shipwright: { x: isl.plaza.x + right.x * 2.8 - out.x * 7.6, z: isl.plaza.z + right.z * 2.8 - out.z * 7.6, y: 1.62 },
    ghost: { x: isl.plaza.x - right.x * 2.6 - out.x * 6.6, z: isl.plaza.z - right.z * 2.6 - out.z * 6.6, y: 1.62 },
    spawn: { x: isl.plaza.x + out.x * 2.0 - right.x * 0.8, z: isl.plaza.z + out.z * 2.0 - right.z * 0.8 },
    crate: { x: isl.plaza.x + right.x * 2.2 + out.x * 4.6, z: isl.plaza.z + right.z * 2.2 + out.z * 4.6, y: 1.62 },
    delivery: { x: isl.plaza.x - out.x * 2.6 + right.x * 3.6, z: isl.plaza.z - out.z * 2.6 + right.z * 3.6, y: 1.62 },
  };
  isl.spawnPoint = { x: isl.hub.spawn.x, z: isl.hub.spawn.z };

  // Arena at the island centre for bosses
  if (isl.boss) {
    const rawC = rawHeight(isl, isl.cx, isl.cz);
    const ah = clamp(rawC, 3.6, 8.2);
    isl.arena = { x: isl.cx, z: isl.cz, y: ah, r: 15.5 };
    isl.flattenSpots.push({ x: isl.cx, z: isl.cz, r0: 15.5, r1: 25, y: ah });
    // a path toward dock stays natural; arena connects
  }

  // Camps
  const campCount = isl.camps || 0;
  const campSpots = [];
  for (let i = 0; i < campCount; i++) {
    const spread = campCount === 1 ? 0 : (i - (campCount - 1) / 2) * 0.95;
    const b = isl.dockAngle + Math.PI + spread + (hash2(isl.seed, i, 7) - 0.5) * 0.3;
    const dir = dirFromBearing(b);
    const dist = isl.R * (0.37 + 0.07 * hash2(isl.seed + 3, i, 11));
    const x = isl.cx + dir.x * dist, z = isl.cz + dir.z * dist;
    const raw = rawHeight(isl, x, z);
    const y = clamp(raw, 2.2, 10.5);
    isl.flattenSpots.push({ x, z, r0: 6.5, r1: 12.5, y });
    campSpots.push({ x, z, y, r: 6.5 });
  }
  isl.campSpots = campSpots;

  // Dig spots (2 per island)
  for (let i = 0; i < 2; i++) {
    const b = isl.dockAngle + (i === 0 ? 1.85 : -1.85) + (hash2(isl.seed, i, 23) - 0.5) * 0.4;
    const dir = dirFromBearing(b);
    const dist = isl.R * (0.42 + i * 0.08);
    let x = isl.cx + dir.x * dist, z = isl.cz + dir.z * dist;
    // keep away from arena
    if (isl.arena) {
      const dx = x - isl.arena.x, dz = z - isl.arena.z, dd = Math.hypot(dx, dz);
      if (dd < isl.arena.r + 8) {
        const f = (isl.arena.r + 10) / Math.max(dd, 1);
        x = isl.arena.x + dx * f; z = isl.arena.z + dz * f;
      }
    }
    isl.digSpots.push({ x, z, r: 2.2 });
  }
  // Lighthouse site
  if (isl.lighthouse) {
    const b = isl.dockAngle + 2.35;
    const dir = dirFromBearing(b);
    const x = isl.cx + dir.x * isl.R * 0.5, z = isl.cz + dir.z * isl.R * 0.5;
    const raw = rawHeight(isl, x, z);
    const y = clamp(raw, 6, 20);
    isl.flattenSpots.push({ x, z, r0: 5.5, r1: 11, y });
    isl.lighthouseSite = { x, z, y };
  }

  // Height function with flattened spots
  isl.rawHeightAt = (wx, wz) => rawHeight(isl, wx, wz);
  isl.heightAt = (wx, wz) => {
    const dx = wx - isl.cx, dz = wz - isl.cz;
    const maxR = isl.R * 1.5;
    if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) return -24.5;
    let h = rawHeight(isl, wx, wz);
    if (h <= -24.4) return -24.5;
    for (let i = 0; i < isl.flattenSpots.length; i++) {
      const s = isl.flattenSpots[i];
      const sx = wx - s.x, sz = wz - s.z;
      const d2 = sx * sx + sz * sz;
      if (d2 < s.r1 * s.r1) {
        const d = Math.sqrt(d2);
        const t = smoothstep(s.r1, s.r0, d);
        h = lerp(h, s.y, t);
      }
    }
    return h;
  };
  return isl;
}

export function createIslands() {
  return ISLAND_DEFS.map(makeIsland);
}

export function getSpawnAngle(isl) {
  return Math.atan2(isl.out.x, isl.out.z);
}

// Convert a point on the island-local pier coords (s along outward, t along right) to world
export function pierPoint(isl, s, t = 0) {
  return {
    x: isl.shorePoint.x + isl.out.x * s + isl.right.x * t,
    z: isl.shorePoint.z + isl.out.z * s + isl.right.z * t,
  };
}

export function pointOnDock(isl, wx, wz, margin = 0.35) {
  const dx = wx - isl.shorePoint.x, dz = wz - isl.shorePoint.z;
  const s = dx * isl.out.x + dz * isl.out.z;
  const t = dx * isl.right.x + dz * isl.right.z;
  if (s >= isl.pier.sStart && s <= isl.pier.sEnd && Math.abs(t) <= isl.pier.halfW) {
    return { on: true, s, t, y: isl.pier.y };
  }
  return { on: false, s, t, y: 0 };
}

export function biomeColorSet(biome) {
  return BIOME_COLORS[biome] || BIOME_COLORS.lush;
}
