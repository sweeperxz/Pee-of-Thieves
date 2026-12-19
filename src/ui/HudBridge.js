import { clamp, wrapAngle, bearingFromDir } from '../core/utils.js';

const CONTRACT_COLORS = { hunt: '#ff8a7a', treasure: '#f6d98a', delivery: '#5fe6da' };
function contractColor(type) { return CONTRACT_COLORS[type] || '#ffd166'; }

// ---------------------------------------------------------------------------
// Per-frame HUD / markers / compass / beacon / island discovery bridge.
// ---------------------------------------------------------------------------
export function updateGameHud(game, dt) {
  const ui = game.ui;
  if (!ui || !game.state || ui.currentScreen !== 'game') return;
  const world = game.world, p = game.player, ship = game.ship, sky = game.sky;
  const story = game.story, contracts = game.contracts, st = game.state;
  const wind = game.wind;
  const px = p.pos.x, pz = p.pos.z;

  // ---- Island discovery banners ----
  let discoveredNow = false;
  for (const isl of world.islands) {
    if (st.discovered[isl.id]) continue;
    if (Math.hypot(px - isl.cx, pz - isl.cz) < isl.R + 95) {
      st.discovered[isl.id] = true;
      discoveredNow = true;
      const icon = isl.outpost ? '⚓' : (isl.boss ? '💀' : '🏝');
      ui.banner(isl.name, isl.epithet || '', { icon });
      game.audio?.play('quest');
    }
  }
  if (discoveredNow) game.saveGame();

  // ---- Objective & contracts ----
  const objRaw = game.currentObjective;
  const distXZ = (x, z) => Math.hypot(px - x, pz - z);
  const objective = objRaw ? { ...objRaw, dist: objRaw.pos ? distXZ(objRaw.pos.x, objRaw.pos.z) : null } : null;

  const entries = contracts.entries();
  const hudContracts = entries.map((e) => ({
    id: e.id,
    title: e.title,
    type: e.type,
    progress: e.progress,
    dist: distXZ(e.pos.x, e.pos.z),
  }));

  // ---- Compass markers ----
  const compass = [];
  if (objRaw && objRaw.pos) {
    compass.push({ bearing: bearingFromDir(objRaw.pos.x - px, objRaw.pos.z - pz), color: objRaw.color || '#ffd166' });
  }
  for (const e of entries) {
    compass.push({ bearing: bearingFromDir(e.pos.x - px, e.pos.z - pz), color: contractColor(e.type) });
  }
  const boss = game.activeBoss && game.activeBoss.alive && !game.activeBoss.removed ? game.activeBoss : null;
  if (boss) {
    compass.push({ bearing: bearingFromDir(boss.pos.x - px, boss.pos.z - pz), color: '#ff5a48' });
  }

  // ---- World-space markers ----
  const markers = [];
  if (objRaw && objRaw.pos) {
    markers.push({
      id: 'story', pos: objRaw.pos, label: objRaw.short || objRaw.title,
      color: objRaw.color || '#ffd166', primary: true, boss: false,
      dist: distXZ(objRaw.pos.x, objRaw.pos.z), maxDist: 900,
    });
  }
  for (const e of entries) {
    markers.push({
      id: 'c:' + e.id, pos: e.pos, label: e.title,
      color: contractColor(e.type), primary: false, boss: false,
      dist: distXZ(e.pos.x, e.pos.z), maxDist: 560,
    });
  }
  let bossBar = null;
  if (boss) {
    const isl = world.getIslandById(boss.homeIsland);
    const def = isl && isl.boss;
    const frac = clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1);
    let phase;
    if (boss.bossId === 'final') phase = frac < 0.45 ? 'Фаза II' : 'Фаза I';
    else phase = frac > 0.66 ? 'Фаза I' : frac > 0.33 ? 'Фаза II' : 'Фаза III';
    bossBar = {
      name: def?.name || boss.bossName || 'Владыка Костей',
      title: def?.title || 'Владыка Костей',
      phase,
      hpFrac: frac,
      color: def?.aura || '#ff5533',
    };
    markers.push({
      id: 'boss', pos: { x: boss.pos.x, y: boss.pos.y + 2.7 * (boss.scale || 1), z: boss.pos.z },
      label: def?.name || 'Владыка', color: def?.aura || '#ff5533',
      primary: false, boss: true,
      dist: distXZ(boss.pos.x, boss.pos.z), maxDist: 400,
    });
  }

  // ---- Beacon: story target first, then nearest tracked contract ----
  let beacon = null;
  if (objRaw && objRaw.pos) {
    beacon = { pos: objRaw.pos, color: objRaw.color || '#ffd166' };
  } else {
    const tr = contracts.tracked(p.pos);
    if (tr) beacon = { pos: tr.pos, color: contractColor(tr.type) };
  }
  if (beacon) world.setBeacon(beacon.pos, beacon.color, true);
  else world.setBeacon(null, '#ffd166', false);

  // ---- Nearby enemies & nameplates ----
  let enemiesNear = 0;
  const plateCandidates = [];
  for (const e of game.combat.enemies) {
    if (!e.alive || e.removed) continue;
    const dx = e.pos.x - px, dz = e.pos.z - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 < 26 * 26) enemiesNear++;
    if (!e.isBoss && d2 < 28 * 28) plateCandidates.push({ e, d2 });
  }
  plateCandidates.sort((a, b) => a.d2 - b.d2);
  const enemyPlates = [];
  for (let i = 0; i < plateCandidates.length && i < 5; i++) {
    const e = plateCandidates[i].e;
    enemyPlates.push({
      e,
      kind: e.kind,
      pos: { x: e.pos.x, y: e.pos.y + 2.05 * (e.scale || 1), z: e.pos.z },
      label: e.name || (e.kind === 'gunner' ? 'Скелет-мушкетёр' : 'Скелет-пират'),
      hpFrac: clamp(e.hp / Math.max(1, e.maxHp), 0, 1),
      dist: Math.sqrt(plateCandidates[i].d2),
    });
  }

  // ---- Underwater ----
  const eye = p.eyePos;
  let underwater = false;
  if (p.alive) {
    try { underwater = eye.y < ship.waterYAt(eye.x, eye.z) - 0.05; } catch (e) { underwater = false; }
  }

  // ---- Heading & wind (compass) ----
  const heading = bearingFromDir(p.forwardDir.x, p.forwardDir.z);
  const windFrom = wrapAngle(wind.windAngle + Math.PI);

  const d = {
    gold: st.gold | 0,
    time: sky.time,
    night: sky.night,
    keys: story.s.keys,
    objective,
    contracts: hudContracts,
    heading,
    windFrom,
    windSpeed: 3 + wind.windStrength * 8,
    windStrength: wind.windStrength,
    windEff: ship.sailEff,
    sailing: ship.sailAmount > 0.02,
    markers: compass,
    boss: bossBar,
    hp: p.hp, maxHp: p.maxHp,
    rum: p.rum, maxRum: p.maxRum,
    alive: p.alive,
    hurtFlash: p.hurtFlash || 0,
    curse: clamp(Number(p.curse) || 0, 0, 1),
    underwater,
    weapon: game.weaponSystem.getHudState(),
    mode: p.mode,
    helmStation: p.helmStation || 'wheel',
    enemiesNear,
    hint: game._hint || null,
    ship: {
      hp: ship.hp,
      maxHp: ship.maxHp,
      sailAmount: ship.sailAmount,
      sailTarget: ship.sailTarget,
      speedKnots: Math.abs(ship.speed) * 1.944,
      sailEff: ship.sailEff,
      rudderAngle: ship.rudderAngle,
      anchorT: ship.anchorT || 0,
      anchorDown: !!ship.anchorDown,
      anchorMoving: !!ship.anchorMoving,
    },
  };

  // Make sure the camera matrices are fresh for marker projection.
  game.camera.updateMatrixWorld();
  game.camera.matrixWorldInverse.copy(game.camera.matrixWorld).invert();
  ui.updateMarkers(game.camera, markers);
  ui.updateEnemyPlates?.(game.camera, enemyPlates);
  ui.updateHUD(dt, d);
}
