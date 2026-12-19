import * as THREE from 'three';
import { pierPoint } from './islands.js';
import { makeBillboard } from './Billboard.js';

// Two huts per outpost (same local spots for both islands): left trading hut + right tavern/warehouse.
export const OUTPOST_HUT_KEY = ['outpost_hut_a', 'outpost_hut_b'];
const HUT_SPOTS = [
  { r: -14.8, o: -2.8, key: 'outpost_hut_a' },
  { r: 14.2, o: -3.2, key: 'outpost_hut_b' },
];

const HUT_OBSTACLE_R = 4.4;

function localToWorld(isl, r, o) {
  return {
    x: isl.plaza.x + isl.right.x * r + isl.out.x * o,
    z: isl.plaza.z + isl.right.z * r + isl.out.z * o,
  };
}

// Blender props have front = -Z: rotate so local -Z points at (tx,tz).
function yawFacing(x, z, tx, tz) {
  return Math.atan2(-(tx - x), -(tz - z));
}

// Rotate so local +X points along (dx,dz) (lantern cross-arms, sign boards).
function yawLocalX(dx, dz) {
  return Math.atan2(-dz, dx);
}

export function outpostHutLayout(isl) {
  const hub = isl.plaza;
  return HUT_SPOTS.map((spot, i) => {
    const p = localToWorld(isl, spot.r, spot.o);
    const y = isl.heightAt(p.x, p.z) - 0.15;
    const dx = hub.x - p.x, dz = hub.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const oldYaw = Math.atan2(dx, dz); // procedural fallback huts have +Z as front
    return {
      key: spot.key,
      variant: i,
      r: spot.r,
      o: spot.o,
      x: p.x,
      z: p.z,
      y,
      yaw: oldYaw + Math.PI,
      fallbackYaw: oldYaw,
      frontX: dx / len,
      frontZ: dz / len,
      obstacleR: HUT_OBSTACLE_R,
    };
  });
}

function addWarmGlow(world, isl, x, y, z, scale = 2.0) {
  if (!world.T || !world.T.glow) return null;
  const s = makeBillboard(world.T.glow, { color: 0xffb35a, opacity: 0.5, scale });
  s.position.set(x, y, z);
  isl.group.add(s);
  return s;
}

function addLanternSource(world, x, y, z, power = 32, range = 20, color = 0xffb35a) {
  world.lanternSources.push({
    pos: new THREE.Vector3(x, y, z), color, power, range, nightOnly: true,
  });
}

function addObstacle(world, isl, x, z, r) {
  world.obstacles.push({ x, z, r, island: isl });
}

// Dusk/evening outpost kit: replaces procedural huts, dresses stations with market stalls,
// adds lantern posts, pier/plaza clutter and vanity/barrel interactables.
export function installOutpostKit(world) {
  const assets = world.propAssets || {};
  const mats = world.propMaterials;
  if (!mats || !Object.keys(assets).length) return false;

  for (const isl of world.islands) {
    if (!isl.outpost || isl._outpostKitInstalled) continue;
    isl._outpostKitInstalled = true;
    const hub = isl.plaza;
    const out = isl.out, right = isl.right;

    const place = (key, x, y, z, ry = 0, opts = {}) => {
      if (!assets[key] || !assets[key].lod0) return null;
      const obj = world.createPropModel(key, {
        x, y, z, ry,
        scale: opts.scale ?? 1,
        castShadow: opts.castShadow !== false,
        receiveShadow: opts.receiveShadow !== false,
      });
      if (!obj) return null;
      if (opts.name) obj.name = opts.name;
      isl.group.add(obj);
      return obj;
    };
    const placeLocal = (key, r, o, ry = 0, opts = {}) => {
      const p = localToWorld(isl, r, o);
      const y = isl.heightAt(p.x, p.z) - (opts.sink ?? 0.02);
      return place(key, p.x, y, p.z, ry, opts);
    };

    // ---- 1) Huts: swap procedural boxes for Blender trading hut + tavern ----
    const hutLayout = outpostHutLayout(isl);
    const haveHuts = hutLayout.every((hd) => assets[hd.key] && assets[hd.key].lod0);
    if (haveHuts) {
      const oldHuts = isl._fallbackHuts || (isl.hut ? [isl.hut] : []);
      for (const h of oldHuts) if (h && h.parent) h.parent.remove(h);
      isl._fallbackHuts = [];
      let lastHut = null;
      for (const hd of hutLayout) {
        const hut = place(hd.key, hd.x, hd.y, hd.z, hd.yaw, { name: hd.key });
        if (!hut) continue;
        lastHut = hut;
        // warm lantern glow at the porch/lantern side (light source is registered by World)
        const lx = hd.x + hd.frontX * 2.3 + hd.frontZ * 0.5;
        const lz = hd.z + hd.frontZ * 2.3 - hd.frontX * 0.5;
        addWarmGlow(world, isl, lx, hd.y + 2.5, lz, 2.2);
      }
      if (lastHut) isl.hut = lastHut;
    }

    // remove old procedural crate/barrel boxes once the kit replaces them
    if (isl._fallbackOutpostProps && isl._fallbackOutpostProps.parent) {
      isl._fallbackOutpostProps.parent.remove(isl._fallbackOutpostProps);
      isl._fallbackOutpostProps = null;
    }

    // ---- 2) Market stalls behind the three stations (keeps station visuals/logic intact) ----
    const stallSides = { board: 1, armory: -1, shipwright: 1 };
    const stationDefs = [
      { type: 'board', backup: 3.2, side: 1.2 },
      { type: 'armory', backup: 3.2, side: 1.2 },
      { type: 'shipwright', backup: 3.2, side: 1.2 },
    ];
    for (const sd of stationDefs) {
      const st = (isl.stations || []).find((s) => s.type === sd.type);
      if (!st) continue;
      const sp = st.pos;
      let ax = sp.x - hub.x, az = sp.z - hub.z;
      let al = Math.hypot(ax, az) || 1;
      ax /= al; az /= al;
      const px = -az, pz = ax;
      const sgn = stallSides[sd.type] || 1;
      const sx = sp.x + ax * sd.backup + px * sd.side * sgn;
      const sz = sp.z + az * sd.backup + pz * sd.side * sgn;
      const sy = isl.heightAt(sx, sz) - 0.03;
      const stall = place('outpost_stall_a', sx, sy, sz, yawFacing(sx, sz, hub.x, hub.z), { name: `stall_${sd.type}` });
      if (stall) {
        addObstacle(world, isl, sx, sz, 1.55);
        // lantern light just in front of the stall counter
        const fx = sx + (hub.x - sx) / Math.max(1, Math.hypot(hub.x - sx, hub.z - sz)) * 1.1;
        const fz = sz + (hub.z - sz) / Math.max(1, Math.hypot(hub.x - sx, hub.z - sz)) * 1.1;
        addWarmGlow(world, isl, fx, sy + 2.2, fz, 1.7);
        addLanternSource(world, fx, sy + 2.2, fz, 26, 18);
      }
      // station's own lantern light (existing procedural lantern mesh)
      const toHubX = (hub.x - sp.x), toHubZ = (hub.z - sp.z);
      const tl = Math.hypot(toHubX, toHubZ) || 1;
      addLanternSource(world, sp.x + toHubX / tl * 0.7, sp.y + 2.6, sp.z + toHubZ / tl * 0.7, 24, 17);
    }

    // ---- 3) Vanity chest + interactive barrel ----
    {
      const vp = localToWorld(isl, -7.5, -4.5);
      const vy = isl.heightAt(vp.x, vp.z);
      const chest = place('prop_vanity_chest_a', vp.x, vy, vp.z, yawFacing(vp.x, vp.z, hub.x, hub.z), { name: 'prop_vanity_chest_a' });
      if (chest) {
        isl.vanityChest = chest;
        world.interactables.push({
          type: 'vanity', name: 'Сундук тщеславия',
          pos: new THREE.Vector3(vp.x, vy, vp.z), radius: 2.8, island: isl, obj: chest,
        });
        addObstacle(world, isl, vp.x, vp.z, 0.85);
      }
      const bp = localToWorld(isl, 9.0, -6.5);
      const by = isl.heightAt(bp.x, bp.z);
      const barrel = place('prop_barrel_a', bp.x, by, bp.z, 0.7 + (isl.seed % 5) * 0.3, { name: 'prop_barrel_interactive' });
      if (barrel) {
        isl.interactiveBarrel = barrel;
        world.interactables.push({
          type: 'barrel', name: 'Бочка',
          pos: new THREE.Vector3(bp.x, by, bp.z), radius: 2.2, island: isl, obj: barrel,
        });
        addObstacle(world, isl, bp.x, bp.z, 0.55);
      }
    }

    // ---- 4) Plaza lantern posts, signpost, cannons, clutter ----
    // Lantern post with cross-arm pointing toward the plaza center.
    const plazaPost = (r, o, power = 34, range = 21) => {
      const p = localToWorld(isl, r, o);
      const y = isl.heightAt(p.x, p.z);
      const dx = hub.x - p.x, dz = hub.z - p.z;
      const dl = Math.hypot(dx, dz) || 1;
      const ux = dx / dl, uz = dz / dl;
      const post = place('prop_lantern_post_a', p.x, y, p.z, yawLocalX(ux, uz), { name: 'prop_lantern_post_a' });
      if (!post) return;
      const lx = p.x + ux * 0.56, lz = p.z + uz * 0.56, ly = y + 2.4;
      addWarmGlow(world, isl, lx, ly, lz, 2.0);
      addLanternSource(world, lx, ly, lz, power, range);
      addObstacle(world, isl, p.x, p.z, 0.38);
    };
    plazaPost(4.8, 10.0, 34, 21);
    plazaPost(-5.0, 7.8, 34, 21);

    // Signpost near the pier fork, boards facing players arriving from the dock.
    {
      const sp = localToWorld(isl, 2.8, 9.2);
      const sy = isl.heightAt(sp.x, sp.z);
      place('prop_signpost_a', sp.x, sy, sp.z, yawFacing(sp.x, sp.z, sp.x + out.x * 4, sp.z + out.z * 4), { name: 'prop_signpost_a' });
      addObstacle(world, isl, sp.x, sp.z, 0.45);
    }

    // Decorative cannons at the plaza seaward corners aiming out to sea.
    const cannonYaw = yawFacing(0, 0, out.x, out.z);
    for (const [r, o] of [[-7.6, 8.6], [8.0, 8.6]]) {
      const p = localToWorld(isl, r, o);
      const y = isl.heightAt(p.x, p.z);
      if (place('prop_cannon_a', p.x, y - 0.02, p.z, cannonYaw, { name: 'prop_cannon_a' })) {
        addObstacle(world, isl, p.x, p.z, 1.0);
      }
    }

    // Barrels / crates / rope coils around stalls (kept clear of interactable radii + path to pier).
    const clutter = [
      ['prop_barrel_a', 12.0, 4.6, 0.4, 0.02],
      ['prop_barrel_a', -10.8, 5.6, 1.3, 0.02],
      ['prop_barrel_a', -1.5, -10.2, 2.1, 0.02],
      ['prop_barrel_a', 5.4, 7.6, 0.9, 0.02],
      ['prop_crate_a', 6.9, 6.6, 0.3, 0.02],
      ['prop_crate_a', -4.6, 5.2, -0.4, 0.02],
      ['prop_crate_stack_a', 9.8, 6.2, 0.25, 0.02],
      ['prop_rope_coil_a', -8.0, 6.4, 1.1, 0.0],
    ];
    for (const [key, r, o, ry, sink] of clutter) {
      placeLocal(key, r, o, ry + isl.seed * 0.07, { sink, name: key, castShadow: false });
    }

    // ---- 5) Pier lantern posts + crates/barrels/rope ----
    const pierPosts = [
      [3.5, 1.55], [11.5, -1.55], [19.5, 1.55], [27.0, -1.55],
    ];
    for (const [s, t] of pierPosts) {
      const sign = Math.sign(t) || 1;
      const p = pierPoint(isl, s, t);
      const y = isl.pier.y;
      const post = place('prop_lantern_post_a', p.x, y, p.z, yawLocalX(sign * right.x, sign * right.z), { name: 'prop_lantern_post_a' });
      if (!post) continue;
      const lp = pierPoint(isl, s, t + sign * 0.56);
      const ly = y + 2.4;
      addWarmGlow(world, isl, lp.x, ly, lp.z, 2.0);
      addLanternSource(world, lp.x, ly, lp.z, 32, 20);
    }

    const pierProps = [
      ['prop_crate_stack_a', 6.4, -1.45, yawLocalX(out.x, out.z) + 0.12, 0],
      ['prop_barrel_a', 9.0, 1.62, 0.5, 0],
      ['prop_rope_coil_a', 9.2, -1.32, 0.8, 0],
      ['prop_crate_a', 14.6, 1.55, yawLocalX(out.x, out.z) + 0.25, 0],
      ['prop_barrel_a', 17.2, -1.62, 1.1, 0],
      ['prop_rope_coil_a', 22.6, 1.32, 2.0, 0],
      ['prop_crate_a', 24.0, -1.55, yawLocalX(out.x, out.z) - 0.2, 0],
    ];
    for (const [key, s, t, ry, sink] of pierProps) {
      const p = pierPoint(isl, s, t);
      place(key, p.x, isl.pier.y - sink, p.z, ry, { name: key, castShadow: key === 'prop_crate_stack_a' });
    }
  }
  return true;
}
