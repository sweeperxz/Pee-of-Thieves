// Asserts that CPU wave height equals the generated GPU GLSL formula (and reports chop delta).
// Run: node tools/test-water-sync.mjs
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import {
  WAVES, DETAIL_WAVES, DETAIL_WAVE_COUNTS, CHOP_ITERATIONS, GRAVITY, MAIN_DISPERSION, CHOP_SCALE,
  buildWaveGlsl, waterHeight, waveDepthFactor, setWaveDetail, getWaveDetail, setWaveProfile,
} from '../src/world/WaterMath.js';

const TOL = 0.01;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

// 1. Single source checks
ok(DETAIL_WAVE_COUNTS[DETAIL_WAVE_COUNTS.length - 1] === DETAIL_WAVES.length, 'detail wave count mismatch CPU/quality table');
const glsl = buildWaveGlsl();
ok(glsl.includes('DETAIL_WAVE_COUNT = 5'), 'GLSL detail count not 5');
ok(glsl.includes(`len = ${DETAIL_WAVES[4].len};`), 'GLSL missing 5th detail wave');
const oceanSrc = fs.readFileSync(new URL('../src/world/Ocean.js', import.meta.url), 'utf8');
ok(!/decodeWave\s*\(/.test(oceanSrc), 'Ocean.js still defines/duplicates decodeWave');
ok(!/amp = 0\.62/.test(oceanSrc), 'Ocean.js still has hardcoded wave constants');

// 2. Old no-chop CPU formula for the chop-delta measurement
function waterHeightNoChop(x, z, time, windAngle, seaState, seabedY) {
  const df = waveDepthFactor(seabedY);
  let h = 0;
  for (const w of WAVES) {
    const a = windAngle + w.off;
    const dx = Math.sin(a), dz = -Math.cos(a);
    const k = Math.PI * 2 / (w.len * PROFILE.len);
    const om = Math.sqrt(GRAVITY * k) * MAIN_DISPERSION;
    const f = k * (dx * x + dz * z) - om * time + w.phase;
    h += w.amp * PROFILE.amp * seaState * df * Math.sin(f);
  }
  return h;
}
let PROFILE = { amp: 1, chop: 1, len: 1 };

setWaveDetail(1);
ok(getWaveDetail() === 1, 'setWaveDetail failed');

// 3. GPU check: compile the generated GLSL and evaluate height at world (x,z) with the same chop inversion
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome-stable',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="1" height="1"></canvas>');
  const cases = [];
  const pointSets = [
    { time: 0, wind: 0.4, sea: 1.0, seabedY: -25 },
    { time: 7.3, wind: 2.1, sea: 0.6, seabedY: -1.5 },
    { time: 123.4, wind: -1.2, sea: 1.4, seabedY: -25 },
  ];
  let seed = 12345;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const profiles = [
    { amp: 1, chop: 1, len: 1 },
    { amp: 1.55, chop: 1.35, len: 1.18 },
    { amp: 0.58, chop: 0.55, len: 0.88 },
  ];
  for (let s = 0; s < pointSets.length; s++) {
    const p = pointSets[s];
    const profile = profiles[s];
    for (let i = 0; i < 60; i++) {
      cases.push({
        ...p,
        profile,
        x: (rand() - 0.5) * 1000,
        z: (rand() - 0.5) * 1000,
        df: waveDepthFactor(p.seabedY),
      });
    }
  }
  const gpuHeights = await page.evaluate(({ glsl, cases, iterations }) => {
    const canvas = document.getElementById('c');
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) return { error: 'no webgl2' };
    const vsSrc = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
    const fsSrc = `#version 300 es
precision highp float;
${glsl}
uniform vec2 uWorld;
uniform float uTime;
uniform float uWind;
uniform float uSea;
uniform float uDf;
uniform vec3 uProfile;
out vec4 outColor;
void main() {
  vec2 base = uWorld;
  vec3 disp; vec2 grad; float jac, steep;
  for (int it = 0; it < ${iterations}; it++) {
    evalWaves(base, uTime, uWind, uSea, uDf, 1.0, 1.0, uProfile.x, uProfile.y, uProfile.z, disp, grad, jac, steep);
    // disp.xz is the displaced world position (base + offset)
    base = uWorld + base - disp.xz;
  }
  evalWaves(base, uTime, uWind, uSea, uDf, 1.0, 1.0, uProfile.x, uProfile.y, uProfile.z, disp, grad, jac, steep);
  float n = clamp((disp.y + 4.0) / 8.0, 0.0, 1.0);
  float v = floor(n * 65535.0 + 0.5);
  outColor = vec4(floor(v / 256.0) / 255.0, mod(v, 256.0) / 255.0, 0.0, 1.0);
}`;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    let prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { return { error: String(e) }; }
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const loc = (n) => gl.getUniformLocation(prog, n);
    const uWorld = loc('uWorld'), uTime = loc('uTime'), uWind = loc('uWind'), uSea = loc('uSea'), uDf = loc('uDf'), uProfile = loc('uProfile');
    gl.viewport(0, 0, 1, 1);
    const px = new Uint8Array(4);
    const out = [];
    for (const c of cases) {
      gl.uniform2f(uWorld, c.x, c.z);
      gl.uniform1f(uTime, c.time);
      gl.uniform1f(uWind, c.wind);
      gl.uniform1f(uSea, c.sea);
      gl.uniform1f(uDf, c.df);
      gl.uniform3f(uProfile, c.profile.amp, c.profile.chop, c.profile.len);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const v = px[0] * 256 + px[1];
      out.push((v / 65535) * 8 - 4);
    }
    return { heights: out };
  }, { glsl, cases, iterations: CHOP_ITERATIONS });

  if (gpuHeights.error) {
    fails.push(`GPU shader error: ${gpuHeights.error}`);
  } else {
    let maxDiff = 0, maxChopDelta = 0, sumChopDelta = 0;
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      setWaveProfile(c.profile);
      PROFILE = c.profile;
      const cpu = waterHeight(c.x, c.z, c.time, c.wind, c.sea, c.seabedY);
      const gpu = gpuHeights.heights[i];
      const diff = Math.abs(cpu - gpu);
      if (diff > maxDiff) maxDiff = diff;
      if (diff > TOL) fails.push(`CPU/GPU mismatch at (${c.x.toFixed(1)},${c.z.toFixed(1)}): cpu=${cpu.toFixed(4)} gpu=${gpu.toFixed(4)}`);
      const noChop = waterHeightNoChop(c.x, c.z, c.time, c.wind, c.sea, c.seabedY);
      const cd = Math.abs(cpu - noChop);
      if (cd > maxChopDelta) maxChopDelta = cd;
      sumChopDelta += cd;
    }
    console.log(`points: ${cases.length}, max |CPU - GPU| = ${maxDiff.toFixed(5)} m (tol ${TOL})`);
    console.log(`chop effect in waterHeight: mean = ${(sumChopDelta / cases.length).toFixed(4)} m, max = ${maxChopDelta.toFixed(4)} m`);
    console.log(`shared constants: WAVES=${WAVES.length}, DETAIL_WAVES=${DETAIL_WAVES.length}, CHOP_SCALE=${CHOP_SCALE}`);
  }
} finally {
  await browser.close();
}

if (fails.length) {
  console.error('FAIL:\n' + fails.slice(0, 10).join('\n'));
  process.exit(1);
}
console.log('PASS water sync');
