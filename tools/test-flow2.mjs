import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page } = await launch();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));

const frames = (n = 2) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const tick = () => { if (++i >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);
const shot = async (name) => { await frames(2); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sim = (n) => page.evaluate((n) => {
  const g = window.__game;
  for (let i = 0; i < n; i++) {
    try { g._update(0.05); } catch (e) { return 'ERR ' + (e.stack || e); }
  }
  return 'ok';
}, n);

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'low'; g.applySettings(false);
    g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue();
    g.state.gold = 1000;
  });

  // ======================= A. TREASURE DIG =======================
  const digInit = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getIslandById('black_sand');
    g.contracts.c.active.push({ id: 't_test1', type: 'treasure', fromBoardId: 'black_sand', targetIslandId: 'black_sand', digIndex: 0, reward: 300, title: 'Клад на Чёрной Отмели', short: 'Выкопать клад: Чёрная Отмель', progress: 0, stage: 0 });
    g.ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    const ds = isl.digSpots[0];
    g.player.invuln = 999;
    g.player.placeOnLand(ds.x + 1.1, ds.z + 0.7, 0.4);
    for (let i = 0; i < 3; i++) g._update(0.05);
    return { hint: g._hint, ds, gold: g.state.gold, playerY: +g.player.pos.y.toFixed(2) };
  });
  console.log('A1 dig hint:', JSON.stringify(digInit));
  const dig = await page.evaluate(() => {
    const g = window.__game;
    g._eDown = true; g._ePressed = false;
    const log = [];
    for (let i = 0; i < 70; i++) {
      g._update(0.05);
      if (i === 10) log.push({ i, hint: g._hint, gold: g.state.gold });
      if (g.contracts.c.active.length === 0) { log.push({ doneAt: i, dt: (i + 1) * 0.05 }); break; }
    }
    g._eDown = false;
    for (let i = 0; i < 20; i++) g._update(0.05);
    return { log, gold: g.state.gold, chests: (g._chests || []).length, contractsCompleted: g.contracts.c.completed, stats: g.state.stats, hintAfter: g._hint };
  });
  console.log('A2 dig result:', JSON.stringify(dig));
  await shot('50-loot-chest');

  // ======================= B. DELIVERY =======================
  const pick = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getIslandById('black_sand');
    g.contracts.c.active.push({ id: 'd_test1', type: 'delivery', fromBoardId: 'black_sand', targetIslandId: 'quiet_cove', reward: 400, title: 'Груз: Чёрная Отмель → Тихая Бухта', short: 'Доставить ящик: Чёрная Отмель → Тихая Бухта', progress: 0, stage: 0 });
    const c = isl.hub.crate;
    g._clearChests();
    g.player.placeOnLand(c.x + 1.0, c.z + 0.8, 0.4);
    for (let i = 0; i < 3; i++) g._update(0.05);
    const hint = g._hint ? { ...g._hint } : null;
    g._ePressed = true; g._eDown = true;
    for (let i = 0; i < 3; i++) g._update(0.05);
    g._eDown = false;
    return { hint, carrying: g._carrying, carryVisible: g._carryCrate?.visible, stage: g.contracts.c.active[0]?.stage, hint2: g._hint, gold: g.state.gold };
  });
  console.log('B1 pickup:', JSON.stringify(pick));
  await page.evaluate(() => { const g = window.__game, p = g.player; p.pitch = -0.35; });
  await shot('51-carry-crate');
  const del = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getIslandById('quiet_cove');
    const c = isl.hub.delivery;
    g.player.placeOnLand(c.x + 1.0, c.z + 0.8, 0.4);
    g.player.pitch = -0.05;
    for (let i = 0; i < 3; i++) g._update(0.05);
    const hint = g._hint ? { ...g._hint } : null;
    g._ePressed = true; g._eDown = true;
    for (let i = 0; i < 3; i++) g._update(0.05);
    g._eDown = false;
    return { hint, active: g.contracts.c.active.length, completed: g.contracts.c.completed, gold: g.state.gold, carrying: g._carrying, stats: g.state.stats };
  });
  console.log('B2 delivery:', JSON.stringify(del));
  await shot('52-delivered');

  // ======================= C. HUNT =======================
  const hunt = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getIslandById('black_sand');
    g.contracts.c.active.push({ id: 'h_test1', type: 'hunt', fromBoardId: 'black_sand', targetIslandId: 'black_sand', count: 2, reward: 250, title: 'Зачистка: Чёрная Отмель', short: 'Убить 2 скелетов: Чёрная Отмель', progress: 0, stage: 0 });
    const p = g.player;
    g.player.placeOnLand(isl.hub.spawn.x + 6, isl.hub.spawn.z + 6, 0.3);
    g._clearChests();
    g.skeletonManager.states.length = 0; g.combat.enemies.length = 0;
    const a = g.skeletonManager.spawn({ kind: 'grunt', x: p.pos.x + 2, y: p.pos.y, z: p.pos.z - 2, islandId: 'black_sand', aggro: false });
    const b = g.skeletonManager.spawn({ kind: 'grunt', x: p.pos.x - 2, y: p.pos.y, z: p.pos.z - 2, islandId: 'black_sand', aggro: false });
    const before = { gold: g.state.gold, active: g.contracts.c.active.length };
    let guard = 0;
    while (a.alive && guard++ < 40) a.takeDamage(80, a.pos, { x: 0, z: 0 });
    for (let i = 0; i < 3; i++) g._update(0.05);
    const mid = { progress: g.contracts.c.active[0]?.progress, count: g.contracts.c.active[0]?.count, alive: g.contracts.c.active.length, toast: g.state.gold };
    guard = 0;
    while (b.alive && guard++ < 40) b.takeDamage(80, b.pos, { x: 0, z: 0 });
    for (let i = 0; i < 3; i++) g._update(0.05);
    return { before, mid, after: { gold: g.state.gold, active: g.contracts.c.active.length, completed: g.contracts.c.completed, kills: g.state.stats.skeletonsKilled, goldEarned: g.state.stats.goldEarned } };
  });
  console.log('C hunt:', JSON.stringify(hunt));
  await page.evaluate(() => { const g = window.__game; g.skeletonManager.states.length = 0; g.combat.enemies.length = 0; });

  // ======================= D. SAVE + RELOAD + CONTINUE =======================
  const saved = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getIslandById('black_sand');
    g.state.gold = 5000;
    g.buyUpgrade('sails');
    g.state.gold -= 777;
    g.player.placeOnLand(isl.hub.spawn.x + 1, isl.hub.spawn.z + 1, 0.8);
    for (let i = 0; i < 2; i++) g._update(0.05);
    const ok = g.saveGame(true);
    const raw = JSON.parse(localStorage.getItem('cursed_seas_save_v1'));
    return { ok, gold: g.state.gold, sails: g.state.ship.upgrades.sails, completed: g.contracts.c.completed, savedGold: raw.gold, savedSails: raw.ship?.upgrades?.sails, hasRaw: !!raw, stage: raw.story?.stage, pos: [g.player.pos.x, g.player.pos.z] };
  });
  console.log('D1 saved:', JSON.stringify(saved));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await frames(4);
  const menuInfo = await page.evaluate(() => {
    const g = window.__game;
    return { screen: g.ui.currentScreen, btnDisabled: document.getElementById('btn-continue').disabled, info: document.getElementById('continue-info').textContent, saveInfo: document.getElementById('menu-save-info').textContent.replace(/\s+/g, ' ').trim().slice(0, 160) };
  });
  console.log('D2 menu:', JSON.stringify(menuInfo));
  await page.screenshot({ path: `${OUT}/53-menu-continue.png` });
  await page.click('#btn-continue');
  await frames(3);
  const cont = await page.evaluate(() => {
    const g = window.__game;
    return { screen: g.ui.currentScreen, gold: g.state.gold, sails: g.state.ship.upgrades.sails, completed: g.contracts.c.completed, alive: g.player.alive, hp: g.player.hp, pos: g.player.pos.toArray().map(v => +v.toFixed(1)), shipDocked: g.ship.dockedIsland()?.id, saveEnabled: g._saveEnabled, panel: g.ui.currentPanel };
  });
  console.log('D3 continued:', JSON.stringify(cont));
  await page.screenshot({ path: `${OUT}/54-continued.png` });

  // ======================= E. PAUSE, FREEZE, SETTINGS, CONTROLS =======================
  const freezeCheck = await page.evaluate(() => { const g = window.__game; return { playTime: g.state.playTime, elapsed: g.elapsed, shipX: g.ship.x }; });
  await page.keyboard.press('Escape');
  await frames(4);
  const paused = await page.evaluate(() => { const g = window.__game; return { panel: g.ui.currentPanel, panelPaused: g._panelPaused, playTime: g.state.playTime, elapsed: g.elapsed, shipX: g.ship.x, locked: !!document.pointerLockElement }; });
  console.log('E1 pause (frozen?):', JSON.stringify({ before: freezeCheck, after: paused }));
  await page.screenshot({ path: `${OUT}/55-pause.png` });
  await page.click('[data-action="pause-settings"]');
  await frames(2);
  console.log('E2 settings panel:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, inputs: [...document.querySelectorAll('#panel-card [data-setting]')].map(el => el.dataset.setting + ':' + el.type) })));
  await page.screenshot({ path: `${OUT}/56-settings.png` });
  const fovChange = await page.evaluate(() => {
    const g = window.__game;
    const el = document.querySelector('#panel-card [data-setting="fov"]');
    el.value = '92'; el.dispatchEvent(new Event('input', { bubbles: true }));
    const set = JSON.parse(localStorage.getItem('cursed_seas_settings_v1') || 'null');
    return { fov: g.settings.fov, camFov: +g.camera.fov.toFixed(1), savedFov: set?.fov };
  });
  console.log('E3 fov change:', JSON.stringify(fovChange));
  await page.click('[data-action="reset-settings"]');
  await frames(1);
  const fovReset = await page.evaluate(() => { const g = window.__game; return { fov: g.settings.fov, camFov: +g.camera.fov.toFixed(1), quality: g.settings.quality }; });
  console.log('E4 reset settings:', JSON.stringify(fovReset));
  // restore low quality for further screenshots
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); });
  await page.click('[data-action="back"]');
  await frames(2);
  console.log('E5 back to pause:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, panelPaused: window.__game._panelPaused })));
  await page.click('[data-action="pause-controls"]');
  await frames(2);
  console.log('E6 controls:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, rows: document.querySelectorAll('#panel-card .key-row, #panel-card .ctrl-row, #panel-card li').length })));
  await page.screenshot({ path: `${OUT}/57-controls.png` });
  await page.click('[data-action="back"]');
  await frames(2);
  await page.click('[data-action="pause-resume"]');
  await frames(3);
  const resumed = await page.evaluate(() => { const g = window.__game; return { panel: g.ui.currentPanel, panelPaused: g._panelPaused, screen: g.ui.currentScreen, alive: g.player.alive }; });
  console.log('E7 resumed:', JSON.stringify(resumed));
  await sim(3);
  console.log('E8 sim advancing after resume:', await page.evaluate(() => { const g = window.__game; return { elapsed: +g.elapsed.toFixed(2), playTime: +(g.state.playTime || 0).toFixed(2) }; }));

  // ======================= F. POINTER LOCK LOSS -> PAUSE =======================
  await page.mouse.click(640, 300);
  await frames(2);
  const lock1 = await page.evaluate(() => ({ locked: document.pointerLockElement === window.__game.canvas, panel: window.__game.ui.currentPanel }));
  console.log('F1 after canvas click (lock):', JSON.stringify(lock1));
  if (lock1.locked) {
    await page.evaluate(() => document.exitPointerLock());
    await frames(3);
    const lockLost = await page.evaluate(() => ({ locked: !!document.pointerLockElement, panel: window.__game.ui.currentPanel, panelPaused: window.__game._panelPaused }));
    console.log('F2 after lock lost:', JSON.stringify(lockLost));
    await shot('58-lock-lost-pause');
    if (lockLost.panel === 'pause') { await page.click('[data-action="pause-resume"]'); await frames(3); }
  }

  // ======================= G. RETURN TO MENU + MENU PANELS + NEW GAME CONFIRM =======================
  await page.evaluate(() => { const g = window.__game; if (!g.ui.currentPanel) g.pauseGame(); });
  await frames(2);
  await page.click('[data-action="pause-menu"]');
  await frames(2);
  console.log('G1 confirm exit:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, title: document.querySelector('#panel-card h2, #panel-card .panel-title')?.textContent })));
  await shot('59-confirm-exit');
  await page.click('[data-action="confirm-no"]');
  await frames(2);
  console.log('G2 confirm-no back to pause:', await page.evaluate(() => window.__game.ui.currentPanel));
  await page.click('[data-action="pause-menu"]');
  await frames(2);
  await page.click('[data-action="confirm-yes"]');
  await frames(4);
  console.log('G3 menu after exit:', await page.evaluate(() => { const g = window.__game; return { screen: g.ui.currentScreen, panel: g.ui.currentPanel, hasSave: g.getMenuInfo().hasSave, btnDisabled: document.getElementById('btn-continue').disabled, gold: g.getMenuInfo().gold }; }));
  await page.screenshot({ path: `${OUT}/60-menu-after-exit.png` });

  for (const [btn, name, cap] of [['#btn-settings', 'settings', '61-menu-settings'], ['#btn-controls', 'controls', '62-menu-controls'], ['#btn-about', 'about', '63-menu-about']]) {
    await page.click(btn);
    await frames(2);
    console.log(`G4 ${name}:`, await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, len: document.getElementById('panel-card')?.innerText.length })));
    await page.screenshot({ path: `${OUT}/${cap}.png` });
    await page.click('[data-action="back"]');
    await frames(2);
    console.log(`G4 ${name} closed:`, await page.evaluate(() => window.__game.ui.currentPanel));
  }

  // new game with existing save -> confirm
  await page.click('#btn-new');
  await frames(2);
  console.log('G5 new game confirm:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, hasSave: window.__game.getMenuInfo().hasSave })));
  await page.screenshot({ path: `${OUT}/64-confirm-newgame.png` });
  await page.click('[data-action="confirm-no"]');
  await frames(2);
  console.log('G6 confirm-no:', await page.evaluate(() => ({ screen: window.__game.ui.currentScreen, panel: window.__game.ui.currentPanel, hasSave: window.__game.getMenuInfo().hasSave })));
  await page.click('#btn-new');
  await frames(2);
  await page.click('[data-action="confirm-yes"]');
  await frames(2);
  console.log('G7 fresh game:', await page.evaluate(() => { const g = window.__game; return { screen: g.ui.currentScreen, hasSave: g.getMenuInfo().hasSave, saveRaw: !!localStorage.getItem('cursed_seas_save_v1'), gold: g.state.gold, stage: g.state.story.stage, alive: g.player.alive }; }));
  await page.screenshot({ path: `${OUT}/65-fresh-prologue.png` });
  await page.click('#btn-prologue-skip');
  await frames(3);
  console.log('G8 skip prologue:', await page.evaluate(() => { const g = window.__game; return { screen: g.ui.currentScreen, stage: g.state.story.stage, alive: g.player.alive, hasSave: g.getMenuInfo().hasSave }; }));
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/99-error.png` }); } catch {}
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 20).join('\n') || '(none)');
  await browser.close();
}
