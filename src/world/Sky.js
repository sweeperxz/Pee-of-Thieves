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
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 stars(vec3 dir) {
  if (dir.y < 0.0 || uNight < 0.01) return vec3(0.0);
  // two layers of point stars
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
  // milky way band
  float band = exp(-pow(dot(dir, normalize(vec3(0.55, 0.35, -0.75))) * 3.2, 2.0));
  float mw = fbm(dir.xz * 7.0 + dir.y * 4.0);
  col += vec3(0.14, 0.19, 0.34) * band * smoothstep(0.35, 0.8, mw) * 0.9;
  return col * uNight * smoothstep(-0.02, 0.22, dir.y);
}

vec4 clouds(vec3 dir) {
  if (dir.y < 0.008) return vec4(0.0);
  // project onto curved cloud ceiling
  vec2 uv = dir.xz / (dir.y * 0.92 + 0.085);
  vec2 p = uv * 0.62 + uCloudDrift;
  // domain warp for billowy shapes
  vec2 w = vec2(fbm(p * 0.7 + 3.1), fbm(p * 0.7 - 5.7));
  float n = fbm(p + w * 0.85);
  float n2 = fbm(p * 1.7 - w * 0.3 + uSunDir.xz * 0.12);
  float dens = smoothstep(1.0 - uCloudCover - 0.08, 1.0 - uCloudCover + 0.26, n * 0.8 + n2 * 0.22);
  // lighting: sample density offset toward the sun
  vec2 sdir = normalize(uSunDir.xz + vec2(1e-4));
  float nl = fbm(p + w * 0.85 + sdir * 0.14);
  float lit = clamp(0.58 + (n - nl) * 2.6, 0.0, 1.0);
  float heightGrad = smoothstep(0.008, 0.26, dir.y);
  dens *= heightGrad;
  return vec4(lit, n, dens, 1.0);
}

void main() {
  vec3 dir = normalize(vDir);
  float h = max(dir.y, 0.0);

  // Base gradient
  float g = pow(1.0 - h, 3.4);
  vec3 col = mix(uZenith, uHorizon, g);

  // Warm horizon glow around sun azimuth
  vec2 dh = normalize(dir.xz + vec2(1e-5));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-5));
  float az = max(dot(dh, sh), 0.0);
  float glow = pow(1.0 - min(h * 1.35, 1.0), 4.5) * (0.35 + 0.65 * pow(az, 2.2));
  col = mix(col, uHorizonWarm, clamp(glow * uTwilight * 1.25, 0.0, 0.92));
  // A soft warm band even when sun is high
  col += uHorizonWarm * pow(az, 5.0) * pow(1.0 - min(h * 1.6, 1.0), 7.0) * 0.18;

  // Sun
  float sd = max(dot(dir, uSunDir), 0.0);
  float sunVis = smoothstep(-0.09, 0.03, uSunDir.y);
  float disc = smoothstep(0.99962, 0.99990, sd);
  float halo = pow(sd, 420.0) * 2.6 + pow(sd, 32.0) * 0.42 + pow(sd, 6.0) * 0.10;
  col += uSunColor * (disc * 38.0 + halo * 1.7) * sunVis * smoothstep(-0.01, 0.03, dir.y + 0.05 * sunVis);

  // Moon
  float md = max(dot(dir, uMoonDir), 0.0);
  float moonVis = smoothstep(-0.05, 0.08, uMoonDir.y) * uNight;
  float moonDisc = smoothstep(0.99935, 0.99968, md);
  float moonHalo = pow(md, 240.0) * 0.5 + pow(md, 22.0) * 0.10;
  vec3 moonCol = vec3(0.72, 0.82, 1.0);
  float craters = 0.82 + 0.18 * fbm(dir.xz * 90.0 + dir.y * 50.0);
  col += moonCol * (moonDisc * 4.2 * craters + moonHalo) * moonVis;
  // Moonlit thin cloud halo
  col += moonCol * pow(md, 8.0) * 0.08 * moonVis;

  // Stars
  col += stars(dir) * 1.25;

  // Clouds
  vec4 cl = clouds(dir);
  if (cl.z > 0.001) {
    vec3 dayLit = mix(vec3(0.56, 0.62, 0.72), vec3(1.0, 0.96, 0.90), cl.x);
    dayLit = mix(dayLit, uHorizonWarm * 1.05 + vec3(0.2), uTwilight * 0.55 * (1.0 - cl.x * 0.3));
    // brighter toward sun & silver lining at edges
    float sunFacing = pow(max(dot(dir, uSunDir), 0.0), 5.0);
    dayLit += uSunColor * (cl.x * 0.32 + (1.0 - cl.z) * sunFacing * 0.9) * (0.35 + 0.65 * (1.0 - uNight));
    vec3 nightLit = vec3(0.032, 0.045, 0.075) + moonCol * pow(md, 5.0) * 0.16 * cl.x;
    vec3 ccol = mix(nightLit, dayLit, smoothstep(0.02, 0.32, uSunDir.y + 0.12));
    // horizon haze blend
    float haze = 1.0 - smoothstep(0.0, 0.20, dir.y);
    ccol = mix(ccol, mix(uHorizon, uHorizonWarm, uTwilight * 0.5), haze * 0.7);
    float alpha = cl.z * (0.92 - haze * 0.35);
    col = mix(col, ccol, alpha);
  }

  // Below the horizon (for env map / ocean plane edges)
  if (dir.y < 0.0) {
    vec3 low = mix(uHorizon, uHorizonWarm, clamp(uTwilight * 0.6, 0.0, 1.0));
    col = mix(col, low * 0.72, smoothstep(0.0, -0.12, dir.y));
  }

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
    this.zenith = new THREE.Color();
    this.horizon = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.fogDensity = 0.00045;
    this.night = 0;
    this.twilight = 0;
    this.day = 1;
    this.exposure = 1.0;
    this.cloudCover = 0.47;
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
      uHorizonWarm: { value: new THREE.Color('#ff9a55') },
      uSunColor: { value: this.sunColor },
      uNight: { value: 0 },
      uTwilight: { value: 0 },
      uTime: { value: 0 },
      uCloudCover: { value: this.cloudCover },
      uCloudDrift: { value: new THREE.Vector2(0, 0) },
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

    this.day = smoothstep(-0.12, 0.16, sy);
    this.night = 1 - this.day;
    const lowSun = 1 - smoothstep(0.02, 0.40, Math.abs(sy));
    this.twilight = smoothstep(-0.20, 0.06, sy) * (1 - smoothstep(0.16, 0.44, sy)) + smoothstep(-0.2, 0.0, sy) * lowSun * 0.4;
    this.twilight = clamp(this.twilight, 0, 1);

    // Colour palette
    const Z_DAY = new THREE.Color(0.075, 0.24, 0.62);
    const Z_NIGHT = new THREE.Color(0.005, 0.010, 0.032);
    const H_DAY = new THREE.Color(0.52, 0.72, 0.90);
    const H_NIGHT = new THREE.Color(0.016, 0.030, 0.070);
    const WARM = new THREE.Color('#ff8a45');
    const WARM_DEEP = new THREE.Color('#ff5e2e');

    this.zenith.copy(Z_NIGHT).lerp(Z_DAY, this.day);
    // Add violet tint during twilight
    this.zenith.lerp(new THREE.Color(0.13, 0.10, 0.34), this.twilight * 0.45);
    this.horizon.copy(H_NIGHT).lerp(H_DAY, this.day);
    this.horizon.lerp(WARM, this.twilight * 0.68);
    this.uniforms.uHorizonWarm.value.copy(WARM).lerp(WARM_DEEP, smoothstep(0.05, -0.12, sy) * 0.5);
    this.horizon.lerp(this.uniforms.uHorizonWarm.value, this.twilight * 0.45);

    const sunWarm = new THREE.Color('#ff7c3a');
    const sunHigh = new THREE.Color('#fff1d6');
    this.sunColor.copy(sunWarm).lerp(sunHigh, smoothstep(0.02, 0.42, sy));
    // When sun is below horizon, fade sun disc out (moon takes over)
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

    // Fog
    this.fogColor.copy(this.horizon).lerp(this.uniforms.uHorizonWarm.value, this.twilight * 0.32);
    this.fogColor.lerp(new THREE.Color(0.72, 0.82, 0.9).multiplyScalar(0.28 + 0.72 * this.day), 0.25);
    this.fogDensity = lerp(0.00052, 0.00038, this.day) + this.twilight * 0.00012;
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.fogColor);
      this.scene.fog.density = this.fogDensity;
    }

    // Light direction: sun during day, moon at night
    const useMoon = sy < -0.025;
    this.lightDir.copy(useMoon ? this.moonDir : this.sunDir);
    if (useMoon) {
      this.sunLightColor.setRGB(0.48, 0.62, 1.0);
      const moonUp = smoothstep(-0.03, 0.18, my);
      this.sunLightIntensity = 0.62 * moonUp;
    } else {
      this.sunLightColor.copy(this.sunColor).lerp(new THREE.Color(1.0, 0.94, 0.84), 0.35);
      this.sunLightIntensity = (0.25 + 3.6 * smoothstep(-0.02, 0.28, sy)) * (1 - smoothstep(0.45, 0.9, 0.0));
    }
    this.exposure = lerp(1.10, 0.96, this.day) + this.twilight * 0.10;

    // Sky dome follows camera
    if (camera) this.mesh.position.copy(camera.position);
    // Environment capture periodically
    this.envTimer += dt;
    if (this.envTimer >= this.envInterval) {
      this.envTimer = 0;
      this.envDirty = true;
      this.updateEnvironment(false);
    }
  }
}
