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
      try { g._update(0.05); } catch (e) { console.error('sim err', e); break; }
    }
  }, n);
}

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitGame(page, 180000);
  await page.evaluate(() => { const g = window.__game; g.settings.quality = 'low'; g.applySettings(false); g.startNewGame(); g.onPrologueDone(true); });
  await page.evaluate(() => { window.__game.ui.hideBanner(); });
  await sim(3);

  // --- Board and go to helm
  const helm = await page.evaluate(() => {
    const g = window.__game;
    g.player.boardShip();
    g.player.enterHelm();
    for (let i = 0; i < 4; i++) g._update(0.05);
    return { mode: g.player.mode, hint: g._hint, panel: g.ui.currentPanel };
  });
  console.log('helm:', helm);
  await frames(2);
  await page.screenshot({ path: `${OUT}/10-helm.png` });

  // --- Raise sails with W, steer with A; simulate 14 seconds sim
  const sail = await page.evaluate(() => {
    const g = window.__game, s = g.ship;
    const p0 = { x: s.x, z: s.z, yaw: s.yaw };
    g.keys.add('KeyW'); g.keys.add('KeyA');
    const log = [];
    for (let i = 0; i < 280; i++) {
      g._update(0.05);
      if (i % 40 === 39) log.push({ t: +(i * 0.05).toFixed(1), sailTarget: +s.sailTarget.toFixed(2), sailAmount: +s.sailAmount.toFixed(2), sailEff: +s.sailEff.toFixed(2), speed: +s.speed.toFixed(2), x: +s.x.toFixed(1), z: +s.z.toFixed(1), yaw: +s.yaw.toFixed(2), steer: +s.steerInput.toFixed(2), rudder: +s.rudderAngle.toFixed(2), fps: 0 });
    }
    g.keys.clear();
    return { p0, log };
  });
  console.log('sailing:', JSON.stringify(sail.log, null, 0));
  await frames(2);
  await page.screenshot({ path: `${OUT}/11-sailing.png` });

  // --- release helm, look at deck view
  const deck = await page.evaluate(() => {
    const g = window.__game;
    g._ePressed = true; g._eDown = true;
    g._update(0.05);
    return { mode: g.player.mode, hint: g._hint, speed: g.ship.speed.toFixed(2) };
  });
  console.log('after E at helm:', deck);
  await frames(2);
  await page.screenshot({ path: `${OUT}/12-deck.png` });

  // --- stop ship, teleport to dock, disembark; view of island: shipwright etc.
  const ashore = await page.evaluate(() => {
    const g = window.__game, s = g.ship;
    const isl = g.world.getStartIsland();
    s.setPosition(isl.anchor.x, isl.anchor.z, isl.anchor.yaw);
    s.sailTarget = 0; s.steerInput = 0;
    for (let i = 0; i < 10; i++) g._update(0.05);
    g.player.disembark(isl);
    g.player.placeOnLand(isl.hub.board.x + 2, isl.hub.board.z + 2.4);
    g.effects.flash(0, 0, 0, 0, 0); // noop
    for (let i = 0; i < 3; i++) g._update(0.05);
    return { dock: s.dockedIsland()?.id, hint: g._hint, pos: g.player.pos.toArray().map(v => +v.toFixed(1)), panel: g.ui.currentPanel };
  });
  console.log('ashore near board:', ashore);
  await frames(2);
  await page.screenshot({ path: `${OUT}/13-board-hint.png` });

  // --- E → board panel
  await page.evaluate(() => { const g = window.__game; g._ePressed = true; g._eDown = false; g._update(0.05); });
  await frames(2);
  console.log('panel after E:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, offers: window.__game.contracts.offers.length, panelPaused: window.__game._panelPaused })));
  await page.screenshot({ path: `${OUT}/14-board-panel.png` });

  // --- accept first offer via game method
  const acc = await page.evaluate(() => {
    const g = window.__game;
    const offers = g.contracts.offers.slice();
    if (offers.length) g.acceptContractOffer(offers[0].id);
    return { active: g.contracts.active.map(c => ({ id: c.id, type: c.type, title: c.title, target: c.targetIslandId, count: c.count })), offersLeft: g.contracts.offers.length, panel: g.ui.currentPanel };
  });
  console.log('accepted:', JSON.stringify(acc));
  await frames(2);
  await page.screenshot({ path: `${OUT}/15-board-accepted.png` });

  // --- close panel and check resume
  await page.evaluate(() => window.__game.ui.closePanel());
  await frames(2);
  console.log('after close:', await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, panelPaused: window.__game._panelPaused, lock: !!document.pointerLockElement })));

  // --- shipwright & armory panels with gold
  await page.evaluate(() => {
    const g = window.__game, st = g.world.getStartIsland();
    g.state.gold = 5000;
    g.ui.openPanel('shipwright', { island: st });
  });
  await frames(2);
  await page.screenshot({ path: `${OUT}/16-shipwright.png` });
  const buy = await page.evaluate(() => {
    const g = window.__game;
    g.buyUpgrade('sails');
    const after = { gold: g.state.gold, lv: g.state.ship.upgrades.sails, speed: +g.ship.speed.toFixed(2) };
    g.repairShip();
    return after;
  });
  console.log('buy upgrade:', buy, 'panel still:', await page.evaluate(() => window.__game.ui.currentPanel));
  await frames(2);
  await page.screenshot({ path: `${OUT}/17-shipwright-bought.png` });
  await page.evaluate(() => { window.__game.ui.closePanel(); window.__game.ui.openPanel('armory', { island: window.__game.world.getStartIsland() }); });
  await frames(2);
  await page.screenshot({ path: `${OUT}/18-armory.png` });
  const buySkin = await page.evaluate(() => {
    const g = window.__game;
    g.buySkin('pistol', 'admiral');
    g.buySkin('sabre', 'gold');
    return { gold: g.state.gold, skins: g.state.skins, owned: g.state.ownedSkins };
  });
  console.log('buy skins:', JSON.stringify(buySkin));
  await page.evaluate(() => window.__game.ui.closePanel());
  await frames(2);

  // --- map & journal
  await page.evaluate(() => window.__game.ui.openPanel('map'));
  await frames(2);
  await page.screenshot({ path: `${OUT}/19-map.png` });
  const mapInfo = await page.evaluate(() => ({ panel: window.__game.ui.currentPanel, canvas: !!document.querySelector('#panel-body canvas') }));
  console.log('map:', mapInfo);
  await page.evaluate(() => { window.__game.ui.closePanel(); window.__game.ui.openPanel('journal'); });
  await frames(2);
  await page.screenshot({ path: `${OUT}/20-journal.png` });
  await page.evaluate(() => { window.__game.ui.closePanel(); window.__game.ui.openPanel('pause'); });
  await frames(2);
  await page.screenshot({ path: `${OUT}/21-pause.png` });
  await page.evaluate(() => { window.__game.ui.closePanel(); });

  // --- sunset & night visuals at helm
  await page.evaluate(() => {
    const g = window.__game, isl = g.world.getStartIsland();
    g.player.boardShip(); g.player.enterHelm();
    g.ship.setPosition(isl.anchor.x + 6, isl.anchor.z - 16, isl.anchor.yaw);
    g.ship.sailTarget = 0.55; g.ship.sailAmount = 0.55;
    g.sky.time = 0.742; g.ui.hideBanner();
    for (let i = 0; i < 4; i++) g._update(0.05);
  });
  await frames(3);
  await page.screenshot({ path: `${OUT}/22-sunset.png` });
  await page.evaluate(() => { const g = window.__game; g.sky.time = 0.93; for (let i = 0; i < 4; i++) g._update(0.05); });
  await frames(3);
  await page.screenshot({ path: `${OUT}/23-night.png` });
} catch (e) {
  console.error('TEST ERROR', e);
  try { await page.screenshot({ path: `${OUT}/99-error.png` }); } catch {}
} finally {
  console.log('--- errors ---');
  console.log(errors.slice(0, 20).join('\n'));
  await browser.close();
}
