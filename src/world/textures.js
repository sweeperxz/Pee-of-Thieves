import * as THREE from 'three';
import { mulberry32, TAU } from '../core/utils.js';

let MAX_ANISO = 8;
export function setMaxAnisotropy(v) { MAX_ANISO = Math.min(16, v || 8); }

function makeCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  return c;
}

export function canvasTexture(w, h, draw, opts = {}) {
  const c = makeCanvas(w, h, draw);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = opts.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  tex.anisotropy = MAX_ANISO;
  tex.needsUpdate = true;
  return tex;
}

function addGrain(ctx, w, h, rand, amount = 18, step = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4 * step) {
    const n = (rand() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

function hexToRgb(hex) {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}
function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
}

function drawWood(ctx, w, h, { base = '#7a5433', dark = '#4b301b', plankW = 128, plankH = 512, rows = 4, cols = 8, vertical = true, nails = true, seed = 7, stripe = null, weather = 0.5 } = {}) {
  const rand = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  // planks
  const lines = vertical ? cols : rows;
  const along = vertical ? h : w;
  for (let i = 0; i < lines; i++) {
    const t = i / lines;
    const tone = 0.82 + rand() * 0.36;
    ctx.fillStyle = shade(base, tone);
    if (vertical) ctx.fillRect(t * w, 0, w / lines + 1, h);
    else ctx.fillRect(0, t * h, w, h / lines + 1);
  }
  // wood grain
  const grainCount = vertical ? cols * 22 : rows * 22;
  for (let g = 0; g < grainCount; g++) {
    const x = rand() * w, y = rand() * h;
    const len = along * (0.12 + rand() * 0.5);
    ctx.strokeStyle = rand() > 0.5 ? dark : 'rgba(255,220,170,0.16)';
    ctx.globalAlpha = 0.06 + rand() * 0.16 * weather;
    ctx.lineWidth = 0.6 + rand() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    if (vertical) {
      ctx.bezierCurveTo(x + (rand() - 0.5) * 8, y + len * 0.3, x + (rand() - 0.5) * 8, y + len * 0.6, x + (rand() - 0.5) * 5, y + len);
    } else {
      ctx.bezierCurveTo(x + len * 0.3, y + (rand() - 0.5) * 8, x + len * 0.6, y + (rand() - 0.5) * 8, x + len, y + (rand() - 0.5) * 5);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // seams
  ctx.strokeStyle = dark;
  for (let i = 0; i <= lines; i++) {
    const p = (i / lines) * (vertical ? w : h);
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(2, (vertical ? w : h) / lines * 0.045);
    ctx.beginPath();
    if (vertical) { ctx.moveTo(p, 0); ctx.lineTo(p, h); } else { ctx.moveTo(0, p); ctx.lineTo(w, p); }
    ctx.stroke();
    // butt joints
    const segs = vertical ? rows : cols;
    ctx.lineWidth = 1.5;
    for (let j = 0; j < segs; j++) {
      const q = ((j + ((i % 2) * 0.5) + rand() * 0.15) / segs) * along;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      if (vertical) { ctx.moveTo(p, q); ctx.lineTo(((i + 1) / lines) * w, q); } else { ctx.moveTo(q, p); ctx.lineTo(q, ((i + 1) / rows) * h); }
      ctx.stroke();
    }
  }
  // nails
  if (nails) {
    for (let i = 0; i < lines; i++) {
      for (let j = 0; j < (vertical ? rows : cols); j++) {
        const segPos = ((j + 0.5) / (vertical ? rows : cols)) * along;
        const edge1 = (i / lines + 0.03) * (vertical ? w : h), edge2 = ((i + 1) / lines - 0.03) * (vertical ? w : h);
        ctx.fillStyle = '#1c130d';
        ctx.globalAlpha = 0.65;
        for (const e of [edge1, edge2]) {
          const nx = vertical ? e : segPos, ny = vertical ? segPos : e;
          ctx.beginPath(); ctx.arc(nx, ny, 2.2, 0, TAU); ctx.fill();
        }
      }
    }
  }
  ctx.globalAlpha = 1;
  if (stripe) {
    ctx.fillStyle = stripe;
    ctx.globalAlpha = 0.9;
    if (vertical) ctx.fillRect(0, h * 0.12, w, h * 0.05); else ctx.fillRect(0, h * 0.1, w, h * 0.055);
    ctx.globalAlpha = 1;
  }
  addGrain(ctx, w, h, rand, 18);
}

function makeWoodPair(opts, size = [1024, 1024]) {
  const [w, h] = size;
  const map = canvasTexture(w, h, (ctx) => drawWood(ctx, w, h, opts));
  const bump = canvasTexture(w / 2, h / 2, (ctx, bw, bh) => {
    const rand = mulberry32((opts.seed || 1) + 55);
    ctx.fillStyle = '#9a9a9a'; ctx.fillRect(0, 0, bw, bh);
    const vertical = opts.vertical !== false;
    const lines = vertical ? (opts.cols || 8) : (opts.rows || 4);
    for (let i = 0; i <= lines; i++) {
      const p = (i / lines) * (vertical ? bw : bh);
      ctx.strokeStyle = '#303030'; ctx.lineWidth = 3; ctx.beginPath();
      if (vertical) { ctx.moveTo(p, 0); ctx.lineTo(p, bh); } else { ctx.moveTo(0, p); ctx.lineTo(bw, p); }
      ctx.stroke();
    }
    for (let g = 0; g < 160; g++) {
      ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 1; ctx.beginPath();
      const x = rand() * bw, y = rand() * bh, l = 20 + rand() * 80;
      ctx.moveTo(x, y); ctx.lineTo(vertical ? x + (rand() - 0.5) * 4 : x + l, vertical ? y + l : y + (rand() - 0.5) * 4); ctx.stroke();
    }
  }, { srgb: false });
  return { map, bump };
}

// ---------------------------------------------------------------------------
// Texture library
// ---------------------------------------------------------------------------
let cache = null;

export function getTextures() {
  if (cache) return cache;

  const deck = makeWoodPair({ base: '#98724a', dark: '#4a301b', vertical: true, cols: 10, rows: 6, seed: 11, weather: 0.75 }, [1024, 1024]);
  deck.map.repeat.set(1, 1);
  const deckDark = makeWoodPair({ base: '#5d4027', dark: '#2c1c10', vertical: true, cols: 8, rows: 5, seed: 21, weather: 0.8 });
  const hull = makeWoodPair({ base: '#4f3522', dark: '#1d120b', vertical: false, rows: 11, cols: 5, seed: 31, weather: 0.9 });
  const trimWood = makeWoodPair({ base: '#33241a', dark: '#140d08', vertical: false, rows: 6, cols: 4, seed: 41, weather: 0.6 }, [512, 512]);
  const crate = makeWoodPair({ base: '#8c653c', dark: '#3d2815', vertical: false, rows: 6, cols: 3, seed: 51, weather: 0.7 }, [512, 512]);

  // Generic detail bump for terrain / stone
  const detailBump = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = mulberry32(99);
    ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const x = rand() * w, y = rand() * h, r = 0.5 + rand() * 2.4;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${0.04 + rand() * 0.1})` : `rgba(0,0,0,${0.04 + rand() * 0.12})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  }, { srgb: false });
  detailBump.repeat.set(8, 8);

  const terrainDetail = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = mulberry32(133);
    ctx.fillStyle = '#c8c8c8'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) {
      const x = rand() * w, y = rand() * h, r = 1 + rand() * 8;
      ctx.fillStyle = rand() > 0.45 ? `rgba(255,255,255,${0.05 + rand() * 0.1})` : `rgba(40,40,40,${0.03 + rand() * 0.08})`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.4 + rand()), rand() * TAU, 0, TAU); ctx.fill();
    }
  }, { srgb: true });
  terrainDetail.repeat.set(28, 28);

  // bone
  const bone = canvasTexture(256, 256, (ctx, w, h) => {
    const rand = mulberry32(202);
    ctx.fillStyle = '#d8cfb4'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      ctx.strokeStyle = `rgba(80,65,40,${0.08 + rand() * 0.2})`;
      ctx.lineWidth = 0.6 + rand() * 1.4;
      ctx.beginPath();
      let x = rand() * w, y = rand() * h; ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (rand() - 0.5) * 26; y += rand() * 18; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    for (let i = 0; i < 18; i++) {
      const g = ctx.createRadialGradient(rand() * w, rand() * h, 1, rand() * w, rand() * h, 20 + rand() * 30);
      g.addColorStop(0, 'rgba(90,75,45,0.16)'); g.addColorStop(1, 'rgba(90,75,45,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    addGrain(ctx, w, h, rand, 14);
  });

  // Stone / fortress blocks
  const stone = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = mulberry32(303);
    ctx.fillStyle = '#6d6b66'; ctx.fillRect(0, 0, w, h);
    const rows = 6, cols = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const x = (c + (r % 2) * 0.5) * (w / cols), y = r * (h / rows);
        const v = 0.75 + rand() * 0.5;
        ctx.fillStyle = shade('#77746c', v);
        ctx.fillRect(x + 4, y + 4, w / cols - 8, h / rows - 8);
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 2; ctx.strokeRect(x + 4, y + 4, w / cols - 8, h / rows - 8);
      }
    }
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 5, 2 + rand() * 4);
    }
  });
  stone.repeat.set(2, 2);

  // Sail cloths
  const sailBase = (emblem, seed, opts = {}) => canvasTexture(1024, 1024, (ctx, w, h) => {
    const rand = mulberry32(seed);
    const base = opts.base || '#d9c9a3';
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    // woven cloth
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '60,45,25'},${0.035 + rand() * 0.03})`;
      ctx.fillRect(0, y, w, 2);
    }
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = `rgba(40,30,15,${0.025 + rand() * 0.025})`;
      ctx.fillRect(x, 0, 2, h);
    }
    // vertical sewn panels
    for (let i = 1; i < 6; i++) {
      const x = (i / 6) * w;
      ctx.strokeStyle = 'rgba(70,50,25,0.35)'; ctx.lineWidth = 4; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,245,220,0.16)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + 4, 0); ctx.lineTo(x + 4, h); ctx.stroke();
    }
    // reef band
    ctx.fillStyle = 'rgba(120,95,60,0.22)'; ctx.fillRect(0, h * 0.21, w, 22);
    ctx.fillStyle = 'rgba(255,250,230,0.1)'; ctx.fillRect(0, h * 0.21 + 22, w, 6);
    // stains
    for (let i = 0; i < 25; i++) {
      const g = ctx.createRadialGradient(rand() * w, rand() * h, 5, rand() * w, rand() * h, 80 + rand() * 150);
      g.addColorStop(0, `rgba(85,65,35,${0.05 + rand() * 0.08})`); g.addColorStop(1, 'rgba(85,65,35,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    // patches
    if (opts.patches !== false) {
      for (let i = 0; i < 3; i++) {
        const px = 80 + rand() * (w - 260), py = 80 + rand() * (h - 260), ps = 60 + rand() * 80;
        ctx.save(); ctx.translate(px, py); ctx.rotate((rand() - 0.5) * 0.4);
        ctx.fillStyle = shade(base, 0.82 + rand() * 0.15); ctx.fillRect(0, 0, ps, ps * 0.8);
        ctx.strokeStyle = 'rgba(50,35,18,0.55)'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.strokeRect(4, 4, ps - 8, ps * 0.8 - 8); ctx.setLineDash([]);
        ctx.restore();
      }
    }
    if (emblem) drawShipEmblem(ctx, w / 2, h * 0.47, w * 0.3, emblem, opts.emblemColor || 'rgba(28,22,18,0.82)');
    // edge shading & holes
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(40,28,12,0.28)'); g.addColorStop(0.08, 'rgba(40,28,12,0)'); g.addColorStop(0.9, 'rgba(40,28,12,0)'); g.addColorStop(1, 'rgba(40,28,12,0.3)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(50,35,20,0.6)'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
    addGrain(ctx, w, h, rand, 16);
  });
  const sailMain = sailBase('mop', 601);
  const sailFore = sailBase('mop', 602, { emblemColor: 'rgba(28,22,18,0.72)' });
  const sailTop = sailBase(null, 603, { patches: false });
  const sailMizzen = sailBase('mop', 604, { base: '#d2c197', emblemColor: 'rgba(40,20,15,0.72)' });
  const sailJib = sailBase(null, 605, { patches: false, base: '#d6c7a4' });

  // Flag
  const flag = canvasTexture(512, 384, (ctx, w, h) => {
    const rand = mulberry32(707);
    ctx.fillStyle = '#12100e'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(60,45,30,0.25)';
    for (let i = 0; i < 12; i++) ctx.fillRect(0, rand() * h, w, 2 + rand() * 5);
    drawShipEmblem(ctx, w * 0.5, h * 0.5, w * 0.31, 'mop', '#e6d9b8');
    ctx.strokeStyle = 'rgba(210,190,150,0.25)'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, w - 8, h - 8);
    addGrain(ctx, w, h, rand, 12);
  }, { clamp: true });

  // Particles
  const softCircle = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.65)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, { clamp: true });
  const foamParticle = canvasTexture(128, 128, (ctx, w, h) => {
    const rand = mulberry32(808);
    for (let i = 0; i < 24; i++) {
      const x = w / 2 + (rand() - 0.5) * 70, y = h / 2 + (rand() - 0.5) * 60, r = 10 + rand() * 26;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  }, { clamp: true });
  const smokeParticle = canvasTexture(128, 128, (ctx, w, h) => {
    const rand = mulberry32(909);
    for (let i = 0; i < 12; i++) {
      const x = w / 2 + (rand() - 0.5) * 45, y = h / 2 + (rand() - 0.5) * 45, r = 22 + rand() * 26;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  }, { clamp: true });
  const sparkParticle = canvasTexture(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,240,190,0.95)'); g.addColorStop(0.45, 'rgba(255,170,60,0.4)'); g.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, { clamp: true });
  const emberParticle = canvasTexture(64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(180,255,240,0.8)'); g.addColorStop(1, 'rgba(80,255,220,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.28, 0, TAU); ctx.fill();
  }, { clamp: true });
  const glow = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,230,170,0.65)'); g.addColorStop(0.55, 'rgba(255,180,80,0.2)'); g.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }, { clamp: true });

  // Foam ribbon texture (tileable)
  const foamTex = canvasTexture(256, 512, (ctx, w, h) => {
    const rand = mulberry32(1010);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      const edge = Math.pow(rand(), 0.8);
      const x = w / 2 + (rand() - 0.5) * w * (1 - edge * 0.35) * edge;
      const y = rand() * h, r = 2 + rand() * 12;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${0.35 + rand() * 0.5})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    // streaky lace
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = `rgba(0,0,0,${0.25 + rand() * 0.4})`; ctx.lineWidth = 1 + rand() * 4;
      const x = rand() * w, y = rand() * h;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + (rand() - 0.5) * 30, y + 30, x + (rand() - 0.5) * 30, y + 60, x + (rand() - 0.5) * 20, y + 100); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
  foamTex.wrapS = foamTex.wrapT = THREE.RepeatWrapping;

  // Map parchment
  const parchment = canvasTexture(1024, 1024, (ctx, w, h) => {
    const rand = mulberry32(1111);
    const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 80, w * 0.5, h * 0.5, w * 0.72);
    g.addColorStop(0, '#e5cf9d'); g.addColorStop(0.7, '#cdb078'); g.addColorStop(1, '#8a683a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 170; i++) {
      const x = rand() * w, y = rand() * h, r = 20 + rand() * 130;
      const gg = ctx.createRadialGradient(x, y, 0, x, y, r);
      gg.addColorStop(0, rand() > 0.45 ? `rgba(95,65,30,${0.03 + rand() * 0.09})` : `rgba(255,240,200,${0.04 + rand() * 0.08})`);
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gg; ctx.fillRect(0, 0, w, h);
    }
    addGrain(ctx, w, h, rand, 22);
  });

  cache = {
    deck: deck.map, deckBump: deck.bump,
    deckDark: deckDark.map, deckDarkBump: deckDark.bump,
    hull: hull.map, hullBump: hull.bump,
    trimWood: trimWood.map, trimWoodBump: trimWood.bump,
    crate: crate.map, crateBump: crate.bump,
    detailBump, terrainDetail, bone, stone,
    sailMain, sailFore, sailTop, sailMizzen, sailJib,
    flag, softCircle, foamParticle, smokeParticle, sparkParticle, emberParticle, glow, foamTex, parchment,
  };
  return cache;
}

// Draws skull + crossed mops (or swords) emblem
export function drawShipEmblem(ctx, cx, cy, s, kind = 'mop', color = 'rgba(25,20,16,0.85)') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineCap = 'round';
  // crossed handles
  ctx.lineWidth = s * 0.075;
  for (const dir of [-1, 1]) {
    ctx.save(); ctx.rotate(dir * 0.72);
    ctx.beginPath(); ctx.moveTo(-s * 0.95, 0); ctx.lineTo(s * 0.78, 0); ctx.stroke();
    if (kind === 'mop') {
      // bristle head
      ctx.beginPath(); ctx.moveTo(s * 0.64, 0); ctx.lineTo(s * 1.1, -s * 0.2); ctx.lineTo(s * 1.05, s * 0.22); ctx.closePath(); ctx.fill();
      ctx.lineWidth = s * 0.03;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath(); ctx.moveTo(s * 0.82, 0); ctx.lineTo(s * 1.12, i * s * 0.07); ctx.stroke();
      }
      ctx.lineWidth = s * 0.075;
    } else {
      ctx.beginPath(); ctx.moveTo(s * 0.65, -s * 0.12); ctx.lineTo(s * 1.2, 0); ctx.lineTo(s * 0.65, s * 0.12); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // skull cranium
  ctx.beginPath();
  ctx.ellipse(0, -s * 0.12, s * 0.46, s * 0.42, 0, Math.PI * 0.95, Math.PI * 2.05);
  ctx.bezierCurveTo(s * 0.45, s * 0.2, s * 0.3, s * 0.3, s * 0.26, s * 0.42);
  ctx.lineTo(s * 0.24, s * 0.66);
  ctx.quadraticCurveTo(0, s * 0.8, -s * 0.24, s * 0.66);
  ctx.lineTo(-s * 0.26, s * 0.42);
  ctx.bezierCurveTo(-s * 0.3, s * 0.3, -s * 0.45, s * 0.2, -s * 0.46, -s * 0.12);
  ctx.closePath(); ctx.fill();
  // cut out features
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.ellipse(-s * 0.18, -s * 0.05, s * 0.125, s * 0.15, 0.25, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(s * 0.18, -s * 0.05, s * 0.125, s * 0.15, -0.25, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, s * 0.1); ctx.lineTo(s * 0.07, s * 0.24); ctx.lineTo(-s * 0.07, s * 0.24); ctx.closePath(); ctx.fill();
  ctx.lineWidth = s * 0.035; ctx.strokeStyle = '#000';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath(); ctx.moveTo(i * s * 0.085, s * 0.47); ctx.lineTo(i * s * 0.085, s * 0.74); ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// Small emblem for UI / icons
export function makeEmblemDataURL(size = 128) {
  const c = makeCanvas(size, size, (ctx, w, h) => {
    drawShipEmblem(ctx, w / 2, h / 2, w * 0.36, 'mop', '#f1d38a');
  });
  return c.toDataURL();
}

export function makeSkullDataURL(size = 96, color = '#f1d38a') {
  const c = makeCanvas(size, size, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2); ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(0, -w * 0.06, w * 0.3, w * 0.27, 0, Math.PI * 0.95, Math.PI * 2.05);
    ctx.bezierCurveTo(w * 0.3, w * 0.12, w * 0.2, w * 0.18, w * 0.17, w * 0.27);
    ctx.lineTo(w * 0.16, w * 0.38); ctx.quadraticCurveTo(0, w * 0.47, -w * 0.16, w * 0.38);
    ctx.lineTo(-w * 0.17, w * 0.27); ctx.bezierCurveTo(-w * 0.2, w * 0.18, -w * 0.3, w * 0.12, -w * 0.3, -w * 0.06);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.ellipse(-w * 0.115, -w * 0.03, w * 0.085, w * 0.1, 0.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(w * 0.115, -w * 0.03, w * 0.085, w * 0.1, -0.25, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, w * 0.07); ctx.lineTo(w * 0.045, w * 0.17); ctx.lineTo(-w * 0.045, w * 0.17); ctx.fill();
    ctx.lineWidth = w * 0.025; ctx.strokeStyle = '#000';
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * w * 0.06, w * 0.27); ctx.lineTo(i * w * 0.06, w * 0.44); ctx.stroke(); }
  });
  return c.toDataURL();
}
