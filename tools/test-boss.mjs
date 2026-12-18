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
  return await page.evaluate((n) => {
    const g = window.__game;
    for (let i = 0; i < n; i++) {
      try { g._update(0.05); } catch (e) { console.error('sim err', e && e.stack || e); return 'ERR ' + e; }
    }
    return 'ok';
  }, n);
}
async function killBossNow() {
  return await page.evaluate(() => {
    const g = window.__game;
    const b = g.activeBoss || g.combat.enemies.find(e => e.isBoss && e.alive);
    if (!b) return { none: true };
    let guard = 0;
    while (b.alive && guard++ < 40) b.takeDamage(160, b.pos, { x: 0, z: 0 });
    for (let i = 0; i < 5; i++) g._update(0.05);
    return { bossId: b.bossId, alive: b.alive, stage: g.story.stage, keys: { ...g.story.s.keys }, gold: g.state.gold, activeBoss: !!g.activeBoss };
  });
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue(); });
  await sim(2);

  // Enter keys stage
  await page.evaluate(() => { const g = window.__game; g.story.setStage('keys'); g.ui.hideBanner(); });

  // ---- Lord 1: rotten_fort (rotten) ----
  const l1 = await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getIslandById('rotten_fort');
    const sp = isl.arenaGroup.userData.bossSpawn;
    // stand inside arena circle, 8m from spawn, facing spawn
    const dx = isl.arena.x - sp.x, dz = isl.arena.z - sp.z;
    const dl = Math.hypot(dx, dz) || 1;
    const px = sp.x + dx / dl * 7, pz = sp.z + dz / dl * 7;
    g.player.placeOnLand(px, pz, Math.atan2(-(sp.x - px), -(sp.z - pz)));
    for (let i = 0; i < 6; i++) g._update(0.05);
    const b = g.activeBoss;
    return {
      island: isl.name, arena: { x: +isl.arena.x.toFixed(1), y: +isl.arena.y.toFixed(1), r: isl.arena.r },
      playerY: +g.player.pos.y.toFixed(1),
      boss: b ? { id: b.bossId, name: isl.boss.name, hp: b.hp, max: b.maxHp, pos: b.pos.toArray().map(v => +v.toFixed(1)), alive: b.alive } : null,
      stage: g.story.stage,
    };
  });
  console.log('lord1 spawn:', JSON.stringify(l1));
  await frames(2);
  await page.screenshot({ path: `${OUT}/40-boss1.png` });

  // hit player once? simulate a few more frames & check boss bar in HUD
  await sim(6);
  console.log('bossbar visible:', await page.evaluate(() => ({ hidden: document.getElementById('boss-bar').classList.contains('hidden'), name: document.getElementById('boss-name').textContent, phase: document.getElementById('boss-phase').textContent })));
  await frames(1);
  await page.screenshot({ path: `${OUT}/41-boss1-close.png` });
  console.log('kill lord1:', JSON.stringify(await killBossNow()));
  await frames(1);
  await page.screenshot({ path: `${OUT}/42-key1.png` });

  // ---- Lord 2: ashen_peak (ashen) ----
  console.log('spawn lord2:', await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getIslandById('ashen_peak');
    const sp = isl.arenaGroup.userData.bossSpawn;
    g.player.placeOnLand(sp.x + 3, sp.z + 3);
    g.player.hp = g.player.maxHp; g.player.invuln = 2;
    for (let i = 0; i < 4; i++) g._update(0.05);
    return g.activeBoss ? { id: g.activeBoss.bossId, hp: g.activeBoss.hp } : null;
  }));
  console.log('kill lord2:', JSON.stringify(await killBossNow()));

  // ---- Lord 3: sunken_temple (temple) ----
  console.log('spawn lord3:', await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getIslandById('sunken_temple');
    const sp = isl.arenaGroup.userData.bossSpawn;
    g.player.placeOnLand(sp.x + 3, sp.z + 3);
    g.player.hp = g.player.maxHp; g.player.invuln = 2;
    for (let i = 0; i < 4; i++) g._update(0.05);
    return g.activeBoss ? { id: g.activeBoss.bossId, hp: g.activeBoss.hp } : null;
  }));
  console.log('kill lord3:', JSON.stringify(await killBossNow()));
  await frames(2);
  await page.screenshot({ path: `${OUT}/43-allkeys.png` });
  console.log('state after 3 keys:', await page.evaluate(() => ({ stage: window.__game.story.stage, keys: window.__game.story.s.keys, boss: !!window.__game.activeBoss })));

  // ---- Tomb ----
  const tomb = await page.evaluate(() => {
    const g = window.__game;
    const tp = g.story.tombPosition();
    g.player.placeOnLand(tp.x + 1.5, tp.z + 1.5);
    g.player.hp = g.player.maxHp; g.player.invuln = 5;
    g.ui.hideBanner();
    for (let i = 0; i < 3; i++) g._update(0.05);
    const hint1 = g._hint ? { ...g._hint } : null;
    g._eDown = true; g._ePressed = true;
    let mid = null;
    for (let i = 0; i < 50; i++) { g._update(0.05); if (i === 15) mid = g._hint ? { ...g._hint } : null; }
    g._eDown = false;
    return { tp, hint1, mid, stage: g.story.stage };
  });
  console.log('tomb:', JSON.stringify(tomb));
  await frames(2);
  await page.screenshot({ path: `${OUT}/44-after-tomb.png` });

  // ---- Final boss ----
  const f1 = await page.evaluate(() => {
    const g = window.__game;
    const isl = g.world.getIslandById('skull_island');
    const sp = isl.arenaGroup.userData.bossSpawn;
    const dx = isl.arena.x - sp.x, dz = isl.arena.z - sp.z;
    const dl = Math.hypot(dx, dz) || 1;
    const px = sp.x + dx / dl * 8, pz = sp.z + dz / dl * 8;
    g.player.placeOnLand(px, pz, Math.atan2(-(sp.x - px), -(sp.z - pz)));
    g.player.hp = g.player.maxHp; g.player.invuln = 999; g.player.rum = 3;
    g.ui.hideBanner();
    // wait finalDelay + spawn
    for (let i = 0; i < 60 && !g.activeBoss; i++) g._update(0.05);
    const b = g.activeBoss;
    return {
      stage: g.story.stage, delay: g.skeletonManager.finalDelay,
      boss: b ? { id: b.bossId, name: isl.boss.name, hp: b.hp, max: b.maxHp, scale: b.scale, phase: b.phase } : null,
      hudBoss: document.getElementById('boss-name').textContent,
    };
  });
  console.log('final spawn:', JSON.stringify(f1));
  await frames(2);
  await page.screenshot({ path: `${OUT}/45-final-boss.png` });

  // Phase II
  const f2 = await page.evaluate(() => {
    const g = window.__game, b = g.activeBoss;
    if (b) { while (b.hp > b.maxHp * 0.4) b.takeDamage(120, b.pos, { x: 0, z: 0 }); }
    for (let i = 0; i < 3; i++) g._update(0.05);
    return { hp: b ? b.hp : 0, max: b ? b.maxHp : 0 };
  });
  console.log('final phase2:', f2);
  await frames(2);
  await page.screenshot({ path: `${OUT}/46-final-phase2.png` });
  console.log('kill final:', JSON.stringify(await killBossNow()));
  await frames(2);
  await page.screenshot({ path: `${OUT}/47-final-dead-banner.png` });

  // wait for ending timer
  const ending = await page.evaluate(() => {
    const g = window.__game;
    for (let i = 0; i < 80 && g.ui.currentScreen !== 'ending'; i++) g._update(0.05);
    return { screen: g.ui.currentScreen, stage: g.story.stage, endingHidden: document.getElementById('screen-ending').classList.contains('hidden'), saveEnabled: g._saveEnabled };
  });
  console.log('ending:', ending);
  await frames(3);
  await page.screenshot({ path: `${OUT}/48-ending.png` });

  await page.click('#btn-ending-continue');
  await frames(3);
  console.log('after dismiss:', await page.evaluate(() => ({ screen: window.__game.ui.currentScreen, stage: window.__game.story.stage, objective: window.__game.currentObjective?.title, pause: window.__game.isPaused })));
  await page.screenshot({ path: `${OUT}/49-free.png` });
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/99-error.png` }); } catch {}
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 25).join('\n'));
  await browser.close();
}
