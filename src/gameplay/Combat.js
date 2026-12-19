import * as THREE from 'three';
import { clamp, raySphere } from '../core/utils.js';
import { CannonSystem } from './CannonSystem.js';

// Ray vs world terrain & water. Returns { t, water } or null.
function worldRay(origin, dir, maxT, world, ship) {
  const step = 2.0;
  const start = 1.0;
  let px = origin.x + dir.x * start, py = origin.y + dir.y * start, pz = origin.z + dir.z * start;
  for (let t = start; t <= maxT; t += step) {
    px = origin.x + dir.x * t; py = origin.y + dir.y * t; pz = origin.z + dir.z * t;
    const gi = world.groundInfo(px, pz);
    const gy = gi ? gi.y : -30;
    if (py <= gy + 0.06) {
      return { t, water: false, point: new THREE.Vector3(px, gy + 0.06, pz) };
    }
    if (py < 3.2) {
      const wy = ship ? ship.waterYAt(px, pz) : 0;
      if (py <= wy) {
        return { t, water: true, point: new THREE.Vector3(px, wy + 0.02, pz) };
      }
    }
  }
  return null;
}

export class CombatSystem {
  constructor(game) {
    this.game = game;
    this.enemies = [];       // active Skeleton instances (managed by SkeletonManager)
    this.projectiles = [];
    this.cannons = new CannonSystem(game);
  }

  addEnemy(e) { this.enemies.push(e); }

  // Hit-scan used by pistol / blunderbuss pellets.
  rayShot(origin, dir, maxDist) {
    let bestT = Infinity, bestEnemy = null, bestHead = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive || e.removed) continue;
      const spheres = e.getHitSpheres();
      for (let s = 0; s < spheres.length; s++) {
        const sp = spheres[s];
        const t = raySphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, sp.x, sp.y, sp.z, sp.r);
        if (t >= 0 && t < bestT && t <= maxDist) {
          bestT = t; bestEnemy = e; bestHead = !!sp.head;
        }
      }
    }
    const limit = Math.min(maxDist, bestEnemy ? bestT + 0.5 : maxDist, 95);
    const w = worldRay(origin, dir, limit, this.game.world, this.game.ship);
    if (w && w.t < bestT) {
      if (w.water && this.game.effects) this.game.effects.splash(w.point.x, w.point.y, w.point.z, 5, 0.8);
      return { enemy: null, point: w.point, water: w.water };
    }
    if (bestEnemy) {
      return {
        enemy: bestEnemy, headshot: bestHead,
        point: new THREE.Vector3(origin.x + dir.x * bestT, origin.y + dir.y * bestT, origin.z + dir.z * bestT),
        water: false,
      };
    }
    return null;
  }

  // Melee swing cone. Returns { hit, point, enemy, hits }.
  melee(origin, dir, range, dmg, opts = {}) {
    const cands = [];
    const dl = Math.hypot(dir.x, dir.z) || 1;
    const dx = dir.x / dl, dz = dir.z / dl;
    for (const e of this.enemies) {
      if (!e.alive || e.removed) continue;
      const c = e.centerPos();
      const ox = c.x - origin.x, oz = c.z - origin.z;
      const hd = Math.hypot(ox, oz);
      const reach = range + 0.55 * e.scale;
      if (hd > reach) continue;
      const dy = Math.abs(c.y - origin.y);
      if (dy > 2.6 * e.scale) continue;
      const dot = hd > 0.25 ? (ox / hd) * dx + (oz / hd) * dz : 1;
      if (dot < (opts.heavy ? 0.25 : 0.45)) continue;
      cands.push({ e, d: hd, dot });
    }
    cands.sort((a, b) => a.d - b.d);
    const maxTargets = opts.heavy ? 2 : 1;
    const hits = [];
    for (let i = 0; i < Math.min(maxTargets, cands.length); i++) {
      const { e } = cands[i];
      const c = e.centerPos();
      const point = new THREE.Vector3(
        origin.x + (c.x - origin.x) * 0.72,
        origin.y + (c.y - origin.y) * 0.55,
        origin.z + (c.z - origin.z) * 0.72,
      );
      const d2 = new THREE.Vector3(c.x - origin.x, 0, c.z - origin.z).normalize();
      const out = e.takeDamage(dmg, point, d2, opts);
      hits.push({ enemy: e, out, point });
      this.game.audio?.play('skeletonHit');
    }
    if (!hits.length) {
      // miss — maybe terrain thunk
      return { hit: false };
    }
    const first = hits[0];
    return { hit: true, point: first.point, enemy: first.enemy, hits };
  }

  spawnProjectile(opts) {
    // lazy import avoided: Projectile class is registered by Game via addProjectile
    this.game.spawnProjectileInternal(opts);
  }

  update(dt, player) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.update(dt, player);
      if (p.dead) this.projectiles.splice(i, 1);
    }
    this.cannons.update(dt);
  }
}
