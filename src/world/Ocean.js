import * as THREE from 'three';
import { WAVES, DETAIL_WAVES, getWaveDetail } from './WaterMath.js';
import { TAU } from '../core/utils.js';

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

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTerrainH;
varying float vDepth;
varying float vSteep;
varying float vPeak;
varying vec2 vBaseXZ;

float decodeHeight(vec2 worldXZ) {
  vec2 uv = (worldXZ - uWorldMin) / uWorldSize;
  vec4 tex = texture2D(uHeightMap, uv);
  float n = (tex.r * 255.0 * 256.0 + tex.g * 255.0) / 65535.0;
  return mix(uHMin, uHMax, n);
}

void decodeWave(int i, out float off, out float amp, out float len, out float steep, out float phase) {
  if (i == 0) { off = -0.34; amp = 0.62; len = 86.0; steep = 0.52; phase = 0.0; }
  else if (i == 1) { off = 0.28; amp = 0.38; len = 53.0; steep = 0.55; phase = 1.35; }
  else if (i == 2) { off = -0.09; amp = 0.24; len = 31.0; steep = 0.58; phase = 2.4; }
  else if (i == 3) { off = 0.58; amp = 0.135; len = 18.5; steep = 0.52; phase = 4.1; }
  else { off = -0.62; amp = 0.072; len = 11.0; steep = 0.46; phase = 0.8; }
}

void main() {
  vec2 base = position.xz + uCenter;
  float terrainH = decodeHeight(base);
  float depth = -terrainH;
  float df = 0.16 + 0.84 * smoothstep(0.0, 7.5, depth);
  float dist = length(base - uCenter);
  float fade = 1.0 - smoothstep(460.0, 2100.0, dist);

  float y = 0.0;
  float wx = base.x, wz = base.y;
  float gx = 0.0, gz = 0.0;
  // Jacobian of the horizontal Gerstner displacement (Tessendorf §3.7) -> wave peak mask
  float jxx = 1.0, jzz = 1.0, jxz = 0.0;
  for (int i = 0; i < 5; i++) {
    float off, amp, len, steep, phase;
    decodeWave(i, off, amp, len, steep, phase);
    float a = uWindAngle + off;
    vec2 d = vec2(sin(a), -cos(a));
    float k = 6.2831853 / len;
    float om = sqrt(9.81 * k) * 0.92;
    float f = k * dot(d, base) - om * uTime + phase;
    float sf = sin(f), cf = cos(f);
    float wd = (i == 3 || i == 4) ? uWaveDetail : 1.0;
    float as = amp * wd * uSeaState * df * fade;
    y += as * sf;
    gx += as * k * d.x * cf;
    gz += as * k * d.y * cf;
    float hAmp = (steep / (k * 5.0)) * 0.48 * wd * uSeaState * df * fade;
    wx += d.x * hAmp * cf;
    wz += d.y * hAmp * cf;
    float hk = hAmp * k * sf;
    jxx -= hk * d.x * d.x;
    jzz -= hk * d.y * d.y;
    jxz -= hk * d.x * d.y;
  }
  float jac = jxx * jzz - jxz * jxz;

  vec3 worldPos = vec3(wx, y, wz);
  vWorldPos = worldPos;
  vNormal = normalize(vec3(-gx, 1.0, -gz));
  vTerrainH = terrainH;
  vDepth = depth;
  vSteep = length(vec2(gx, gz));
  vPeak = clamp((1.0 - jac) * 3.5, 0.0, 1.0);
  vBaseXZ = base;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const OCEAN_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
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
uniform vec3 uSpecTint;
uniform float uStorm;
uniform float uSpecScale;
uniform float uWaterQuality;
uniform float uReflectionQuality;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vTerrainH;
varying float vDepth;
varying float vSteep;
varying float vPeak;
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

void detailWave(int i, vec2 p, float t, inout vec2 slope, inout float crest) {
  float off, amp, len, phase;
  if (i == 0) { off = 0.12; amp = 0.026; len = 5.6; phase = 0.2; }
  else if (i == 1) { off = -0.45; amp = 0.018; len = 3.7; phase = 2.7; }
  else if (i == 2) { off = 0.75; amp = 0.012; len = 2.35; phase = 4.4; }
  else if (i == 3) { off = -0.2; amp = 0.008; len = 1.45; phase = 1.1; }
  else { off = 0.3; amp = 0.0045; len = 0.95; phase = 2.2; }
  float a = uWindAngle + off;
  vec2 d = vec2(sin(a), -cos(a));
  float k = 6.2831853 / len;
  float om = sqrt(9.81 * k) * 0.85;
  float f = k * dot(d, p) - om * t + phase;
  slope += d * (amp * k * cos(f));
  crest += amp * sin(f);
}

void main() {
  if (vTerrainH > 0.38) discard;
  float depth = max(vDepth, 0.0);
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 N = normalize(vNormal);

  // high-frequency ripples (fade with distance to prevent shimmer); LOD range by water quality
  float fadeStart = uWaterQuality < 0.5 ? 34.0 : (uWaterQuality < 1.5 ? 46.0 : (uWaterQuality < 2.5 ? 55.0 : 66.0));
  float fadeEnd = uWaterQuality < 0.5 ? 180.0 : (uWaterQuality < 1.5 ? 260.0 : (uWaterQuality < 2.5 ? 330.0 : 420.0));
  float nearFade = 1.0 - smoothstep(fadeStart, fadeEnd, dist);
  float ripple = (0.55 + 0.65 * uWindStrength + 0.35 * uStorm) * nearFade;
  vec2 slope = vec2(0.0);
  float crest = 0.0;
  vec2 p = vWorldPos.xz;
  detailWave(0, p, uTime, slope, crest);
  detailWave(1, p, uTime, slope, crest);
  if (uWaterQuality > 0.5) detailWave(2, p, uTime, slope, crest);
  if (uWaterQuality > 1.5) detailWave(3, p, uTime, slope, crest);
  if (uWaterQuality > 2.5) detailWave(4, p, uTime, slope, crest);
  // micro-noise slope for sparkle
  float mn = 0.35 + 0.65 * uStorm;
  float n0 = noise2(p * 2.3 + vec2(uTime * 0.55, -uTime * 0.4));
  vec2 micro = vec2(0.0);
  if (uWaterQuality > 0.5) {
    float nx = noise2(p * 2.3 + vec2(0.35, 0.0) + vec2(uTime * 0.55, -uTime * 0.4));
    float nz = noise2(p * 2.3 + vec2(0.0, 0.35) + vec2(uTime * 0.55, -uTime * 0.4));
    micro = vec2(nx - n0, nz - n0) * 0.33 * ripple * mn;
    if (uWaterQuality > 2.5) {
      vec2 mp = p * 5.3 + vec2(-uTime * 0.95, uTime * 0.7);
      float m0 = noise2(mp);
      float mx = noise2(mp + vec2(0.3, 0.0));
      float mz = noise2(mp + vec2(0.0, 0.3));
      micro += vec2(mx - m0, mz - m0) * 0.14 * ripple * mn;
    }
  }
  vec2 finalSlope = slope * ripple * 3.1;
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
  float envCap = uReflectionQuality < 0.5 ? 0.46 : (uReflectionQuality > 2.5 ? 0.58 : 0.50);
  envCol = min(envCol, vec3(envCap)) * vec3(0.58, 0.76, 1.0) * mix(0.42, 1.0, uSpecScale);
  float fresnelScale = uReflectionQuality < 0.5 ? 0.52 : (uReflectionQuality > 2.5 ? 0.64 : 0.58);

  // Sun / moon specular glint (GGX-ish)
  vec3 L = normalize(uLightDir);
  float NdotL = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float rough = mix(0.045, 0.15, smoothstep(8.0, 220.0, dist)) + uStorm * 0.035;
  rough += (n0 - 0.5) * 0.035;
  float a = rough * rough;
  float a2 = a * a;
  float dnm = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * dnm * dnm + 1e-6);
  float G = 0.25 / max(mix(NdotL, 1.0, 0.25) * max(NdotV, 0.12), 0.05);
  vec3 spec = uLightColor * D * (0.045 + fresnel) * min(G, 16.0) * NdotL * uSpecTint * uSpecScale;
  if (uWaterQuality > 1.5) {
    // second broader GGX lobe: sun glitter spread by unresolved wavelets (Tessendorf §4)
    float roughW = mix(0.26, 0.48, smoothstep(8.0, 220.0, dist)) + uStorm * 0.06;
    float aw = roughW * roughW, aw2 = aw * aw;
    float dnw = NdotH * NdotH * (aw2 - 1.0) + 1.0;
    float Dw = aw2 / (3.14159265 * dnw * dnw + 1e-6);
    float Gw = 0.25 / max(mix(NdotL, 1.0, 0.25) * max(NdotV, 0.12), 0.05);
    spec += uLightColor * Dw * (0.045 + fresnel) * min(Gw, 16.0) * NdotL * uSpecTint * uSpecScale * 0.35;
  }
  spec = min(spec, vec3(uWaterQuality > 2.5 ? 3.2 : 2.6));

  // Water body: deep vs shallow scattering, absorbed along the in-water path (Beer–Lambert)
  float distToShore = depth;
  float shallowMix = 1.0 - smoothstep(0.0, 13.0, distToShore);
  float lagoonMix = 1.0 - smoothstep(0.0, 2.8, distToShore);
  float pathLen = distToShore * (0.75 + 0.55 * (1.0 - clamp(V.y, 0.0, 1.0)));
  vec3 trans = exp(-vec3(0.055, 0.018, 0.010) * pathLen);
  vec3 shallowAbs = uShallowColor * mix(vec3(1.0), trans, 0.55);
  vec3 bodyCol = mix(uDeepColor, shallowAbs, shallowMix * shallowMix * 0.92 + lagoonMix * 0.35);
  // Add depth-based richness
  bodyCol *= 0.82 + 0.35 * smoothstep(0.0, 10.0, depth);
  // Subsurface scatter on wave peaks (peak mask from Gerstner choppiness, SoT talk) and crests
  float sss = pow(max(dot(V, normalize(vec3(-L.x, 0.35, -L.z))), 0.0), 3.0);
  float crestLit = smoothstep(-0.2, 0.6, crest * 12.0 + vSteep * 9.0 + vPeak * 0.5);
  vec3 scatterCol = mix(uShallowColor * 0.55, uShallowColor * 1.25, 0.5 + 0.35 * vPeak) * (0.35 + 0.65 * sss);
  float lightScale = mix(0.16, 1.0, uSpecScale);
  vec3 litBody = bodyCol * (uAmbientColor * 1.65 + uLightColor * 0.58 * lightScale);
  litBody += scatterCol * uLightColor * (0.05 + 0.13 * crestLit * (0.4 + 0.6 * sss)) * lightScale;

  vec3 col = mix(litBody, envCol, clamp(fresnel * fresnelScale, 0.0, fresnelScale));
  col += spec;

  // Foam: shoreline + whitecaps
  float foamMask = 0.0;
  if (distToShore < 5.5) {
    float fn = fbmQ(p * 0.22 + vec2(uTime * 0.08, -uTime * 0.05));
    float fn2 = uWaterQuality > 0.5
      ? fbmQ(p * 0.9 + vec2(-uTime * 0.16, uTime * 0.11))
      : noise2(p * 1.6 + vec2(-uTime * 0.3, uTime * 0.2));
    float surge = sin(uTime * 1.25 - distToShore * 2.1 + fn * 8.0 + uWindAngle * 2.0) * 0.5 + 0.5;
    float line = 1.0 - smoothstep(0.0, 2.6, distToShore + surge * 0.6 - 0.2);
    float lace = smoothstep(0.42, 0.72, fn * 0.65 + fn2 * 0.45 + surge * 0.2);
    float edge = 1.0 - smoothstep(0.0, 0.45, distToShore);
    foamMask = clamp(line * (0.45 + 0.55 * lace) + edge * 0.8, 0.0, 1.0);
    foamMask *= 0.82;
  }
  // Whitecaps from steepness + wind
  {
    float capNoise = fbmQ(p * 0.55 + vec2(uTime * 0.22, uTime * 0.07));
    float capNoise2 = noise2(p * 2.7 - vec2(uTime * 0.6, -uTime * 0.4));
    float steepVal = vSteep * (0.75 + 0.25 * uSeaState) + (capNoise - 0.5) * 0.035 + (capNoise2 - 0.5) * 0.012 + vPeak * 0.012;
    float capLo = uWaterQuality < 0.5 ? 0.070 : 0.066;
    float cap = smoothstep(capLo, 0.115, steepVal) * (0.3 + 0.7 * uWindStrength) * smoothstep(0.82, 1.05, capNoise2 + capNoise * 0.5);
    // wind streaks on open water
    float streak = smoothstep(0.66, 0.86, fbmQ(vec2(p.x * 0.05, p.y * 0.16) + uTime * 0.03)) * 0.12 * uStorm;
    foamMask = clamp(foamMask + cap * 0.8 + streak * (1.0 - shallowMix), 0.0, 1.0);
  }
  vec3 foamCol = (uAmbientColor * 0.85 + uLightColor * 0.52 * lightScale) * mix(0.45, 1.0, uSpecScale) * vec3(0.93, 0.97, 1.0);
  foamMask *= mix(0.5, 1.0, uSpecScale);
  col = mix(col, foamCol, clamp(foamMask, 0.0, 1.0) * 0.92);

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
      uDeepColor: { value: new THREE.Color('#0a4466') },
      uShallowColor: { value: new THREE.Color('#1fc9bd') },
      uSpecTint: { value: new THREE.Color(1.0, 0.92, 0.8) },
      uStorm: { value: 0 },
      uSpecScale: { value: 1 },
      uWaveDetail: { value: getWaveDetail() },
      uWaterQuality: { value: QUALITY_DEFAULT },
      uReflectionQuality: { value: QUALITY_DEFAULT },
    };
    this.waterQuality = QUALITY_DEFAULT;
    this.reflectionQuality = QUALITY_DEFAULT;
    this.material = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
      uniforms: this.uniforms,
      side: THREE.FrontSide,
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
  }

  update({ time, camera, windAngle, seaState, windStrength, storm = 0, sky, lightDir, lightColor, ambientColor, lightIntensity = 3.8 }) {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uWaveDetail.value = getWaveDetail();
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
    u.uSpecScale.value = Math.min(1, Math.max(0.12, lightIntensity / 3.6));
  }
}
