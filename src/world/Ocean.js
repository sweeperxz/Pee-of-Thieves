import * as THREE from 'three';
import { DETAIL_WAVE_COUNTS, buildWaveGlsl, getWaveDetail, setWaveProfile, getWaveProfile } from './WaterMath.js';
import { WEATHER_PRESETS, WATER_TUNING_DEFAULT } from './OceanTuning.js';
import { TAU } from '../core/utils.js';

// Generated from WaterMath.WAVES / DETAIL_WAVES — never duplicate wave constants by hand.
const WAVE_GLSL = buildWaveGlsl();

// Radial ocean grid per water quality (0=low, 1=medium, 2=high, 3=ultra).
const WATER_GEOM = [
  { seg: 96, inner: 48, outer: 18 },
  { seg: 144, inner: 76, outer: 26 },
  { seg: 192, inner: 102, outer: 34 },
  { seg: 256, inner: 132, outer: 44 },
];
const QUALITY_DEFAULT = 2;

function clampQuality(v, fallback) {
  if (v == null) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(3, Math.max(0, Math.round(n)));
}

const OCEAN_VERT = /* glsl */`
precision highp float;
uniform float uTime;
uniform vec2 uCenter;
uniform float uWindAngle;
uniform float uSeaState;
uniform sampler2D uHeightMap;
uniform vec2 uWorldMin;
uniform float uWorldSize;
uniform float uHMin;
uniform float uHMax;
uniform float uWaveDetail;
uniform float uWaveAmp;
uniform float uWaveChop;
uniform float uLenScale;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTerrainH;
varying float vDepth;
varying float vSteep;
varying float vPeak;
varying float vTrough;
varying vec2 vBaseXZ;

${WAVE_GLSL}

float decodeHeight(vec2 worldXZ) {
  vec2 uv = (worldXZ - uWorldMin) / uWorldSize;
  vec4 tex = texture2D(uHeightMap, uv);
  float n = (tex.r * 255.0 * 256.0 + tex.g * 255.0) / 65535.0;
  return mix(uHMin, uHMax, n);
}

void main() {
  vec2 base = position.xz + uCenter;
  float terrainH = decodeHeight(base);
  float depth = -terrainH;
  float df = 0.16 + 0.84 * smoothstep(0.0, 7.5, depth);
  float dist = length(base - uCenter);
  float fade = 1.0 - smoothstep(460.0, 2100.0, dist);

  vec3 disp;
  vec2 grad;
  float jac, steepMag;
  evalWaves(base, uTime, uWindAngle, uSeaState, df, fade, uWaveDetail, uWaveAmp, uWaveChop, uLenScale, disp, grad, jac, steepMag);

  vWorldPos = disp;
  vNormal = normalize(vec3(-grad.x, 1.0, -grad.y));
  vTerrainH = terrainH;
  vDepth = depth;
  vSteep = steepMag;
  vPeak = clamp((1.0 - jac) * 3.5, 0.0, 1.0);
  vTrough = clamp((jac - 1.0) * 3.0, 0.0, 1.0);
  vBaseXZ = base;
  gl_Position = projectionMatrix * viewMatrix * vec4(disp, 1.0);
}
`;

const OCEAN_FRAG = /* glsl */`
precision highp float;
${WAVE_GLSL}
uniform float uTime;
uniform int uDetailCount;
uniform samplerCube uEnvMap;
uniform sampler2D uHeightMap;
uniform vec2 uWorldMin;
uniform float uWorldSize;
uniform float uHMin;
uniform float uHMax;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAmbientColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uWindAngle;
uniform float uWindStrength;
uniform float uSeaState;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uScatterColor;
uniform vec3 uFoamColor;
uniform vec3 uSpecTint;
uniform float uFoamDensity;
uniform float uFresnelMul;
uniform float uScatterStrength;
uniform float uStorm;
uniform float uSpecScale;
uniform float uWaterQuality;
uniform float uReflectionQuality;
uniform float uUnderwater;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTerrainH;
varying float vDepth;
varying float vSteep;
varying float vPeak;
varying float vTrough;
varying vec2 vBaseXZ;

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
float fbmQ(vec2 p) {
  // low: 2 octaves (rescaled to the 3-octave range), medium: 3, high: +1 detail, ultra: +2 detail
  float s = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  s += a * noise2(p); p = m * p + 7.3; a *= 0.5;
  s += a * noise2(p); p = m * p + 7.3; a *= 0.5;
  if (uWaterQuality < 0.5) return s * 1.16667;
  s += a * noise2(p); p = m * p + 7.3; a *= 0.5;
  if (uWaterQuality > 1.5) {
    s += (noise2(p) - 0.5) * a * 2.0; p = m * p + 7.3; a *= 0.5;
  }
  if (uWaterQuality > 2.5) s += (noise2(p) - 0.5) * a * 2.0;
  return s;
}

void main() {
  if (vTerrainH > 0.38) discard;
  float depth = max(vDepth, 0.0);
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  bool underside = !gl_FrontFacing;

  // high-frequency ripples (fade with distance to prevent shimmer); LOD range by water quality
  float fadeStart = uWaterQuality < 0.5 ? 34.0 : (uWaterQuality < 1.5 ? 46.0 : (uWaterQuality < 2.5 ? 55.0 : 66.0));
  float fadeEnd = uWaterQuality < 0.5 ? 180.0 : (uWaterQuality < 1.5 ? 260.0 : (uWaterQuality < 2.5 ? 330.0 : 420.0));
  float nearFade = 1.0 - smoothstep(fadeStart, fadeEnd, dist);
  float ripple = (0.52 + 0.58 * uWindStrength + 0.32 * uStorm) * nearFade;
  vec2 slope = vec2(0.0);
  float crest = 0.0;
  vec2 p = vWorldPos.xz;
  evalDetailWaves(p, uTime, uWindAngle, uDetailCount, slope, crest);
  // micro-noise slope for sparkle
  float mn = 0.35 + 0.65 * uStorm;
  float n0 = noise2(p * 2.3 + vec2(uTime * 0.55, -uTime * 0.4));
  vec2 micro = vec2(0.0);
  if (uWaterQuality > 0.5) {
    float nx = noise2(p * 2.3 + vec2(0.35, 0.0) + vec2(uTime * 0.55, -uTime * 0.4));
    float nz = noise2(p * 2.3 + vec2(0.0, 0.35) + vec2(uTime * 0.55, -uTime * 0.4));
    micro = vec2(nx - n0, nz - n0) * 0.13 * ripple * mn;
    if (uWaterQuality > 2.5) {
      vec2 mp = p * 5.3 + vec2(-uTime * 0.95, uTime * 0.7);
      float m0 = noise2(mp);
      float mx = noise2(mp + vec2(0.3, 0.0));
      float mz = noise2(mp + vec2(0.0, 0.3));
      micro += vec2(mx - m0, mz - m0) * 0.055 * ripple * mn;
    }
  }
  vec2 finalSlope = slope * ripple * 2.45;
  N = normalize(N + vec3(-finalSlope.x - micro.x, 0.0, -finalSlope.y - micro.y));

  float NdotV = max(dot(N, V), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  fresnel = mix(fresnel, 1.0, 0.015);

  // Sky reflection from captured cubemap (sample count / softness by reflection quality)
  vec3 R = reflect(-V, N);
  R.y = abs(R.y) + 0.015;
  R = normalize(R);
  vec3 envCol = textureCube(uEnvMap, R).rgb;
  if (uReflectionQuality > 0.5) {
    vec3 R2 = normalize(R + vec3(0.012, 0.02, 0.0));
    float w2 = uReflectionQuality > 1.5 ? 0.35 : 0.25;
    envCol = mix(envCol, textureCube(uEnvMap, R2).rgb, w2);
  }
  if (uReflectionQuality > 2.5) {
    vec3 R3 = normalize(R + vec3(-0.02, 0.034, 0.018));
    envCol = mix(envCol, textureCube(uEnvMap, R3).rgb, 0.22);
  }
  float envCap = (uReflectionQuality < 0.5 ? 0.48 : (uReflectionQuality > 2.5 ? 0.66 : 0.58)) * uFresnelMul;
  envCol = min(envCol, vec3(envCap)) * vec3(0.62, 0.80, 1.0) * mix(0.42, 1.0, uSpecScale);
  float fresnelScale = clamp((uReflectionQuality < 0.5 ? 0.52 : (uReflectionQuality > 2.5 ? 0.64 : 0.58)) * uFresnelMul, 0.0, 0.95);

  // Sun / moon specular glint (GGX-ish)
  vec3 L = normalize(uLightDir);
  float NdotL = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float rough = mix(0.065, 0.17, smoothstep(8.0, 240.0, dist)) + uStorm * 0.035;
  rough += (n0 - 0.5) * 0.018;
  float a = rough * rough;
  float a2 = a * a;
  float dnm = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * dnm * dnm + 1e-6);
  float G = 0.25 / max(mix(NdotL, 1.0, 0.25) * max(NdotV, 0.12), 0.05);
  vec3 spec = uLightColor * D * (0.045 + fresnel) * min(G, 16.0) * NdotL * uSpecTint * uSpecScale;
  if (uWaterQuality > 1.5) {
    // second broader GGX lobe: sun glitter spread by unresolved wavelets (Tessendorf §4)
    float roughW = mix(0.30, 0.52, smoothstep(8.0, 240.0, dist)) + uStorm * 0.06;
    float aw = roughW * roughW, aw2 = aw * aw;
    float dnw = NdotH * NdotH * (aw2 - 1.0) + 1.0;
    float Dw = aw2 / (3.14159265 * dnw * dnw + 1e-6);
    float Gw = 0.25 / max(mix(NdotL, 1.0, 0.25) * max(NdotV, 0.12), 0.05);
    spec += uLightColor * Dw * (0.045 + fresnel) * min(Gw, 16.0) * NdotL * uSpecTint * uSpecScale * 0.22;
  }
  spec = min(spec, vec3(uWaterQuality > 2.5 ? 2.6 : 2.1));

  // Water body: deep vs shallow scattering, absorbed along the in-water path (Beer–Lambert)
  float distToShore = depth;
  float shallowMix = 1.0 - smoothstep(0.0, 11.5, distToShore);
  float lagoonMix = 1.0 - smoothstep(0.0, 2.4, distToShore);
  float pathLen = distToShore * (0.72 + 0.55 * (1.0 - clamp(V.y, 0.0, 1.0)));
  vec3 trans = exp(-vec3(0.047, 0.015, 0.008) * pathLen);
  vec3 shallowAbs = uShallowColor * mix(vec3(1.0), trans, 0.52);
  float shallowCurve = pow(clamp(shallowMix, 0.0, 1.0), 1.35);
  vec3 bodyCol = mix(uDeepColor, shallowAbs, clamp(shallowCurve * 0.82 + lagoonMix * 0.30, 0.0, 1.0));
  // Add depth-based richness
  bodyCol *= 0.86 + 0.30 * smoothstep(0.0, 12.0, depth);
  // Darker troughs (Jacobian > 1) for stronger contrast between swells
  bodyCol *= mix(1.0, 0.50, vTrough);
  // Backlit translucency: camera looks toward the sun through wave faces/crests (SoT wave-peak SSS)
  float sss = pow(max(dot(V, normalize(vec3(-L.x, 0.22, -L.z))), 0.0), 2.2);
  float facing = 1.0 - NdotL;
  float crestLit = smoothstep(-0.15, 0.65, crest * 12.0 + vSteep * 9.0 + vPeak * 0.6);
  float glow = sss * (0.30 + 0.45 * crestLit + 0.35 * vPeak) * (0.35 + 0.65 * facing);
  vec3 scatterCol = mix(uScatterColor * 0.65, uScatterColor * 1.7, 0.35 + 0.45 * vPeak + 0.2 * crestLit);
  float lightScale = mix(0.16, 1.0, clamp(uSpecScale, 0.0, 1.0));
  vec3 litBody = bodyCol * (uAmbientColor * 1.58 + uLightColor * 0.70 * lightScale);
  litBody += scatterCol * uLightColor * (0.04 + 0.55 * glow) * lightScale * uScatterStrength;

  vec3 col = mix(litBody, envCol, clamp(fresnel * fresnelScale, 0.0, fresnelScale));
  col += spec;

  // Foam: shoreline + whitecaps
  float foamMask = 0.0;
  vec2 wdir = vec2(sin(uWindAngle), -cos(uWindAngle));
  vec2 wperp = vec2(-wdir.y, wdir.x);
  float along = dot(p, wdir), across = dot(p, wperp);
  if (distToShore < 2.6) {
    float fn = fbmQ(p * 0.22 + vec2(uTime * 0.08, -uTime * 0.05));
    float fn2 = uWaterQuality > 0.5
      ? fbmQ(p * 0.9 + vec2(-uTime * 0.16, uTime * 0.11))
      : noise2(p * 1.6 + vec2(-uTime * 0.3, uTime * 0.2));
    float surge = sin(uTime * 1.25 - distToShore * 3.1 + fn * 8.0 + uWindAngle * 2.0) * 0.5 + 0.5;
    float line = 1.0 - smoothstep(0.0, 0.42, distToShore + surge * 0.14 - 0.05);
    float lace = smoothstep(0.42, 0.72, fn * 0.62 + fn2 * 0.48 + surge * 0.22);
    float edge = 1.0 - smoothstep(0.0, 0.07, distToShore);
    foamMask = clamp(line * (0.42 + 0.58 * lace) + edge * 0.95, 0.0, 1.0) * 0.95 * clamp(uFoamDensity, 0.4, 1.6);
    // faint lacy remnants further out instead of a wide solid white shelf
    float outer = (1.0 - smoothstep(0.0, 1.6, distToShore)) * smoothstep(0.58, 0.82, fn2) * 0.20;
    foamMask = clamp(foamMask + outer, 0.0, 1.0);
  }
  // Whitecaps: lacy foam on wave crests, broken up by wind-aligned noise
  {
    float capNoise = fbmQ(vec2(along * 0.09, across * 0.26) + vec2(uTime * 0.06, 0.0));
    float capFine = noise2(vec2(along * 0.9, across * 1.7) - vec2(uTime * 0.55, -uTime * 0.35));
    float capFine2 = noise2(vec2(along * 2.1, across * 3.4) + vec2(uTime * 0.3, uTime * 0.2));
    float steepVal = vSteep * (0.66 + 0.24 * uSeaState) + vPeak * 0.05;
    float capLo = uWaterQuality < 0.5 ? 0.092 : 0.082;
    float foamBoost = clamp(uFoamDensity, 0.3, 2.2);
    float capShift = (foamBoost - 1.0) * 0.015;
    float capRaw = smoothstep(capLo, 0.145, steepVal + capShift + (capNoise - 0.5) * 0.035);
    float capLace = smoothstep(0.42, 0.74, capFine * 0.62 + capFine2 * 0.28 + capNoise * 0.32);
    float cap = capRaw * capLace * (0.55 + 0.45 * min(foamBoost, 1.7)) * (0.34 + 0.66 * uWindStrength);
    // wind streaks on open water
    float streak = smoothstep(0.67, 0.86, fbmQ(vec2(along * 0.035, across * 0.16) + uTime * 0.03)) * 0.10 * (0.15 + 0.85 * uStorm) * min(foamBoost, 1.5);
    foamMask = clamp(foamMask + cap * 0.95 + streak * (1.0 - shallowMix), 0.0, 1.0);
  }
  vec3 foamCol = (uAmbientColor * 0.75 + uLightColor * 0.68 * lightScale) * mix(0.45, 1.0, uSpecScale) * uFoamColor;
  foamMask *= mix(0.5, 1.0, uSpecScale);
  col = mix(col, foamCol, clamp(foamMask, 0.0, 1.0) * 0.95);

  // Underwater: the underside of the surface reads as a bright turquoise ceiling with ripples.
  if (underside && uUnderwater > 0.001) {
    float rip = fbmQ(p * 0.40 + vec2(uTime * 0.32, -uTime * 0.18));
    float upness = clamp(-V.y, 0.0, 1.0);
    vec3 brightCyan = mix(uShallowColor * 0.72, vec3(0.34, 0.80, 0.82), 0.32 + 0.42 * rip);
    vec3 ceilCol = mix(vec3(0.045, 0.30, 0.38), brightCyan, smoothstep(0.08, 0.72, upness));
    ceilCol += uLightColor * 0.10 * smoothstep(0.55, 0.9, rip) * upness;
    col = mix(col, ceilCol, uUnderwater * 0.88);
  }

  // Wet glint highlights
  col += envCol * pow(fresnel, 2.0) * 0.12;

  // Exponential-squared fog matching the sky
  float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
  fogF = clamp(fogF + smoothstep(2600.0, 4800.0, dist), 0.0, 1.0);
  col = mix(col, uFogColor, fogF);

  gl_FragColor = vec4(col, 1.0);
}
`;

export class Ocean {
  constructor(scene, heightTexture) {
    this.scene = scene;
    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2() },
      uWindAngle: { value: 0.4 },
      uSeaState: { value: 1.0 },
      uHeightMap: { value: heightTexture },
      uWorldMin: { value: new THREE.Vector2(-1850, -1850) },
      uWorldSize: { value: 3700 },
      uHMin: { value: -26 },
      uHMax: { value: 96 },
      uEnvMap: { value: null },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) },
      uLightColor: { value: new THREE.Color(1, 1, 1) },
      uAmbientColor: { value: new THREE.Color(0.5, 0.6, 0.7) },
      uFogColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
      uFogDensity: { value: 0.00045 },
      uWindStrength: { value: 1 },
      uDeepColor: { value: new THREE.Color(WATER_TUNING_DEFAULT.deepColor) },
      uShallowColor: { value: new THREE.Color(WATER_TUNING_DEFAULT.shallowColor) },
      uScatterColor: { value: new THREE.Color(WATER_TUNING_DEFAULT.scatterColor) },
      uFoamColor: { value: new THREE.Color(WATER_TUNING_DEFAULT.foamColor) },
      uFoamDensity: { value: WATER_TUNING_DEFAULT.foamDensity },
      uFresnelMul: { value: WATER_TUNING_DEFAULT.fresnelMul },
      uScatterStrength: { value: WATER_TUNING_DEFAULT.scatterStrength },
      uSpecTint: { value: new THREE.Color(1.0, 0.94, 0.84) },
      uUnderwater: { value: 0 },
      uStorm: { value: 0 },
      uSpecScale: { value: 1 },
      uWaveAmp: { value: 1 },
      uWaveChop: { value: 1 },
      uLenScale: { value: 1 },
      uWaveDetail: { value: getWaveDetail() },
      uDetailCount: { value: DETAIL_WAVE_COUNTS[QUALITY_DEFAULT] },
      uWaterQuality: { value: QUALITY_DEFAULT },
      uReflectionQuality: { value: QUALITY_DEFAULT },
    };
    this.tuning = { ...WATER_TUNING_DEFAULT };
    this.weatherPreset = this.tuning.preset;
    this.setWeatherPreset(this.weatherPreset);
    this.waterQuality = QUALITY_DEFAULT;
    this.reflectionQuality = QUALITY_DEFAULT;
    this.material = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.geometry = this.buildGeometry();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
  }

  buildGeometry(quality = this.waterQuality) {
    const cfg = WATER_GEOM[clampQuality(quality, QUALITY_DEFAULT)] || WATER_GEOM[QUALITY_DEFAULT];
    const SEG = cfg.seg;
    const innerRings = cfg.inner, outerRings = cfg.outer;
    const radii = [];
    const innerMax = 420;
    for (let i = 0; i <= innerRings; i++) {
      const t = i / innerRings;
      radii.push(innerMax * Math.pow(t, 1.55));
    }
    const outerMax = 5200;
    for (let j = 1; j <= outerRings; j++) {
      const t = j / outerRings;
      radii.push(innerMax * Math.pow(outerMax / innerMax, t));
    }
    const rings = radii.length;
    const cols = SEG + 1;
    const positions = new Float32Array(rings * cols * 3);
    for (let r = 0; r < rings; r++) {
      const rad = radii[r];
      for (let s = 0; s < cols; s++) {
        const a = (s / SEG) * TAU;
        const idx = (r * cols + s) * 3;
        positions[idx] = Math.cos(a) * rad;
        positions[idx + 1] = 0;
        positions[idx + 2] = Math.sin(a) * rad;
      }
    }
    const indices = [];
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < SEG; s++) {
        const a = r * cols + s, b = a + 1, c = a + cols, d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 6000);
    return geo;
  }

  setQuality({ water, reflection } = {}) {
    if (water != null) {
      const wq = clampQuality(water, this.waterQuality);
      if (wq !== this.waterQuality) {
        this.waterQuality = wq;
        const old = this.geometry;
        this.geometry = this.buildGeometry(wq);
        this.mesh.geometry = this.geometry;
        if (old) old.dispose();
      }
    }
    if (reflection != null) {
      this.reflectionQuality = clampQuality(reflection, this.reflectionQuality);
    }
    this.uniforms.uWaterQuality.value = this.waterQuality;
    this.uniforms.uReflectionQuality.value = this.reflectionQuality;
    this.uniforms.uWaveDetail.value = getWaveDetail();
    this.uniforms.uDetailCount.value = DETAIL_WAVE_COUNTS[this.waterQuality] ?? DETAIL_WAVE_COUNTS[2];
  }

  // Push mutable look-tuning fields (edited by lil-gui in dev) into shader uniforms.
  syncTuning() {
    const u = this.uniforms, t = this.tuning;
    u.uDeepColor.value.set(t.deepColor);
    u.uShallowColor.value.set(t.shallowColor);
    u.uScatterColor.value.set(t.scatterColor);
    u.uFoamColor.value.set(t.foamColor);
    u.uFoamDensity.value = t.foamDensity;
    u.uFresnelMul.value = t.fresnelMul;
    u.uScatterStrength.value = t.scatterStrength;
  }

  setWaveScales({ amp, chop, len } = {}) {
    const p = setWaveProfile({ amp, chop, len });
    this.uniforms.uWaveAmp.value = p.amp;
    this.uniforms.uWaveChop.value = p.chop;
    this.uniforms.uLenScale.value = p.len;
    return p;
  }

  setWeatherPreset(name) {
    const p = WEATHER_PRESETS[name];
    if (!p) return false;
    this.weatherPreset = name;
    Object.assign(this.tuning, {
      preset: name,
      deepColor: p.deepColor, shallowColor: p.shallowColor, scatterColor: p.scatterColor,
      foamDensity: p.foamDensity, fresnelMul: p.fresnelMul,
      scatterStrength: p.scatterStrength, specMul: p.specMul,
    });
    this.setWaveScales({ amp: p.waveAmp, chop: p.waveChop, len: p.waveLen });
    this.syncTuning();
    return true;
  }

  update({ time, camera, windAngle, seaState, windStrength, storm = 0, sky, lightDir, lightColor, ambientColor, lightIntensity = 3.8 }) {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uWaveDetail.value = getWaveDetail();
    const prof = getWaveProfile();
    u.uWaveAmp.value = prof.amp;
    u.uWaveChop.value = prof.chop;
    u.uLenScale.value = prof.len;
    u.uCenter.value.set(camera.position.x, camera.position.z);
    u.uWindAngle.value = windAngle;
    u.uSeaState.value = seaState;
    u.uWindStrength.value = windStrength;
    u.uStorm.value = storm;
    if (sky) {
      u.uEnvMap.value = sky.cubeTexture;
      u.uFogColor.value.copy(sky.fogColor);
      u.uFogDensity.value = sky.fogDensity;
    }
    if (lightDir) u.uLightDir.value.copy(lightDir);
    if (lightColor) u.uLightColor.value.copy(lightColor);
    if (ambientColor) u.uAmbientColor.value.copy(ambientColor);
    const specBase = Math.min(1, Math.max(0.12, lightIntensity / 3.6));
    u.uSpecScale.value = Math.min(1.3, Math.max(0.06, specBase * (this.tuning.specMul ?? 1)));
  }
}
