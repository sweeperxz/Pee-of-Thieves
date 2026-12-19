import * as THREE from 'three';
import { buildShipModel, sampleSection } from './ShipModel.js';
import { loadDutchShipAsset, applyDutchShipVisual } from './DutchShip.js';
import { waterHeight, waveDepthFactor } from '../world/WaterMath.js';
import { getTextures } from '../world/textures.js';
import {
  clamp, lerp, damp, smoothstep, TAU, normAngle, bearingFromDir, wrapAngle, dirFromBearing,
} from '../core/utils.js';

const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Foam ribbon trail (used for stern wake and bow waves)
// ---------------------------------------------------------------------------
const WAKE_VERT = /* glsl */`
attribute float aAlpha;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vAlpha = aAlpha;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const WAKE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uDay;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float a = t.a * vAlpha;
  if (a < 0.004) discard;
  vec3 col = uColor * (0.45 + 0.55 * uDay);
  gl_FragColor = vec4(col, a);
}`;

class WakeRibbon {
  constructor(scene, T, maxPts = 46, opts = {}) {
    this.maxPts = maxPts;
    this.pts = [];
    this.uvScale = opts.uvScale || 1;
    this.widthGrow = opts.widthGrow ?? 1.6;
    this.life = opts.life || 5.0;
    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG,
        uniforms: {
          uMap: { value: T.foamTex }, uColor: { value: new THREE.Color('#f2f7fa') }, uDay: { value: 1 },
        },
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    const maxVerts = (maxPts - 1) * 6;
    this.posArr = new Float32Array(maxVerts * 3);
    this.uvArr = new Float32Array(maxVerts * 2);
    this.alphaArr = new Float32Array(maxVerts);
    this.geo = this.mesh.geometry;
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uvArr, 2));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1));
    this.geo.setDrawRange(0, 0);
  }
  add(x, z, sx, sz, halfW, strength, time) {
    this.pts.push({ x, z, sx, sz, halfW, strength, t0: time });
    if (this.pts.length > this.maxPts) this.pts.shift();
  }
  update(time, waterY) {
    const pts = this.pts;
    // drop dead
    while (pts.length && time - pts[0].t0 > this.life) pts.shift();
    let vi = 0;
    const n = pts.length;
    const life = this.life;
    const alphaOf = (p) => {
      const u = clamp((time - p.t0) / life, 0, 1);
      return p.strength * Math.pow(1 - u, 1.7) * smoothstep(0, 0.08, u);
    };
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const ua = clamp((time - a.t0) / life, 0, 1), ub = clamp((time - b.t0) / life, 0, 1);
      const wa = a.halfW * (1 + ua * this.widthGrow), wb = b.halfW * (1 + ub * this.widthGrow);
      const aL = { x: a.x - a.sx * wa, z: a.z - a.sz * wa }, aR = { x: a.x + a.sx * wa, z: a.z + a.sz * wa };
      const bL = { x: b.x - b.sx * wb, z: b.z - b.sz * wb }, bR = { x: b.x + b.sx * wb, z: b.z + b.sz * wb };
      const ayL = waterY(aL.x, aL.z) + 0.16, ayR = waterY(aR.x, aR.z) + 0.16;
      const byL = waterY(bL.x, bL.z) + 0.16, byR = waterY(bR.x, bR.z) + 0.16;
      const alA = alphaOf(a), alB = alphaOf(b);
      const va = ua * this.life * 0.55 * this.uvScale, vb = ub * this.life * 0.55 * this.uvScale;
      const verts = [
        [aL.x, ayL, aL.z, 0, va, alA], [aR.x, ayR, aR.z, 1, va, alA], [bL.x, byL, bL.z, 0, vb, alB],
        [aR.x, ayR, aR.z, 1, va, alA], [bR.x, byR, bR.z, 1, vb, alB], [bL.x, byL, bL.z, 0, vb, alB],
      ];
      for (const v of verts) {
        this.posArr[vi * 3] = v[0]; this.posArr[vi * 3 + 1] = v[1]; this.posArr[vi * 3 + 2] = v[2];
        this.uvArr[vi * 2] = v[3]; this.uvArr[vi * 2 + 1] = v[4];
        this.alphaArr[vi] = v[5];
        vi++;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.setDrawRange(0, vi);
  }
  clear() { this.pts.length = 0; this.geo.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------------------
// Ship
// ---------------------------------------------------------------------------
export class Ship {
  constructor(scene, world, mats, renderer) {
    this.scene = scene;
    this.world = world;
    this.mats = mats;
    this.renderer = renderer;
    this.T = getTextures();

    this.object = new THREE.Group();
    this.object.name = 'Ship';
    this.object.rotation.order = 'YXZ';
    scene.add(this.object);
    this.model = buildShipModel(mats);
    this.object.add(this.model.root);
    this.ready = this._loadDutchShip(mats);

    // Kinematics
    this.x = 0; this.z = 0; this.yaw = 0;
    this.speed = 0;               // m/s forward
    this.yawRate = 0;
    this.steerInput = 0;          // -1 (starboard) .. +1 (port)
    this.rudderAngle = 0;
    this.sailTarget = 0;
    this.sailAmount = 0;
    this.anchorT = 0;             // 0 = raised, 1 = down
    this._anchorMoving = false;
    this._anchorDir = 0;
    this.capstanHold = false;     // true while the player works the capstan
    this._capstanSailTarget = 0;
    this.pitch = 0; this.roll = 0; this.heave = 0;
    this.sailEff = 0;
    this.windFill = 0;
    this.grounded = false;
    this.steered = false;
    this.impactCooldown = 0;
    this.pendingDamage = 0;
    this.shake = 0;
    this.hitFlash = 0;

    // Upgrades & condition
    this.upgrades = { sails: 0, hull: 0, rudder: 0, hold: 0 };
    this.maxHp = 100;
    this.hp = 100;

    // Wake ribbons
    const T = this.T;
    this.wakeStern = new WakeRibbon(scene, T, 46, { life: 5.5, uvScale: 1.0, widthGrow: 1.8 });
    this.wakeBowL = new WakeRibbon(scene, T, 30, { life: 3.0, uvScale: 1.5, widthGrow: 2.4 });
    this.wakeBowR = new WakeRibbon(scene, T, 30, { life: 3.0, uvScale: 1.5, widthGrow: 2.4 });
    this.wakeTimer = 0;
    this.bowTimer = 0;

    // scratch for env
    this._env = { time: 0, windAngle: 0, windStrength: 1, seaState: 1, night: 0 };
    this._chainDir = new THREE.Vector3();
    this._chainQ = new THREE.Quaternion();
    this._chainQ2 = new THREE.Quaternion();
    this._chainM = new THREE.Matrix4();
    this._chainP = new THREE.Vector3();
    this._chainUp = new THREE.Vector3(0, 1, 0);
    this._chainQ90 = new THREE.Quaternion().setFromAxisAngle(this._chainUp, Math.PI / 2);
    this._chainS = new THREE.Vector3(1, 1, 1);

    // Cached sample world positions for buoyancy
    this._deckPoints = [
      { x: -2.9, z: -4.0 }, { x: 2.9, z: -4.0 }, { x: -3.6, z: 2.0 }, { x: 3.6, z: 2.0 },
      { x: -2.9, z: 8.5 }, { x: 2.9, z: 8.5 },
    ];
  }

  // -------------------------------------------------------------------------
  // Loads the Dutch ship GLB and swaps it in as the visible model. Falls back to the
  // procedural ship if the asset is unavailable (see Docs/ASSET_PIPELINE.md).
  async _loadDutchShip(mats) {
    let timer = 0;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout 15000 ms')), 15000);
      });
      const asset = await Promise.race([loadDutchShipAsset(), timeout]);
      applyDutchShipVisual(this.model, mats, this.renderer, asset);
      return true;
    } catch (e) {
      console.warn('[ship] Dutch ship model not loaded, using procedural ship:', e?.message || e);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  setPosition(x, z, yaw = 0) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.speed = 0; this.yawRate = 0; this.steerInput = 0; this.rudderAngle = 0;
    this.sailTarget = 0; this.sailAmount = 0;
    this.anchorT = 0; this._anchorMoving = false; this._anchorDir = 0; this.capstanHold = false;
    this.wakeStern.clear(); this.wakeBowL.clear(); this.wakeBowR.clear();
    this.syncTransform(0, this._env);
  }

  get forwardX() { return -Math.sin(this.yaw); }
  get forwardZ() { return -Math.cos(this.yaw); }
  get forwardBearing() { return normAngle(-this.yaw); }
  get speedKnots() { return Math.abs(this.speed) * 1.944; }
  get anchorDown() { return this.anchorT > 0.85; }
  get anchorMoving() { return this._anchorMoving; }
  set anchorMoving(v) { this._anchorMoving = !!v; }

  setAnchorT(value, instant = false) {
    this.anchorT = clamp(Number.isFinite(value) ? value : 0, 0, 1);
    if (instant) {
      this._anchorMoving = false;
      this._anchorDir = 0;
      this.syncTransform(0, this._env);
    }
  }

  // -------------------------------------------------------------------------
  applyUpgrades(up, keepRatio = true) {
    const ratio = keepRatio ? this.hp / Math.max(1, this.maxHp) : 1;
    this.upgrades = { sails: 0, hull: 0, rudder: 0, hold: 0, ...(up || {}) };
    this.maxHp = 100 + this.upgrades.hull * 35;
    this.hp = Math.round(this.maxHp * clamp(ratio, 0, 1));
    if (!keepRatio) this.hp = this.maxHp;
    const vis = this.model.upgradeVisuals;
    if (vis.sailTrim) vis.sailTrim.forEach(g => { g.visible = this.upgrades.sails >= 2; });
    if (vis.wheelGilt) vis.wheelGilt.forEach(g => { g.visible = this.upgrades.rudder >= 1; });
    if (vis.armor) vis.armor.visible = this.upgrades.hull >= 1;
    if (vis.cargo) vis.cargo.visible = this.upgrades.hold >= 1;
  }

  damage(amount) {
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 1;
  }

  repairFull() { this.hp = this.maxHp; }

  // -------------------------------------------------------------------------
  // World helpers
  // -------------------------------------------------------------------------
  seabedAt(x, z) {
    let h = -25;
    const islands = this.world.islands;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      const dx = x - isl.cx, dz = z - isl.cz;
      const maxR = isl.R * 1.52;
      if (dx * dx + dz * dz > maxR * maxR) continue;
      const hh = isl.heightAt(x, z);
      if (hh > h) h = hh;
    }
    return h;
  }

  waterYAt(x, z) {
    const env = this._env;
    return waterHeight(x, z, env.time, env.windAngle, env.seaState, this.seabedAt(x, z));
  }

  // Local ship point → world XZ
  localToWorldXZ(lx, lz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: this.x + lx * c + lz * s, z: this.z - lx * s + lz * c };
  }
  worldToLocalXZ(wx, wz) {
    const dx = wx - this.x, dz = wz - this.z;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }

  // Deck surface height for a local point (also used by Player). Returns null if outside walkable deck.
  deckInfo(lx, lz) {
    const dp = this.model.deckProfile;
    if (dp) {
      if (lz > dp.maxZ || lz < dp.minZ) return null;
      if (Math.abs(lx) > dp.halfWidth(lz)) return null;
      return { y: dp.deckY, zone: 'main' };
    }
    if (lz > 11.15 || lz < -9.05) return null;
    const sec = sampleSection(lz);
    const limit = sec.w - 0.78;
    if (Math.abs(lx) > limit) return null;
    const DECK_MAIN = 2.05, DECK_Q = 3.05, DECK_FORE = 2.6;
    if (lz > 4.25) {
      if (lz < 4.75 && Math.abs(lx) > 3.1) return null;
      return { y: DECK_Q, zone: 'quarter' };
    }
    if (lz > 1.72) {
      // stairs ramp in the middle, rails on sides are blocked by the bulkhead
      if (Math.abs(lx) > 1.04) return null;
      const t = clamp((lz - 1.72) / (4.25 - 1.72), 0, 1);
      return { y: lerp(DECK_MAIN, DECK_Q, t), zone: 'stairs' };
    }
    if (lz < -9.3) return { y: DECK_FORE, zone: 'fore' };
    return { y: DECK_MAIN, zone: 'main' };
  }

  // -------------------------------------------------------------------------
  // Main update
  // -------------------------------------------------------------------------
  update(dt, env) {
    this._env = env;
    const { time, windAngle, windStrength, seaState, night } = env;

    // While the player is at the capstan, W/S turn the capstan instead of the sails
    // (GameBase feeds W/S into sailTarget for any 'helm' mode).
    if (this.capstanHold) {
      this.sailTarget = this._capstanSailTarget;
      this.steerInput = 0;
    }

    // ---- Wind & sail efficiency ----
    const fwdX = this.forwardX, fwdZ = this.forwardZ;
    const wX = Math.sin(windAngle), wZ = -Math.cos(windAngle); // wind blowing toward
    const dotF = fwdX * wX + fwdZ * wZ;
    // δ = angle between ship heading and where wind comes FROM
    const delta = Math.acos(clamp(-dotF, -1, 1));
    let eff;
    if (delta < 0.44) eff = 0;
    else if (delta < 1.50) eff = smoothstep(0.44, 1.38, delta);
    else eff = lerp(1, 0.72, smoothstep(1.5, 2.65, delta));
    this.sailEff = eff;
    // gentle luffing loss in very light or very strong wind
    const windPower = clamp(windStrength, 0.35, 1.5);
    this.windFill = clamp(sailAmount(this) * (0.35 + windPower * 0.55), 0, 1.2);

    // ---- Sails & speed ----
    this.sailTarget = clamp(this.sailTarget, 0, 1);
    this.sailAmount = moveTowardDamp(this.sailAmount, this.sailTarget, 0.55, dt); // ~1.8s full
    const up = this.upgrades;
    const maxSpeed = 13.2 * (1 + up.sails * 0.115) * (0.72 + 0.28 * windPower);
    const anchorHold = smoothstep(0.35, 0.9, this.anchorT);
    const targetSpeed = maxSpeed * eff * Math.pow(this.sailAmount, 0.85) * (this.grounded ? 0.15 : 1) * (1 - anchorHold);
    // Approach target speed: accelerate/decelerate (anchored ship brakes harder)
    const rate = targetSpeed > this.speed ? 0.34 : 0.42 + anchorHold * 3.0;
    this.speed = damp(this.speed, targetSpeed, rate, dt * 1.6);
    if (Math.abs(this.speed) < 0.015) this.speed = 0;

    // ---- Steering ----
    const turnBoost = 1 + up.rudder * 0.14;
    const authority = clamp(0.04 + Math.abs(this.speed) / 6.0, 0.04, 1.0);
    const maxYawRate = 0.46 * turnBoost * authority;
    const dirSign = this.speed < -0.2 ? -1 : 1;
    this.rudderAngle = damp(this.rudderAngle, this.steerInput, 4.5, dt);
    const targetYawRate = this.rudderAngle * maxYawRate * dirSign * (1 - anchorHold);
    this.yawRate = damp(this.yawRate, targetYawRate, 1.6 + anchorHold * 3.0, dt);
    this.yaw += this.yawRate * dt;
    this.yaw = wrapAngle(this.yaw);

    // ---- Collision check before moving ----
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    this.pendingDamage = 0;
    this.grounded = false;
    const step = this.speed * dt;
    const nx = this.x + fwdX * step, nz = this.z + fwdZ * step;
    // Check footprint: center, bow, stern, sides forward
    const checks = [[0, 0, -1.55], [0, -11.3, -1.05], [2.7, -7.0, -1.45], [-2.7, -7.0, -1.45], [3.9, 2.0, -1.8], [-3.9, 2.0, -1.8], [0, 10.6, -1.0]];
    let blocked = false, blockDepth = 0;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    for (const [lx, lz, keel] of checks) {
      const wx = nx + lx * c + lz * s, wz = nz - lx * s + lz * c;
      const ground = this.seabedAt(wx, wz);
      if (ground > keel + 0.02) { blocked = true; blockDepth = Math.max(blockDepth, ground - keel); }
    }
    // World boundary
    const rNew = Math.hypot(nx, nz);
    if (rNew > 1620) { blocked = true; }
    if (blocked) {
      const impact = Math.abs(this.speed);
      if (impact > 2.0 && this.impactCooldown <= 0) {
        this.impactCooldown = 0.8;
        const dmg = (impact - 1.5) * 1.55;
        this.pendingDamage = dmg;
        this.shake = clamp(impact * 0.09, 0.15, 0.7);
      }
      // gently push back out of terrain: reverse if heading in, otherwise just scrub speed
      this.grounded = true;
      this.speed *= Math.max(0, 1 - dt * (impact > 3 ? 9 : 4.5));
      // try to slide: project tiny move along tangent if sideways not blocked
      if (Math.abs(this.speed) > 0.2) {
        const tx = this.x + fwdX * step * 0.25 + fwdZ * step * 0.25 * Math.sign(this.rudderAngle || 1);
        const tz = this.z + fwdZ * step * 0.25 - fwdX * step * 0.25 * Math.sign(this.rudderAngle || 1);
        if (!this._pointBlocked(tx, tz)) { this.x = tx; this.z = tz; }
      }
      this.speed = clamp(this.speed, -1.2, 2.0);
    } else {
      this.x = nx; this.z = nz;
    }

    // ---- Buoyancy ----
    this.updateBuoyancy(dt, env);

    // ---- Visual sync ----
    this.syncTransform(dt, env);
    this.updateCannons(dt);

    // ---- Wake ----
    this.updateWake(dt, env);

    // ---- Damage from collision ----
    if (this.pendingDamage > 0) this.damage(this.pendingDamage);
    this.shake = damp(this.shake, 0, 5, dt);
    this.hitFlash = damp(this.hitFlash, 0, 4, dt);
    // slow self-repair while sailing? no. Keep damage persistent until repaired.

    // keep hp bounded
    if (this.hp > this.maxHp) this.hp = this.maxHp;
  }

  _pointBlocked(wx, wz) {
    if (Math.hypot(wx, wz) > 1620) return true;
    return this.seabedAt(wx, wz) > -1.4;
  }

  updateBuoyancy(dt, env) {
    const { time, windAngle, seaState } = env;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const H = (wx, wz) => waterHeight(wx, wz, time, windAngle, seaState, this.seabedAt(wx, wz));
    const pts = this._deckPoints;
    let hSum = 0;
    const hs = [];
    for (const p of pts) {
      const wx = this.x + p.x * c + p.z * s, wz = this.z - p.x * s + p.z * c;
      const h = H(wx, wz);
      hs.push(h); hSum += h;
    }
    // bow / stern / port / starboard estimates from the six samples
    const hPort = (hs[0] + hs[2] + hs[4]) / 3;
    const hStbd = (hs[1] + hs[3] + hs[5]) / 3;
    const hFwd = (hs[0] + hs[3]) / 2;   // forward pair
    const hAft = (hs[4] + hs[5]) / 2;   // aft pair
    const avg = hSum / hs.length;
    const targetHeave = avg - 0.12;
    const targetPitch = Math.atan2(hFwd - hAft, 9.0) * 0.85;
    const heelFromTurn = -this.yawRate * Math.abs(this.speed) * 0.034;
    const targetRoll = Math.atan2(hStbd - hPort, 7.4) * 0.8 + heelFromTurn;
    this.heave = damp(this.heave, targetHeave, 2.6, dt);
    this.pitch = damp(this.pitch, clamp(targetPitch, -0.3, 0.3), 2.4, dt);
    this.roll = damp(this.roll, clamp(targetRoll, -0.36, 0.36), 2.2, dt);
  }

  syncTransform(dt, env) {
    this.object.position.set(this.x, this.heave, this.z);
    this.object.rotation.set(this.pitch, this.yaw, this.roll);
    const time = env.time || 0;

    // Sails: furl/unfurl + billow
    const fill = clamp(this.sailAmount * (0.45 + 0.55 * clamp(this.windFill * 1.2, 0, 1.1)), 0, 1.1);
    for (let i = 0; i < this.model.sails.length; i++) {
      const sl = this.model.sails[i];
      sl.amount = this.sailAmount;
      const m = sl.mesh;
      const a = this.sailAmount;
      const visible = a > 0.035;
      m.visible = visible;
      if (visible) {
        const sy = Math.max(0.04, a);
        m.scale.set(1, sy, sl.gaff ? 1 : 0.35 + 0.65 * fill);
        if (sl.gaff) m.scale.x = 1;
      }
      const roll = this.model.furled[i];
      if (roll) roll.visible = a < 0.2;
    }
    // Dutch GLB: split sails furl/unfurl from their yards.
    if (this.model.dutchSailParts && this.model.dutchSailParts.length) {
      this.updateDutchSails(time, fill, env);
    } else if (this.model.dutchSails) {
      this.model.dutchSails.visible = this.sailAmount > 0.035;
    }
    // Flags & wheel
    this.model.uTime.value = time;
    const wa = env.windAngle;
    const wX = Math.sin(wa), wZ = -Math.cos(wa);
    // convert world wind vector to ship-local
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const lx = wX * cy - wZ * sy;
    const lz = wX * sy + wZ * cy;
    const flagRot = Math.atan2(-lz, lx);
    const strength = env.windStrength || 1;
    for (const fl of this.model.flags) {
      const cur = fl.mesh.rotation.y;
      const target = fl.baseRotY !== undefined ? fl.baseRotY : (fl.baseRotY = cur);
      void target;
      fl.mesh.rotation.y = flagRot;
      if (fl.mat.userData.uWindAmp) fl.mat.userData.uWindAmp.value = 0.55 + strength * 0.75;
    }
    if (this.model.wheel) {
      this.model.wheel.rotation.z = -this.rudderAngle * 2.35;
    }
    if (this.model.capstan && this.model.capstan.group) {
      this.model.capstan.group.rotation.y = this.anchorT * TAU * 3;
    }
    this.updateAnchorVisuals(time);
    // Lantern glow at night
    const night = clamp(env.night || 0, 0, 1);
    const glow = 0.25 + 0.75 * night;
    for (const g of this.model.lanternGlows) g.material.opacity = 0.12 + 0.55 * glow;
    if (this.model.lanternGlass) {
      const k = 0.28 + 0.85 * night;
      this.model.lanternGlass.color.setRGB(3.2 * k, 1.6 * k, 0.55 * k);
    }
  }

  updateDutchSails(time, fill, env) {
    const parts = this.model.dutchSailParts;
    const a = clamp(this.sailAmount, 0, 1);
    const windStrength = env.windStrength || 1;
    const billow = clamp(fill, 0, 1.05);
    const sy = 0.055 + 0.945 * a;
    const sx = 0.7 + 0.3 * a;
    const baseSz = lerp(0.28, 1, billow);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const m = part.mesh;
      const sway = Math.sin(time * 0.9 + part.phase) * 0.012 * a * (0.6 + 0.4 * windStrength);
      const swayX = Math.sin(time * 1.35 + part.phase * 1.7) * 0.02 * a * windStrength;
      m.scale.set(sx, sy, baseSz + sway);
      m.rotation.z = sway;
      m.rotation.x = swayX;
    }
  }

  updateCannons(dt) {
    const list = this.model.cannons;
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);
      if (c.recoil > 0) {
        c.recoil = Math.max(0, c.recoil - dt * 1.7);
        const k = c.recoil;
        c.obj.position.x = c.lx - c.side * 0.1 * k;
        if (c.barrel) c.barrel.position.x = -0.28 * k;
        if (c.recoil === 0) {
          c.obj.position.x = c.lx;
          if (c.barrel) c.barrel.position.x = 0;
        }
      }
    }
  }

  updateAnchorVisuals(time) {
    const a = this.model.anchor;
    if (!a) return;
    const t = this.anchorT;
    const sway = Math.sin(time * 1.4) * 0.035 * t;
    const y = lerp(a.raisedY, a.loweredY, t);
    a.group.position.set(a.x + sway, y, a.z + Math.cos(time * 1.1) * 0.025 * t);
    a.group.rotation.z = Math.sin(time * 1.7) * 0.07 * t;

    const h = a.hawse;
    const dx = a.group.position.x - h.x;
    const dy = y - h.y;
    const dz = a.group.position.z - h.z;
    const len = Math.hypot(dx, dy, dz) || 0.001;
    this._chainDir.set(dx / len, dy / len, dz / len);
    this._chainQ.setFromUnitVectors(this._chainUp, this._chainDir);
    const mesh = a.chain;
    const visibleLinks = clamp(Math.round(len / 0.17), 3, a.chainCount);
    mesh.count = visibleLinks;
    for (let i = 0; i < visibleLinks; i++) {
      const k = (i + 0.5) / visibleLinks;
      this._chainP.set(h.x + dx * k, h.y + dy * k, h.z + dz * k);
      this._chainQ2.copy(this._chainQ);
      if (i & 1) this._chainQ2.multiply(this._chainQ90);
      this._chainM.compose(this._chainP, this._chainQ2, this._chainS);
      mesh.setMatrixAt(i, this._chainM);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  updateWake(dt, env) {
    const { time } = env;
    const T = this.T;
    const day = 1 - clamp(env.night || 0, 0, 1) * 0.72;
    for (const rb of [this.wakeStern, this.wakeBowL, this.wakeBowR]) rb.mesh.material.uniforms.uDay.value = day;

    const sp = Math.abs(this.speed);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const fwdX = -s, fwdZ = -c;
    // side vector (ship local +X in world)
    const sx = c, sz = -s;

    this.wakeTimer -= dt;
    if (sp > 0.75 && !this.grounded && this.wakeTimer <= 0) {
      this.wakeTimer = clamp(0.11 - sp * 0.004, 0.055, 0.11);
      const p = this.localToWorldXZ(0, 11.9);
      const k = clamp(sp / 12, 0.15, 1);
      this.wakeStern.add(p.x, p.z, sx, sz, 1.5, 0.78 * k, time);
    }
    this.bowTimer -= dt;
    if (sp > 1.6 && !this.grounded && this.bowTimer <= 0) {
      this.bowTimer = 0.085;
      const k = clamp(sp / 12, 0.2, 1);
      const bowL = this.localToWorldXZ(-2.2, -9.6);
      const bowR = this.localToWorldXZ(2.2, -9.6);
      // bow ribbons: side vector angled outward/back
      const outAng = 0.95;
      const lxa = -sx * Math.cos(outAng) + fwdX * Math.sin(outAng) * -1;
      void lxa;
      // left outward = -sx,-sz rotated by ang toward forward
      const dlx = (-sx) * Math.cos(outAng) - fwdX * Math.sin(outAng);
      const dlz = (-sz) * Math.cos(outAng) - fwdZ * Math.sin(outAng);
      const drx = (sx) * Math.cos(outAng) - fwdX * Math.sin(outAng);
      const drz = (sz) * Math.cos(outAng) - fwdZ * Math.sin(outAng);
      const ln = Math.hypot(dlx, dlz) || 1, rn = Math.hypot(drx, drz) || 1;
      this.wakeBowL.add(bowL.x, bowL.z, dlx / ln, dlz / ln, 0.75, 0.85 * k, time);
      this.wakeBowR.add(bowR.x, bowR.z, drx / rn, drz / rn, 0.75, 0.85 * k, time);
    }

    const waterY = (x, z) => waterHeight(x, z, time, env.windAngle, env.seaState, this.seabedAt(x, z));
    this.wakeStern.update(time, waterY);
    this.wakeBowL.update(time, waterY);
    this.wakeBowR.update(time, waterY);
  }

  // Nearest island dock to the current ship position
  nearestDock(maxDist = 30) {
    let best = null, bd = Infinity;
    for (const isl of this.world.islands) {
      const d = Math.hypot(this.x - isl.dockEnd.x, this.z - isl.dockEnd.z);
      if (d < bd) { bd = d; best = isl; }
    }
    if (best && bd <= maxDist) return { island: best, dist: bd };
    return null;
  }

  // Is the ship close enough to the anchor spot of an island to be considered docked?
  dockedIsland() {
    const nd = this.nearestDock(34);
    if (!nd) return null;
    const isl = nd.island;
    const dAnchor = Math.hypot(this.x - isl.anchor.x, this.z - isl.anchor.z);
    return dAnchor < 26 ? isl : null;
  }
}

function sailAmount(ship) { return ship.sailAmount; }

function moveTowardDamp(cur, target, rate, dt) {
  const d = target - cur;
  if (Math.abs(d) < 0.002) return target;
  const step = rate * dt * (d > 0 ? 1 : 1.25);
  return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
}
