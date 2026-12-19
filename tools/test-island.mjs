// Island terrain & asset pipeline QA: verifies Blender terrain/props loading, mesh<->collision
// sync, material attributes, takes preview screenshots and measures FPS (GPU_HARDWARE=1 for real GPU).
import { launch, waitGame, OUT, URL } from './harness.mjs';

const { browser, page } = await launch();
const errors = [];
const failedReqs = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 240)); });
page.on('requestfailed', (r) => failedReqs.push(`${r.url()} (${r.failure()?.errorText || 'failed'})`));
page.on('response', (r) => { if (r.status() >= 400) failedReqs.push(`${r.status()} ${r.url()}`); });

const frames = (n = 2) => page.evaluate((n) => new Promise((res) => {
  let i = 0; const t = () => { if (++i >= n) res(); else requestAnimationFrame(t); };
  requestAnimationFrame(t);
}), n);
const shot = async (name) => { await frames(2); await page.screenshot({ path: `${OUT}/${name}.png` }); };

const fail = (msg) => { console.error('QA FAIL:', msg); process.exitCode = 1; };
let gpuName = 'unknown';

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitGame(page, 240000);

  // Wait for async island assets (fallback keeps game playable if missing).
  const load = await page.evaluate(async () => {
    const g = window.__game;
    const w = g.world;
    const t0 = performance.now();
    if (w.assetsReady) await Promise.race([w.assetsReady, new Promise((r) => setTimeout(r, 45000))]);
    const info = g.graphics?._hwInfo || {};
    return {
      ms: Math.round(performance.now() - t0),
      gpu: info.gpu || '',
      stats: typeof w.getAssetStats === 'function' ? w.getAssetStats() : (w.assetStats || null),
    };
  });
  gpuName = load.gpu;
  console.log('assets ready in', load.ms, 'ms; gpu:', gpuName);
  console.log('asset stats:', JSON.stringify(load.stats));

  const check = await page.evaluate(() => {
    const g = window.__game;
    const w = g.world;
    const out = { islands: [], bad: [] };
    for (const isl of w.islands) {
      const m = isl.terrain;
      const geo = m?.geometry;
      const tris = geo ? (geo.index ? geo.index.count : geo.attributes.position.count) / 3 : 0;
      const pos = geo?.attributes?.position;
      let syncMax = 0, syncAvg = 0, samples = 0;
      if (pos && geo.attributes.uv1) {
        const step = Math.max(1, Math.floor(pos.count / 220));
        for (let i = 0; i < pos.count; i += step) {
          const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i);
          if (ly < -15) continue;
          const h = isl.heightAt(isl.cx + lx, isl.cz + lz);
          const err = Math.abs(ly - h);
          syncMax = Math.max(syncMax, err);
          syncAvg += err; samples++;
        }
        syncAvg = samples ? syncAvg / samples : 0;
      }
      let props = 0, propMeshes = 0, instances = 0;
      isl.foliage?.traverse?.((o) => {
        if (o.isInstancedMesh) { propMeshes++; instances += o.count; }
        else if (o.isMesh) props++;
      });
      const rec = {
        id: isl.id, source: isl.terrainSource || 'procedural', tris: Math.round(tris),
        uv0: !!geo?.attributes?.uv, uv1: !!geo?.attributes?.uv1, color: !!geo?.attributes?.color,
        material: m?.material?.type, terrainAt: [m?.position?.x, m?.position?.z],
        syncMax: +syncMax.toFixed(3), syncAvg: +syncAvg.toFixed(3), syncSamples: samples,
        props, propMeshes, instances,
        lod1: !!isl.terrainLod1,
      };
      out.islands.push(rec);
      if (rec.source !== 'blender') out.bad.push(`${isl.id}: terrain source=${rec.source}`);
      if (!(rec.tris >= 25000 && rec.tris <= 110000)) out.bad.push(`${isl.id}: tris=${rec.tris} out of 25k..110k`);
      if (!rec.uv0 || !rec.uv1) out.bad.push(`${isl.id}: missing uv/uv1`);
      if (rec.syncSamples > 10 && rec.syncMax > 0.8) out.bad.push(`${isl.id}: mesh/collision max diff ${rec.syncMax}m`);
      if (rec.instances < 10) out.bad.push(`${isl.id}: props instances=${rec.instances}`);
    }
    return out;
  });
  for (const r of check.islands) {
    console.log(`${r.id.padEnd(19)} ${r.source.padEnd(10)} tris=${String(r.tris).padStart(6)} sync=${r.syncAvg}/${r.syncMax}m props=${r.instances} (${r.propMeshes} IM) lod1=${r.lod1}`);
  }
  if (check.bad.length) fail('asset checks:\n  ' + check.bad.join('\n  '));
  else console.log('asset checks: OK');

  // ---- visual screenshots (day, HUD hidden) ----
  const scene = async (setup, name) => {
    await page.evaluate((setup) => {
      const g = window.__game;
      const isl = g.world.getIslandById(setup.island);
      g.settings.quality = setup.quality || 'high';
      g.applySettings(false);
      g.ui.hud.style.display = 'none';
      g.ui.closePanel?.();
      g.ui.hideBanner?.();
      g.ui.hideDialogue?.();
      if (setup.shipAt) g.ship.setPosition(setup.shipAt[0], setup.shipAt[1], setup.shipAt[2] || 0);
      // Let the game apply sky/sun/water state for the requested time of day, then freeze it.
      g._panelPaused = false;
      g.sky.time = setup.time ?? 0.5;
      for (let i = 0; i < 3; i++) g._update(0.05);
      g._panelPaused = true;
      const cam = g.camera;
      cam.fov = setup.fov || 55;
      cam.updateProjectionMatrix();
      cam.position.set(setup.pos[0], setup.pos[1], setup.pos[2]);
      cam.lookAt(setup.look[0], setup.look[1], setup.look[2]);
      void isl;
    }, setup);
    await shot(name);
  };

  // Start island from the pier (gameplay-like view)
  await page.evaluate(() => {
    const g = window.__game;
    g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue();
    g.saveGame(false);
    g.settings.quality = 'high'; g.applySettings(false);
    const isl = g.world.getStartIsland();
    g.player.placeAtDockEnd(isl);
    g.player.yaw = Math.atan2(-(isl.plaza.x - isl.dockEnd.x), -(isl.plaza.z - isl.dockEnd.z));
    g.player.pitch = 0.02; g.player.invuln = 999;
    for (let i = 0; i < 4; i++) g._update(0.05);
  });
  await shot('island-qa-start-pier');

  // Aerial silhouette of start island
  const geoInfo = await page.evaluate(() => {
    const g = window.__game, isl = g.world.getStartIsland();
    return { cx: isl.cx, cz: isl.cz, R: isl.R, out: isl.out };
  });
  const { cx, cz, R, out } = geoInfo;
  await scene({
    island: 'black_sand', time: 0.42, fov: 50,
    pos: [cx - out.x * R * 1.55 + out.z * R * 0.9, 48, cz - out.z * R * 1.55 - out.x * R * 0.9],
    look: [cx, 4, cz],
  }, 'island-qa-start-aerial');

  // Beach close-up near waterline of start island
  await scene({
    island: 'black_sand', time: 0.5, fov: 62,
    pos: [cx + out.x * (R * 0.82) + out.z * 18, 2.1, cz + out.z * (R * 0.82) - out.x * 18],
    look: [cx + out.x * (R * 0.6), 0.8, cz + out.z * (R * 0.6)],
  }, 'island-qa-beach');

  // Lush island (quiet_cove) hill/grass view + aerial
  const qc = await page.evaluate(() => {
    const i = window.__game.world.getIslandById('quiet_cove');
    return { cx: i.cx, cz: i.cz, R: i.R, out: i.out, right: i.right };
  });
  await scene({
    island: 'quiet_cove', time: 0.46, fov: 55,
    pos: [qc.cx - qc.out.x * qc.R * 1.3 + qc.right.x * qc.R * 0.7, 38, qc.cz - qc.out.z * qc.R * 1.3 + qc.right.z * qc.R * 0.7],
    look: [qc.cx, 5, qc.cz],
  }, 'island-qa-lush-aerial');
  await scene({
    island: 'quiet_cove', time: 0.5, fov: 65,
    pos: [qc.cx + qc.out.x * qc.R * 0.52 + qc.right.x * qc.R * 0.3, 6.5, qc.cz + qc.out.z * qc.R * 0.52 + qc.right.z * qc.R * 0.3],
    look: [qc.cx - qc.out.x * qc.R * 0.1, 8, qc.cz - qc.out.z * qc.R * 0.1],
  }, 'island-qa-grass');

  // Rocky cliff view (outcast_lighthouse)
  const oc = await page.evaluate(() => {
    const i = window.__game.world.getIslandById('outcast_lighthouse');
    return { cx: i.cx, cz: i.cz, R: i.R, out: i.out, right: i.right };
  });
  await scene({
    island: 'outcast_lighthouse', time: 0.44, fov: 55,
    pos: [oc.cx + oc.out.x * oc.R * 1.05 + oc.right.x * oc.R * 0.55, 20, oc.cz + oc.out.z * oc.R * 1.05 + oc.right.z * oc.R * 0.55],
    look: [oc.cx, 10, oc.cz],
  }, 'island-qa-cliff');

  // From the sea with ship at anchor near start island (ocean integration silhouette)
  await scene({
    island: 'black_sand', time: 0.49, fov: 45,
    pos: [cx + out.x * (R * 2.0) + out.z * R * 0.4, 8, cz + out.z * (R * 2.0) - out.x * R * 0.4],
    look: [cx, 6, cz],
  }, 'island-qa-from-sea');

  // Night / sunset mood check on lush island
  await scene({
    island: 'quiet_cove', time: 0.73, fov: 52,
    pos: [qc.cx - qc.out.x * qc.R * 2.0 + qc.right.x * qc.R * 0.5, 24, qc.cz - qc.out.z * qc.R * 2.0 + qc.right.z * qc.R * 0.5],
    look: [qc.cx, 6, qc.cz],
  }, 'island-qa-sunset');

  // ---- performance on hardware GPU ----
  const perf = await page.evaluate(async () => {
    const g = window.__game;
    g._panelPaused = false;
    g.ui.hud.style.display = '';
    g.settings.quality = 'high'; g.applySettings(false);
    g.ui.startNewGame ? null : null;
    g.startNewGame(); g.onPrologueDone(true); g.ui.hideBanner(); g.ui.hideDialogue();
    g.player.invuln = 999;
    const isl = g.world.getStartIsland();
    g.player.placeAtDockEnd(isl);
    g.player.yaw = Math.atan2(-(isl.plaza.x - isl.dockEnd.x), -(isl.plaza.z - isl.dockEnd.z));
    g.player.pitch = 0.02;
    for (let i = 0; i < 20; i++) g._update(0.05);
    // draw stats for one frame with autoReset disabled
    const info = g.renderer.info;
    info.autoReset = false; info.reset();
    g.composer.render();
    const render = { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures };
    info.autoReset = true;
    const fps = await new Promise((res) => {
      let n = 0; const t0 = performance.now();
      const tick = () => {
        n++;
        if (performance.now() - t0 > 3500) res(+(n / ((performance.now() - t0) / 1000)).toFixed(1));
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return { fps, render, quality: g.graphics.applied.quality };
  });
  console.log('performance (high, start island dock):', JSON.stringify(perf));
  if (process.env.GPU_HARDWARE === '1' && perf.fps < 30) console.warn('WARN: low FPS on hardware GPU:', perf.fps);

  console.log('request failures:', failedReqs.slice(0, 8).join(' | ') || '(none)');
  if (errors.length) fail('page errors: ' + errors.slice(0, 8).join(' | '));
  if (failedReqs.length) fail('failed requests: ' + failedReqs.slice(0, 6).join(' | '));
  console.log(process.exitCode ? 'ISLAND QA: FAILED' : 'ISLAND QA: OK');
} catch (e) {
  console.error('ERR', e.stack || e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
