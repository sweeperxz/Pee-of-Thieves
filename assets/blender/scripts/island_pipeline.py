#!/usr/bin/env python3
"""Island terrain pipeline library (Phase 2) — numpy data + Blender/Cycles builders.

Used by build_island_terrain.py and render_island_previews.py. Must be imported from
inside Blender (bpy) for mesh/bake/GN/blend helpers; the pure-numpy helpers also work
in Blender's bundled python.
"""
from __future__ import annotations

import json
import math
import os
import struct
import subprocess
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
SRC_ISLANDS_DIR = ROOT / "assets" / "source" / "islands"
META_PATH = SRC_ISLANDS_DIR / "islands.json"
MODELS_DIR = ROOT / "assets" / "models" / "islands"
PROPS_DIR = MODELS_DIR / "props"
SCATTER_DIR = MODELS_DIR / "scatter"
TEX_ISLANDS_DIR = ROOT / "assets" / "textures" / "terrain" / "islands"
ISLANDS_SOURCE_DIR = TEX_ISLANDS_DIR / "source"
ISLANDS_HEIGHT_DIR = TEX_ISLANDS_DIR / "height"
TERRAIN_SRC_DIR = ROOT / "assets" / "textures" / "terrain" / "source"
TERRAIN_RUNTIME_DIR = ROOT / "assets" / "textures" / "terrain" / "runtime"
PROPS_BLEND = ROOT / "assets" / "blender" / "island_props.blend"
OUTPOST_BLEND = ROOT / "assets" / "blender" / "island_outpost_props.blend"
HERO_BLEND = ROOT / "assets" / "blender" / "island_terrain_source.blend"
REPORT_PATH = ROOT / "assets" / "blender" / "island_terrain_report.json"
RENDERS_DIR = ROOT / "assets" / "renders"

GRID_N = 513
CLIP_THRESHOLD = -11.0
HERO_IDS = ("quiet_cove", "black_sand")

# scatter categories: category -> variant base keys (prop GLB stems, without _lod0)
SCATTER_CATEGORIES = {
    "palm": ["tree_palm_a", "tree_palm_b", "tree_palm_c"],
    "broadleaf": ["tree_broadleaf_a", "tree_broadleaf_b"],
    "pine": ["tree_pine_a", "tree_pine_b"],
    "dead": ["tree_dead_a", "tree_dead_b"],
    "fern": ["plant_fern_a", "plant_fern_b"],
    "grass": ["grass_clump_a", "grass_clump_b"],
    "bush": ["plant_bush_a", "plant_bush_b"],
    "grass_tall": ["grass_tall_a"],
    "boulder": ["rock_boulder_a", "rock_boulder_b"],
    "cluster": ["rock_cluster_a"],
    "cliff": ["rock_cliff_slab_a"],
    "driftwood": ["prop_driftwood_a", "prop_driftwood_b"],
    "shell": ["prop_shell_a", "prop_shell_b"],
    "pebbles": ["prop_pebbles_a", "prop_pebbles_b"],
}
SCATTER_SCALE = {
    "palm": (0.95, 1.35), "broadleaf": (1.00, 1.40), "pine": (0.85, 1.25), "dead": (0.85, 1.30),
    "fern": (0.85, 1.35), "grass": (0.90, 1.60), "bush": (0.80, 1.40), "grass_tall": (0.80, 1.50),
    "boulder": (0.75, 1.30), "cluster": (0.80, 1.20),
    "cliff": (0.85, 1.20), "driftwood": (0.85, 1.20), "shell": (0.85, 1.30), "pebbles": (0.80, 1.30),
}
SCATTER_TARGETS = {
    "lush":      {"palm": 35, "broadleaf": 18, "pine": 0, "dead": 0, "fern": 50, "grass": 500,
                  "bush": 48, "grass_tall": 150,
                  "boulder": 22, "cluster": 11, "cliff": 9, "driftwood": 6, "shell": 26, "pebbles": 30},
    "black_sand": {"palm": 38, "broadleaf": 13, "pine": 0, "dead": 0, "fern": 50, "grass": 440,
                   "bush": 42, "grass_tall": 140,
                   "boulder": 28, "cluster": 12, "cliff": 9, "driftwood": 10, "shell": 26, "pebbles": 36},
    "swamp":     {"palm": 3, "broadleaf": 11, "pine": 0, "dead": 15, "fern": 42, "grass": 170,
                  "bush": 34, "grass_tall": 85,
                  "boulder": 24, "cluster": 9, "cliff": 4, "driftwood": 16, "shell": 6, "pebbles": 10},
    "volcanic":  {"palm": 0, "broadleaf": 0, "pine": 0, "dead": 12, "fern": 0, "grass": 0,
                  "bush": 0, "grass_tall": 0,
                  "boulder": 92, "cluster": 32, "cliff": 22, "driftwood": 8, "shell": 10, "pebbles": 112},
    "cursed":    {"palm": 0, "broadleaf": 11, "pine": 0, "dead": 10, "fern": 34, "grass": 125,
                  "bush": 34, "grass_tall": 55,
                  "boulder": 38, "cluster": 13, "cliff": 9, "driftwood": 8, "shell": 9, "pebbles": 18},
    "skull":     {"palm": 0, "broadleaf": 0, "pine": 0, "dead": 12, "fern": 0, "grass": 0,
                  "bush": 0, "grass_tall": 0,
                  "boulder": 92, "cluster": 30, "cliff": 20, "driftwood": 10, "shell": 12, "pebbles": 112},
    "rocky":     {"palm": 12, "broadleaf": 7, "pine": 14, "dead": 3, "fern": 24, "grass": 120,
                  "bush": 36, "grass_tall": 72,
                  "boulder": 54, "cluster": 22, "cliff": 14, "driftwood": 7, "shell": 9, "pebbles": 32},
    "frost":     {"palm": 0, "broadleaf": 0, "pine": 26, "dead": 7, "fern": 15, "grass": 80,
                  "bush": 9, "grass_tall": 22,
                  "boulder": 48, "cluster": 18, "cliff": 13, "driftwood": 14, "shell": 8, "pebbles": 38},
}
PLANT_CATEGORIES = ("palm", "broadleaf", "pine", "dead", "fern", "grass", "bush", "grass_tall")

# splat biome tuning: grass/rock/dirt/moss multipliers, rock slope window, grass slope max, beach height
BIOME_SPLAT = {
    "lush":       dict(grass=1.00, rock=0.82, dirt=0.85, moss=0.95, rs0=0.56, rs1=0.76, gsm=0.58, beach=2.0),
    "black_sand": dict(grass=0.72, rock=0.86, dirt=0.90, moss=0.72, rs0=0.55, rs1=0.75, gsm=0.58, beach=2.1),
    "swamp":      dict(grass=0.58, rock=0.72, dirt=1.12, moss=1.02, rs0=0.52, rs1=0.72, gsm=0.54, beach=1.9),
    "volcanic":   dict(grass=0.10, rock=1.22, dirt=1.08, moss=0.32, rs0=0.44, rs1=0.66, gsm=0.46, beach=1.8),
    "cursed":     dict(grass=0.52, rock=0.96, dirt=0.96, moss=1.08, rs0=0.50, rs1=0.72, gsm=0.52, beach=1.9),
    "skull":      dict(grass=0.07, rock=1.20, dirt=1.12, moss=0.34, rs0=0.46, rs1=0.68, gsm=0.46, beach=1.8),
    "rocky":      dict(grass=0.58, rock=1.16, dirt=0.92, moss=0.76, rs0=0.50, rs1=0.70, gsm=0.52, beach=1.9),
    "frost":      dict(grass=0.34, rock=1.06, dirt=0.88, moss=0.54, rs0=0.48, rs1=0.70, gsm=0.50, beach=1.9),
}


# linear albedo tints per biome (mirrors src/world/TerrainMaterial.js BIOME_TERRAIN_TINTS for previews)
BIOME_TERRAIN_TINTS = {
    "lush":       {"sand": (1.02, 0.99, 0.90), "grass": (0.93, 1.04, 0.78), "dirt": (0.96, 0.88, 0.78), "rock": (0.96, 0.95, 0.93), "moss": (0.88, 1.00, 0.78)},
    "black_sand": {"sand": (0.68, 0.64, 0.59), "grass": (0.74, 0.86, 0.62), "dirt": (0.72, 0.66, 0.58), "rock": (0.68, 0.67, 0.66), "moss": (0.66, 0.78, 0.58)},
    "swamp":      {"sand": (0.84, 0.82, 0.68), "grass": (0.70, 0.82, 0.54), "dirt": (0.70, 0.64, 0.50), "rock": (0.74, 0.76, 0.72), "moss": (0.66, 0.78, 0.52)},
    "volcanic":   {"sand": (0.55, 0.52, 0.50), "grass": (0.52, 0.50, 0.42), "dirt": (0.52, 0.49, 0.46), "rock": (0.54, 0.52, 0.52), "moss": (0.46, 0.48, 0.42)},
    "cursed":     {"sand": (0.94, 0.90, 0.76), "grass": (0.72, 0.96, 0.84), "dirt": (0.84, 0.83, 0.74), "rock": (0.78, 0.90, 0.88), "moss": (0.68, 0.92, 0.80)},
    "skull":      {"sand": (0.74, 0.72, 0.68), "grass": (0.68, 0.68, 0.64), "dirt": (0.72, 0.69, 0.66), "rock": (0.74, 0.72, 0.72), "moss": (0.64, 0.66, 0.62)},
    "rocky":      {"sand": (1.04, 0.98, 0.86), "grass": (0.90, 1.00, 0.80), "dirt": (0.94, 0.86, 0.74), "rock": (1.02, 0.98, 0.94), "moss": (0.84, 0.97, 0.76)},
    "frost":      {"sand": (0.97, 1.01, 1.05), "grass": (0.82, 0.93, 0.94), "dirt": (0.88, 0.92, 0.98), "rock": (0.90, 0.97, 1.05), "moss": (0.82, 0.95, 0.96)},
}


# ============================================================================ meta / height IO
def load_island_meta() -> dict:
    raw = json.loads(META_PATH.read_text(encoding="utf-8"))
    return {isl["id"]: isl for isl in raw["islands"]}, raw


def load_heights(isl: dict) -> np.ndarray:
    path = SRC_ISLANDS_DIR / isl["heightFile"]
    arr = np.fromfile(str(path), dtype="<f4")
    if arr.size != GRID_N * GRID_N:
        raise ValueError(f"{path}: expected {GRID_N * GRID_N} floats, got {arr.size}")
    return arr.reshape(GRID_N, GRID_N).astype(np.float32)  # row 0 = iz=0 -> lz=-half


def sample_grid(H: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample of grid H with u,v in 0..1 (u along columns/ix, v along rows/iz)."""
    h, w = H.shape
    fx = np.clip(u, 0.0, 1.0) * (w - 1)
    fy = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    tx = (fx - x0).astype(np.float32)
    ty = (fy - y0).astype(np.float32)
    a = H[y0, x0] * (1 - tx) + H[y0, x1] * tx
    b = H[y1, x0] * (1 - tx) + H[y1, x1] * tx
    return (a * (1 - ty) + b * ty).astype(np.float32)


def slope_grid(H: np.ndarray, span: float) -> np.ndarray:
    dx = span / (H.shape[1] - 1)
    gy, gx = np.gradient(H.astype(np.float32), dx)
    return np.hypot(gx, gy).astype(np.float32)


def blur_fft(a: np.ndarray, sigma: float) -> np.ndarray:
    F = np.fft.rfft2(a.astype(np.float32))
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None, :]
    g = np.exp(-2.0 * (np.pi * sigma) ** 2 * (kx * kx + ky * ky))
    return np.fft.irfft2(F * g, s=a.shape).astype(np.float32)


# ============================================================================ noise
def _hash2(ix, iy, seed):
    n = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + int(seed) * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    n = n ^ (n >> 16)
    return ((n & 0xFFFFFF) / float(0xFFFFFF)).astype(np.float32)


def value_noise(x: np.ndarray, y: np.ndarray, cell: float, seed: int) -> np.ndarray:
    xf = x / cell
    yf = y / cell
    ix = np.floor(xf).astype(np.int64)
    iy = np.floor(yf).astype(np.int64)
    fx = (xf - ix).astype(np.float32)
    fy = (yf - iy).astype(np.float32)
    u = fx * fx * (3 - 2 * fx)
    v = fy * fy * (3 - 2 * fy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def fbm(x: np.ndarray, y: np.ndarray, cell: float, octaves: int, seed: int, gain: float = 0.5) -> np.ndarray:
    out = np.zeros(np.broadcast(x, y).shape, dtype=np.float32)
    amp = 1.0
    norm = 0.0
    c = cell
    for o in range(octaves):
        out += amp * value_noise(x, y, c, seed + o * 101)
        norm += amp
        amp *= gain
        c *= 0.5
    return out / norm


def smoothstep(a: float, b: float, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _local_grid(isl: dict, H: np.ndarray, res: int | None = None):
    """Return coordinate grids (lx, lz, h, slope) for splat computation."""
    half = isl["half"]
    span = isl["span"]
    slope513 = slope_grid(H, span)
    if res is None:
        n = H.shape[0]
        xs = np.linspace(-half, half, n, dtype=np.float32)
        lx, lz = np.meshgrid(xs, xs)
        h = H
        sl = slope513
    else:
        u = np.linspace(0.0, 1.0, res, dtype=np.float32)
        uu, vv = np.meshgrid(u, u)
        lx = (-half + uu * span).astype(np.float32)
        lz = (-half + vv * span).astype(np.float32)
        h = sample_grid(H, uu, vv)
        sl = sample_grid(slope513, uu, vv)
    return lx, lz, h, sl


# ============================================================================ splat
def splat_weights(isl: dict, lx, lz, h, slope, seed_extra: int = 0):
    """Compute non-sand layer weights (grass, rock, dirt, moss) and sandW; all arrays same shape.

    Returned (g, r, d, m, s) each in 0..1, with g+r+d+m <= 1 and sand = 1 - (g+r+d+m).
    """
    b = BIOME_SPLAT.get(isl["biome"], BIOME_SPLAT["lush"])
    seed = int(isl["seed"]) * 97 + 13 + seed_extra
    peak = max(float(isl.get("peak", 10.0)), float(h.max()), 1.0)

    n_big = fbm(lx, lz, 38.0, 4, seed + 1)
    n_mid = fbm(lx, lz, 11.0, 3, seed + 2)
    n_fine = fbm(lx, lz, 2.6, 2, seed + 3)
    n_ridge = 1.0 - np.abs(2.0 * fbm(lx, lz, 22.0, 4, seed + 4) - 1.0)
    n_patch = 0.62 * n_big + 0.38 * n_mid
    hN = np.clip(h / peak, 0.0, 1.5)

    # beach / sand mask
    beachH = b["beach"] + (n_big - 0.5) * 1.5 + (n_mid - 0.5) * 0.55
    sandW = 1.0 - smoothstep(beachH - 0.9, beachH + 0.7, h)
    sandW = np.maximum(sandW, 1.0 - smoothstep(-0.35, 0.35, h))
    beach_steep = smoothstep(0.5, 0.85, slope)
    sandW = sandW * (1.0 - 0.55 * beach_steep * smoothstep(0.6, 1.4, h))
    sandW = np.clip(sandW, 0.0, 1.0)

    # rock: steep slopes + ridge/peak + noisy outcrops
    rs0 = b["rs0"] + (n_mid - 0.5) * 0.10
    rs1 = b["rs1"] + (n_mid - 0.5) * 0.10
    r_slope = smoothstep(rs0, rs1, slope)
    r_ridge = smoothstep(0.60, 0.86, hN + (n_ridge - 0.5) * 0.30)
    r_noise = smoothstep(0.60, 0.80, n_patch + 0.3 * (n_fine - 0.5)) * 0.5 * smoothstep(0.35, 0.72, hN)
    rock = (r_slope + r_ridge * (0.72 + 0.28 * b["rock"]) + r_noise) * b["rock"]
    rock = np.clip(rock, 0.0, 1.3) * smoothstep(0.25, 1.25, h) * (1.25 - 0.55 * sandW)

    # grass: low-mid interior slopes
    g_slope = 1.0 - smoothstep(b["gsm"] - 0.05, b["gsm"] + 0.12, slope)
    g_h = smoothstep(beachH + 0.05, beachH + 1.05, h)
    grass = b["grass"] * g_slope * g_h * (0.42 + 0.58 * n_patch)
    grass *= (1.0 - 0.60 * np.clip(rock, 0.0, 1.0))

    # dirt: plaza disc, camps, arena, path from plaza to shore, noise patches, shoreline dirt band
    cx, cz = float(isl["cx"]), float(isl["cz"])
    dirt = np.zeros_like(h, dtype=np.float32)

    def disc(wx, wz, r0, r1, amp=1.0, noise=0.9):
        d = np.hypot(lx - (wx - cx), lz - (wz - cz)) + (n_mid - 0.5) * noise
        return amp * (1.0 - smoothstep(r0, r1, d))

    plaza = isl.get("plaza")
    if plaza:
        pr = float(plaza.get("r", 12.5))
        dirt = np.maximum(dirt, disc(plaza["x"], plaza["z"], pr * 0.70, pr * 1.12, 1.0, 1.8))
    for c in isl.get("campSpots", []):
        cr = float(c.get("r", 6.5))
        dirt = np.maximum(dirt, disc(c["x"], c["z"], cr * 0.55, cr * 1.05, 0.95, 1.4))
    arena = isl.get("arena")
    if arena:
        ar = float(arena.get("r", 15.5))
        dirt = np.maximum(dirt, disc(arena["x"], arena["z"], ar * 0.42, ar * 0.78, 0.9, 2.2))

    # path: plaza -> shore along dock corridor direction
    dc = isl.get("dockCorridor") or {}
    sp = dc.get("shorePoint")
    if sp and plaza:
        outv = dc.get("out") or isl["out"]
        rightv = dc.get("right") or isl["right"]
        sx_l, sz_l = sp["x"] - cx, sp["z"] - cz
        px_l, pz_l = plaza["x"] - cx, plaza["z"] - cz
        s_plaza = (px_l - sx_l) * outv["x"] + (pz_l - sz_l) * outv["z"]
        s = (lx - sx_l) * outv["x"] + (lz - sz_l) * outv["z"]
        t = (lx - sx_l) * rightv["x"] + (lz - sz_l) * rightv["z"]
        band = (1.0 - smoothstep(1.5, 3.4, np.abs(t) + (n_fine - 0.5) * 1.6))
        along = smoothstep(s_plaza - 6.0, s_plaza - 1.0, s) * (1.0 - smoothstep(1.5, 3.5, s))
        dirt = np.maximum(dirt, 0.92 * band * along * smoothstep(0.6, 1.4, h))

    # organic dirt patches (more in swamp / cursed / volcanic / skull)
    patch_gate = smoothstep(0.60, 0.82, 0.62 * n_patch + 0.38 * n_fine)
    dirt += 0.42 * b["dirt"] * patch_gate * smoothstep(beachH + 0.9, beachH + 2.1, h) * (1.0 - smoothstep(b["gsm"] + 0.02, b["gsm"] + 0.20, slope))
    # thin dirt band at the back of the beach
    dirt += 0.35 * smoothstep(beachH - 0.1, beachH + 0.7, h) * (1.0 - smoothstep(beachH + 0.8, beachH + 1.9, h)) * smoothstep(0.42, 0.72, n_mid)
    dirt = np.clip(dirt * max(0.5, b["dirt"]), 0.0, 1.15)

    # moss: damp shaded outcrops, mid-low heights, gentle-to-medium slopes
    m_h = smoothstep(1.1, 2.8, h) * (1.0 - smoothstep(0.48 * peak, 0.82 * peak, h))
    m_slope = 0.22 + 0.78 * smoothstep(0.10, 0.42, slope) * (1.0 - smoothstep(0.55, 0.88, slope))
    moss = b["moss"] * m_h * m_slope * smoothstep(0.32, 0.72, 0.58 * n_mid + 0.42 * n_ridge)
    moss *= (0.35 + 0.55 * np.clip(rock, 0, 1) + 0.35 * np.clip(grass / max(b["grass"], 1e-3), 0, 1))
    moss *= (1.0 - 0.75 * sandW)
    moss = np.clip(moss, 0.0, 1.0)

    # allocate among non-sand layers
    w_r = np.clip(rock, 0.0, 1.3)
    w_d = np.clip(dirt * (1.0 - 0.35 * np.clip(rock, 0.0, 1.0)), 0.0, 1.3)
    w_g = np.clip(grass * (1.0 - 0.50 * np.clip(dirt, 0.0, 1.0)), 0.0, 1.3)
    w_m = np.clip(moss * (1.0 - 0.45 * np.clip(dirt, 0.0, 1.0)), 0.0, 1.0)
    # areas deep underwater: sand only
    uw = 1.0 - smoothstep(-0.8, 0.15, h)
    w_r *= (1.0 - uw)
    w_d *= (1.0 - uw)
    w_g *= (1.0 - uw)
    w_m *= (1.0 - uw)

    total = w_g + w_r + w_d + w_m
    # bare ground fallback where all weights vanish (e.g. volcanic interior): rock/dirt mix
    fallback_r = 0.65
    fallback_d = 0.35
    safe_total = np.where(total > 1e-4, total, 1.0)
    g = w_g / safe_total
    r = w_r / safe_total
    d = w_d / safe_total
    m = w_m / safe_total
    bare = total <= 1e-4
    r = np.where(bare, fallback_r, r)
    d = np.where(bare, fallback_d, d)

    S = 1.0 - sandW
    return (g * S, r * S, d * S, m * S, sandW)


def splat_grid513(isl: dict, H: np.ndarray):
    """Weights on the 513 grid (grid orientation row0 = lz=-half): returns (g,r,d,m,s)."""
    lx, lz, h, sl = _local_grid(isl, H, None)
    return splat_weights(isl, lx.astype(np.float32), lz.astype(np.float32), h, sl)


def compute_splat_weights_float(isl: dict, H: np.ndarray, res: int = 2048) -> np.ndarray:
    """Float RGBA splat weights at res x res in image orientation (top row = lz=+half);
    sum of the 4 channels <= 1 (sand = 1 - sum)."""
    lx, lz, h, sl = _local_grid(isl, H, res)
    g, r, d, m, s = splat_weights(isl, lx, lz, h, sl)
    arr = np.clip(np.stack([g, r, d, m], axis=-1), 0.0, 1.0)
    tot = arr.sum(axis=-1, keepdims=True)
    over = tot > 1.0
    arr = np.where(over, arr / np.maximum(tot, 1e-6), arr)
    return np.ascontiguousarray(arr[::-1].astype(np.float32))


def compute_splat_rgba(isl: dict, H: np.ndarray, res: int = 2048) -> np.ndarray:
    """Splat RGBA uint8 at res x res in **image orientation** (top row = lz=+half)."""
    arr = compute_splat_weights_float(isl, H, res)
    return np.floor(arr * 255.0 + 1e-5).astype(np.uint8)


def encode_splat_checked(weights_top: np.ndarray, path: Path, quality: int = 90, max_iters: int = 1):
    """Encode the splat RGBA as bit-exact lossless WebP while guaranteeing decoded sum <= 255.

    Lossy WebP (YUV 4:2:0) overshoots weights at sharp transitions (sum > 1.0), so the splat is
    stored lossless (~0.6 MB, similar to lossy) via ffmpeg/libwebp. libwebp lossless drops RGB
    under fully transparent texels, so the moss channel A is stored as round(moss*254)+1 (never 0,
    bias <= 1/255) and R,G,B are trimmed so R+G+B+A <= 255. Decoded weights: R=grass, G=rock,
    B=dirt, A/255=moss, sand = max(0, 1 - sum). Returns (decoded_rgba_u8, 1, raw_sum_max_0_255).
    """
    arr = np.clip(weights_top.astype(np.float32), 0.0, 1.0)
    res = arr.shape[0]
    q = np.floor(arr * 255.0 + 1e-5).astype(np.int32)
    m = np.clip(q[..., 3], 0, 255)
    a = np.clip((m * 254) // 255 + 1, 1, 255)
    rgb = q[..., :3]
    s3 = rgb.sum(axis=-1)
    lim = 255 - a
    over = s3 > lim
    if over.any():
        fac = np.where(over, lim / np.maximum(s3, 1), 1.0).astype(np.float32)
        rgb = np.floor(rgb * fac[..., None]).astype(np.int32)
    out = np.dstack([rgb, a]).astype(np.uint8)
    raw = np.ascontiguousarray(out).tobytes()
    res_p = subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{res}x{res}", "-i", "-",
        "-c:v", "libwebp", "-lossless", "1", "-compression_level", "4", "-pix_fmt", "bgra",
        "-frames:v", "1", str(path),
    ], input=raw, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res_p.returncode != 0:
        raise RuntimeError(f"ffmpeg lossless webp encode failed ({path}): {res_p.stderr.decode(errors='replace')[-600:]}")
    dec = decode_image(path, "rgba", res)
    if not np.array_equal(dec, out):
        raise RuntimeError(f"{path}: lossless WebP round-trip mismatch (max diff {int(np.abs(dec.astype(int) - out.astype(int)).max())})")
    max_sum = int(dec.astype(np.int32).sum(axis=-1).max())
    if max_sum > 255:
        raise RuntimeError(f"{path}: splat sum {max_sum} > 255")
    return dec, 1, max_sum


# ============================================================================ height png / webp / png io
def _png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, arr: np.ndarray) -> None:
    """arr uint8: HxW (gray), HxWx3 (RGB) or HxWx4 (RGBA)."""
    arr = np.ascontiguousarray(arr, dtype=np.uint8)
    if arr.ndim == 2:
        arr = arr[..., None]
    h, w, c = arr.shape
    ctype = {1: 0, 3: 2, 4: 6}[c]
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        rows.extend(arr[y].tobytes())
    png = b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
    png += _png_chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + _png_chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def write_png_gray16(path: Path, arr_u16: np.ndarray) -> None:
    arr = np.ascontiguousarray(arr_u16, dtype=np.uint16)
    h, w = arr.shape
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        rows.extend(arr[y].astype(">u2").tobytes())
    png = b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 16, 0, 0, 0, 0))
    png += _png_chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + _png_chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def encode_webp(img: np.ndarray, path: Path, quality: int = 90) -> None:
    """img uint8 HxW (gray), HxWx3 (RGB) or HxWx4 (RGBA)."""
    if img.ndim == 2:
        img = np.dstack([img, img, img])
    h, w, c = img.shape
    pix = "rgba" if c == 4 else "rgb24"
    out_pix = "yuva420p" if c == 4 else "yuv420p"
    res = subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", pix, "-s", f"{w}x{h}", "-i", "-",
        "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "4",
        "-pix_fmt", out_pix, "-frames:v", "1", str(path),
    ], input=np.ascontiguousarray(img).tobytes(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg webp encode failed ({path}): {res.stderr.decode(errors='replace')[-800:]}")


def decode_image(path: Path, pix_fmt: str, size: int) -> np.ndarray:
    vf = ["-vf", f"scale={size}:{size}:flags=area"]
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), *vf, "-f", "rawvideo", "-pix_fmt", pix_fmt, "-"],
                         stdout=subprocess.PIPE, check=True).stdout
    ch = {"rgb24": 3, "rgba": 4, "gray": 1}[pix_fmt]
    a = np.frombuffer(raw, np.uint8)
    return a.reshape(size, size, ch) if ch > 1 else a.reshape(size, size)


def ffprobe(path: Path) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                          "-show_entries", "stream=width,height,pix_fmt", "-of", "json", str(path)],
                         stdout=subprocess.PIPE, check=True).stdout
    return json.loads(out.decode())["streams"][0]


def height_png_range(isl: dict, H: np.ndarray) -> tuple[float, float]:
    lo = -25.0
    hi = max(float(isl.get("peak", 0.0)), float(H.max()))
    hi = float(math.ceil(hi / 5.0) * 5.0)  # round up to 5 m for a tidy documented range
    return lo, hi


def save_height_png(isl: dict, H: np.ndarray, path: Path, res: int = 1024) -> tuple[float, float]:
    """1024² 16-bit grayscale PNG, normalized to [lo, hi] = [-25, peakMax]; image top row = lz=+half."""
    lo, hi = height_png_range(isl, H)
    u = np.linspace(0.0, 1.0, res, dtype=np.float32)
    uu, vv = np.meshgrid(u, u)
    h = sample_grid(H, uu, vv)
    norm = np.clip((h - lo) / (hi - lo), 0.0, 1.0)
    u16 = (norm * 65535.0 + 0.5).astype(np.uint16)
    write_png_gray16(path, u16[::-1])
    return lo, hi


# ============================================================================ low-poly mesh data
def choose_cells(isl: dict) -> int:
    R = float(isl["R"])
    if R < 85:
        return 168
    if R < 125:
        return 176
    return 184


def build_low_arrays(isl: dict, H: np.ndarray, n_cells: int | None = None, threshold: float = CLIP_THRESHOLD) -> dict:
    """Build low-poly grid data sampled bilinearly from the 513 heightmap, clipped in deep water."""
    if n_cells is None:
        n_cells = choose_cells(isl)
    half, span = float(isl["half"]), float(isl["span"])
    n1 = n_cells + 1
    xs = np.linspace(-half, half, n1, dtype=np.float32)
    LX, LZ = np.meshgrid(xs, xs)
    u = (LX + half) / span
    v = (LZ + half) / span
    HF = sample_grid(H, u, v)  # (n1,n1) heights at low grid
    # also full-grid fields for scatter/attributes
    slope513 = slope_grid(H, span)
    SF = sample_grid(slope513, u, v)

    # keep cells whose max corner height > threshold
    cmax = np.maximum.reduce([HF[:-1, :-1], HF[:-1, 1:], HF[1:, :-1], HF[1:, 1:]])
    keep_cells = cmax > threshold
    # vertex-keep mask (used by any kept cell)
    vkeep = np.zeros((n1, n1), dtype=bool)
    vkeep[:-1, :-1] |= keep_cells
    vkeep[:-1, 1:] |= keep_cells
    vkeep[1:, :-1] |= keep_cells
    vkeep[1:, 1:] |= keep_cells
    full_index = np.full(n1 * n1, -1, dtype=np.int32)
    flat_keep = vkeep.ravel()
    n_verts = int(flat_keep.sum())
    full_index[flat_keep] = np.arange(n_verts, dtype=np.int32)

    lx = LX.ravel()[flat_keep]
    lz = LZ.ravel()[flat_keep]
    h = HF.ravel()[flat_keep]

    idx = np.arange(n1 * n1, dtype=np.int32).reshape(n1, n1)
    a = idx[:-1, :-1][keep_cells]
    b = idx[:-1, 1:][keep_cells]
    c = idx[1:, 1:][keep_cells]
    d = idx[1:, :-1][keep_cells]
    ma, mb, mc, md = full_index[a], full_index[b], full_index[c], full_index[d]
    # Blender/glTF +Y-up winding: (a, d, c) and (a, c, b)
    tris = np.empty((ma.size * 2, 3), dtype=np.int32)
    tris[0::2] = np.stack([ma, md, mc], axis=1)
    tris[1::2] = np.stack([ma, mc, mb], axis=1)

    # vertex colors: macro shading / tint from high-res curvature + slope (linear ~0.76..1.0)
    hs = blur_fft(H, 4.5)
    curv513 = (H - hs) / max(span / 100.0, 1.0)  # roughly metres per 100 m scale
    curv = sample_grid(curv513, u, v).ravel()[flat_keep]
    n_big = fbm(lx, lz, 38.0, 3, int(isl["seed"]) + 501)
    cval = 0.905 + 0.22 * np.tanh(curv * 1.4) - 0.055 * smoothstep(0.5, 1.2, SF.ravel()[flat_keep]) \
        + 0.045 * (n_big - 0.5)
    cval = np.clip(cval, 0.74, 1.0).astype(np.float32)

    return {
        "id": isl["id"], "n_cells": n_cells, "half": half, "span": span,
        "lx": lx, "lz": lz, "h": h, "tris": tris,
        "uv0": np.stack([lx, lz], axis=1).astype(np.float32),
        "uv1": np.stack([(lx + half) / span, (lz + half) / span], axis=1).astype(np.float32),
        "col": cval,
        "full": {"n1": n1, "LX": LX, "LZ": LZ, "HF": HF, "SF": SF, "vkeep": vkeep},
    }


# ============================================================================ scatter densities
def _excl_mask(isl: dict, lx, lz, margin: float):
    cx, cz = float(isl["cx"]), float(isl["cz"])
    m = np.zeros(lx.shape, dtype=bool)
    for a in isl.get("avoidSpots", []):
        d = np.hypot(lx - (a["x"] - cx), lz - (a["z"] - cz))
        m |= d < (float(a.get("r", 0.0)) + margin)
    dc = isl.get("dockCorridor")
    if dc:
        sp = dc["shorePoint"]
        outv, rightv = dc["out"], dc["right"]
        sx_l, sz_l = sp["x"] - cx, sp["z"] - cz
        s = (lx - sx_l) * outv["x"] + (lz - sz_l) * outv["z"]
        t = (lx - sx_l) * rightv["x"] + (lz - sz_l) * rightv["z"]
        m |= (s > float(dc["sMin"]) - margin) & (s < float(dc["sMax"]) + margin) & (np.abs(t) < float(dc["halfWidth"]) + margin)
    return m


def compute_scatter_densities(isl: dict, arrays: dict, targets: dict | None = None) -> dict:
    """Per-vertex point densities (points per m²) for every scatter category (kept vertices only)."""
    if targets is None:
        targets = SCATTER_TARGETS.get(isl["biome"], SCATTER_TARGETS["lush"])
    lx, lz, h = arrays["lx"], arrays["lz"], arrays["h"]
    full = arrays["full"]
    n1 = full["n1"]
    half, span = arrays["half"], arrays["span"]
    u = (lx + half) / span
    v = (lz + half) / span
    # bilinear sample the full low-grid slope (SF) at kept vertices
    HF, SF = full["HF"], full["SF"]
    # bilinear sample SF/HF at kept vertices (grid is regular n1)
    fx = np.clip(u, 0, 1) * (n1 - 1)
    fy = np.clip(v, 0, 1) * (n1 - 1)
    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = np.minimum(x0 + 1, n1 - 1)
    y1 = np.minimum(y0 + 1, n1 - 1)
    tx = (fx - x0).astype(np.float32)
    ty = (fy - y0).astype(np.float32)
    slope = (SF[y0, x0] * (1 - tx) + SF[y0, x1] * tx) * (1 - ty) + (SF[y1, x0] * (1 - tx) + SF[y1, x1] * tx) * ty

    # splat weights on 513 grid, sampled at kept vertices
    sg, sr, sd, sm, ss = splat_grid513(isl, load_heights(isl))
    def samp(grid):
        # grid row0=lz=-half -> v coordinate maps directly
        fxx = np.clip(u, 0, 1) * (grid.shape[1] - 1)
        fyy = np.clip(v, 0, 1) * (grid.shape[0] - 1)
        xi = np.floor(fxx).astype(np.int32); yi = np.floor(fyy).astype(np.int32)
        xi1 = np.minimum(xi + 1, grid.shape[1] - 1); yi1 = np.minimum(yi + 1, grid.shape[0] - 1)
        txx = (fxx - xi).astype(np.float32); tyy = (fyy - yi).astype(np.float32)
        return (grid[yi, xi] * (1 - txx) + grid[yi, xi1] * txx) * (1 - tyy) + (grid[yi1, xi] * (1 - txx) + grid[yi1, xi1] * txx) * tyy

    gw, rw, dw, mw, sw = samp(sg), samp(sr), samp(sd), samp(sm), samp(ss)

    seed = int(isl["seed"]) * 131 + 7
    n_big = fbm(lx, lz, 34.0, 3, seed + 11)
    n_mid = fbm(lx, lz, 12.0, 3, seed + 12)
    n_fine = fbm(lx, lz, 3.0, 2, seed + 13)
    patch = 0.38 + 0.62 * (0.55 * n_big + 0.45 * n_mid)
    patch = np.clip(patch, 0.0, 1.0)

    excl_big = ~_excl_mask(isl, lx, lz, 1.6)
    excl_small = ~_excl_mask(isl, lx, lz, 0.8)
    excl_prop = ~_excl_mask(isl, lx, lz, 1.0)

    def land(smax, hmin, excl=excl_big, hmax=1e9):
        return smoothstep(hmin - 0.25, hmin + 0.35, h) * (1.0 - smoothstep(smax - 0.06, smax + 0.10, slope)) * \
               (1.0 - smoothstep(hmax - 2.0, hmax, h)) * excl

    # face areas per vertex
    tris = arrays["tris"]
    p0 = np.stack([lx[tris[:, 0]], lz[tris[:, 0]], h[tris[:, 0]]], axis=1)
    p1 = np.stack([lx[tris[:, 1]], lz[tris[:, 1]], h[tris[:, 1]]], axis=1)
    p2 = np.stack([lx[tris[:, 2]], lz[tris[:, 2]], h[tris[:, 2]]], axis=1)
    tri_area = 0.5 * np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1).astype(np.float32)
    varea = np.zeros(lx.size, dtype=np.float32)
    np.add.at(varea, tris[:, 0], tri_area / 3.0)
    np.add.at(varea, tris[:, 1], tri_area / 3.0)
    np.add.at(varea, tris[:, 2], tri_area / 3.0)

    suit = {}
    # trees / plants
    suit["palm"] = gw * land(0.46, 1.9) * patch * (1.0 - 0.65 * np.clip(dw, 0, 1)) * (1.0 - 0.65 * smoothstep(9.0, 17.0, h))
    suit["broadleaf"] = gw * land(0.48, 2.0) * patch * (1.0 - 0.6 * np.clip(dw, 0, 1)) * (0.55 + 0.45 * smoothstep(2.5, 9.0, h))
    suit["pine"] = np.clip(0.45 * gw + 0.70 * rw, 0, 1) * land(0.56, 2.2) * patch * (0.5 + 0.5 * smoothstep(3.0, 12.0, h))
    suit["dead"] = np.clip(0.42 * gw + 0.50 * rw + 0.35 * dw, 0, 1) * land(0.56, 1.6) * patch
    # fern/grass use slightly smaller exclusion margin
    suit["fern"] = gw * land(0.60, 1.4, excl_small) * (0.35 + 0.65 * patch)
    suit["grass"] = gw * land(0.62, 1.3, excl_small) * (0.40 + 0.60 * patch) * (1.0 - 0.55 * np.clip(dw, 0, 1))
    # tropical shrubs (gentle interior slopes / near rocks) and tall grass (grassy + dune zones)
    suit["bush"] = gw * land(0.50, 1.5, excl_small) * (0.40 + 0.60 * patch) * \
        (0.45 + 0.55 * smoothstep(1.5, 3.5, h)) * (1.0 - 0.35 * np.clip(dw, 0, 1)) + \
        0.10 * np.clip(rw, 0, 1) * land(0.55, 1.5, excl_small)
    suit["grass_tall"] = gw * land(0.60, 1.15, excl_small) * (0.45 + 0.55 * patch) * \
        (1.0 - 0.45 * np.clip(dw, 0, 1)) * (0.60 + 0.40 * smoothstep(1.2, 2.4, h))

    # rocks
    rock_base = np.clip(0.72 * rw + 0.50 * smoothstep(0.22, 0.65, slope), 0.0, 1.2) * excl_big
    rock_base = rock_base * (0.55 + 0.45 * patch)
    suit["boulder"] = rock_base * smoothstep(0.15, 0.6, h) * (1.0 - smoothstep(1.0, 1.4, slope)) * (0.75 + 0.25 * n_fine) + \
        0.10 * sw * excl_big * smoothstep(0.35, 0.9, h)
    suit["cluster"] = np.clip(rw, 0, 1) * excl_big * smoothstep(0.6, 1.6, h) * (0.5 + 0.5 * patch)
    suit["cliff"] = np.clip(rw, 0, 1) * smoothstep(0.32, 0.60, slope) * (1.0 - smoothstep(1.2, 1.8, slope)) * \
        smoothstep(2.2, 5.0, h) * excl_big

    # beach props
    def beach_band(hlo, hhi):
        return smoothstep(hlo - 0.12, hlo + 0.15, h) * (1.0 - smoothstep(hhi - 0.25, hhi + 0.25, h))
    slope_ok = 1.0 - smoothstep(0.20, 0.40, slope)
    suit["driftwood"] = beach_band(0.30, 1.55) * slope_ok * excl_prop * (0.55 + 0.45 * patch)
    suit["shell"] = beach_band(0.20, 1.25) * (1.0 - smoothstep(0.18, 0.34, slope)) * excl_small * (0.6 + 0.4 * patch)
    suit["pebbles"] = beach_band(0.12, 1.85) * (1.0 - smoothstep(0.22, 0.42, slope)) * excl_small * (0.7 + 0.3 * n_fine)

    densities = {}
    for cat, target in (targets or {}).items():
        s = np.clip(suit.get(cat, np.zeros_like(h)), 0.0, 2.0).astype(np.float32)
        weight = float((s * varea).sum())
        if target <= 0 or weight < 1e-3:
            dens = np.zeros_like(h)
        else:
            dens = s * (float(target) / weight)
            # cap extreme density peaks
            dens = np.minimum(dens, 0.35)
        densities[cat] = dens.astype(np.float32)
    return densities


# ============================================================================ Blender mesh / export
def _get_bpy():
    import bpy
    return bpy


def make_terrain_material(name: str):
    bpy = _get_bpy()
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.35, 0.31, 0.24, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.9
        mat.use_backface_culling = True
    return mat


def create_terrain_object_from_arrays(isl: dict, arrays: dict, name: str | None = None,
                                      attrs: dict | None = None, material_name: str | None = None):
    """Create the terrain mesh object (UVMap, UV1, Col, optional FLOAT POINT attributes)."""
    bpy = _get_bpy()
    name = name or f"terrain_{isl['id']}"
    lx, lz, h, tris = arrays["lx"], arrays["lz"], arrays["h"], arrays["tris"]
    n_verts = lx.size
    verts = np.stack([lx, -lz, h], axis=1).astype(np.float32)  # Blender: x=lx, y=-lz, z=h

    me = bpy.data.meshes.new(name)
    me.vertices.add(n_verts)
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(tris.size)
    me.loops.foreach_set("vertex_index", tris.ravel())
    n_tris = tris.shape[0]
    me.polygons.add(n_tris)
    me.polygons.foreach_set("loop_start", np.arange(0, tris.size, 3, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(n_tris, 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(n_tris, dtype=bool))
    me.update(calc_edges=True)

    vl = tris.ravel()
    # UV0 in metres (u=lx, v=lz), UV1 unique 0..1 (u=(lx+half)/span, v=(lz+half)/span)
    uv0 = np.empty((vl.size, 2), dtype=np.float32)
    uv0[:, 0] = lx[vl]
    uv0[:, 1] = lz[vl]
    l0 = me.uv_layers.new(name="UVMap")
    l0.data.foreach_set("uv", uv0.ravel())
    uv1 = np.empty((vl.size, 2), dtype=np.float32)
    uv1[:, 0] = arrays["uv1"][vl, 0]
    uv1[:, 1] = arrays["uv1"][vl, 1]
    l1 = me.uv_layers.new(name="UV1")
    l1.data.foreach_set("uv", uv1.ravel())
    me.uv_layers.active = l0

    col = arrays["col"]
    rgba = np.empty((n_verts, 4), dtype=np.float32)
    rgba[:, 0] = col
    rgba[:, 1] = col
    rgba[:, 2] = col * 0.985
    rgba[:, 3] = 1.0
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    ca.data.foreach_set("color", rgba.ravel())
    me.color_attributes.active_color = ca

    if attrs:
        for aname, vals in attrs.items():
            a = me.attributes.new(aname, "FLOAT", "POINT")
            a.data.foreach_set("value", np.asarray(vals, dtype=np.float32).ravel())

    me.materials.append(make_terrain_material(material_name or f"mat_terrain_{isl['id']}"))
    me.update()

    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def highpoly_detail(isl: dict, H: np.ndarray) -> np.ndarray:
    """Visual micro-relief added on top of the 513 height grid for the high-poly bake source.

    Gameplay/collision heights and the low-poly mesh stay on the raw heightmap; the high-poly
    source adds stratified rock ledges + erosion on steep rock faces so the baked tangent-space
    normal map carries real detail (noticeable tilt on cliffs, nearly flat on beaches/meadows).
    """
    n = GRID_N
    half, span = float(isl["half"]), float(isl["span"])
    xs = np.linspace(-half, half, n, dtype=np.float32)
    LX, LZ = np.meshgrid(xs, xs)
    slope = slope_grid(H, span)
    seed = int(isl["seed"]) * 53 + 901
    def zn(f):
        return ((f - f.mean()) / (f.std() + 1e-6)).astype(np.float32)

    n1 = zn(fbm(LX, LZ, 2.4, 3, seed + 1))
    n2 = zn(1.0 - np.abs(2.0 * fbm(LX, LZ, 5.0, 3, seed + 2) - 1.0))
    n3 = zn(fbm(LX, LZ, 1.0, 2, seed + 3))
    patch = zn(fbm(LX, LZ, 14.0, 2, seed + 5))
    rock_amt = smoothstep(0.22, 0.52, slope) * (0.55 + 0.45 * smoothstep(-0.4, 0.4, patch))
    strata = np.sin(H * 3.0 + 2.2 * zn(fbm(LX, LZ, 7.0, 2, seed + 4)))
    amp = 0.045 + 0.62 * rock_amt
    detail = amp * (0.62 * n1 + 0.28 * n2 + 0.10 * n3 + 0.30 * strata) * smoothstep(-0.5, 0.8, H)
    return (H + detail).astype(np.float32)


def create_highpoly_object(isl: dict, H: np.ndarray, name: str | None = None, use_detail: bool = True):
    """Full 513x513 high-poly grid (Blender Z-up, rows lz=-half..+half) with visual micro-relief."""
    bpy = _get_bpy()
    name = name or f"terrain_{isl['id']}_high"
    n = GRID_N
    half, span = float(isl["half"]), float(isl["span"])
    H_hi = highpoly_detail(isl, H) if use_detail else H
    xs = np.linspace(-half, half, n, dtype=np.float32)
    LX, LZ = np.meshgrid(xs, xs)
    verts = np.stack([LX, -LZ, H_hi], axis=-1).reshape(-1, 3).astype(np.float32)
    idx = np.arange(n * n, dtype=np.int32).reshape(n, n)
    a = idx[:-1, :-1].ravel(); b = idx[:-1, 1:].ravel(); c = idx[1:, 1:].ravel(); d = idx[1:, :-1].ravel()
    t1 = np.stack([a, d, c], axis=1); t2 = np.stack([a, c, b], axis=1)
    tris = np.concatenate([t1, t2], axis=0)
    me = bpy.data.meshes.new(name)
    me.vertices.add(n * n)
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(tris.size)
    me.loops.foreach_set("vertex_index", tris.ravel())
    me.polygons.add(tris.shape[0])
    me.polygons.foreach_set("loop_start", np.arange(0, tris.size, 3, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(tris.shape[0], 3, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(tris.shape[0], dtype=bool))
    me.update(calc_edges=True)
    mat = bpy.data.materials.get(f"mat_terrain_{isl['id']}_source") or bpy.data.materials.new(f"mat_terrain_{isl['id']}_source")
    mat.diffuse_color = (0.35, 0.3, 0.22, 1.0)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def export_terrain_glb(ob, glb_path: Path) -> Path:
    bpy = _get_bpy()
    glb_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path), export_format="GLB", use_selection=True,
        export_yup=True, export_apply=True, export_texcoords=True, export_normals=True,
        export_tangents=False, export_materials="EXPORT", export_vertex_color="ACTIVE",
        export_all_vertex_colors=False, export_attributes=False, export_animations=False,
        export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
        export_extras=False, export_image_format="NONE",
    )
    return glb_path


def inspect_glb(path: Path) -> dict:
    data = Path(path).read_bytes()
    magic, version, length = struct.unpack("<III", data[:12])
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"{path}: not a glTF 2.0 binary")
    clen, _ = struct.unpack("<II", data[12:20])
    js = json.loads(data[20:20 + clen])
    out = {"bytes": len(data), "nodes": {}, "images": len(js.get("images", [])),
           "materials": [m.get("name") for m in js.get("materials", [])],
           "textures": len(js.get("textures", []))}
    for node in js.get("nodes", []):
        if "mesh" not in node:
            continue
        mesh = js["meshes"][node["mesh"]]
        tris = 0
        attrs = set()
        bmin = [1e9] * 3
        bmax = [-1e9] * 3
        for prim in mesh["primitives"]:
            at = prim["attributes"]
            attrs.update(at.keys())
            tris += js["accessors"][prim["indices"]]["count"] // 3 if "indices" in prim else \
                js["accessors"][at["POSITION"]]["count"] // 3
            pa = js["accessors"][at["POSITION"]]
            for k in range(3):
                bmin[k] = min(bmin[k], pa["min"][k])
                bmax[k] = max(bmax[k], pa["max"][k])
        out["nodes"][node["name"]] = {
            "tris": tris, "attrs": sorted(attrs),
            "min_yup": [round(v, 3) for v in bmin], "max_yup": [round(v, 3) for v in bmax],
        }
    return out


# ============================================================================ scatter GN
def append_prop_prototypes(keys: list[str], collection_name: str = "ScatterPrototypes"):
    """Append LOD0 objects for the given prop base keys from island_props.blend and
    island_outpost_props.blend (new plants: plant_bush_a/b, grass_tall_a) into a hidden collection."""
    bpy = _get_bpy()
    coll = bpy.data.collections.get(collection_name)
    if coll is None:
        coll = bpy.data.collections.new(collection_name)
    wanted = [f"{k}_lod0" for k in keys]
    loaded = {}
    for blend in (PROPS_BLEND, OUTPOST_BLEND):
        if not blend.exists():
            continue
        need = [n for n in wanted if n not in loaded]
        if not need:
            continue
        with bpy.data.libraries.load(str(blend), link=False) as (data_from, data_to):
            available = set(data_from.objects)
            data_to.objects = [n for n in need if n in available]
        for ob in data_to.objects:
            if ob is not None:
                loaded[ob.name] = ob
    objs = {}
    for ob in loaded.values():
        coll.objects.link(ob)
        objs[ob.name] = ob
    # link the prototype collection into the scene but hidden (GN Collection Info still sees it)
    if coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    coll.hide_render = True
    coll.hide_viewport = True
    return coll, objs


def build_scatter_node_group(isl: dict, targets: dict, collections: dict, attr_prefix: str = "sc_"):
    """Real Geometry Nodes scatter graph: Distribute Points on Faces -> Instance on Points per category."""
    bpy = _get_bpy()
    ng = bpy.data.node_groups.new(f"GN_island_scatter_{isl['id']}", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    nodes, links = ng.nodes, ng.links
    gi = nodes.new("NodeGroupInput"); gi.location = (-900, 0)
    go = nodes.new("NodeGroupOutput"); go.location = (1400, 0)
    # pass the original terrain geometry through together with all instances
    join_socket = gi.outputs[0]
    y = 300
    seed_base = int(isl["seed"]) * 977
    for idx, (cat, variants) in enumerate(SCATTER_CATEGORIES.items()):
        target = int(targets.get(cat, 0))
        coll = collections.get(cat)
        if target <= 0 or coll is None or len(coll.objects) == 0:
            continue
        # Distribute Points on Faces with density field from named attribute
        na = nodes.new("GeometryNodeInputNamedAttribute"); na.data_type = "FLOAT"
        na.inputs["Name"].default_value = f"{attr_prefix}{cat}"
        na.location = (-700, y)
        dp = nodes.new("GeometryNodeDistributePointsOnFaces"); dp.distribute_method = "RANDOM"
        dp.location = (-450, y)
        links.new(gi.outputs[0], dp.inputs["Mesh"])
        links.new(na.outputs["Attribute"], dp.inputs["Density"])
        dp.inputs["Seed"].default_value = seed_base + idx * 37 + 1

        ci = nodes.new("GeometryNodeCollectionInfo"); ci.transform_space = "ORIGINAL"
        ci.inputs["Collection"].default_value = coll
        ci.inputs["Separate Children"].default_value = True
        ci.inputs["Reset Children"].default_value = True
        ci.location = (-450, y - 160)

        ip = nodes.new("GeometryNodeInstanceOnPoints"); ip.location = (-180, y)
        links.new(dp.outputs["Points"], ip.inputs["Points"])
        links.new(ci.outputs[0], ip.inputs["Instance"])
        n_var = len(coll.objects)
        if n_var > 1:
            ip.inputs["Pick Instance"].default_value = True
            rvi = nodes.new("FunctionNodeRandomValue"); rvi.data_type = "INT"
            rvi.inputs["Min"].default_value = 0
            rvi.inputs["Max"].default_value = n_var - 1
            rvi.inputs["Seed"].default_value = seed_base + idx * 37 + 2
            rvi.location = (-450, y - 320)
            links.new(rvi.outputs["Value"], ip.inputs["Instance Index"])

        smin, smax = SCATTER_SCALE.get(cat, (0.8, 1.3))
        rvf = nodes.new("FunctionNodeRandomValue"); rvf.data_type = "FLOAT"
        rvf.inputs["Min"].default_value = smin
        rvf.inputs["Max"].default_value = smax
        rvf.inputs["Seed"].default_value = seed_base + idx * 37 + 3
        comb_s = nodes.new("ShaderNodeCombineXYZ"); comb_s.location = (-450, y - 450)
        links.new(rvf.outputs["Value"], comb_s.inputs["X"])
        links.new(rvf.outputs["Value"], comb_s.inputs["Y"])
        links.new(rvf.outputs["Value"], comb_s.inputs["Z"])
        links.new(comb_s.outputs["Vector"], ip.inputs["Scale"])

        rvr = nodes.new("FunctionNodeRandomValue"); rvr.data_type = "FLOAT"
        rvr.inputs["Min"].default_value = 0.0
        rvr.inputs["Max"].default_value = 2.0 * math.pi
        rvr.inputs["Seed"].default_value = seed_base + idx * 37 + 4
        comb_r = nodes.new("ShaderNodeCombineXYZ"); comb_r.location = (-450, y - 580)
        links.new(rvr.outputs["Value"], comb_r.inputs["Z"])
        links.new(comb_r.outputs["Vector"], ip.inputs["Rotation"])

        jg = nodes.new("GeometryNodeJoinGeometry")
        jg.location = (600 + idx * 60, y)
        links.new(join_socket, jg.inputs[0])
        links.new(ip.outputs["Instances"], jg.inputs[0])
        join_socket = jg.outputs[0]
        y -= 720
    links.new(join_socket, go.inputs[0])
    return ng


def add_scatter_modifier(terrain_obj, ng):
    bpy = _get_bpy()
    mod = terrain_obj.modifiers.new("Scatter", "NODES")
    mod.node_group = ng
    return mod


def extract_scatter_instances(terrain_obj) -> dict:
    """Read GN instances from the evaluated depsgraph; returns {prop_key: [{x,y,z,ry,s}, ...]} (local island coords)."""
    bpy = _get_bpy()
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    out: dict[str, list] = {}
    for inst in dg.object_instances:
        if not inst.is_instance:
            continue
        par = inst.parent
        if par is None or par.original != terrain_obj:
            continue
        obj = inst.object
        if obj is None:
            continue
        name = obj.name
        key = name[:-5] if name.endswith("_lod0") else name
        m = inst.matrix_world
        x = float(m[0][3])
        y = float(m[2][3])
        z = float(-m[1][3])
        # rotation around Blender Z (=> game yaw around Y)
        ry = math.atan2(m[1][0], m[0][0])
        s = math.sqrt(m[0][0] * m[0][0] + m[1][0] * m[1][0])
        out.setdefault(key, []).append((x, y, z, ry, s))
    return out


def snap_scatter_to_height(isl: dict, H: np.ndarray, scatter: dict) -> dict:
    """Set every instance's y to the bilinear heightmap height at (x, z) (matches collision heightAt
    closely; GN points lie on low-poly triangles which can deviate >1 m from the heightfield on cliffs)."""
    half, span = float(isl["half"]), float(isl["span"])
    for entries in scatter.values():
        for e in entries:
            u = np.array([(e["x"] + half) / span], dtype=np.float32)
            v = np.array([(e["z"] + half) / span], dtype=np.float32)
            e["y"] = round(float(sample_grid(H, u, v)[0]), 3)
    return scatter


def filter_and_format_scatter(isl: dict, raw: dict) -> tuple[dict, dict]:
    """Validate instances against avoidSpots / dockCorridor / water rules, round and sort."""
    cx, cz = float(isl["cx"]), float(isl["cz"])
    dc = isl.get("dockCorridor")
    key_to_cat = {}
    for cat, keys in SCATTER_CATEGORIES.items():
        for k in keys:
            key_to_cat[k] = cat
    valid_keys = set(key_to_cat)
    result = {}
    stats = {"removed": 0, "kept": 0}
    for key, entries in raw.items():
        if key not in valid_keys:
            stats["removed"] += len(entries)
            continue
        cat = key_to_cat[key]
        kept = []
        for (x, y, z, ry, s) in entries:
            bad = False
            for a in isl.get("avoidSpots", []):
                if math.hypot(x - (a["x"] - cx), z - (a["z"] - cz)) < float(a.get("r", 0.0)) + 0.02:
                    bad = True
                    break
            if not bad and dc:
                sp = dc["shorePoint"]
                sx_l, sz_l = sp["x"] - cx, sp["z"] - cz
                ss = (x - sx_l) * dc["out"]["x"] + (z - sz_l) * dc["out"]["z"]
                tt = (x - sx_l) * dc["right"]["x"] + (z - sz_l) * dc["right"]["z"]
                if float(dc["sMin"]) < ss < float(dc["sMax"]) and abs(tt) < float(dc["halfWidth"]):
                    bad = True
            if not bad and cat in PLANT_CATEGORIES and y < 1.05:
                bad = True
            if bad:
                stats["removed"] += 1
                continue
            kept.append({"x": round(x, 3), "y": round(y, 3), "z": round(z, 3),
                         "ry": round(ry, 4), "s": round(s, 3)})
        if kept:
            kept.sort(key=lambda e: (e["x"], e["z"], e["ry"], e["s"]))
            result[key] = kept
            stats["kept"] += len(kept)
    return result, stats


# ============================================================================ baking
def _setup_cycles(scene, samples=1, gpu=True):
    bpy = _get_bpy()
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    if gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "CUDA"
            prefs.refresh_devices()
            found = False
            for d in prefs.devices:
                d.use = d.type == "CUDA"
                found = found or d.use
            if found:
                scene.cycles.device = "GPU"
                return "GPU"
        except Exception:  # noqa: BLE001
            pass
    scene.cycles.device = "CPU"
    return "CPU"


def bake_island_maps(isl: dict, H: np.ndarray, arrays: dict, res: int = 2048):
    """Cycles bake: tangent-space normal (high -> low, selected-to-active) + AO (low self).

    Returns (normal_rgb_u8_top, ao_u8_top, stats) in image orientation (top row = lz=+half).
    """
    bpy = _get_bpy()
    import time
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    dev = _setup_cycles(sc, samples=1, gpu=True)

    high = create_highpoly_object(isl, H, name="high_bake")
    low = create_terrain_object_from_arrays(isl, arrays, name="low_bake")
    me = low.data
    uv1 = me.uv_layers["UV1"]
    me.uv_layers.active = uv1
    uv1.active_render = True

    mat = bpy.data.materials.new("bake_target")
    mat.use_nodes = True
    nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    nt.nodes.active = tex
    me.materials.clear()
    me.materials.append(mat)

    world = bpy.data.worlds.new("BakeWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.5, 0.5, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    sc.world = world
    try:
        world.light_settings.distance = 22.0  # large radius so valleys/cliffs get meaningful AO
    except Exception:  # noqa: BLE001
        pass

    # cage size from high-vs-low deviation on the 513 grid (includes visual detail relief)
    high_h = highpoly_detail(isl, H)
    full = arrays["full"]
    low_at_h = _resample_regular(full["HF"], GRID_N)
    dev_max = float(np.abs(high_h - low_at_h).max())
    cage = float(np.clip(dev_max + 0.8, 1.0, 8.0))

    bake = sc.render.bake
    bake.use_selected_to_active = True
    bake.use_cage = False
    bake.cage_extrusion = cage
    bake.max_ray_distance = cage * 2.5
    bake.margin = max(8, res // 128)
    try:
        bake.margin_type = "EXTEND"
    except Exception:  # noqa: BLE001
        pass
    bake.use_clear = True

    img_n = bpy.data.images.new("bake_normal", res, res, alpha=True, float_buffer=True, is_data=True)
    tex.image = img_n
    nt.nodes.active = tex
    sc.cycles.samples = 1
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    t0 = time.time()
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    t_normal = time.time() - t0
    n_px = np.empty(res * res * 4, dtype=np.float32)
    img_n.pixels.foreach_get(n_px)
    n_px = n_px.reshape(res, res, 4)

    # AO bake: high-poly -> low-poly (selected-to-active, captures cliff/crevice occlusion from the detail mesh)
    bake.use_selected_to_active = True
    bake.margin = max(8, res // 128)
    img_ao = bpy.data.images.new("bake_ao", res, res, alpha=True, float_buffer=True, is_data=True)
    tex.image = img_ao
    nt.nodes.active = tex
    sc.cycles.samples = 32
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    t0 = time.time()
    bpy.ops.object.bake(type="AO")
    t_ao = time.time() - t0
    a_px = np.empty(res * res * 4, dtype=np.float32)
    img_ao.pixels.foreach_get(a_px)
    a_px = a_px.reshape(res, res, 4)
    bpy.data.objects.remove(high, do_unlink=True)

    # flip rows to image orientation (top row = lz=+half)
    normal_top = np.clip(n_px[::-1, :, :3], 0.0, 1.0)
    ao_raw = np.clip(a_px[::-1, :, :3].mean(axis=-1), 0.0, 1.0)
    # gentle terrain has physical AO ~0.95-1.0; expand local cavity/cliff occlusion (contrast k) for a useful map
    ao_top = np.clip(1.0 - 3.8 * (1.0 - ao_raw), 0.0, 1.0)
    ao_top = np.where(ao_raw > 0.004, np.maximum(ao_top, 0.0), 0.0)

    # correlation check on aligned orientations: steep rock areas must show tilted baked normals
    slope513 = slope_grid(H, float(isl["span"]))
    slope_up = _resample_regular(slope513, res)[::-1]
    nx = normal_top[..., 0] * 2.0 - 1.0
    ny = normal_top[..., 1] * 2.0 - 1.0
    xy = np.hypot(nx, ny)
    H_up = _resample_regular(H, res)[::-1]
    land = H_up > 0.3
    steep = land & (slope_up > 0.50)
    flat = land & (slope_up < 0.15)
    corr = float(np.corrcoef(xy[land][::5], slope_up[land][::5])[0, 1]) if steep.any() and flat.any() else 0.0
    ao_cov = ao_top[ao_top > 0.004]
    ao_cov_raw = ao_raw[ao_raw > 0.004]
    stats = {
        "device": dev, "resolution": res, "cage": round(cage, 2), "dev_max": round(dev_max, 3),
        "bake_normal_s": round(t_normal, 2), "bake_ao_s": round(t_ao, 2),
        "normal_mean_rgb": [round(float(normal_top[..., i].mean()), 3) for i in range(3)],
        "normal_xy_mean": round(float(xy.mean()), 4),
        "steep_tilt_mean": round(float(xy[steep].mean()), 4) if steep.any() else None,
        "flat_tilt_mean": round(float(xy[flat].mean()), 4),
        "slope_tilt_corr": round(corr, 3),
        "ao_raw_mean": round(float(ao_cov_raw.mean()), 3) if ao_cov_raw.size else 0.0,
        "ao_min": round(float(ao_cov.min()), 3) if ao_cov.size else 0.0,
        "ao_p05": round(float(np.percentile(ao_cov, 5)), 3) if ao_cov.size else 0.0,
        "ao_mean": round(float(ao_cov.mean()), 3) if ao_cov.size else 0.0,
        "ao_max": round(float(ao_cov.max()), 3) if ao_cov.size else 0.0,
        "ao_covered_frac": round(float((ao_top > 0.004).mean()), 3),
        "ao_contrast_k": 3.8,
    }
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return (np.clip(normal_top * 255.0 + 0.5, 0, 255).astype(np.uint8),
            np.clip(ao_top * 255.0 + 0.5, 0, 255).astype(np.uint8), stats)


def update_texture_manifest(report: dict) -> None:
    """Record the per-island terrain outputs (files, height ranges, splat/normal/scatter stats) in MANIFEST.json."""
    import datetime as _dt
    mp = ROOT / "assets" / "textures" / "terrain" / "MANIFEST.json"
    manifest = json.loads(mp.read_text(encoding="utf-8")) if mp.exists() else {}
    islands = {}
    for tid, e in report.get("islands", {}).items():
        if "splat" not in e or "height_png" not in e:
            continue
        islands[tid] = {
            "biome": e.get("biome"), "R": e.get("R"), "peak": e.get("peak"),
            "terrain_glb": e.get("terrain_glb", {}).get("glb", {}).get("path"),
            "terrain_tris": e.get("terrain_glb", {}).get("nodes", {}).get(f"terrain_{tid}", {}).get("tris"),
            "splat": {"path": e["splat"]["path"], "bytes": e["splat"]["bytes"],
                      "channel_mean": e["splat"].get("mean_weights"),
                      "format": "2048x2048 RGBA lossless WebP; R=grass G=rock B=dirt A=moss (A=round(moss*254/255*255? see README; bias<=1/255)), sand=1-sum; top row=lz=+half"},
            "normal_ao": {"path": e["normal_ao"]["path"], "bytes": e["normal_ao"]["bytes"],
                          "resolution": e["normal_ao"].get("resolution"),
                          "ao_mean": e["normal_ao"].get("ao_mean"), "normal_xy_p99": e["normal_ao"].get("normal_xy_p99"),
                          "format": "RGBA WebP q90: RGB tangent normal OpenGL +Y up, A AO; top row=lz=+half"},
            "height_png": {"path": e["height_png"]["path"], "bytes": e["height_png"]["bytes"],
                           "resolution": e["height_png"].get("resolution"),
                           "range_m": e["height_png"].get("range_m"),
                           "format": "1024x1024 16-bit grayscale PNG normalized to range_m; top row=lz=+half"},
            "scatter": {"path": e.get("scatter", {}).get("path"), "total": e.get("scatter", {}).get("total"),
                        "counts": e.get("scatter", {}).get("counts")},
        }
    manifest["island_terrain"] = {
        "generated": _dt.date.today().isoformat(),
        "generator": "assets/blender/scripts/build_island_terrain.py",
        "docs": "islands/README.md",
        "report": "assets/blender/island_terrain_report.json",
        "inputs": "assets/source/islands/islands.json + island_<id>_height.bin (513x513 float32 LE meters)",
        "exported_so_far": islands,
    }
    manifest["updated"] = _dt.date.today().isoformat()
    tmp = mp.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, mp)


def _resample_regular(grid: np.ndarray, out_n: int) -> np.ndarray:
    """Bilinear resample a regular square grid to out_n x out_n."""
    u = np.linspace(0.0, 1.0, out_n, dtype=np.float32)
    uu, vv = np.meshgrid(u, u)
    return sample_grid(grid.astype(np.float32), uu, vv)


# ============================================================================ preview scene / materials
def _img_node(nt, path: Path, non_color=False, uv_socket=None, scale=None, clamp=False):
    """Create an image texture node with a relative-path image datablock."""
    bpy = _get_bpy()
    img = bpy.data.images.load(str(path), check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    if clamp:
        node.extension = "EXTEND"
    if uv_socket is not None:
        nt.links.new(uv_socket, node.inputs["Vector"])
    return node


def _make_pbr_preview_material(name, albedo, normal=None, rough=None, alpha_clip=None, tint=(1, 1, 1), uv_scale=None):
    bpy = _get_bpy()
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    uv_out = None
    if uv_scale:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale, uv_scale, 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
        uv_out = mp.outputs["Vector"]
    t = _img_node(nt, albedo, uv_socket=uv_out)
    if tint != (1, 1, 1):
        mix = nt.nodes.new("ShaderNodeMixRGB"); mix.blend_type = "MULTIPLY"; mix.inputs["Fac"].default_value = 1.0
        mix.inputs["Color2"].default_value = (*tint, 1.0)
        nt.links.new(t.outputs["Color"], mix.inputs["Color1"])
        nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if normal and Path(normal).exists():
        tn = _img_node(nt, normal, non_color=True, uv_socket=uv_out)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if rough and Path(rough).exists():
        tr = _img_node(nt, rough, non_color=True, uv_socket=uv_out)
        nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
    if alpha_clip is not None:
        gt = nt.nodes.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = alpha_clip
        nt.links.new(t.outputs["Alpha"], gt.inputs[0])
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mx = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(gt.outputs["Value"], mx.inputs["Fac"])
        nt.links.new(tr.outputs["BSDF"], mx.inputs[1])
        nt.links.new(bsdf.outputs["BSDF"], mx.inputs[2])
        nt.links.new(mx.outputs["Shader"], out.inputs["Surface"])
    else:
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_prop_preview_materials() -> dict:
    """PBR materials for the prop prototype objects (source JPG/PNG textures, relative paths).
    Keys are GLB slot names; the Blender materials are prefixed pv_ to avoid clashing with appended slots."""
    bpy = _get_bpy()
    src = TERRAIN_SRC_DIR
    leaf = src / "leaf"
    mats = {
        "mat_bark": _make_pbr_preview_material("pv_mat_bark", src / "bark/bark_albedo.jpg", src / "bark/bark_normal.jpg",
                                               src / "bark/bark_roughness.jpg"),
        "mat_bark_palm": _make_pbr_preview_material("pv_mat_bark_palm", src / "palm_bark/palm_bark_albedo.jpg",
                                                    src / "palm_bark/palm_bark_normal.jpg", src / "palm_bark/palm_bark_roughness.jpg"),
        "mat_leaf": _make_pbr_preview_material("pv_mat_leaf", leaf / "leaf_albedo.png", leaf / "leaf_normal.png",
                                               leaf / "leaf_roughness.png", tint=(2.05, 1.95, 1.55)),
        "mat_leaf_alpha": _make_pbr_preview_material("pv_mat_leaf_alpha", leaf / "leaf_cluster_albedo.png",
                                                     leaf / "leaf_cluster_normal.png", alpha_clip=0.45,
                                                     tint=(1.22, 1.22, 1.12)),
        "mat_grass": _make_pbr_preview_material("pv_mat_grass", leaf / "leaf_albedo.png", leaf / "leaf_normal.png",
                                                leaf / "leaf_roughness.png", tint=(1.6, 1.5, 1.05), uv_scale=0.6),
        "mat_rock": _make_pbr_preview_material("pv_mat_rock", src / "rock/rock_albedo.jpg", src / "rock/rock_normal.jpg",
                                               src / "rock/rock_roughness.jpg"),
        "mat_rock_moss": _make_pbr_preview_material("pv_mat_rock_moss", src / "moss/moss_albedo.jpg",
                                                    src / "moss/moss_normal.jpg", src / "moss/moss_roughness.jpg"),
    }
    for name, col, rough in (("mat_shell", (0.82, 0.74, 0.62, 1.0), 0.38), ("mat_coconut", (0.20, 0.12, 0.05, 1.0), 0.82)):
        mname = "pv_" + name
        m = bpy.data.materials.get(mname)
        if m is None:
            m = bpy.data.materials.new(mname); m.use_nodes = True
        bs = m.node_tree.nodes.get("Principled BSDF")
        if bs:
            bs.inputs["Base Color"].default_value = col
            bs.inputs["Roughness"].default_value = rough
        mats[name] = m
    return mats


def assign_prop_materials(obj, mats: dict, is_palm: bool):
    for slot in obj.material_slots:
        src_name = slot.material.name if slot.material else ""
        if src_name == "mat_bark" and is_palm:
            slot.material = mats["mat_bark_palm"]
        elif src_name in mats:
            slot.material = mats[src_name]


def make_terrain_preview_material(isl: dict, splat_png: Path, normal_png: Path, ao_png: Path, tiles=None):
    """Blender preview shader for the terrain: 5 tiled PBR layers blended by normalized splat weights
    (sand residual + grass/rock/dirt/moss), tangent-space normal mixing + baked normal/AO on UV1,
    vertex color (Col) multiply and a darker/lower-roughness wet band near y=0."""
    bpy = _get_bpy()
    name = f"pv_terrain_{isl['id']}"
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    tiles = tiles or {"sand": 3.0, "grass": 3.5, "dirt": 3.0, "rock": 6.0, "moss": 3.0}
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    uv0 = nt.nodes.new("ShaderNodeUVMap"); uv0.uv_map = "UVMap"
    uv1 = nt.nodes.new("ShaderNodeUVMap"); uv1.uv_map = "UV1"

    def math(op, a=None, b=None, clamp=False):
        n = nt.nodes.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
        if a is not None:
            if hasattr(a, "is_output"):
                nt.links.new(a, n.inputs[0])
            else:
                n.inputs[0].default_value = a
        if b is not None:
            if hasattr(b, "is_output"):
                nt.links.new(b, n.inputs[1])
            else:
                n.inputs[1].default_value = b
        return n.outputs[0]

    def mix_rgb(fac, c1, c2, blend="MIX"):
        n = nt.nodes.new("ShaderNodeMixRGB"); n.blend_type = blend
        if hasattr(fac, "is_output"):
            nt.links.new(fac, n.inputs["Fac"])
        else:
            n.inputs["Fac"].default_value = fac
        for key, val in (("Color1", c1), ("Color2", c2)):
            if hasattr(val, "is_output"):
                nt.links.new(val, n.inputs[key])
            else:
                n.inputs[key].default_value = val
        return n.outputs["Color"]

    def vmath(op, a=None, b=None, c=None, scale=None):
        n = nt.nodes.new("ShaderNodeVectorMath"); n.operation = op
        if a is not None:
            if hasattr(a, "is_output"):
                nt.links.new(a, n.inputs[0])
            else:
                n.inputs[0].default_value = a
        if b is not None:
            if hasattr(b, "is_output"):
                nt.links.new(b, n.inputs[1])
            else:
                n.inputs[1].default_value = b
        if c is not None:
            if hasattr(c, "is_output"):
                nt.links.new(c, n.inputs[2])
            else:
                n.inputs[2].default_value = c
        if scale is not None:
            if hasattr(scale, "is_output"):
                nt.links.new(scale, n.inputs["Scale"])
            else:
                n.inputs["Scale"].default_value = scale
        return n

    # splat weights on UV1: R=grass, G=rock, B=dirt, A=moss; sand = 1 - sum
    splat_tex = _img_node(nt, splat_png, non_color=True, uv_socket=uv1.outputs["UV"])
    splat_tex.extension = "EXTEND"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(splat_tex.outputs["Color"], sep.inputs["Color"])
    w_g, w_r, w_d = sep.outputs[0], sep.outputs[1], sep.outputs[2]
    w_m = splat_tex.outputs["Alpha"]
    s1 = math("ADD", w_g, w_r); s2 = math("ADD", w_d, w_m); s3 = math("ADD", s1, s2)
    w_s = math("SUBTRACT", 1.0, s3, clamp=True)
    weights = {"sand": w_s, "grass": w_g, "rock": w_r, "dirt": w_d, "moss": w_m}

    layers = {}
    for layer in ("sand", "grass", "dirt", "rock", "moss"):
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (1.0 / tiles[layer], 1.0 / tiles[layer], 1.0)
        nt.links.new(uv0.outputs["UV"], mp.inputs["Vector"])
        src = TERRAIN_SRC_DIR / layer
        alb = _img_node(nt, src / f"{layer}_albedo.jpg", uv_socket=mp.outputs["Vector"])
        nrm = _img_node(nt, src / f"{layer}_normal.jpg", non_color=True, uv_socket=mp.outputs["Vector"])
        rgh = _img_node(nt, src / f"{layer}_roughness.jpg", non_color=True, uv_socket=mp.outputs["Vector"])
        n_vec = vmath("MULTIPLY_ADD", nrm.outputs["Color"], (2.0, 2.0, 2.0), (-1.0, -1.0, -1.0))
        tint = BIOME_TERRAIN_TINTS.get(isl.get("biome", "lush"), BIOME_TERRAIN_TINTS["lush"])[layer]
        alb_col = mix_rgb(1.0, alb.outputs["Color"], (tint[0], tint[1], tint[2], 1.0), blend="MULTIPLY")
        layers[layer] = {"alb": alb_col, "n": n_vec.outputs["Vector"], "r": rgh.outputs["Color"]}

    order = ("sand", "grass", "rock", "dirt", "moss")

    def blend_colors(key):
        acc = layers[order[0]][key]
        rem = weights[order[0]]
        for layer in order[1:]:
            w = weights[layer]
            new_rem = math("ADD", rem, w)
            denom = math("ADD", new_rem, 1e-4)
            fac = math("DIVIDE", w, denom)
            acc = mix_rgb(fac, acc, layers[layer][key])
            rem = new_rem
        return acc

    albedo = blend_colors("alb")
    rough = blend_colors("r")

    # normal: sum of weighted tangent-space layer normals + baked detail normal delta, normalize
    acc_n = None
    for layer in order:
        sc = vmath("SCALE", layers[layer]["n"], scale=weights[layer])
        if acc_n is None:
            acc_n = sc.outputs["Vector"]
        else:
            ad = vmath("ADD", acc_n, sc.outputs["Vector"])
            acc_n = ad.outputs["Vector"]
    nb_tex = _img_node(nt, normal_png, non_color=True, uv_socket=uv1.outputs["UV"], clamp=True)
    nb_vec = vmath("MULTIPLY_ADD", nb_tex.outputs["Color"], (2.0, 2.0, 2.0), (-1.0, -1.0, -1.0))
    nb_delta = vmath("SUBTRACT", nb_vec.outputs["Vector"], (0.0, 0.0, 1.0))
    nb_scaled = vmath("SCALE", nb_delta.outputs["Vector"], scale=0.85)
    n_sum = vmath("ADD", acc_n, nb_scaled.outputs["Vector"])
    n_norm = vmath("NORMALIZE", n_sum.outputs["Vector"])
    n_enc = vmath("MULTIPLY_ADD", n_norm.outputs["Vector"], (0.5, 0.5, 0.5), (0.5, 0.5, 0.5))
    nm_final = nt.nodes.new("ShaderNodeNormalMap")
    nm_final.uv_map = "UV1"
    nm_final.inputs["Strength"].default_value = 1.0
    nt.links.new(n_enc.outputs["Vector"], nm_final.inputs["Color"])
    nt.links.new(nm_final.outputs["Normal"], bsdf.inputs["Normal"])

    # vertex color tint (macro shading ~0.74..1.0)
    vc = nt.nodes.new("ShaderNodeAttribute"); vc.attribute_name = "Col"
    albedo = mix_rgb(1.0, albedo, vc.outputs["Color"], blend="MULTIPLY")
    # baked AO (UV1, alpha) -> subtle albedo darkening
    ao_tex = _img_node(nt, ao_png, non_color=True, uv_socket=uv1.outputs["UV"], clamp=True)
    ao_fac = math("ADD", math("MULTIPLY", ao_tex.outputs["Color"], 0.5), 0.5) if False else None
    # multiply albedo by (0.5 + 0.5*AO): use RGB AO texture -> mix multiply 0.55
    albedo = mix_rgb(0.55, albedo, ao_tex.outputs["Color"], blend="MULTIPLY")
    # wet band near waterline (z < ~0.85): darker and glossier
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep_z = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Position"], sep_z.inputs["Vector"])
    wet_r = nt.nodes.new("ShaderNodeMapRange")
    wet_r.inputs["From Min"].default_value = 0.15; wet_r.inputs["From Max"].default_value = 0.85
    wet_r.inputs["To Min"].default_value = 1.0; wet_r.inputs["To Max"].default_value = 0.0
    nt.links.new(sep_z.outputs["Z"], wet_r.inputs["Value"])
    wet = wet_r.outputs["Result"]
    wet_col = mix_rgb(0.72, albedo, (0.50, 0.52, 0.50, 1.0), blend="MULTIPLY")
    albedo = mix_rgb(wet, albedo, wet_col)
    nt.links.new(albedo, bsdf.inputs["Base Color"])
    rough_wet = mix_rgb(wet, rough, (0.22, 0.22, 0.22, 1.0))
    nt.links.new(rough_wet, bsdf.inputs["Roughness"])
    return mat


def make_ocean_material():
    bpy = _get_bpy()
    mat = bpy.data.materials.get("pv_ocean_preview")
    if mat is not None:
        return mat
    mat = bpy.data.materials.new("pv_ocean_preview")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.006, 0.045, 0.062, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.055
    bsdf.inputs["IOR"].default_value = 1.333
    bsdf.inputs["Metallic"].default_value = 0.0
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n1 = nt.nodes.new("ShaderNodeTexNoise")
    n1.inputs["Scale"].default_value = 0.16
    n1.inputs["Detail"].default_value = 5.0
    n1.inputs["Roughness"].default_value = 0.6
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    b1 = nt.nodes.new("ShaderNodeBump")
    b1.inputs["Strength"].default_value = 0.30
    b1.inputs["Distance"].default_value = 0.35
    nt.links.new(n1.outputs["Fac"], b1.inputs["Height"])
    n2 = nt.nodes.new("ShaderNodeTexNoise")
    n2.inputs["Scale"].default_value = 0.9
    n2.inputs["Detail"].default_value = 3.0
    n2.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], n2.inputs["Vector"])
    b2 = nt.nodes.new("ShaderNodeBump")
    b2.inputs["Strength"].default_value = 0.12
    b2.inputs["Distance"].default_value = 0.12
    nt.links.new(n2.outputs["Fac"], b2.inputs["Height"])
    nt.links.new(b1.outputs["Normal"], b2.inputs["Normal"])
    nt.links.new(b2.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def add_ocean_plane(scene, name="Ocean", size=6000.0):
    bpy = _get_bpy()
    me = bpy.data.meshes.new(name)
    s = size * 0.5
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    me.update()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    me.materials.append(make_ocean_material())
    return ob


def setup_sky_and_sun(scene, elevation_deg=48.0, rotation_deg=135.0, sun_strength=4.2, sky_strength=0.06,
                      dust=2.0, cam_sky_strength=0.55, exposure=0.0):
    """Sky + sun lighting. The sky texture lights the scene at low intensity (sky_strength) while camera
    rays see a brighter sky (cam_sky_strength) via Light Path, so the Sun lamp drives exposure/shadow."""
    bpy = _get_bpy()
    world = bpy.data.worlds.get("IslandWorld")
    if world is None:
        world = bpy.data.worlds.new("IslandWorld")
        world.use_nodes = True
    scene.world = world
    nt = world.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    sky = nt.nodes.new("ShaderNodeTexSky")
    for stype in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "NISHITA"):
        try:
            sky.sky_type = stype
            break
        except Exception:  # noqa: BLE001
            continue
    sky.sun_elevation = math.radians(elevation_deg)
    sky.sun_rotation = math.radians(rotation_deg)
    sky.altitude = 10.0
    sky.air_density = 1.0
    try:
        sky.dust_density = dust
    except Exception:  # noqa: BLE001
        try:
            sky.aerosol_density = dust
        except Exception:  # noqa: BLE001
            pass
    sky.ozone_density = 1.0
    try:
        sky.sun_intensity = 1.0
        sky.sun_disc = False
    except Exception:  # noqa: BLE001
        pass
    bg_light = nt.nodes.new("ShaderNodeBackground")
    bg_light.inputs["Strength"].default_value = sky_strength
    bg_cam = nt.nodes.new("ShaderNodeBackground")
    bg_cam.inputs["Strength"].default_value = cam_sky_strength
    nt.links.new(sky.outputs["Color"], bg_light.inputs["Color"])
    nt.links.new(sky.outputs["Color"], bg_cam.inputs["Color"])
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
    nt.links.new(bg_light.outputs["Background"], mix.inputs[1])
    nt.links.new(bg_cam.outputs["Background"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    sun = bpy.data.objects.get("Sun")
    if sun is None:
        data = bpy.data.lights.new("Sun", "SUN")
        sun = bpy.data.objects.new("Sun", data)
        scene.collection.objects.link(sun)
    sun.data.energy = sun_strength
    sun.data.angle = math.radians(1.2)
    warm = elevation_deg < 25
    sun.data.color = (1.0, 0.86, 0.68) if warm else ((1.0, 0.93, 0.82) if elevation_deg < 38 else (1.0, 0.96, 0.90))
    from mathutils import Vector as _V
    az = math.radians(rotation_deg)
    el = math.radians(elevation_deg)
    vec = _V((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    sun.rotation_euler = (-vec).to_track_quat("-Z", "Y").to_euler()
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:  # noqa: BLE001
        pass
    scene.view_settings.exposure = exposure
    return sun


def add_camera(scene, name, location, target, lens=35.0, clip_end=4000.0):
    bpy = _get_bpy()
    from mathutils import Vector as _V
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam_data.clip_end = clip_end
    cam_data.clip_start = 0.1
    cam = bpy.data.objects.new(name, cam_data)
    scene.collection.objects.link(cam)
    cam.location = location
    cam.rotation_euler = (_V(target) - _V(location)).to_track_quat("-Z", "Y").to_euler()
    return cam


def make_paths_relative_to(blend_dir: Path):
    """Store all loaded images as paths relative to the blend directory."""
    bpy = _get_bpy()
    for img in bpy.data.images:
        if img.source != "FILE" or not img.filepath:
            continue
        abs_path = bpy.path.abspath(img.filepath)
        if not os.path.isabs(abs_path):
            abs_path = os.path.abspath(abs_path)
        rel = os.path.relpath(abs_path, str(blend_dir))
        img.filepath = "//" + rel.replace(os.sep, "/")


def build_scene_for_island(isl: dict, H: np.ndarray, arrays: dict, densities: dict,
                           splat_png: Path, normal_png: Path, ao_png: Path,
                           with_highpoly: bool = False, cameras: dict | None = None):
    """Assemble a complete preview scene for an island: low terrain (splat preview mat), props, GN scatter,
    prototype prop collections with PBR materials, ocean, sun/sky. Returns dict of key objects."""
    bpy = _get_bpy()
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    attrs = {f"sc_{cat}": dens for cat, dens in densities.items()}
    low = create_terrain_object_from_arrays(isl, arrays, name=f"terrain_{isl['id']}", attrs=attrs)
    terrain_mat = make_terrain_preview_material(isl, splat_png, normal_png, ao_png)
    low.data.materials.clear()
    low.data.materials.append(terrain_mat)

    # prototypes + PBR materials
    all_keys = [k for keys in SCATTER_CATEGORIES.values() for k in keys]
    proto_coll, proto_objs = append_prop_prototypes(all_keys, collection_name="ScatterPrototypes")
    prop_mats = build_prop_preview_materials()
    for name, ob in proto_objs.items():
        assign_prop_materials(ob, prop_mats, is_palm=name.startswith("tree_palm"))

    # per-category collections referencing the prototype objects
    collections = {}
    for cat, keys in SCATTER_CATEGORIES.items():
        c = bpy.data.collections.new(f"scatter_{cat}")
        for k in keys:
            ob = proto_objs.get(f"{k}_lod0")
            if ob is not None:
                c.objects.link(ob)
        # collection not linked to scene (only referenced by GN Collection Info)
        collections[cat] = c

    targets = SCATTER_TARGETS.get(isl["biome"], SCATTER_TARGETS["lush"])
    ng = build_scatter_node_group(isl, targets, collections)
    add_scatter_modifier(low, ng)

    if with_highpoly:
        high = create_highpoly_object(isl, H, name=f"terrain_{isl['id']}_high")
        high.hide_render = True
        high.hide_viewport = True

    ocean = add_ocean_plane(scene, size=6000.0)
    setup_sky_and_sun(scene, 46.0, 135.0)

    cam_objs = {}
    if cameras:
        for cname, (loc, tgt, lens) in cameras.items():
            cam_objs[cname] = add_camera(scene, cname, loc, tgt, lens=lens)
    return {"low": low, "ocean": ocean, "cameras": cam_objs, "proto": proto_objs, "terrain_mat": terrain_mat}


def _h_at(isl: dict, H: np.ndarray, lx: float, lz: float) -> float:
    half, span = float(isl["half"]), float(isl["span"])
    u = np.array([(lx + half) / span], dtype=np.float32)
    v = np.array([(lz + half) / span], dtype=np.float32)
    return float(sample_grid(H, u, v)[0])


def hero_cameras(isl: dict, H: np.ndarray, arrays: dict, densities: dict, scatter: dict | None = None) -> dict:
    """Heuristic camera set for an island preview scene (island-local Blender coords: x=lx, y=-lz, z=h)."""
    R = float(isl["R"])
    out, right = isl["out"], isl["right"]
    peak = float(H.max())

    def b(x, z):
        return (x, -z)

    cams = {}
    # aerial 3/4 view from the dock/beach side (sea in the foreground, hill behind)
    ax = out["x"] * R * 1.28 + right["x"] * R * 0.52
    az_ = out["z"] * R * 1.28 + right["z"] * R * 0.52
    ap = b(ax, az_)
    cams["camera_aerial"] = ((ap[0], ap[1], max(36.0, peak * 1.55 + 17.0)),
                             (0.0, 0.0, max(2.5, peak * 0.24)), 33.0)

    items = []
    if scatter:
        for k, arr in scatter.items():
            for e in arr:
                items.append((k, float(e["x"]), float(e["y"]), float(e["z"])))
    beach = [it for it in items if it[0].startswith(("prop_shell", "prop_pebbles", "prop_driftwood"))]
    rocks = [it for it in items if it[0].startswith(("rock_cliff", "rock_boulder", "rock_cluster"))]
    gf = [it for it in items if it[0].startswith(("grass_clump", "plant_fern"))]
    trees = [it for it in items if it[0].startswith(("tree_palm", "tree_broadleaf", "tree_pine", "tree_dead"))]

    # beach close-up: densest cluster of shells/pebbles/driftwood, camera just offshore looking back
    if beach:
        rad = 14.0

        def bscore(p):
            return sum(1 for q in beach if math.hypot(q[1] - p[1], q[3] - p[3]) < rad)

        best = max(beach, key=bscore)
        near = [q for q in beach if math.hypot(q[1] - best[1], q[3] - best[3]) < rad]
        tx = sum(q[1] for q in near) / len(near)
        tz = sum(q[3] for q in near) / len(near)
        ty = sum(q[2] for q in near) / len(near)
        rn = max(1e-3, math.hypot(tx, tz))
        ox, oz = tx / rn, tz / rn
        sx, sz = -oz, ox
        camx, camz = tx + ox * 16.5 + sx * 4.0, tz + oz * 16.5 + sz * 4.0
        ch = _h_at(isl, H, camx, camz)
        cam_z = max(1.75, ch + 1.2)
        cams["camera_beach"] = (b(camx, camz) + (cam_z,), b(tx, tz) + (max(ty + 1.0, 1.1),), 28.0)

    # cliff: cluster of cliff slabs/boulders, camera downhill looking at the outcrop
    if rocks:
        rad = 17.0

        def rscore(p):
            return sum(1 for q in rocks if math.hypot(q[1] - p[1], q[3] - p[3]) < rad)

        best = max(rocks, key=rscore)
        near = [q for q in rocks if math.hypot(q[1] - best[1], q[3] - best[3]) < rad]
        tx = sum(q[1] for q in near) / len(near)
        tz = sum(q[3] for q in near) / len(near)
        ty = max(q[2] for q in near)
        rn = max(1e-3, math.hypot(tx, tz))
        ox, oz = tx / rn, tz / rn
        sx, sz = -oz, ox
        camx, camz = tx - ox * 17.0 + sx * 7.0, tz - oz * 17.0 + sz * 7.0
        ch = _h_at(isl, H, camx, camz)
        cam_z = max(ch + 2.6, ty + 2.4)
        cams["camera_cliff"] = (b(camx, camz) + (cam_z,), b(tx + ox * 1.0, tz + oz * 1.0) + (ty + 0.4,), 32.0)

    # grass close-up: dense grass/fern cluster with a tree nearby, camera low across the cluster to the tree
    if gf:
        rad = 4.6

        def gscore(p):
            n_gf = sum(1 for q in gf if math.hypot(q[1] - p[1], q[3] - p[3]) < rad)
            n_tr = sum(1 for q in trees if math.hypot(q[1] - p[1], q[3] - p[3]) < 11.0)
            return n_gf + 1.3 * n_tr

        best = max(gf, key=gscore)
        near = [q for q in gf if math.hypot(q[1] - best[1], q[3] - best[3]) < rad]
        tx = sum(q[1] for q in near) / len(near)
        tz = sum(q[3] for q in near) / len(near)
        ty = sum(q[2] for q in near) / len(near)
        big = None
        bd = 1e9
        for q in trees:
            dd = math.hypot(q[1] - tx, q[3] - tz)
            if dd < 13.0 and dd < bd:
                bd, big = dd, q
        if big is not None:
            dx, dz = tx - big[1], tz - big[3]
            dn = max(1e-3, math.hypot(dx, dz))
            dx, dz = dx / dn, dz / dn
        else:
            rn = max(1e-3, math.hypot(tx, tz))
            dx, dz = -tz / rn, tx / rn
        dist = 4.5
        camx, camz = tx + dx * dist, tz + dz * dist
        ch = _h_at(isl, H, camx, camz)
        cam_z = max(ch + 1.4, ty + 0.95)
        cams["camera_grass"] = (b(camx, camz) + (cam_z,), b(tx, tz) + (ty + 0.35,), 33.0)

    # fallbacks (no scatter data)
    if "camera_beach" not in cams:
        sp = isl["shorePoint"]; cx, cz = isl["cx"], isl["cz"]
        sp_l = (sp["x"] - cx, sp["z"] - cz)
        bp = b(sp_l[0] + out["x"] * 15.0 - right["x"] * 15.0, sp_l[1] + out["z"] * 15.0 - right["z"] * 15.0)
        bt = b(sp_l[0] - out["x"] * 13.0 + right["x"] * 5.5, sp_l[1] - out["z"] * 13.0 + right["z"] * 5.5)
        cams["camera_beach"] = ((bp[0], bp[1], 2.4), (bt[0], bt[1], 1.6), 30.0)
    if "camera_cliff" not in cams:
        iz, ix = np.unravel_index(int(np.argmax(H)), H.shape)
        half, span = float(isl["half"]), float(isl["span"])
        pk = (-half + ix / (GRID_N - 1) * span, -half + iz / (GRID_N - 1) * span)
        pk_h = float(H[iz, ix])
        cpx, cpz = pk[0] - 0.75 * max(26.0, R * 0.34), pk[1] - 0.65 * max(26.0, R * 0.34)
        ch = _h_at(isl, H, cpx, cpz)
        cams["camera_cliff"] = (b(cpx, cpz) + (max(ch + 4.0, pk_h * 0.62),), b(pk[0] * 0.75, pk[1] * 0.75) + (pk_h * 0.45,), 32.0)
    if "camera_grass" not in cams:
        lx, lz, h = arrays["lx"], arrays["lz"], arrays["h"]
        gd = densities.get("grass", np.zeros_like(lx))
        ok = (h > 2.4) & (h < min(9.0, peak * 0.55))
        idx = int(np.argmax(np.where(ok, gd, 0.0)))
        gx, gz, gh = float(lx[idx]), float(lz[idx]), float(h[idx])
        px, pz = gx - 0.8 * 7.0, gz + 0.6 * 7.0
        ph = _h_at(isl, H, px, pz)
        cams["camera_grass"] = (b(px, pz) + (max(ph + 1.9, gh + 0.6),), b(gx, gz) + (gh + 1.0,), 35.0)
    return cams


def setup_cycles_render(scene, samples=48, gpu=True, res=(1280, 720)):
    bpy = _get_bpy()
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.transparent_max_bounces = 8
    dev = "CPU"
    if gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "CUDA"
            prefs.refresh_devices()
            found = False
            for d in prefs.devices:
                d.use = d.type == "CUDA"
                found = found or d.use
            if found:
                scene.cycles.device = "GPU"
                dev = "GPU"
        except Exception:  # noqa: BLE001
            pass
    if dev == "CPU":
        scene.cycles.device = "CPU"
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    return dev


def render_to(scene, camera, out_png: Path, samples=48, res=(1280, 720), gpu=True):
    bpy = _get_bpy()
    scene.camera = camera
    dev = setup_cycles_render(scene, samples=samples, gpu=gpu, res=res)
    out_png = Path(out_png)
    out_png.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_png)
    import time
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    return {"path": str(out_png), "seconds": round(time.time() - t0, 1), "device": dev}
