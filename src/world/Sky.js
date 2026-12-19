import * as THREE from 'three';
import { clamp, lerp, smoothstep, TAU } from '../core/utils.js';

// Reflection quality (0=low, 1=medium, 2=high, 3=ultra): env cube size and refresh interval.
const ENV_SIZES = [128, 256, 256, 512];
const ENV_INTERVALS = [12, 9, 7, 5];

function clampQuality(v, fallback) {
  if (v == null) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(3, Math.max(0, Math.round(n)));
}

// Cached palette (linear colors) — avoids allocations in the frame loop.
const C = {
  zDay: new THREE.Color(0.028, 0.130, 0.505),
  zDusk: new THREE.Color(0.105, 0.075, 0.270),
  zNight: new THREE.Color(0.004, 0.009, 0.030),
  hDay: new THREE.Color(0.300, 0.600, 0.830),
  hDusk: new THREE.Color(0.460, 0.250, 0.430),
  hNight: new THREE.Color(0.012, 0.026, 0.068),
  warm: new THREE.Color('#ff9a52'),
  warmDeep: new THREE.Color('#ff5a2e'),
  sunWarm: new THREE.Color('#ff8a45'),
  sunHigh: new THREE.Color('#fff3dc'),
  sunLightHigh: new THREE.Color(1.0, 0.95, 0.86),
  moonLight: new THREE.Color(0.46, 0.60, 1.0),
  fogDay: new THREE.Color(0.48, 0.70, 0.86),
  fogNight: new THREE.Color(0.014, 0.028, 0.065),
  underwater: new THREE.Color('#0a6f80'),
};

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // force to far plane
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHorizonWarm;
uniform vec3 uSunColor;
uniform float uNight;
uniform float uTwilight;
uniform float uTime;
uniform float uCloudCover;
uniform vec2 uCloudDrift;
uniform float uUnderwater;
uniform vec3 uUnderwaterColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 m = mat2(1.62, 1.18, -1.18, 1.62);
  for (int i = 0; i < 5; i++) {
    s += a * noise2(p);
    p = m * p + 11.7;
    a *= 0.5;
  }
  return s;
}
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 m = mat2(1.62, 1.18, -1.18, 1.62);
  for (int i = 0; i < 3; i++) {
    s += a * noise2(p);
    p = m * p + 9.3;
    a *= 0.5;
  }
  return s;
}
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 stars(vec3 dir) {
  if (dir.y < 0.0 || uNight < 0.01) return vec3(0.0);
  vec3 col = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float sc = i == 0 ? 210.0 : 390.0;
    vec3 p = dir * sc;
    vec3 cell = floor(p);
    float h = hash31(cell + float(i) * 17.0);
    float threshold = i == 0 ? 0.992 : 0.9965;
    if (h > threshold) {
      vec3 c = fract(p) - 0.5;
      float d = length(c);
      float tw = 0.65 + 0.35 * sin(uTime * (1.5 + h * 4.0) + h * 80.0);
      float bright = smoothstep(0.38, 0.0, d) * (0.6 + 1.9 * fract(h * 53.7));
      vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.68), fract(h * 91.3));
      col += tint * bright * tw * (i == 0 ? 1.0 : 0.55);
    }
  }
  float band = exp(-pow(dot(dir, normalize(vec3(0.55, 0.35, -0.75))) * 3.2, 2.0));
  float mw = fbm(dir.xz * 7.0 + dir.y * 4.0);
  col += vec3(0.14, 0.19, 0.34) * band * smoothstep(0.35, 0.8, mw) * 0.9;
  return col * uNight * smoothstep(-0.02, 0.22, dir.y);
}

// High thin cirrus streaks (subtle, stretched along wind).
float cirrus(vec3 dir) {
  if (dir.y < 0.015) return 0.0;
  vec2 uv = dir.xz / (dir.y * 0.9 + 0.16);
  vec2 cuv = uv * vec2(0.30, 0.62) + uCloudDrift * 0.35;
  float c = fbm3(cuv * 1.1 + vec2(3.7, -1.9));
  return smoothstep(0.60, 0.84, c) * smoothstep(0.015, 0.12, dir.y);
}

// Stylised billowy cumulus layer.
// returns vec4(lit, density, edge, rawShape)
vec4 cumulus(vec3 dir) {
  if (dir.y < 0.004) return vec4(0.0);
  float h = max(dir.y, 0.0);
  // curved cloud ceiling with perspective compression near the horizon
  vec2 uv = dir.xz / (h * 0.92 + 0.11);
  vec2 p = uv * 0.39 + uCloudDrift;
  // gentle low-frequency warp gives organic bends without vortex swirls
  vec2 w = vec2(fbm3(p * 0.50 + 3.1), fbm3(p * 0.50 - 6.3));
  vec2 pw = p + w * 0.42;
  float n = fbm(pw);
  float detail = fbm3(pw * 2.35 + 4.7);
  float fine = fbm3(pw * 5.4 - 2.3);
  float t0 = 1.00 - uCloudCover * 1.12;
  float raw = n * 0.74 + detail * 0.19 + fine * 0.07;
  // puffy soft edge with fine breakup
  float dens = smoothstep(t0, t0 + 0.085, raw);
  dens *= smoothstep(0.018, 0.12, dir.y);
  // smooth directional lighting from density gradient toward the sun (no hard holes)
  vec2 sdir = normalize(uSunDir.xz + vec2(0.0015, 0.0020));
  float nSun = fbm3(pw + sdir * 0.24) * 0.85 + detail * 0.15;
  float sunDiff = n - nSun;
  float lit = 0.50 + sunDiff * 5.4 + (detail - 0.5) * 0.85 + (fine - 0.5) * 0.55;
  // soft underside rim: darker just inside cloud edges, brighter crowns
  float inner = smoothstep(t0, t0 + 0.28, raw);
  lit *= 0.62 + 0.38 * inner;
  // flatter/darker bases near the horizon, bright tops higher in the sky
  lit *= mix(0.78, 1.0, smoothstep(0.06, 0.30, dir.y));
  lit = clamp(lit, 0.0, 1.0);
  float edge = smoothstep(0.02, 0.38, dens) * (1.0 - smoothstep(0.55, 0.98, dens));
  return vec4(lit, dens, edge, raw);
}
void main() {
  vec3 dir = normalize(vDir);
  float h = max(dir.y, 0.0);

  // Base gradient: saturated zenith -> luminous cyan horizon
  float hc = min(h, 1.0);
  float g = pow(1.0 - hc, 4.2);
  vec3 col = mix(uZenith, uHorizon, g);
  // narrow bright haze band right above the horizon
  col = mix(col, uHorizon, pow(1.0 - hc, 14.0) * 0.30);
  // deeper blue right at the zenith for a richer dome
  col = mix(col, uZenith * 0.82, smoothstep(0.50, 1.0, dir.y) * 0.45);

  // Warm horizon glow around the sun azimuth (strong at dawn/dusk, subtle at noon)
  vec2 dh = normalize(dir.xz + vec2(1e-5));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-5));
  float az = max(dot(dh, sh), 0.0);
  float lowBand = pow(1.0 - min(h * 1.22, 1.0), 4.6);
  float glow = lowBand * (0.24 + 0.76 * pow(az, 1.9));
  col = mix(col, uHorizonWarm, clamp(glow * (uTwilight * 1.05 + 0.06), 0.0, 0.94));
  col += uHorizonWarm * pow(az, 4.5) * pow(1.0 - min(h * 1.5, 1.0), 7.0) * (0.22 + 0.30 * uTwilight);
  // pink/violet anti-solar side during twilight
  float antiAz = pow(1.0 - az, 2.4);
  col = mix(col, vec3(0.44, 0.22, 0.38), lowBand * antiAz * uTwilight * 0.36);

  // Sun
  float sd = max(dot(dir, uSunDir), 0.0);
  float sunVis = smoothstep(-0.10, 0.02, uSunDir.y);
  float disc = smoothstep(0.99955, 0.99988, sd);
  float halo = pow(sd, 380.0) * 2.2 + pow(sd, 42.0) * 0.55 + pow(sd, 9.0) * 0.16;
  col += uSunColor * (disc * 34.0 + halo * 1.55) * sunVis * smoothstep(-0.01, 0.03, dir.y + 0.06 * sunVis);

  // Moon
  float md = max(dot(dir, uMoonDir), 0.0);
  float moonVis = smoothstep(-0.05, 0.08, uMoonDir.y) * uNight;
  float moonDisc = smoothstep(0.99935, 0.99968, md);
  float moonHalo = pow(md, 240.0) * 0.5 + pow(md, 22.0) * 0.10;
  vec3 moonCol = vec3(0.72, 0.82, 1.0);
  if (moonVis > 0.01) {
    float craters = 0.82 + 0.18 * fbm3(dir.xz * 90.0 + dir.y * 50.0);
    col += moonCol * (moonDisc * 4.2 * craters + moonHalo) * moonVis;
    col += moonCol * pow(md, 8.0) * 0.08 * moonVis;
  }

  // Stars
  col += stars(dir) * 1.25 * smoothstep(0.03, -0.14, uSunDir.y);

  // Thin cirrus layer
  float cir = cirrus(dir) * (1.0 - uNight * 0.72) * (1.0 - uUnderwater * 0.9);
  if (cir > 0.002) {
    vec3 cirCol = mix(vec3(0.82, 0.90, 1.0), uHorizonWarm * 0.85 + vec3(0.28, 0.22, 0.30), uTwilight * 0.65);
    cirCol += uSunColor * pow(max(dot(dir, uSunDir), 0.0), 8.0) * 0.35;
    col = mix(col, cirCol, cir * 0.22);
  }

  // Cumulus clouds
  vec4 cl = cumulus(dir * (1.0 - uUnderwater * 0.6));
  if (cl.y > 0.001) {
    float lit = cl.x;
    float edge = cl.z;
    float sunFacing = pow(max(dot(dir, uSunDir), 0.0), 4.0);
    float az2 = pow(az, 2.2);

    // Daylight: bright warm-white crowns, cool lavender-blue bellies
    vec3 dayShadow = vec3(0.11, 0.15, 0.36);
    vec3 dayLitCol = mix(dayShadow, vec3(0.82, 0.80, 0.73), smoothstep(0.08, 0.82, lit));
    dayLitCol += uSunColor * edge * sunFacing * 0.14 + vec3(0.02, 0.02, 0.02) * lit;

    // Twilight: deep violet shadows, pink/magenta mid-tones, orange-lit sunward rims
    vec3 twiShadow = vec3(0.070, 0.055, 0.175);
    vec3 twiPink = vec3(0.74, 0.27, 0.33);
    vec3 twiOrange = vec3(0.86, 0.40, 0.16);
    vec3 twiLit = mix(twiPink, twiOrange, clamp(az2 * 0.75 + 0.10, 0.0, 1.0));
    vec3 twiCol = mix(twiShadow, twiLit, smoothstep(0.10, 0.95, lit));
    twiCol += uSunColor * edge * (0.18 + 0.55 * sunFacing + 0.35 * az2);

    float twiMix = clamp(uTwilight * 0.95, 0.0, 1.0);
    vec3 dayCol = mix(dayLitCol, twiCol, twiMix);

    // Night: dark blue-grey with soft moon rim
    vec3 nightCol = mix(vec3(0.020, 0.028, 0.056), vec3(0.16, 0.20, 0.32), smoothstep(0.15, 0.95, lit));
    nightCol += moonCol * pow(md, 6.0) * 0.45 * lit + moonCol * edge * 0.12 * moonVis;

    vec3 ccol = mix(nightCol, dayCol, smoothstep(-0.06, 0.12, uSunDir.y + 0.04));

    // Atmospheric perspective: lift/desaturate toward the horizon band
    float haze = 1.0 - smoothstep(0.0, 0.20, dir.y);
    vec3 hazeCol = mix(uHorizon, uHorizonWarm, clamp(uTwilight * 0.55 + 0.10, 0.0, 1.0));
    ccol = mix(ccol, hazeCol, haze * 0.30);
    float alpha = cl.y * (0.97 - haze * 0.12);
    col = mix(col, ccol, clamp(alpha, 0.0, 1.0));
  }

  // Below the horizon (for env map / ocean plane edges)
  if (dir.y < 0.0) {
    vec3 low = mix(uHorizon, uHorizonWarm, clamp(uTwilight * 0.6, 0.0, 1.0));
    col = mix(col, low * 0.72, smoothstep(0.0, -0.12, dir.y));
  }

  // Underwater: sky dome fades to dense teal fog so no bright sky peeks through.
  col = mix(col, uUnderwaterColor, clamp(uUnderwater * 0.96, 0.0, 1.0));

  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.time = 0.585;          // 0=midnight, .25=sunrise, .5=noon, .75=sunset
    this.dayLength = 600;       // seconds for full cycle (10 min)
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.moonDir = new THREE.Vector3(0, -1, 0);
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this.sunColor = new THREE.Color(1, 0.95, 0.85);
    this.sunLightColor = new THREE.Color(1, 0.92, 0.8);
    this.sunLightIntensity = 3.8;
    this.zenith = new THREE.Color();
    this.horizon = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.fogDensity = 0.0004;
    this.night = 0;
    this.twilight = 0;
    this.day = 1;
    this.exposure = 1.0;
    this.cloudCover = 0.42;
    this.envTimer = 0;
    this.envInterval = 7;
    this.envDirty = true;
    this.envMap = null;
    this.reflectionQuality = 2;

    this.uniforms = {
      uSunDir: { value: this.sunDir },
      uMoonDir: { value: this.moonDir },
      uZenith: { value: this.zenith },
      uHorizon: { value: this.horizon },
      uHorizonWarm: { value: C.warm.clone() },
      uSunColor: { value: this.sunColor },
      uNight: { value: 0 },
      uTwilight: { value: 0 },
      uTime: { value: 0 },
      uCloudCover: { value: this.cloudCover },
      uCloudDrift: { value: new THREE.Vector2(0, 0) },
      uUnderwater: { value: 0 },
      uUnderwaterColor: { value: C.underwater.clone() },
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });

    // Main sky dome, follows the camera
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.material);
    this.mesh.name = 'SkyDome';
    this.mesh.scale.setScalar(5000);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.mesh.matrixAutoUpdate = true;
    scene.add(this.mesh);

    // Separate scene for environment capture
    this.skyScene = new THREE.Scene();
    this.skySceneMesh = new THREE.Mesh(new THREE.SphereGeometry(800, 40, 24), this.material);
    this.skySceneMesh.frustumCulled = false;
    this.skyScene.add(this.skySceneMesh);

    this.cubeRT = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.cubeCamera = new THREE.CubeCamera(0.5, 4000, this.cubeRT);
    this.cubeCamera.position.set(0, 3, 0);
    this.skyScene.add(this.cubeCamera);
    this.cubeTexture = this.cubeRT.texture;

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
    this.envRT = null;
  }

  setRenderer(renderer) {
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
    this.envDirty = true;
  }

  updateEnvironment(force = false) {
    if (!this.renderer) return;
    if (!force && !this.envDirty) return;
    this.envDirty = false;
    this.cubeCamera.update(this.renderer, this.skyScene);
    const old = this.envRT;
    const pmremSize = Math.max(256, ENV_SIZES[this.reflectionQuality] || 256);
    this.envRT = this.pmrem.fromScene(this.skyScene, 0, 1, 3000, { size: pmremSize });
    this.envMap = this.envRT.texture;
    this.scene.environment = this.envMap;
    if (old) old.dispose();
  }

  setQuality(reflection) {
    const q = clampQuality(reflection, this.reflectionQuality);
    if (q === this.reflectionQuality) return;
    this.reflectionQuality = q;
    this.envInterval = ENV_INTERVALS[q];
    const size = ENV_SIZES[q];
    if (this.cubeRT.width !== size) {
      const oldRT = this.cubeRT;
      this.skyScene.remove(this.cubeCamera);
      this.cubeRT = new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
      });
      this.cubeCamera = new THREE.CubeCamera(0.5, 4000, this.cubeRT);
      this.cubeCamera.position.set(0, 3, 0);
      this.skyScene.add(this.cubeCamera);
      this.cubeTexture = this.cubeRT.texture;
      oldRT.dispose();
    }
    this.envDirty = true;
    this.envTimer = 0;
    if (this.renderer) this.updateEnvironment(true);
  }

  getFogUniforms() {
    return { color: this.fogColor, density: this.fogDensity };
  }

  // World direction of wind (toward) used for cloud drift & flags. Kept externally.
  update(dt, camera, targetPos, wind = {}) {
    this.time = (this.time + dt / this.dayLength) % 1;
    const a = (this.time - 0.25) * TAU;
    // Sun path: rises in the east (+X), arcs through south (+Z), sets in the west (-X)
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.94 + 0.02, 0.30).normalize();
    this.moonDir.copy(this.sunDir).negate();
    const sy = this.sunDir.y;
    const my = this.moonDir.y;

    this.day = smoothstep(-0.10, 0.22, sy);
    this.night = 1 - this.day;
    this.twilight = smoothstep(-0.22, 0.05, sy) * (1 - smoothstep(0.15, 0.44, sy));
    this.twilight = clamp(this.twilight, 0, 1);

    // Sky dome gradient
    this.zenith.copy(C.zNight).lerp(C.zDay, this.day);
    this.zenith.lerp(C.zDusk, this.twilight * 0.70);
    this.horizon.copy(C.hNight).lerp(C.hDay, this.day);
    this.horizon.lerp(C.hDusk, this.twilight * 0.76);

    const warmMix = smoothstep(0.06, -0.12, sy) * 0.55;
    this.uniforms.uHorizonWarm.value.copy(C.warm).lerp(C.warmDeep, warmMix);

    this.sunColor.copy(C.sunWarm).lerp(C.sunHigh, smoothstep(0.03, 0.42, sy));
    if (sy < -0.06) this.sunColor.multiplyScalar(0.25);

    this.uniforms.uNight.value = this.night;
    this.uniforms.uTwilight.value = this.twilight;
    this.uniforms.uTime.value += dt;
    this.uniforms.uCloudCover.value = this.cloudCover + (wind.turbulence || 0) * 0.05;
    if (wind) {
      const dx = (wind.dirX || 0.7), dz = (wind.dirZ || 0.7);
      this.uniforms.uCloudDrift.value.x += dx * dt * 0.012 * (0.6 + (wind.strength || 1) * 0.4);
      this.uniforms.uCloudDrift.value.y += dz * dt * 0.012 * (0.6 + (wind.strength || 1) * 0.4);
    }

    // Fog: clear blue haze by day, pink-lilac at dusk, deep blue at night
    this.fogColor.copy(this.horizon).lerp(C.fogDay, 0.28 * this.day);
    this.fogColor.lerp(this.uniforms.uHorizonWarm.value, this.twilight * 0.16);
    this.fogColor.lerp(C.fogNight, this.night * 0.55);
    this.fogDensity = lerp(0.00050, 0.00032, this.day) + this.twilight * 0.00018;
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.fogColor);
      this.scene.fog.density = this.fogDensity;
    }

    // Light direction: sun during day, moon at night
    const useMoon = sy < -0.035;
    this.lightDir.copy(useMoon ? this.moonDir : this.sunDir);
    if (useMoon) {
      this.sunLightColor.copy(C.moonLight);
      const moonUp = smoothstep(-0.03, 0.18, my);
      this.sunLightIntensity = 0.68 * moonUp;
    } else {
      this.sunLightColor.copy(this.sunColor).lerp(C.sunLightHigh, 0.28);
      this.sunLightIntensity = 0.30 + 3.75 * smoothstep(-0.03, 0.30, sy);
    }
    this.exposure = lerp(1.08, 1.0, this.day) + this.twilight * 0.055;

    // Sky dome follows camera
    if (camera) this.mesh.position.copy(camera.position);
    // Environment capture periodically (skip while underwater to keep a clean sky env)
    this.envTimer += dt;
    if (this.envTimer >= this.envInterval && this.uniforms.uUnderwater.value < 0.5) {
      this.envTimer = 0;
      this.envDirty = true;
      this.updateEnvironment(false);
    }
  }
}
