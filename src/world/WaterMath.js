// Shared wave model. Both the GLSL ocean shader and CPU buoyancy/gameplay use these.
import { smoothstep, TAU } from '../core/utils.js';

export const GRAVITY = 9.81;
export const WAVES = [
  { off: -0.34, amp: 0.62, len: 86.0, steep: 0.52, phase: 0.0 },
  { off: 0.28, amp: 0.38, len: 53.0, steep: 0.55, phase: 1.35 },
  { off: -0.09, amp: 0.24, len: 31.0, steep: 0.58, phase: 2.4 },
  { off: 0.58, amp: 0.135, len: 18.5, steep: 0.52, phase: 4.1 },
  { off: -0.62, amp: 0.072, len: 11.0, steep: 0.46, phase: 0.8 },
];
export const DETAIL_WAVES = [
  { off: 0.12, amp: 0.026, len: 5.6, phase: 0.2 },
  { off: -0.45, amp: 0.018, len: 3.7, phase: 2.7 },
  { off: 0.75, amp: 0.012, len: 2.35, phase: 4.4 },
  { off: -0.2, amp: 0.008, len: 1.45, phase: 1.1 },
];

const K = WAVES.map(w => TAU / w.len);
const OM = WAVES.map((w, i) => Math.sqrt(GRAVITY * K[i]) * 0.92);
const DK = DETAIL_WAVES.map(w => TAU / w.len);
const DOM = DETAIL_WAVES.map((w, i) => Math.sqrt(GRAVITY * DK[i]) * 0.85);

// Scales WAVES[3..4] only (short wavelength tail); synced to Ocean's uWaveDetail.
const DETAIL_FROM = 3;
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

// Height of the displaced water surface at (x, z)
export function waterHeight(x, z, time, windAngle, seaState = 1, seabedY = -20) {
  let h = 0;
  const df = waveDepthFactor(seabedY);
  const ampScale = seaState * df;
  for (let i = 0; i < 5; i++) {
    const w = WAVES[i];
    const a = windAngle + w.off;
    const dx = Math.sin(a), dz = -Math.cos(a);
    const k = K[i];
    const f = k * (dx * x + dz * z) - OM[i] * time + w.phase;
    const d = i >= DETAIL_FROM ? waveDetail : 1;
    h += w.amp * d * ampScale * Math.sin(f);
  }
  return h;
}

// Returns {h, gx, gz} slope of large waves (used for subtle effects)
export function waterHeightGradient(x, z, time, windAngle, seaState = 1, seabedY = -20) {
  let h = 0, gx = 0, gz = 0;
  const df = waveDepthFactor(seabedY);
  const ampScale = seaState * df;
  for (let i = 0; i < 5; i++) {
    const w = WAVES[i];
    const a = windAngle + w.off;
    const dx = Math.sin(a), dz = -Math.cos(a);
    const k = K[i];
    const f = k * (dx * x + dz * z) - OM[i] * time + w.phase;
    const s = Math.sin(f), c = Math.cos(f);
    const d = i >= DETAIL_FROM ? waveDetail : 1;
    const ak = w.amp * d * ampScale * k;
    h += w.amp * d * ampScale * s;
    gx += ak * dx * c;
    gz += ak * dz * c;
  }
  return { h, gx, gz };
}

export function detailInfo() {
  return { DETAIL_WAVES, DK, DOM };
}
