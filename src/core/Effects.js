import * as THREE from 'three';
import { getTextures } from '../world/textures.js';
import { randRange, clamp, lerp, TAU } from './utils.js';

const PARTICLE_VERT = /* glsl */`
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.15, -mv.z), 0.0, 260.0);
  gl_Position = projectionMatrix * mv;
}`;
const PARTICLE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uMap;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}`;

class ParticleSystem {
  constructor(scene, map, max, blending = THREE.NormalBlending, renderOrder = 6) {
    this.max = max;
    this.cursor = 0;
    this.parts = new Array(max).fill(null).map(() => ({ alive: false }));
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.geo = geo;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
      uniforms: { uMap: { value: map }, uScale: { value: 620 } },
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    scene.add(this.points);
  }
  spawn(o) {
    let p = null;
    for (let i = 0; i < this.max; i++) {
      const idx = (this.cursor + i) % this.max;
      if (!this.parts[idx].alive) { p = this.parts[idx]; this.cursor = (idx + 1) % this.max; break; }
    }
    if (!p) { p = this.parts[this.cursor]; this.cursor = (this.cursor + 1) % this.max; }
    p.alive = true;
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.gravity = o.gravity ?? 9.8;
    p.drag = o.drag ?? 0.4;
    p.life = 0;
    p.maxLife = o.life || 1;
    p.size0 = o.size0 ?? 0.3;
    p.size1 = o.size1 ?? p.size0;
    p.r = o.r ?? 1; p.g = o.g ?? 1; p.b = o.b ?? 1;
    p.alpha0 = o.alpha ?? 0.9;
    p.fadeIn = o.fadeIn ?? 0.04;
    p.fadePow = o.fadePow ?? 1.4;
    p.floor = o.floor ?? -Infinity;
    p.bounce = o.bounce ?? 0;
    return p;
  }
  update(dt) {
    const pos = this.pos, col = this.col, size = this.size, alpha = this.alpha;
    for (let i = 0; i < this.max; i++) {
      const p = this.parts[i];
      if (!p.alive) { alpha[i] = 0; continue; }
      p.life += dt;
      if (p.life >= p.maxLife) { p.alive = false; alpha[i] = 0; continue; }
      p.vy -= p.gravity * dt;
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < p.floor) {
        p.y = p.floor;
        if (p.bounce > 0) { p.vy = -p.vy * p.bounce; p.vx *= 0.55; p.vz *= 0.55; if (Math.abs(p.vy) < 0.4) p.vy = 0; }
        else { p.vy = 0; p.vx *= 0.7; p.vz *= 0.7; }
      }
      const k = p.life / p.maxLife;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      const c = (p.glow ? 1 + (1 - k) * 2.2 : 1);
      col[i * 3] = p.r * c; col[i * 3 + 1] = p.g * c; col[i * 3 + 2] = p.b * c;
      size[i] = lerp(p.size0, p.size1, k);
      const fin = clamp(k / Math.max(0.001, p.fadeIn), 0, 1);
      alpha[i] = p.alpha0 * fin * Math.pow(1 - k, p.fadePow);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    const T = getTextures();
    this.soft = new ParticleSystem(scene, T.foamParticle, 420, THREE.NormalBlending, 6);
    this.smokePool = new ParticleSystem(scene, T.smokeParticle, 260, THREE.NormalBlending, 5);
    this.spark = new ParticleSystem(scene, T.sparkParticle, 360, THREE.AdditiveBlending, 7);

    // Flash sprites pool
    this.flashes = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.SpriteMaterial({ map: T.glow, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const s = new THREE.Sprite(m);
      s.visible = false; s.frustumCulled = false;
      scene.add(s);
      this.flashes.push({ sprite: s, t: 0, life: 0.1, size: 2, active: false });
    }
    // DOM layer for floating texts
    this.layer = document.getElementById('float-layer');
    if (!this.layer) {
      this.layer = document.createElement('div');
      this.layer.id = 'float-layer';
      document.body.appendChild(this.layer);
    }
    this.floats = [];
    for (let i = 0; i < 32; i++) {
      const el = document.createElement('div');
      el.className = 'float-text';
      el.style.display = 'none';
      this.layer.appendChild(el);
      this.floats.push({ el, active: false, pos: new THREE.Vector3(), life: 0, maxLife: 1, vy: 1.2, xDrift: 0 });
    }
    this._v = new THREE.Vector3();
    this.density = 1; // particle count multiplier set by quality preset (Effects.setQuality)
  }

  setQuality(level) {
    const table = [0.35, 0.65, 1.0, 1.35];
    const i = clamp(Math.round(Number(level) || 0), 0, table.length - 1);
    this.density = table[i];
  }

  _count(n) {
    if (!(n > 0)) return 0;
    return Math.max(1, Math.round(n * this.density));
  }

  // ---- Water & foam ----
  splash(x, y, z, count = 10, power = 1, dirX = 0, dirZ = 0) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = (0.8 + Math.random() * 1.8) * power;
      const up = (1.6 + Math.random() * 3.0) * power;
      this.soft.spawn({
        x: x + (Math.random() - 0.5) * 0.5, y: y + 0.1, z: z + (Math.random() - 0.5) * 0.5,
        vx: Math.cos(a) * sp + dirX * power * 1.5, vy: up, vz: Math.sin(a) * sp + dirZ * power * 1.5,
        gravity: 9.8, drag: 0.25, life: 0.55 + Math.random() * 0.45,
        size0: 0.28 + Math.random() * 0.28, size1: 0.65 + Math.random() * 0.5,
        r: 0.93, g: 0.97, b: 1.0, alpha: 0.8, fadeIn: 0.02, fadePow: 1.6,
      });
    }
  }
  foamBurst(x, y, z, count = 8, spread = 1.2, color = [1, 1, 1], up = 1.2) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = Math.random() * spread;
      this.soft.spawn({
        x: x + (Math.random() - 0.5) * 0.6, y: y + 0.1, z: z + (Math.random() - 0.5) * 0.6,
        vx: Math.cos(a) * sp, vy: up * (0.4 + Math.random()), vz: Math.sin(a) * sp,
        gravity: 0.6, drag: 1.6, life: 0.5 + Math.random() * 0.6,
        size0: 0.4, size1: 1.4 + Math.random() * 0.8,
        r: color[0], g: color[1], b: color[2], alpha: 0.55, fadeIn: 0.1, fadePow: 1.5,
      });
    }
  }
  footstepSplash(x, y, z, power = 0.6) {
    const count = this._count(4);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      this.soft.spawn({
        x: x + Math.cos(a) * 0.2, y: y + 0.08, z: z + Math.sin(a) * 0.2,
        vx: Math.cos(a) * 0.7 * power, vy: 1.2 * power + Math.random() * 0.8, vz: Math.sin(a) * 0.7 * power,
        gravity: 9.8, drag: 0.3, life: 0.4 + Math.random() * 0.25,
        size0: 0.2, size1: 0.4, r: 0.9, g: 0.96, b: 1.0, alpha: 0.65, fadeIn: 0.02,
      });
    }
  }

  // ---- Smoke & dust ----
  smoke(x, y, z, count = 6, { color = [0.62, 0.62, 0.64], size = 0.8, rise = 1.4, life = 2.0, spread = 0.35, alpha = 0.5 } = {}) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      this.smokePool.spawn({
        x: x + (Math.random() - 0.5) * 0.3, y: y + (Math.random() - 0.5) * 0.2, z: z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * spread * 2, vy: rise * (0.6 + Math.random() * 0.7), vz: (Math.random() - 0.5) * spread * 2,
        gravity: -0.2, drag: 0.8, life: life * (0.7 + Math.random() * 0.6),
        size0: size * 0.45, size1: size * (1.8 + Math.random() * 0.8),
        r: color[0], g: color[1], b: color[2], alpha, fadeIn: 0.12, fadePow: 1.3,
      });
    }
  }
  muzzleSmoke(x, y, z, dx, dz) {
    const count = this._count(5);
    for (let i = 0; i < count; i++) {
      this.smokePool.spawn({
        x, y, z, vx: dx * (2.5 + Math.random() * 2) + (Math.random() - 0.5), vy: 0.5 + Math.random() * 0.8, vz: dz * (2.5 + Math.random() * 2) + (Math.random() - 0.5),
        gravity: -0.3, drag: 2.0, life: 0.9 + Math.random() * 0.7,
        size0: 0.22, size1: 1.3, r: 0.78, g: 0.78, b: 0.8, alpha: 0.42, fadeIn: 0.05, fadePow: 1.5,
      });
    }
    this.flash(x + dx * 0.3, y, z + dz * 0.3, 0xffc46a, 1.6, 0.07);
  }
  dust(x, y, z, count = 6, color = [0.6, 0.52, 0.4]) {
    this.smoke(x, y, z, count, { color, size: 0.6, rise: 0.6, life: 1.1, spread: 0.9, alpha: 0.34 });
  }

  // ---- Sparks / bones ----
  sparks(x, y, z, count = 10, color = [1.0, 0.72, 0.32], speed = 4) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, b = Math.random() * Math.PI - Math.PI / 2;
      const sp = (0.4 + Math.random()) * speed;
      this.spark.spawn({
        x, y, z, vx: Math.cos(a) * Math.cos(b) * sp, vy: Math.abs(Math.sin(b)) * sp + 0.8, vz: Math.sin(a) * Math.cos(b) * sp,
        gravity: 9.8, drag: 0.7, life: 0.3 + Math.random() * 0.45,
        size0: 0.16, size1: 0.04, r: color[0], g: color[1], b: color[2], alpha: 1.0, fadeIn: 0.01, fadePow: 1.0, glow: true,
      });
    }
  }
  boneBurst(x, y, z, count = 8, color = [0.88, 0.84, 0.72]) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = 1 + Math.random() * 3.2;
      this.soft.spawn({
        x, y: y + 0.6, z, vx: Math.cos(a) * sp, vy: 2 + Math.random() * 3.2, vz: Math.sin(a) * sp,
        gravity: 12, drag: 0.3, life: 0.9 + Math.random() * 0.6,
        size0: 0.22 + Math.random() * 0.14, size1: 0.14, r: color[0], g: color[1], b: color[2], alpha: 0.95, fadeIn: 0.01, fadePow: 2.2, bounce: 0.35,
      });
      this.foamBurst(x, y + 0.6, z, 1, 1.5, [0.55, 0.9, 0.85], 1.0);
    }
  }
  soulBurst(x, y, z, count = 14, color = [0.4, 1.8, 1.5]) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = 0.5 + Math.random() * 1.8;
      this.spark.spawn({
        x, y: y + Math.random() * 0.8, z, vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 2.8, vz: Math.sin(a) * sp,
        gravity: -0.8, drag: 1.1, life: 0.7 + Math.random() * 0.8,
        size0: 0.3, size1: 0.05, r: color[0], g: color[1], b: color[2], alpha: 0.95, fadeIn: 0.03, fadePow: 1.1, glow: true,
      });
    }
  }
  healBurst(x, y, z) {
    const count = this._count(10);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, r = Math.random() * 0.6;
      this.spark.spawn({
        x: x + Math.cos(a) * r, y: y + Math.random() * 0.3, z: z + Math.sin(a) * r,
        vx: 0, vy: 1.2 + Math.random() * 1.5, vz: 0, gravity: -0.6, drag: 1.0, life: 0.9 + Math.random() * 0.5,
        size0: 0.22, size1: 0.03, r: 0.5, g: 1.7, b: 0.7, alpha: 0.9, fadeIn: 0.05, fadePow: 1.0, glow: true,
      });
    }
  }
  goldSparkle(x, y, z, count = 14) {
    count = this._count(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, sp = 0.4 + Math.random() * 1.8;
      this.spark.spawn({
        x, y: y + 0.3 + Math.random() * 0.4, z, vx: Math.cos(a) * sp, vy: 1.2 + Math.random() * 2.2, vz: Math.sin(a) * sp,
        gravity: 2.5, drag: 0.8, life: 0.5 + Math.random() * 0.5,
        size0: 0.2, size1: 0.04, r: 1.0, g: 0.78, b: 0.3, alpha: 1.0, fadeIn: 0.02, fadePow: 1.1, glow: true,
      });
    }
  }

  // ---- Flash sprite ----
  flash(x, y, z, color = 0xffc46a, size = 2.2, life = 0.09) {
    let f = this.flashes.find(fl => !fl.active);
    if (!f) f = this.flashes[0];
    f.active = true; f.t = 0; f.life = life; f.size = size;
    f.sprite.visible = true;
    f.sprite.position.set(x, y, z);
    f.sprite.material.color.set(color);
    f.sprite.material.opacity = 1;
    f.sprite.scale.setScalar(size);
  }

  // ---- Floating text ----
  floatText(text, pos, color = '#ffe08a', scale = 1) {
    let f = this.floats.find(fl => !fl.active);
    if (!f) f = this.floats[0];
    f.active = true; f.life = 0; f.maxLife = 1.15;
    f.pos.copy(pos);
    f.vy = 1.25 + Math.random() * 0.35;
    f.xDrift = (Math.random() - 0.5) * 0.8;
    f.scale = scale;
    f.el.textContent = text;
    f.el.style.display = 'block';
    f.el.style.color = color;
    f.el.style.fontSize = `${Math.round(18 * scale)}px`;
  }

  update(dt, camera) {
    this.camera = camera;
    this.soft.update(dt);
    this.smokePool.update(dt);
    this.spark.update(dt);
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = clamp(f.t / f.life, 0, 1);
      f.sprite.material.opacity = (1 - k) * 0.95;
      f.sprite.scale.setScalar(f.size * (0.7 + k * 0.8));
      if (k >= 1) { f.active = false; f.sprite.visible = false; }
    }
    // floats
    const w = window.innerWidth, h = window.innerHeight;
    for (const f of this.floats) {
      if (!f.active) continue;
      f.life += dt;
      if (f.life >= f.maxLife) { f.active = false; f.el.style.display = 'none'; continue; }
      f.pos.y += f.vy * dt;
      f.pos.x += f.xDrift * dt;
      const v = this._v.copy(f.pos).project(camera);
      if (v.z > 1 || v.z < -1) { f.el.style.opacity = 0; continue; }
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const k = f.life / f.maxLife;
      const scale = k < 0.15 ? 1.35 - (k / 0.15) * 0.35 : 1;
      f.el.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) scale(${scale.toFixed(2)})`;
      f.el.style.opacity = String(clamp((1 - k) * 1.6, 0, 1));
    }
  }
}
