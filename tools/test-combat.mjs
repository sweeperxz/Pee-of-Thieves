import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page, logs } = await launch();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

async function frames(n = 2) {
  await page.evaluate((n) => new Promise((res) => {
    let i = 0;
    const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}
async function sim(n) {
  await page.evaluate((n) => {
    const g = window.__game;
    for (let i = 0; i < n; i++) {
      try { g._update(0.05); } catch (e) { console.error('sim err', e && e.stack || e); break; }
    }
  }, n);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue(); });
  await sim(2);

  // ---------------- MELEE ----------------
  const setup = await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getStartIsland();
    g.player.placeOnLand(isl.plaza.x + 6, isl.plaza.z + 6);
    g.player.yaw = 0.3; g.player.pitch = -0.05;
    const p = g.player.pos;
    // spawn two grunts 2.7m in front of facing dir
    const fx = -Math.sin(g.player.yaw), fz = -Math.cos(g.player.yaw);
    const a = g.skeletonManager.spawn({ kind: 'grunt', x: p.x + fx * 2.7 - fz * 0.4, y: p.y, z: p.z + fz * 2.7 + fx * 0.4, yaw: g.player.yaw + Math.PI, islandId: isl.id, aggro: true });
    const b = g.skeletonManager.spawn({ kind: 'gunner', x: p.x + fx * 6 + fz * 1.0, y: p.y, z: p.z + fz * 6 - fx * 1.0, yaw: g.player.yaw + Math.PI, islandId: isl.id, aggro: true });
    g.effects.dust(p.x, p.y, p.z, 0, [0, 0, 0]);
    g._clearChests();
    return { a: a.id ?? 'a', n: g.combat.enemies.length, gold: g.state.gold };
  });
  console.log('spawned:', setup);
  await frames(2);
  await page.screenshot({ path: `${OUT}/30-skeletons.png` });

  const melee = await page.evaluate(() => {
    const g = window.__game, ws = g.weaponSystem, p = g.player;
    const enemy = g.combat.enemies.find(e => e.kind === 'grunt');
    const tgt = () => ({ hp: enemy.hp, alive: enemy.alive, removed: enemy.removed });
    const log = [];
    for (let swing = 0; swing < 5; swing++) {
      // face enemy
      const dx = enemy.pos.x - p.pos.x, dz = enemy.pos.z - p.pos.z;
      p.yaw = Math.atan2(-dx, -dz);
      const ok = ws.trigger();
      for (let i = 0; i < 9; i++) g._update(0.05);
      log.push({ swing, ok, enemy: tgt(), combo: ws.combo, gold: g.state.gold });
      if (!enemy.alive) break;
    }
    g.keys.clear();
    return log;
  });
  console.log('melee:', JSON.stringify(melee));
  await frames(2);
  await page.screenshot({ path: `${OUT}/31-after-melee.png` });

  // ---------------- PISTOL ----------------
  const pistol = await page.evaluate(() => {
    const g = window.__game, ws = g.weaponSystem, p = g.player;
    ws.setWeapon(1, true);
    const gunner = g.combat.enemies.find(e => e.alive && e.kind === 'gunner') || g.combat.enemies.find(e => e.alive);
    if (!gunner) return { none: true };
    // move player 10 m away facing the gunner's chest
    const dx = gunner.pos.x - p.pos.x, dz = gunner.pos.z - p.pos.z;
    const len = Math.hypot(dx, dz);
    p.placeOnLand(gunner.pos.x - dx / len * 10, gunner.pos.z - dz / len * 10, Math.atan2(-dx, -dz));
    // aim at chest (y+1.2)
    const ddy = (gunner.pos.y + 1.25) - (p.eyePos.y);
    p.yaw = Math.atan2(-dx, -dz);
    p.pitch = Math.atan2(ddy, len - 10 + 10) + 0.02;
    p.recoilPitch = 0;
    const before = { hp: gunner.hp, dist: +len.toFixed(1) };
    const ok = ws.trigger();
    for (let i = 0; i < 6; i++) g._update(0.05);
    return { before, ok, after: { hp: gunner.hp, alive: gunner.alive }, cd: +ws.cooldown.toFixed(2), kick: +ws.kick.toFixed(2) };
  });
  console.log('pistol:', JSON.stringify(pistol));
  await frames(2);
  await page.screenshot({ path: `${OUT}/32-pistol.png` });

  // blunderbuss
  const blunder = await page.evaluate(() => {
    const g = window.__game, ws = g.weaponSystem, p = g.player;
    ws.setWeapon(2, true);
    const alive = g.combat.enemies.filter(e => e.alive);
    // spawn fresh grunt 4 m in front
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const sk = g.skeletonManager.spawn({ kind: 'grunt', x: p.pos.x + fx * 4, y: p.pos.y, z: p.pos.z + fz * 4, yaw: p.yaw + Math.PI, islandId: 'black_sand', aggro: true });
    p.pitch = -0.02; p.recoilPitch = 0;
    const ok = ws.trigger();
    for (let i = 0; i < 4; i++) g._update(0.05);
    return { ok, targetHp: sk.hp, alive: sk.alive, aliveEnemies: g.combat.enemies.filter(e => e.alive).length };
  });
  console.log('blunderbuss:', JSON.stringify(blunder));
  await frames(2);
  await page.screenshot({ path: `${OUT}/33-blunder.png` });

  // ---------------- TAKE DAMAGE & DIE ----------------
  const dmg = await page.evaluate(() => {
    const g = window.__game, p = g.player;
    p.invuln = 0;
    const hp0 = p.hp;
    p.takeDamage(30, p.pos, 'melee');
    return { hp0, hp1: p.hp, flash: p.hurtFlash };
  });
  console.log('damage:', dmg);
  await frames(2);
  await page.screenshot({ path: `${OUT}/34-hurt.png` });
  const death = await page.evaluate(() => {
    const g = window.__game, p = g.player;
    p.invuln = 0;
    p.takeDamage(999, p.pos, 'melee');
    for (let i = 0; i < 30; i++) g._update(0.05);
    return { alive: p.alive, screen: g.ui.currentScreen, deathPending: g._deathPending, deaths: g.state.stats.deaths, deadHidden: document.getElementById('screen-dead').classList.contains('hidden') };
  });
  console.log('death:', death);
  await frames(2);
  await page.screenshot({ path: `${OUT}/35-dead.png` });

  // respawn via button
  await page.click('#btn-respawn');
  await frames(3);
  const resp = await page.evaluate(() => {
    const g = window.__game;
    return { screen: g.ui.currentScreen, alive: g.player.alive, hp: g.player.hp, mode: g.player.mode, shipHp: g.ship.hp, panel: g.ui.currentPanel, pos: g.player.pos.toArray().map(v => +v.toFixed(1)) };
  });
  console.log('respawn:', resp);
  await frames(2);
  await page.screenshot({ path: `${OUT}/36-respawn.png` });
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/99-error.png` }); } catch {}
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 25).join('\n'));
  await browser.close();
}
