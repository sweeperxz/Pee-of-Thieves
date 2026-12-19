import * as THREE from 'three';
import { clamp } from '../core/utils.js';

const BALL_SPEED = 58;
const BALL_GRAVITY = 11.5;
const BALL_LIFE = 8;
const BALL_RADIUS = 0.18;
const BLAST_RADIUS = 3.5;
const DAMAGE_CENTER = 90;
const DAMAGE_EDGE = 76;

// Deck cannons: firing, recoil cooldown and cannonball simulation.
export class CannonSystem {
  constructor(game) {
    this.game = game;
    this.balls = [];
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this.ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 12, 10);
    this.ballMat = new THREE.MeshStandardMaterial({ color: '#23262b', roughness: 0.42, metalness: 0.85 });
  }

  fire(cannon) {
    if (!cannon || (cannon.cooldown || 0) > 0) return false;
    const g = this.game;
    const ship = g.ship, p = g.player, fx = g.effects, audio = g.audio;
    if (!ship?.object) return false;
    ship.object.updateMatrixWorld(true);

    // Muzzle world position (local +X of the cannon group points outboard).
    const muzzleLocal = cannon.muzzleLocal || this._v3.set(1.5, 0.82, 0);
    const muzzle = this._v1.set(muzzleLocal.x, muzzleLocal.y, 0);
    cannon.obj.localToWorld(muzzle);

    // Aim along the player's view; a touch of elevation so flat shots arc gently.
    const dir = this._v2;
    g.camera.getWorldDirection(dir);
    dir.y = clamp(dir.y + 0.03, -0.06, 0.55);
    if (dir.lengthSq() < 1e-5) dir.set(ship.forwardX, 0.05, ship.forwardZ);
    dir.normalize();

    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.castShadow = true;
    mesh.position.copy(muzzle).addScaledVector(dir, 0.4);
    g.scene.add(mesh);
    this.balls.push({
      mesh,
      pos: mesh.position,
      vel: dir.clone().multiplyScalar(BALL_SPEED),
      life: 0,
      trailT: Math.random() * 0.04,
    });

    cannon.cooldown = 1.65;
    cannon.recoil = 1;

    const dx = Math.hypot(dir.x, dir.z) || 1;
    const fxDx = dir.x / dx, fxDz = dir.z / dx;
    fx?.flash(muzzle.x + dir.x * 0.4, muzzle.y + dir.y * 0.4, muzzle.z + dir.z * 0.4, 0xffc46a, 5.4, 0.13);
    fx?.flash(muzzle.x + dir.x * 1.1, muzzle.y + dir.y * 1.1, muzzle.z + dir.z * 1.1, 0xffa94d, 3.2, 0.09);
    fx?.muzzleSmoke(muzzle.x, muzzle.y, muzzle.z, fxDx, fxDz);
    fx?.smoke(muzzle.x + fxDx * 0.7, muzzle.y + 0.12, muzzle.z + fxDz * 0.7, 12, {
      color: [0.86, 0.84, 0.8], size: 1.5, rise: 0.65, life: 2.0, spread: 1.1, alpha: 0.58,
    });
    fx?.smoke(muzzle.x + fxDx * 1.6, muzzle.y + 0.3, muzzle.z + fxDz * 1.6, 7, {
      color: [0.74, 0.72, 0.7], size: 2.0, rise: 0.85, life: 2.4, spread: 1.4, alpha: 0.42,
    });
    fx?.sparks(muzzle.x, muzzle.y, muzzle.z, 12, [1, 0.72, 0.32], 6.2);

    audio?.play('cannon');
    g.camShake?.(0.42);
    if (p) p.recoilPitch = Math.min(0.2, (p.recoilPitch || 0) + 0.05);
    return true;
  }

  update(dt) {
    if (!this.balls.length) return;
    const g = this.game;
    const fx = g.effects, audio = g.audio;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.life += dt;
      if (b.life >= BALL_LIFE) { this._remove(i); continue; }
      b.vel.y -= BALL_GRAVITY * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      b.trailT -= dt;
      if (b.trailT <= 0) {
        b.trailT = 0.06;
        fx?.smoke(b.pos.x, b.pos.y, b.pos.z, 1, {
          color: [0.74, 0.74, 0.76], size: 0.55, rise: 0.12, life: 0.45, spread: 0.1, alpha: 0.22,
        });
      }

      // Enemies (bodies are ~1-2 m tall; the ball is fast, so use a generous sweep radius).
      const enemies = g.combat?.enemies || [];
      let hitEnemy = null;
      for (let k = 0; k < enemies.length; k++) {
        const e = enemies[k];
        if (!e.alive || e.removed) continue;
        const c = e.centerPos(this._v3);
        const rx = b.pos.x - c.x, ry = b.pos.y - c.y, rz = b.pos.z - c.z;
        const r = 1.25 * (e.scale || 1) + BALL_RADIUS + 0.35;
        if (rx * rx + ry * ry + rz * rz <= r * r) { hitEnemy = e; break; }
      }
      if (hitEnemy) {
        this._blast(b.pos.x, b.pos.y, b.pos.z, b.vel, true);
        this._remove(i);
        continue;
      }

      // Terrain / water / world boundary.
      if (Math.hypot(b.pos.x, b.pos.z) > 1640) { this._remove(i); continue; }
      const gi = g.world.groundInfo(b.pos.x, b.pos.z);
      const groundY = gi ? gi.y : -30;
      const waterY = g.ship ? g.ship.waterYAt(b.pos.x, b.pos.z) : 0;
      if (b.pos.y <= waterY && waterY >= groundY) {
        const x = b.pos.x, z = b.pos.z;
        fx?.splash(x, waterY, z, 36, 2.9);
        fx?.foamBurst(x, waterY, z, 18, 2.4, [0.94, 0.98, 1], 2.6);
        fx?.smoke(x, waterY + 0.3, z, 6, {
          color: [0.95, 0.98, 1], size: 2.2, rise: 2.6, life: 1.1, spread: 0.55, alpha: 0.5,
        });
        audio?.play('cannonSplash');
        this._remove(i);
        continue;
      }
      if (b.pos.y <= groundY + 0.12) {
        const x = b.pos.x, z = b.pos.z, y = groundY + 0.15;
        fx?.dust(x, y + 0.15, z, 14, [0.56, 0.5, 0.42]);
        fx?.sparks(x, y, z, 12, [1, 0.74, 0.34], 5.2);
        fx?.smoke(x, y + 0.3, z, 6, {
          color: [0.58, 0.54, 0.48], size: 1.4, rise: 1.0, life: 1.4, spread: 1.1, alpha: 0.42,
        });
        audio?.play('hit');
        this._remove(i);
      }
    }
  }

  _blast(x, y, z, vel, enemyHit) {
    const g = this.game;
    const fx = g.effects, audio = g.audio;
    const hl = Math.hypot(vel.x, vel.z) || 1;
    const dx = vel.x / hl, dz = vel.z / hl;
    fx?.sparks(x, y, z, 16, [1, 0.78, 0.4], 6.5);
    fx?.smoke(x, y + 0.2, z, 9, {
      color: [0.3, 0.28, 0.26], size: 1.5, rise: 1.3, life: 1.5, spread: 1.2, alpha: 0.5,
    });
    fx?.flash(x, y, z, 0xffb347, 3.2, 0.12);
    audio?.play('hit');
    if (!enemyHit) return;

    const enemies = g.combat?.enemies || [];
    const hitPoint = this._v3.set(x, y, z);
    const dir = new THREE.Vector3(dx, 0.15, dz);
    for (const e of enemies) {
      if (!e.alive || e.removed) continue;
      const c = e.centerPos(new THREE.Vector3());
      const d = Math.hypot(c.x - x, c.y - y, c.z - z);
      if (d > BLAST_RADIUS + 0.6 * (e.scale || 1)) continue;
      const dmg = Math.round(DAMAGE_CENTER + (DAMAGE_EDGE - DAMAGE_CENTER) * clamp(d / BLAST_RADIUS, 0, 1));
      const ox = c.x - x, oz = c.z - z;
      const ol = Math.hypot(ox, oz) || 1;
      dir.set(ox / ol, 0.15, oz / ol);
      e.takeDamage(dmg, hitPoint, dir, { heavy: true, source: 'cannon' });
      fx?.boneBurst(c.x, c.y, c.z, e.isBoss ? 10 : 5);
    }
    audio?.play('skeletonHit');
  }

  _remove(i) {
    const b = this.balls[i];
    try { this.game.scene.remove(b.mesh); } catch (e) { /* ignore */ }
    this.balls.splice(i, 1);
  }

  clear() {
    for (const b of this.balls) {
      try { this.game.scene.remove(b.mesh); } catch (e) { /* ignore */ }
    }
    this.balls.length = 0;
    const cannons = this.game.ship?.model?.cannons || [];
    for (const c of cannons) {
      c.cooldown = 0;
      c.recoil = 0;
      if (c.obj) c.obj.position.x = c.lx;
      if (c.barrel) c.barrel.position.x = 0;
    }
  }
}
