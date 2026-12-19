// Shared wave model. Single source of truth for both the GLSL ocean shader (generated below)
// and CPU buoyancy/gameplay.
import { smoothstep, TAU } from '../core/utils.js';

export const GRAVITY = 9.81;
export const MAIN_DISPERSION = 0.92;
export const DETAIL_DISPERSION = 0.85;
export const CHOP_SCALE = 0.48;
export const DETAIL_FROM = 3;
export const CHOP_ITERATIONS = 3;

export const WAVES = [
  { off: -0.34, amp: 0.62, len: 86.0, steep: 0.52, phase: 0.0 },
  { off: 0.28, amp: 0.38, len: 53.0, steep: 0.55, phase: 1.35 },
  { off: -0.09, amp: 0.24, len: 31.0, steep: 0.58, phase: 2.4 },
  { off: 0.58, amp: 0.135, len: 18.5, steep: 0.52, phase: 4.1 },
  { off: -0.62, amp: 0.072, len: 11.0, steep: 0.46, phase: 0.8 },
];

// Shading-only ripples (slopes/crests), never part of buoyancy.
export const DETAIL_WAVES = [
  { off: 0.12, amp: 0.026, len: 5.6, phase: 0.2 },
  { off: -0.45, amp: 0.018, len: 3.7, phase: 2.7 },
  { off: 0.75, amp: 0.012, len: 2.35, phase: 4.4 },
  { off: -0.2, amp: 0.008, len: 1.45, phase: 1.1 },
  { off: 0.3, amp: 0.0045, len: 0.95, phase: 2.2 },
];

// Number of detail waves evaluated per water quality (low, medium, high, ultra).
export const DETAIL_WAVE_COUNTS = [2, 3, 4, 5];

const K = WAVES.map(w => TAU / w.len);
const OM = WAVES.map((w, i) => Math.sqrt(GRAVITY * K[i]) * MAIN_DISPERSION);

// Weather profile: scales main-wave amplitude, choppiness and wavelength for both CPU and GPU.
const profile = { amp: 1, chop: 1, len: 1 };
const PK = K.slice();
const POM = OM.slice();
export function setWaveProfile(p = {}) {
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Math.min(2.5, Math.max(0.2, Number(v))) : fallback);
  profile.amp = num(p.amp, profile.amp);
  profile.chop = num(p.chop, profile.chop);
  profile.len = num(p.len, profile.len);
  for (let i = 0; i < WAVES.length; i++) {
    PK[i] = TAU / (WAVES[i].len * profile.len);
    POM[i] = Math.sqrt(GRAVITY * PK[i]) * MAIN_DISPERSION;
  }
  return { ...profile };
}
export function getWaveProfile() {
  return { ...profile };
}

// Scales WAVES[3..4] only (short wavelength tail); synced to Ocean's uWaveDetail.
let waveDetail = 1;
export function setWaveDetail(scale) {
  const v = Number(scale);
  waveDetail = Number.isFinite(v) ? Math.min(1.5, Math.max(0, v)) : 1;
  return waveDetail;
}
export function getWaveDetail() {
  return waveDetail;
}

export function waveDepthFactor(seabedY) {
  // seabedY: terrain height (negative under water)
  const depth = Math.max(0, -seabedY);
  return 0.16 + 0.84 * smoothstep(0, 7.5, depth);
}

// Evaluates the Gerstner sum at an undisplaced base point. Mirrors evalWaves() in GLSL.
const _e = { h: 0, dx: 0, dz: 0, gx: 0, gz: 0 };
function evalWavesBase(bx, bz, time, windAngle, seaState, df) {
  let h = 0, dx = 0, dz = 0, gx = 0, gz = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const a = windAngle + w.off;
    const dirX = Math.sin(a), dirZ = -Math.cos(a);
    const k = PK[i];
    const f = k * (dirX * bx + dirZ * bz) - POM[i] * time + w.phase;
    const sf = Math.sin(f), cf = Math.cos(f);
    const wd = i >= DETAIL_FROM ? waveDetail : 1;
    const as = w.amp * profile.amp * wd * seaState * df;
    h += as * sf;
    gx += as * k * dirX * cf;
    gz += as * k * dirZ * cf;
    const hAmp = (w.steep / (k * 5)) * CHOP_SCALE * profile.chop * wd * seaState * df;
    dx += dirX * hAmp * cf;
    dz += dirZ * hAmp * cf;
  }
  _e.h = h; _e.dx = dx; _e.dz = dz; _e.gx = gx; _e.gz = gz;
  return _e;
}

// Height of the displaced water surface at world (x, z), including Gerstner chop.
export function waterHeight(x, z, time, windAngle, seaState = 1, seabedY = -20) {
  const df = waveDepthFactor(seabedY);
  let bx = x, bz = z;
  for (let it = 0; it < CHOP_ITERATIONS; it++) {
    const e = evalWavesBase(bx, bz, time, windAngle, seaState, df);
    bx = x - e.dx;
    bz = z - e.dz;
  }
  return evalWavesBase(bx, bz, time, windAngle, seaState, df).h;
}

// Returns {h, gx, gz} slope of large waves at world (x, z) (used for subtle effects).
export function waterHeightGradient(x, z, time, windAngle, seaState = 1, seabedY = -20) {
  const df = waveDepthFactor(seabedY);
  let bx = x, bz = z;
  for (let it = 0; it < CHOP_ITERATIONS; it++) {
    const e = evalWavesBase(bx, bz, time, windAngle, seaState, df);
    bx = x - e.dx;
    bz = z - e.dz;
  }
  const e = evalWavesBase(bx, bz, time, windAngle, seaState, df);
  return { h: e.h, gx: e.gx, gz: e.gz };
}

// ---------------------------------------------------------------------------
// GLSL generation (single source: WAVES / DETAIL_WAVES above)
// ---------------------------------------------------------------------------
const f = (n) => {
  const s = String(n);
  return /[.eE]/.test(s) ? s : `${s}.0`;
};

export function buildWaveGlsl() {
  const waveCases = WAVES.map((w, i) => `  ${i === 0 ? 'if' : 'else if'} (i == ${i}) { off = ${f(w.off)}; amp = ${f(w.amp)}; len = ${f(w.len)}; steep = ${f(w.steep)}; phase = ${f(w.phase)}; }`).join('\n');
  const detailCases = DETAIL_WAVES.map((w, i) => `  ${i === 0 ? 'if' : 'else if'} (i == ${i}) { off = ${f(w.off)}; amp = ${f(w.amp)}; len = ${f(w.len)}; phase = ${f(w.phase)}; }`).join('\n');
  const detailFor = `(i >= ${DETAIL_FROM})`;
  return `const int WAVE_COUNT = ${WAVES.length};
const int DETAIL_WAVE_COUNT = ${DETAIL_WAVES.length};
const float WAVE_GRAVITY = ${f(GRAVITY)};
const float WAVE_MAIN_DISPERSION = ${f(MAIN_DISPERSION)};
const float WAVE_DETAIL_DISPERSION = ${f(DETAIL_DISPERSION)};
const float WAVE_CHOP_SCALE = ${f(CHOP_SCALE)};

void decodeWave(int i, out float off, out float amp, out float len, out float steep, out float phase) {
  off = 0.0; amp = 0.0; len = 1.0; steep = 0.0; phase = 0.0;
${waveCases}
}

void decodeDetailWave(int i, out float off, out float amp, out float len, out float phase) {
  off = 0.0; amp = 0.0; len = 1.0; phase = 0.0;
${detailCases}
}

// Gerstner sum: height+chop+analytic gradient+Jacobian (Tessendorf §3.7). Mirrors WaterMath.js.
void evalWaves(vec2 base, float t, float windAngle, float seaState, float df, float fade, float waveDetail,
               float ampScale, float chopScale, float lenScale,
               out vec3 disp, out vec2 grad, out float jac, out float steepMag) {
  float y = 0.0;
  float wx = base.x, wz = base.y;
  float gx = 0.0, gz = 0.0;
  float jxx = 1.0, jzz = 1.0, jxz = 0.0;
  for (int i = 0; i < ${WAVES.length}; i++) {
    float off, amp, len, steep, phase;
    decodeWave(i, off, amp, len, steep, phase);
    float a = windAngle + off;
    vec2 d = vec2(sin(a), -cos(a));
    float k = 6.28318530718 / (len * lenScale);
    float om = sqrt(WAVE_GRAVITY * k) * WAVE_MAIN_DISPERSION;
    float f = k * dot(d, base) - om * t + phase;
    float sf = sin(f), cf = cos(f);
    float wd = ${detailFor} ? waveDetail : 1.0;
    float as = amp * ampScale * wd * seaState * df * fade;
    y += as * sf;
    gx += as * k * d.x * cf;
    gz += as * k * d.y * cf;
    float hAmp = (steep / (k * 5.0)) * WAVE_CHOP_SCALE * chopScale * wd * seaState * df * fade;
    wx += d.x * hAmp * cf;
    wz += d.y * hAmp * cf;
    float hk = hAmp * k * sf;
    jxx -= hk * d.x * d.x;
    jzz -= hk * d.y * d.y;
    jxz -= hk * d.x * d.y;
  }
  disp = vec3(wx, y, wz);
  grad = vec2(gx, gz);
  jac = jxx * jzz - jxz * jxz;
  steepMag = length(grad);
}

void evalDetailWaves(vec2 p, float t, float windAngle, int count, inout vec2 slope, inout float crest) {
  for (int i = 0; i < ${DETAIL_WAVES.length}; i++) {
    if (i >= count) break;
    float off, amp, len, phase;
    decodeDetailWave(i, off, amp, len, phase);
    float a = windAngle + off;
    vec2 d = vec2(sin(a), -cos(a));
    float k = 6.28318530718 / len;
    float om = sqrt(WAVE_GRAVITY * k) * WAVE_DETAIL_DISPERSION;
    float f = k * dot(d, p) - om * t + phase;
    slope += d * (amp * k * cos(f));
    crest += amp * sin(f);
  }
}`;
}
