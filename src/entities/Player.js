import * as THREE from 'three';
import { clamp, lerp, damp, smoothstep, TAU, wrapAngle, angleDelta } from '../core/utils.js';
import { pointOnDock } from '../world/islands.js';

const EYE_HEIGHT = 1.68;
const FOOT_WALK = 4.3, FOOT_SPRINT = 6.5, FOOT_SWIM = 2.35;

export class Player {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.world = game.world;
    this.ship = game.ship;

    this.mode = 'foot'; // foot | ship | helm
    this.alive = true;
    this.maxHp = 100; this.hp = 100;
    this.rum = 3; this.maxRum = 3;
    this.invuln = 0;
    this.hurtFlash = 0;
    this.curse = 0;

    // foot state
    this.px = 0; this.py = 0; this.pz = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.yaw = 0; this.pitch = 0;
    this.onGround = true; this.swimming = false;
    this.diving = false; this.diveDepth = 0; this.submerged = false;
    this._bubbleT = 0;
    this.wading = 0;
    this.surface = 'terrain';
    this.currentIsland = null;
    this.stepDist = 0;
    this.bobPhase = 0; this.bobAmp = 0;
    this.camRoll = 0; this.camDip = 0;
    this.jumpReq = false;
    this.jumpPressed = false;
    this.airTime = 0;
    this.lastGroundY = 0;

    // ship-local state
    this.lx = 0; this.ly = 3.05; this.lz = 6.9;
    this.lvx = 0; this.lvz = 0;
    this.lYawVel = 0;

    // helm / capstan station (mode 'helm' with helmStation 'capstan' hides the weapon and frames the capstan)
    this.helmStation = 'wheel'; // 'wheel' | 'capstan'
    this._capstanSail = 0;
    this._capW = false; this._capS = false; this._capFxT = 0;

    // look deltas for weapon sway
    this.lookDX = 0; this.lookDY = 0;

    // camera shake
    this.shake = 0;
    this.recoilPitch = 0;
    this.recoilVel = 0;

    // world-space cached values
    this.pos = new THREE.Vector3(); // feet world
    this.eyePos = new THREE.Vector3();
    this.forwardDir = new THREE.Vector3(0, 0, -1);

    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this.mouseSensitivity = 0.0022;
  }

  // -------------------------------------------------------------------------
  // Teleports & mode switches
  // -------------------------------------------------------------------------
  placeOnLand(x, z, yaw = 0) {
    this.mode = 'foot';
    this.px = x; this.pz = z;
    const gi = this.world.groundInfo(x, z);
    this.py = gi ? Math.max(gi.y, 0.3) : 1.6;
    this.vx = this.vy = this.vz = 0;
    this.yaw = yaw; this.pitch = 0;
    this.onGround = true; this.swimming = false;
    this._clearWaterState();
    this.currentIsland = gi?.island || this.world.islandForPoint(x, z);
    this.syncFoot(0.016);
  }

  _clearWaterState() {
    this.diving = false; this.diveDepth = 0; this.submerged = false; this._bubbleT = 0;
  }

  placeAtIsland(isl, which = 'spawn') {
    let x, z;
    if (which === 'spawn') { x = isl.hub.spawn.x; z = isl.hub.spawn.z; }
    else if (which === 'plaza') { x = isl.plaza.x; z = isl.plaza.z; }
    else { x = isl.hub.spawn.x; z = isl.hub.spawn.z; }
    // face the seaward side of the plaza (toward dock) a bit off-center
    const dir = isl.out;
    const fx = dir.x * 0.8 + isl.right.x * 0.25, fz = dir.z * 0.8 + isl.right.z * 0.25;
    const yaw = Math.atan2(-fx, -fz);
    this.placeOnLand(x, z, yaw);
  }

  placeAtDockEnd(isl, yaw) {
    this.mode = 'foot';
    this.px = isl.dockEnd.x; this.pz = isl.dockEnd.z;
    this.py = isl.pier.y;
    this.vx = this.vy = this.vz = 0;
    this.currentIsland = isl;
    // face toward island plaza by default
    if (yaw === undefined) {
      const dx = isl.plaza.x - isl.dockEnd.x, dz = isl.plaza.z - isl.dockEnd.z;
      yaw = Math.atan2(-dx, -dz);
    }
    this.yaw = yaw; this.pitch = -0.05;
    this.onGround = true; this.swimming = false;
    this._clearWaterState();
    this.syncFoot(0.016);
  }

  boardShip() {
    const h = this.ship.model.helm;
    this.mode = 'ship';
    this.helmStation = 'wheel';
    this.ship.capstanHold = false;
    this.lx = 0; this.lz = h ? h.boardLz : 6.95; this.ly = h ? h.deckY : 3.05;
    this.lvx = 0; this.lvz = 0;
    this.yaw = 0; this.pitch = -0.04;
    this.jumpReq = false;
    this.jumpPressed = false;
    this._clearWaterState();
    this.swimming = false;
    this.refillRum();
  }

  // Climb/jump aboard at a projected hull position (used near any hull side, not only at the pier).
  boardShipAt(lx, lz) {
    const ship = this.ship;
    const h = ship.model.helm;
    const dp = ship.model.deckProfile;
    this.mode = 'ship';
    this.helmStation = 'wheel';
    if (dp) {
      let z = clamp(lz ?? (h ? h.boardLz : 5.15), dp.minZ + 0.3, dp.maxZ - 0.3);
      let x = clamp(lx ?? 0, -(dp.halfWidth(z) - 0.45), dp.halfWidth(z) - 0.45);
      // Resolve ship colliders so climbing aboard never puts the player inside one.
      const cols = ship.model.colliders || [];
      for (let iter = 0; iter < 3; iter++) {
        for (const c of cols) {
          const dx = x - c.x, dz = z - c.z, minD = c.r + 0.45;
          const d2 = dx * dx + dz * dz;
          if (d2 < minD * minD) {
            const d = Math.sqrt(d2);
            x = c.x + (d2 > 1e-6 ? dx / d : 1) * minD;
            z = c.z + (d2 > 1e-6 ? dz / d : 0) * minD;
            x = clamp(x, -(dp.halfWidth(z) - 0.35), dp.halfWidth(z) - 0.35);
            z = clamp(z, dp.minZ + 0.3, dp.maxZ - 0.3);
          }
        }
      }
      const info = ship.deckInfo(x, z);
      if (info) { this.lx = x; this.lz = z; this.ly = info.y; }
      else { this.lx = 0; this.lz = h ? h.boardLz : 5.15; this.ly = h ? h.deckY : dp.deckY; }
    } else {
      this.lx = 0; this.lz = h ? h.boardLz : 6.95; this.ly = h ? h.deckY : 3.05;
    }
    this.lvx = 0; this.lvz = 0;
    this.yaw = 0; this.pitch = -0.04;
    this.jumpReq = false;
    this.jumpPressed = false;
    this._clearWaterState();
    this.swimming = false;
    ship.capstanHold = false;
    this.refillRum();
  }

  disembark(isl) {
    this.placeAtDockEnd(isl);
  }

  enterHelm() {
    const ship = this.ship;
    this.mode = 'helm';
    this.helmStation = 'wheel';
    ship.capstanHold = false;
    ship.anchorMoving = false;
    this.yaw = 0; this.pitch = -0.24;
    this.game.audio?.play('creak');
  }

  // Grab the anchor capstan: W lowers the anchor when raised and raises it when lowered.
  enterCapstan() {
    const ship = this.ship;
    const cp = ship.model.capstan;
    if (!cp) return false;
    this.mode = 'helm';
    this.helmStation = 'capstan';
    this._capstanSail = ship.sailTarget;
    ship._capstanSailTarget = ship.sailTarget;
    ship.capstanHold = true;
    ship.steerInput = 0;
    ship._anchorDir = 0;
    ship.anchorMoving = false;
    this._capW = false; this._capS = false; this._capFxT = 0;
    this.yaw = 0.05; this.pitch = -0.46;
    this.game.audio?.play('creak');
    return true;
  }

  exitCapstan() {
    const ship = this.ship;
    const cp = ship.model.capstan || { x: 0, z: -2.85 };
    const h = ship.model.helm;
    this.mode = 'ship';
    this.helmStation = 'wheel';
    this.lx = cp.exitX ?? (cp.x ?? 0) + 0.8;
    this.lz = cp.exitZ ?? (cp.z ?? 0) + 1.2;
    this.ly = h ? h.deckY : (cp.y ?? 3.05);
    const info = ship.deckInfo(this.lx, this.lz);
    if (info) this.ly = info.y;
    this.lvx = 0; this.lvz = 0;
    this.yaw = 0; this.pitch = -0.05;
    this._clearWaterState();
    ship.capstanHold = false;
    ship.sailTarget = this._capstanSail ?? ship.sailTarget;
    ship.steerInput = 0;
    ship.anchorMoving = false;
    ship._anchorDir = 0;
    this._capW = false; this._capS = false;
    this.game?.audio?.play('creak');
  }

  exitHelm() {
    const ship = this.ship;
    if (this.helmStation === 'capstan') {
      this.exitCapstan();
      return;
    }
    const h = ship.model.helm;
    this.mode = 'ship';
    this.helmStation = 'wheel';
    this._clearWaterState();
    ship.capstanHold = false;
    this.lx = 0; this.lz = h ? h.exitLz : 7.05; this.ly = h ? h.deckY : 3.05;
    this.yaw = 0; this.pitch = -0.05;
  }

  refillRum() { this.rum = this.maxRum; }

  // -------------------------------------------------------------------------
  // Look & camera feedback
  // -------------------------------------------------------------------------
  applyLook(dx, dy, sensMul = 1) {
    const sens = this.mouseSensitivity * sensMul;
    if (this.mode === 'helm') {
      this.yaw = clamp(this.yaw - dx * sens, -1.25, 1.25);
      this.pitch = clamp(this.pitch - dy * sens, -0.7, 0.6);
    } else if (this.mode === 'foot') {
      this.yaw = wrapAngle(this.yaw - dx * sens);
      this.pitch = clamp(this.pitch - dy * sens, -1.45, 1.45);
    } else {
      this.yaw = wrapAngle(this.yaw - dx * sens);
      this.pitch = clamp(this.pitch - dy * sens, -1.35, 1.35);
    }
    this.lookDX += dx; this.lookDY += dy;
  }

  addRecoil(amount) {
    // pitch up impulse
    this.recoilVel += amount;
  }

  addShake(v) { this.shake = Math.min(1.4, this.shake + v); }

  // -------------------------------------------------------------------------
  // Damage & health
  // -------------------------------------------------------------------------
  takeDamage(amount, fromPos = null, kind = 'melee') {
    if (!this.alive || this.invuln > 0) return;
    const dmg = Math.max(1, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
    this.invuln = 0.32;
    this.hurtFlash = 1;
    if (kind !== 'fall' && kind !== 'drown') {
      this.curse = Math.max(this.curse, clamp(0.85 + dmg * 0.003, 0.85, 1));
    }
    this.addShake(clamp(0.3 + dmg * 0.02, 0.3, 0.9));
    const fx = this.game.effects;
    const audio = this.game.audio;
    audio?.play('hurt');
    let dirX = 0, dirZ = 0;
    if (fromPos) {
      const dx = this.pos.x - fromPos.x, dz = this.pos.z - fromPos.z;
      const d = Math.hypot(dx, dz) || 1;
      dirX = dx / d; dirZ = dz / d;
    }
    if (fx) {
      fx.sparks(this.pos.x, this.pos.y + 1.2, this.pos.z, 5, [0.9, 0.2, 0.15], 2.4);
      fx.floatText(`-${dmg}`, new THREE.Vector3(this.pos.x, this.pos.y + 2.0, this.pos.z), '#ff6b5a', 1.15);
    }
    // small knockback on foot
    if (this.mode === 'foot') {
      this.vx += dirX * 2.5; this.vz += dirZ * 2.5;
      if (kind === 'slam' || kind === 'dash') { this.vy = Math.max(this.vy, 3.6); this.onGround = false; }
    }
    this.game.onPlayerDamaged?.(dmg, kind);
    if (this.hp <= 0) this.die(fromPos);
  }

  die(fromPos) {
    if (!this.alive) return;
    this.alive = false;
    this.curse = 0;
    this._clearWaterState();
    this.game.audio?.play('death');
    this.game.onPlayerDied?.(fromPos);
  }

  reviveAt(isl) {
    this.alive = true;
    this.hp = this.maxHp; this.rum = this.maxRum;
    this.invuln = 1.2;
    this.curse = 0;
    this._clearWaterState();
    this.placeAtIsland(isl, 'spawn');
  }

  drinkRum() {
    if (!this.alive) return false;
    if (this.rum <= 0 || this.hp >= this.maxHp) return false;
    this.rum--;
    this.hp = Math.min(this.maxHp, this.hp + 45);
    this.game.audio?.play('drink');
    const fx = this.game.effects;
    if (fx) {
      const p = this.eyePos;
      fx.healBurst(p.x, p.y - 0.6, p.z);
      fx.floatText('+45', new THREE.Vector3(this.pos.x, this.pos.y + 2.0, this.pos.z), '#7df59a', 1.1);
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Queries used by enemies / weapons / UI
  // -------------------------------------------------------------------------
  getTargetPosition(out = new THREE.Vector3()) {
    if (this.mode === 'foot') return out.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
    return out.set(this.eyePos.x, this.eyePos.y - 0.25, this.eyePos.z);
  }
  getEyePosition(out = new THREE.Vector3()) { return out.copy(this.eyePos); }
  getForward(out = new THREE.Vector3()) { return out.copy(this.forwardDir); }

  // View-space info for weapon sway
  getWeaponSwayState() {
    const lx = this.lookDX, ly = this.lookDY;
    this.lookDX = 0; this.lookDY = 0;
    let sprinting = false;
    if (this.mode === 'foot') sprinting = this.movingFast && this.bobAmp > 0.8 && this.onGround;
    return {
      bobAmp: this.bobAmp, bobPhase: this.bobPhase, sprinting,
      lookDX: lx, lookDY: ly, steering: this.mode === 'helm',
      swimming: this.swimming, submerged: this.submerged, diveDepth: this.diveDepth,
      falling: this.mode === 'foot' && !this.onGround && !this.swimming,
    };
  }

  // -------------------------------------------------------------------------
  // Main update
  // -------------------------------------------------------------------------
  update(dt, input) {
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.2);
    if (this.curse > 0) this.curse = Math.max(0, this.curse - dt * 0.35);
    // recoil spring
    this.recoilVel += (-this.pitch * 0) * 0; // no-op keep simple
    this.shake = damp(this.shake, 0, 5.5, dt);
    const rec = this.recoilPitch;
    this.recoilPitch = damp(this.recoilPitch, 0, 10, dt);
    void rec;

    if (!this.alive) {
      // death camera sinks
      this.updateDeadCamera(dt);
      return;
    }

    if (this.mode === 'foot') this.updateFoot(dt, input);
    else if (this.mode === 'ship') this.updateShipWalk(dt, input);
    else this.updateHelm(dt, input);

    // finalize world forward vector from camera
    this.camera.getWorldDirection(this.forwardDir);
  }

  // -------------------------------------------------------------------------
  updateFoot(dt, input) {
    const world = this.world;
    const fx = this.game.effects, audio = this.game.audio;
    this.jumpPressed = this.jumpReq;
    this.jumpReq = false;
    const fwdIn = input.fwd, rightIn = input.right;
    // wish direction
    const fxD = -Math.sin(this.yaw), fzD = -Math.cos(this.yaw);
    const rxD = Math.cos(this.yaw), rzD = -Math.sin(this.yaw);
    let wx = fxD * fwdIn + rxD * rightIn, wz = fzD * fwdIn + rzD * rightIn;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }

    const wantSprint = input.sprint && fwdIn > 0.1 && !this.swimming;
    let maxSp = wantSprint ? FOOT_SPRINT : FOOT_WALK;
    if (this.swimming) maxSp = FOOT_SWIM * lerp(1, 0.85, clamp(this.diveDepth, 0, 1));
    else if (this.wading > 0.35) maxSp *= lerp(1, 0.62, clamp(this.wading, 0, 1));
    this.movingFast = wantSprint && wl > 0.1;

    // horizontal velocity
    const accel = this.onGround || this.swimming ? 13 : 4.2;
    this.vx = damp(this.vx, wx * maxSp, accel, dt);
    this.vz = damp(this.vz, wz * maxSp, accel, dt);

    // candidate position
    const nx = this.px + this.vx * dt, nz = this.pz + this.vz * dt;
    // boundary
    const rr = Math.hypot(nx, nz);
    let allowMove = rr < 1615;

    if (allowMove) {
      const gi = world.groundInfo(nx, nz);
      const groundH = gi ? gi.y : -25;
      if (groundH < -2.7) allowMove = false; // too deep: strong current
      else if (this.onGround && !this.swimming) {
        // block if stepping up too steep a wall
        const rise = groundH - this.py;
        const horiz = Math.hypot(nx - this.px, nz - this.pz);
        if (rise > 0.9 && rise > horiz * 2.6) allowMove = false;
      }
    }
    if (allowMove) { this.px = nx; this.pz = nz; }
    else { this.vx *= 0.2; this.vz *= 0.2; }

    // obstacle pushing (circles)
    for (const ob of world.obstacles) {
      const dx = this.px - ob.x, dz = this.pz - ob.z;
      const minD = ob.r + 0.42;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-5) {
        const d = Math.sqrt(d2);
        this.px = ob.x + dx / d * minD; this.pz = ob.z + dz / d * minD;
      }
    }
    // station & NPC solid cores
    for (const it of world.interactables) {
      const r = it.type === 'ghost' ? 0.75 : 1.15;
      const dx = this.px - it.pos.x, dz = this.pz - it.pos.z;
      const d2 = dx * dx + dz * dz;
      const minD = r + 0.38;
      if (d2 < minD * minD && d2 > 1e-5) {
        const d = Math.sqrt(d2);
        this.px = it.pos.x + dx / d * minD; this.pz = it.pos.z + dz / d * minD;
      }
    }

    // ground / swimming evaluation
    const gi = world.groundInfo(this.px, this.pz);
    const groundY = gi ? gi.y : -25;
    this.surface = gi?.surface || 'terrain';
    this.currentIsland = gi?.island || world.islandForPoint(this.px, this.pz, 1.35);
    const waterY = this.ship.waterYAt(this.px, this.pz);
    const depthHere = Math.max(0, waterY - groundY);

    // swimming check: ground deep below water surface and player low
    const wasSwimming = this.swimming;
    if (groundY < waterY - 1.25 && this.py < waterY - 0.55) {
      this.swimming = true;
    } else if (groundY >= waterY - 1.15 && this.py <= groundY + 0.05) {
      this.swimming = false;
    } else if (this.py > waterY + 0.35) {
      this.swimming = false;
    }

    if (this.swimming) {
      // Shift held: dive smoothly; released: float back up. Seabed stops the descent.
      this.diving = !!input.sprint;
      this.diveDepth = damp(this.diveDepth, this.diving ? 1 : 0, this.diving ? 0.85 : 1.3, dt);
      const surfaceBob = Math.sin(this.bobPhase * 0.6) * 0.05 * (1 - this.diveDepth);
      const targetFeet = Math.max(waterY - 1.22 - 4.5 * this.diveDepth + surfaceBob, groundY + 0.72);
      const vTarget = clamp((targetFeet - this.py) * 3.2, -2.4, 2.4);
      this.vy = damp(this.vy, vTarget, 6, dt);
      this.py += this.vy * dt;
      this.onGround = false; this.airTime = 0;
      this.wading = 1;
      this.bobPhase += dt * 2.2 * (Math.hypot(this.vx, this.vz) > 0.4 ? 1 : 0.35) * (1 - this.diveDepth * 0.5);
      // bubbles / small swirl while submerged
      if (this.submerged || this.diveDepth > 0.35) {
        this._bubbleT -= dt;
        if (this._bubbleT <= 0) {
          this._bubbleT = 0.42 + Math.random() * 0.35;
          if (fx) {
            const bx = this.px - Math.sin(this.yaw) * 1.0 + (Math.random() - 0.5) * 0.8;
            const bz = this.pz - Math.cos(this.yaw) * 1.0 + (Math.random() - 0.5) * 0.8;
            fx.foamBurst(bx, this.py + 1.5, bz, 4, 0.4, [0.78, 0.97, 1.0], 1.5);
          }
        }
      } else this._bubbleT = 0;
      // surface splashes & sounds while swimming
      this.stepDist += Math.hypot(this.vx, this.vz) * dt;
      if (this.stepDist > 2.2) {
        this.stepDist = 0;
        audio?.play('stepWater');
        if (fx && this.diveDepth < 0.25) fx.footstepSplash(this.px, waterY, this.pz, 0.9);
      }
      if (!wasSwimming) {
        audio?.play('splash', { power: 0.8 });
        if (fx) fx.splash(this.px, waterY, this.pz, 14, 1.1);
      }
    } else {
      if (wasSwimming) { this.vy = Math.min(this.vy, 0); this.diving = false; }
      this.diveDepth = damp(this.diveDepth, 0, 5, dt);
      // land / wading physics
      if (this.jumpPressed && this.onGround) {
        this.vy = 6.1; this.onGround = false; this.airTime = 0;
        audio?.play('jump');
      }
      this.jumpPressed = false;
      this.vy -= 17.5 * dt;
      this.py += this.vy * dt;
      this.wading = clamp((waterY - this.py) / 1.1, 0, 1) * (depthHere > 0.05 ? 1 : 0);
      const wasOnGround = this.onGround;
      if (this.py <= groundY) {
        // landing
        if (!wasOnGround && this.vy < -6.5) {
          audio?.play('land');
          this.camDip = 0.16;
          if (fx) fx.dust(this.px, groundY + 0.1, this.pz, 4, [0.65, 0.58, 0.45]);
        }
        // wading splash on landing
        if (!wasSwimming && !wasOnGround && this.vy < -2 && waterY > groundY + 0.15) {
          this.swimming = true;
        }
        this.py = groundY; this.vy = 0; this.onGround = true; this.airTime = 0;
      } else {
        this.onGround = false;
        this.airTime += dt;
        // walked off pier into shallow water/deep → handled next frames by swimming
      }
      // footsteps & bob
      const hSpeed = Math.hypot(this.vx, this.vz);
      if (this.onGround && hSpeed > 0.4) {
        this.bobPhase += dt * hSpeed * 2.35;
        this.stepDist += hSpeed * dt;
        const stepLen = wantSprint ? 2.0 : 1.75;
        if (this.stepDist >= stepLen) {
          this.stepDist = 0;
          if (this.wading > 0.12) {
            audio?.play('stepWater');
            if (fx && this.wading > 0.3) fx.footstepSplash(this.px, waterY, this.pz, 0.6 + this.wading * 0.4);
          } else if (this.surface === 'wood') {
            audio?.play('stepWood');
          } else {
            audio?.play('stepSand');
          }
        }
      } else if (this.onGround) {
        this.stepDist = Math.min(this.stepDist, 1.2);
      }
    }

    // Camera target bob amplitude
    const hSpeed = Math.hypot(this.vx, this.vz);
    const targetAmp = (this.onGround && !this.swimming && hSpeed > 0.5) ? (wantSprint ? 1.35 : 1.0) : 0;
    this.bobAmp = damp(this.bobAmp, targetAmp, 8, dt);
    this.camDip = damp(this.camDip, 0, 8, dt);
    this.camRoll = damp(this.camRoll, -rightIn * 0.012, 6, dt);

    // staying on ship deck? (foot mode shouldn't happen on ship)
    this.syncFoot(dt);
    this.submerged = this.eyePos.y < waterY - 0.05;
  }

  syncFoot(dt) {
    const cam = this.camera;
    const bobY = Math.sin(this.bobPhase * 2) * 0.042 * this.bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.028 * this.bobAmp;
    const swimY = this.swimming ? Math.sin(this.bobPhase * 1.1) * 0.03 : 0;
    this.pos.set(this.px, this.py, this.pz);
    // shake
    const sh = this.shake * this.shake;
    const shP = (Math.random() - 0.5) * sh * 0.055;
    const shY = (Math.random() - 0.5) * sh * 0.055;
    const shR = (Math.random() - 0.5) * sh * 0.04;
    // camera position (with head bob, right-offset sway)
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    cam.position.set(
      this.px + rx * bobX + this.vx * 0.006,
      this.py + EYE_HEIGHT + bobY + swimY + swimY - this.camDip - (this.swimming ? 0.18 : 0),
      this.pz + rz * bobX + this.vz * 0.006
    );
    this.eyePos.copy(cam.position);
    const pitchTotal = clamp(this.pitch + this.recoilPitch + shP, -1.5, 1.5);
    const yawTotal = this.yaw + shY;
    const rollTotal = this.camRoll + shR + (this.swimming ? Math.sin(this.bobPhase) * 0.025 : 0);
    cam.quaternion.setFromEuler(this._e.set(pitchTotal, yawTotal, rollTotal, 'YXZ'));
    void dt;
  }

  // -------------------------------------------------------------------------
  updateShipWalk(dt, input) {
    const ship = this.ship;
    const fx = this.game.effects, audio = this.game.audio;
    ship.object.updateMatrixWorld();
    const fwdIn = input.fwd, rightIn = input.right;
    // local forward for player
    const fxD = -Math.sin(this.yaw), fzD = -Math.cos(this.yaw);
    const rxD = Math.cos(this.yaw), rzD = -Math.sin(this.yaw);
    let wx = fxD * fwdIn + rxD * rightIn, wz = fzD * fwdIn + rzD * rightIn;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const wantSprint = input.sprint && fwdIn > 0.1 && wl > 0.1;
    const maxSp = wantSprint ? 5.1 : 3.6;
    this.movingFast = wantSprint;
    this.lvx = damp(this.lvx, wx * maxSp, 13, dt);
    this.lvz = damp(this.lvz, wz * maxSp, 13, dt);

    // candidate move with deck constraints
    let tx = this.lx + this.lvx * dt, tz = this.lz + this.lvz * dt;
    const check = (x, z) => {
      const info = ship.deckInfo(x, z);
      if (!info) return null;
      if (info.y - this.ly > 0.72) return null;
      return info;
    };
    let info = check(tx, tz);
    if (!info) {
      // slide along axes
      const infoX = check(tx, this.lz);
      if (infoX) { tz = this.lz; info = infoX; }
      else {
        const infoZ = check(this.lx, tz);
        if (infoZ) { tx = this.lx; info = infoZ; }
        else { tx = this.lx; tz = this.lz; info = ship.deckInfo(tx, tz); this.lvx = 0; this.lvz = 0; }
      }
    }
    if (info) {
      this.lx = tx; this.lz = tz;
      this.ly = damp(this.ly, info.y, 16, dt);
    }
    // colliders in local ship coords (the active ship visual supplies its own obstacles)
    const cols = ship.model.colliders || [];
    for (const c of cols) {
      const dx = this.lx - c.x, dz = this.lz - c.z;
      const minD = c.r + 0.32;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-5) {
        const d = Math.sqrt(d2);
        const nxp = c.x + dx / d * minD, nzp = c.z + dz / d * minD;
        if (ship.deckInfo(nxp, nzp)) { this.lx = nxp; this.lz = nzp; }
      }
    }
    // bob & steps
    const hSpeed = Math.hypot(this.lvx, this.lvz);
    if (hSpeed > 0.35) {
      this.bobPhase += dt * hSpeed * 2.5;
      this.stepDist += hSpeed * dt;
      if (this.stepDist > 1.6) {
        this.stepDist = 0;
        audio?.play('stepWood');
      }
    }
    const targetAmp = hSpeed > 0.5 ? (wantSprint ? 1.25 : 0.95) : 0;
    this.bobAmp = damp(this.bobAmp, targetAmp, 8, dt);
    this.camDip = damp(this.camDip, 0, 8, dt);
    this.camRoll = damp(this.camRoll, -rightIn * 0.01, 6, dt);

    // camera in ship space
    const bobY = Math.sin(this.bobPhase * 2) * 0.04 * this.bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.025 * this.bobAmp;
    const eyeLocalY = this.ly + EYE_HEIGHT - 0.05 + bobY - this.camDip;
    // head position in local coords: offset along local right vector
    const rxL = Math.cos(this.yaw), rzL = -Math.sin(this.yaw);
    this._v.set(this.lx + rxL * bobX, eyeLocalY, this.lz + rzL * bobX);
    ship.object.localToWorld(this._v);
    const sh = this.shake * this.shake;
    this.camera.position.copy(this._v);
    this.eyePos.copy(this._v);
    this.camera.position.x += (Math.random() - 0.5) * sh * 0.2;
    this.camera.position.y += (Math.random() - 0.5) * sh * 0.2;
    const shP = (Math.random() - 0.5) * sh * 0.05;
    const shY = (Math.random() - 0.5) * sh * 0.05;
    const shR = (Math.random() - 0.5) * sh * 0.04;
    this._q.setFromEuler(this._e.set(clamp(this.pitch + this.recoilPitch + shP, -1.42, 1.42), this.yaw + shY, this.camRoll + shR, 'YXZ'));
    this.camera.quaternion.copy(ship.object.quaternion).multiply(this._q);

    // world pos of player feet
    this._v2.set(this.lx, this.ly, this.lz);
    ship.object.localToWorld(this._v2);
    this.pos.copy(this._v2);
  }

  // -------------------------------------------------------------------------
  updateHelm(dt, input) {
    const ship = this.ship;
    ship.object.updateMatrixWorld();
    const sh = this.shake * this.shake;
    const shP = (Math.random() - 0.5) * sh * 0.04, shY = (Math.random() - 0.5) * sh * 0.04;

    // Capstan station: fixed camera at the windlass, look driven by the mouse.
    if (this.helmStation === 'capstan' && ship.model.capstan) {
      const cp = ship.model.capstan;
      const localPos = this._v.set(
        cp.camX ?? cp.x ?? 0,
        cp.camY ?? (cp.y ?? 1.95) + 1.76,
        cp.camZ ?? (cp.z ?? 0) + 1.1,
      );
      ship.object.localToWorld(localPos);
      this.camera.position.copy(localPos);
      this.eyePos.copy(localPos);
      this._q.setFromEuler(this._e.set(clamp(this.pitch + shP, -1.2, 0.65), this.yaw + shY, 0, 'YXZ'));
      this.camera.quaternion.copy(ship.object.quaternion).multiply(this._q);
      this._v2.set(cp.x ?? 0, cp.y ?? 1.95, cp.z ?? 0);
      ship.object.localToWorld(this._v2);
      this.pos.copy(this._v2);
      this.bobAmp = damp(this.bobAmp, 0, 8, dt);
      this.movingFast = false;
      return;
    }

    const h = ship.model.helm;
    // camera fixed behind the wheel (positions come from the active ship visual layout)
    const moving = Math.abs(ship.yawRate) > 0.05 || Math.abs(ship.speed) > 0.5;
    const sway = Math.sin(performance.now() * 0.0012) * 0.012 + (moving ? Math.sin(performance.now() * 0.004) * 0.008 : 0);
    const localPos = this._v.set(
      (h ? h.camX : 0) + sway + ship.rudderAngle * 0.06,
      h ? h.camY : 3.05 + 1.76,
      h ? h.camZ : 7.12,
    );
    // wheel bobbing with ship already applies via ship quaternion; add subtle roll of helmsman
    ship.object.localToWorld(localPos);
    this.camera.position.copy(localPos);
    this.eyePos.copy(localPos);
    this._q.setFromEuler(this._e.set(clamp(this.pitch + shP, -0.8, 0.65), this.yaw + shY, 0, 'YXZ'));
    this.camera.quaternion.copy(ship.object.quaternion).multiply(this._q);
    // position for enemy target: at the helm
    this._v2.set(h ? h.wheelX : 0, h ? h.standY : 3.05, h ? h.standZ : 6.6);
    ship.object.localToWorld(this._v2);
    this.pos.copy(this._v2);
    this.bobAmp = damp(this.bobAmp, 0, 8, dt);
    this.movingFast = false;
  }

  updateDeadCamera(dt) {
    // slow fall
    this.camDip = damp(this.camDip, 1.1, 2.5, dt);
    this.camera.position.y -= this.camDip * 0.0 * dt;
    const e = this._e.set(clamp(this.pitch - 0.3, -1.5, 0.4), this.yaw, 0.25, 'YXZ');
    this.camera.quaternion.setFromEuler(e);
  }
}
