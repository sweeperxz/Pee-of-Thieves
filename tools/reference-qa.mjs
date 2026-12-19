// Reference-fidelity QA: captures Sea-of-Thieves-reference style screenshots from the actual game
// and reports errors/FPS. Run: GPU_HARDWARE=1 node tools/reference-qa.mjs
import { launch, waitGame, OUT, URL } from './harness.mjs';
import fs from 'node:fs';

const dir = `${OUT}/ref-work`;
fs.mkdirSync(dir, { recursive: true });
const { browser, page } = await launch();
const errors = [];
const failed = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 240)); });
page.on('requestfailed', (r) => failed.push(r.url()));
page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });

const frames = (n = 3) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const t = () => { if (++i >= n) res(); else requestAnimationFrame(t); };
  requestAnimationFrame(t);
}), n);
const shot = async (name) => { await frames(3); await page.screenshot({ path: `${dir}/${name}.png` }); fs.copyFileSync(`${dir}/${name}.png`, `${OUT}/${name}.png`); console.log('shot', name); };

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitGame(page, 240000);
  const meta = await page.evaluate(async () => {
    const g = window.__game;
    if (g.world?.assetsReady) await Promise.race([g.world.assetsReady, new Promise((r) => setTimeout(r, 30000))]);
    return {
      gpu: g.graphics?._hwInfo?.gpu, assets: g.world?.getAssetStats?.(), vanity: typeof g.getVanity,
      panels: ['map', 'board', 'vanity', 'pause'],
    };
  });
  console.log('meta:', JSON.stringify(meta).slice(0, 600));

  await page.evaluate(() => {
    const g = window.__game;
    g.settings.quality = 'high'; g.applySettings(false);
    g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue(); g.ui.hideDead?.();
    for (const isl of g.world.islands) g.state.discovered[isl.id] = true;
    g.player.invuln = 999;
    g.sky.time = 0.74;
    const isl = g.world.getStartIsland();
    g.ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    g.player.mode = 'foot'; g.player.placeAtDockEnd(isl);
    g.player.yaw = Math.atan2(-(isl.plaza.x - isl.dockEnd.x), -(isl.plaza.z - isl.dockEnd.z));
    g.player.pitch = 0.015;
    for (let i = 0; i < 8; i++) g._update(0.05);
    g.ui.hideBanner();
  });
  await shot('refqa-01-outpost-dusk');

  // Outpost plaza / stalls at dusk
  await page.evaluate(() => {
    const g = window.__game; const isl = g.world.getStartIsland();
    g.player.placeAtIsland(isl, 'spawn');
    g.player.yaw = Math.atan2(-(isl.dockEnd.x - isl.plaza.x), -(isl.dockEnd.z - isl.plaza.z));
    g.player.pitch = 0.02;
    for (let i = 0; i < 6; i++) g._update(0.05);
  });
  await shot('refqa-02-plaza-dusk');

  // Map parchment
  await page.evaluate(() => window.__game.ui.openPanel('map'));
  await frames(3);
  await page.screenshot({ path: `${dir}/refqa-03-map.png` });
  console.log('shot refqa-03-map');
  await page.evaluate(() => window.__game.ui.closePanel());

  // Voyage board
  await page.evaluate(() => { const g = window.__game; g.ui.openPanel('board', { island: g.world.getStartIsland() }); });
  await frames(3);
  await page.screenshot({ path: `${dir}/refqa-04-board.png` });
  console.log('shot refqa-04-board');
  await page.evaluate(() => window.__game.ui.closePanel());

  // Vanity Chest
  try {
    await page.evaluate(() => window.__game.ui.openPanel('vanity'));
    await page.waitForTimeout(900);
    await frames(3);
    await page.screenshot({ path: `${dir}/refqa-05-vanity.png` });
    console.log('shot refqa-05-vanity');
    await page.evaluate(() => window.__game.ui.closePanel());
  } catch (e) { console.log('vanity panel skipped:', e.message.slice(0, 80)); }

  // Ship at sea, day, helm + sails
  await page.evaluate(() => {
    const g = window.__game;
    g.sky.time = 0.48;
    g.ship.setPosition(60, 230, 0.55);
    g.player.boardShip(); g.player.enterHelm();
    g.ship.sailTarget = 1; g.ship.sailAmount = 1;
    for (let i = 0; i < 70; i++) g._update(0.05);
  });
  await shot('refqa-06-helm-day');

  // Deck view looking forward at sails / mast / cannons
  await page.evaluate(() => {
    const g = window.__game;
    g.player.exitHelm();
    g.player.lx = 0.2; g.player.lz = 3.4; g.player.yaw = 0.02; g.player.pitch = -0.05;
    for (let i = 0; i < 6; i++) g._update(0.05);
  });
  await shot('refqa-07-deck-day');

  // Island aerial + beach + grass at day
  const qc = await page.evaluate(() => { const i = window.__game.world.getIslandById('quiet_cove'); return { cx: i.cx, cz: i.cz, R: i.R, out: i.out, right: i.right }; });
  const freezeCam = async (pos, look, fov, name, time = 0.48) => {
    await page.evaluate(({ pos, look, fov, time }) => {
      const g = window.__game;
      g._panelPaused = false;
      g.sky.time = time;
      g.player.invuln = 999;
      for (let i = 0; i < 4; i++) g._update(0.05);
      g._panelPaused = true;
      const hud = document.getElementById('hud');
      if (hud) { hud.classList.add('hidden'); hud.style.display = 'none'; }
      const plates = document.getElementById('enemy-plates');
      if (plates) plates.innerHTML = '';
      g.world.setBeacon?.(null, '#ffffff', false);
      g.camera.fov = fov; g.camera.updateProjectionMatrix();
      g.camera.position.set(...pos); g.camera.lookAt(...look);
    }, { pos, look, fov, time });
    await frames(4);
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log('shot', name);
  };
  await freezeCam(
    [qc.cx - qc.out.x * qc.R * 1.35 + qc.right.x * qc.R * 0.65, 34, qc.cz - qc.out.z * qc.R * 1.35 + qc.right.z * qc.R * 0.65],
    [qc.cx, 5, qc.cz], 55, 'refqa-08-island-aerial');
  await freezeCam(
    [qc.cx + qc.out.x * qc.R * 0.88 + qc.right.x * 14, 2.2, qc.cz + qc.out.z * qc.R * 0.88 + qc.right.z * 14],
    [qc.cx + qc.out.x * qc.R * 0.58, 1.0, qc.cz + qc.out.z * qc.R * 0.58], 62, 'refqa-09-beach');

  // Combat on beach with skeletons
  await page.evaluate(() => {
    const g = window.__game;
    g._panelPaused = false;
    const hud = document.getElementById('hud');
    if (hud) { hud.classList.remove('hidden'); hud.style.display = ''; }
    const isl = g.world.getIslandById('quiet_cove');
    for (const i2 of g.world.islands) g.state.discovered[i2.id] = true;
    g.ship.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    g.player.mode = 'foot';
    const wx = isl.cx + isl.out.x * isl.R * 0.66, wz = isl.cz + isl.out.z * isl.R * 0.66;
    g.player.placeOnLand(wx, wz, 0);
    g.player.yaw = Math.atan2(-isl.out.x, -isl.out.z) + 0.4; g.player.pitch = -0.03;
    g.weaponSystem.setWeapon(1, true);
    g.sky.time = 0.48;
    for (let i = 0; i < 4; i++) g._update(0.05);
    g.ui.hideBanner();
    const p = g.player, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    g.skeletonManager.spawn({ kind: 'grunt', x: p.px + fx * 5 - fz * 1.5, y: p.py, z: p.pz + fz * 5 + fx * 1.5, yaw: p.yaw + Math.PI, islandId: isl.id, aggro: false });
    g.skeletonManager.spawn({ kind: 'gunner', x: p.px + fx * 8 + fz * 2, y: p.py, z: p.pz + fz * 8 - fx * 2, yaw: p.yaw + Math.PI, islandId: isl.id, aggro: false });
    for (let i = 0; i < 8; i++) g._update(0.05);
  });
  await frames(3);
  await page.screenshot({ path: `${dir}/refqa-10-combat.png` });
  console.log('shot refqa-10-combat');

  // Underwater view (camera below the surface looking back toward the island shelf)
  await page.evaluate(() => {
    const g = window.__game;
    const hud = document.getElementById('hud'); if (hud) { hud.classList.add('hidden'); hud.style.display = 'none'; }
    const plates = document.getElementById('enemy-plates'); if (plates) plates.innerHTML = '';
    g._panelPaused = false; g.sky.time = 0.48;
    for (let i = 0; i < 3; i++) g._update(0.05);
    g._panelPaused = true;
    const isl = g.world.getIslandById('quiet_cove');
    const wx = isl.cx + isl.out.x * isl.R * 1.02, wz = isl.cz + isl.out.z * isl.R * 1.02;
    g.camera.fov = 68; g.camera.updateProjectionMatrix();
    g.camera.position.set(wx, -1.7, wz);
    g.camera.lookAt(isl.cx + isl.out.x * isl.R * 0.75, -0.4, isl.cz + isl.out.z * isl.R * 0.75);
  });
  await frames(5);
  await page.screenshot({ path: `${dir}/refqa-11-underwater.png` });
  console.log('shot refqa-11-underwater');

  // Ferry of the Damned / death screen
  await page.evaluate(() => {
    const g = window.__game;
    g._panelPaused = false;
    const hud = document.getElementById('hud'); if (hud) { hud.classList.remove('hidden'); hud.style.display = ''; }
    g.ui.showDead({ kills: 12, gold: 1480, stageTitle: 'Ключи Мертвецов', island: g.world.getStartIsland() });
  });
  await frames(3);
  await page.screenshot({ path: `${dir}/refqa-12-ferry.png` });
  console.log('shot refqa-12-ferry');
  await page.evaluate(() => { const g = window.__game; g.ui.hideDead(); g.ui.setScreen?.('game'); });

  // Sunset sailing
  await page.evaluate(() => {
    const g = window.__game;
    g.sky.time = 0.73;
    g.ship.setPosition(30, 180, 2.2);
    g.player.boardShip(); g.player.enterHelm();
    g.ship.sailTarget = 1; g.ship.sailAmount = 1;
    for (let i = 0; i < 60; i++) g._update(0.05);
  });
  await frames(3);
  await page.screenshot({ path: `${dir}/refqa-13-sunset-sail.png` });
  console.log('shot refqa-13-sunset-sail');

  // Perf on real GPU (high) near outpost
  const perf = await page.evaluate(async () => {
    const g = window.__game;
    g.settings.quality = 'high'; g.applySettings(false);
    g.ui.hideDead?.();
    const isl = g.world.getStartIsland();
    g.player.mode = 'foot'; g.player.placeAtDockEnd(isl);
    g.player.yaw = Math.atan2(-(isl.plaza.x - isl.dockEnd.x), -(isl.plaza.z - isl.dockEnd.z));
    g.player.pitch = 0.02;
    g.sky.time = 0.7;
    for (let i = 0; i < 20; i++) g._update(0.05);
    const info = g.renderer.info;
    info.autoReset = false; info.reset(); g.composer.render();
    const render = { calls: info.render.calls, triangles: info.render.triangles, textures: info.memory.textures };
    info.autoReset = true;
    const fps = await new Promise((res) => {
      let n = 0; const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 > 3500) res(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    return { fps, render };
  });
  console.log('perf:', JSON.stringify(perf));
  console.log('errors:', errors.slice(0, 8).join(' | ') || '(none)');
  console.log('failed reqs:', failed.slice(0, 8).join(' | ') || '(none)');
  console.log((errors.length || failed.length) ? 'REFERENCE QA: ISSUES' : 'REFERENCE QA: OK');
  if (errors.length || failed.length) process.exitCode = 1;
} catch (e) {
  console.error('ERR', e.stack || e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
