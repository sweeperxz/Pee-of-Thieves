#!/usr/bin/env python3
"""Procedurally generate original foliage PBR textures (numpy + stdlib PNG writer + ffmpeg WebP).

Outputs (assets/textures/terrain/):
  source/leaf/leaf_albedo.png        1024x1024, tileable, RGB, tropical leaves
  source/leaf/leaf_normal.png        1024x1024, tileable, RGB, OpenGL +Y up tangent normal
  source/leaf/leaf_roughness.png     1024x1024, tileable, grayscale
  source/leaf/leaf_cluster_albedo.png   1024x1024, RGBA, 2x2 atlas of broadleaf sprigs (alpha-test)
  source/leaf/leaf_cluster_normal.png   1024x1024, RGB, normal map for the atlas
  runtime/leaf_albedo.webp, leaf_normal.webp, leaf_roughness.webp
  runtime/leaf_cluster_albedo.webp (alpha), leaf_cluster_normal.webp

Requires numpy (Blender's bundled python) and ffmpeg (libwebp). Run:
  ~/Documents/blender-5.3.1-linux-x64/5.3/python/bin/python3.13 \
      assets/blender/scripts/generate_leaf_textures.py
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import json
import os
import struct
import subprocess
import sys
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
TERRAIN_DIR = ROOT / "assets" / "textures" / "terrain"
SRC_DIR = TERRAIN_DIR / "source" / "leaf"
RUNTIME_DIR = TERRAIN_DIR / "runtime"
MANIFEST_PATH = TERRAIN_DIR / "MANIFEST.json"

TILE_SIZE = 1024
ATLAS_SIZE = 1024
ATLAS_CELLS = 2  # 2x2 sprigs, each 512x512 px
SS = 2  # supersampling factor for the atlas


# ----------------------------------------------------------------------------- io
def write_png(path: Path, arr: np.ndarray) -> None:
    arr = np.ascontiguousarray(arr, dtype=np.uint8)
    if arr.ndim == 2:
        arr = arr[..., None]
    h, w, c = arr.shape
    ctype = {1: 0, 3: 2, 4: 6}[c]
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        rows.extend(arr[y].tobytes())
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(rows), 9))
    png += chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def to_u8(a: np.ndarray) -> np.ndarray:
    return np.clip(a * 255.0 + 0.5, 0, 255).astype(np.uint8)


def encode_webp(img_u8: np.ndarray, out_path: Path, quality: int) -> None:
    """img_u8: HxWx3 (RGB) or HxWx4 (RGBA) or HxW (gray)."""
    if img_u8.ndim == 2:
        img_u8 = np.dstack([img_u8, img_u8, img_u8])
    h, w, c = img_u8.shape
    pix = "rgba" if c == 4 else "rgb24"
    out_pix = "yuva420p" if c == 4 else "yuv420p"
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", pix, "-s", f"{w}x{h}", "-i", "-",
        "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "4",
        "-pix_fmt", out_pix, "-frames:v", "1", str(out_path),
    ]
    res = subprocess.run(cmd, input=np.ascontiguousarray(img_u8).tobytes(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg webp encode failed for {out_path}: {res.stderr.decode(errors='replace')[-1200:]}")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# -------------------------------------------------------------------------- noise
def periodic_noise(shape, sigma: float, rng) -> np.ndarray:
    n = rng.standard_normal(shape).astype(np.float32)
    spec = np.fft.rfft2(n)
    ky = np.fft.fftfreq(shape[0])[:, None]
    kx = np.fft.rfftfreq(shape[1])[None, :]
    g = np.exp(-2.0 * (np.pi * sigma) ** 2 * (kx * kx + ky * ky))
    out = np.fft.irfft2(spec * g, s=shape)
    return (out / (out.std() + 1e-8)).astype(np.float32)


def blur(a: np.ndarray, sigma: float) -> np.ndarray:
    spec = np.fft.rfft2(a.astype(np.float32))
    ky = np.fft.fftfreq(a.shape[0])[:, None]
    kx = np.fft.rfftfreq(a.shape[1])[None, :]
    g = np.exp(-2.0 * (np.pi * sigma) ** 2 * (kx * kx + ky * ky))
    return np.fft.irfft2(spec * g, s=a.shape).astype(np.float32)


def height_to_normal(height: np.ndarray, strength: float, periodic: bool) -> np.ndarray:
    if periodic:
        dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
        dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    else:
        dx = np.gradient(height, axis=1)
        dy = np.gradient(height, axis=0)
    # image rows go down: OpenGL +Y up -> ny = +dH/drow
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.dstack([nx * inv, ny * inv, nz * inv])
    return (n * 0.5 + 0.5).astype(np.float32)


# ------------------------------------------------------------------- leaf drawing
TROPICAL_PALETTE = np.array([
    [0.070, 0.185, 0.045],  # deep rainforest green
    [0.115, 0.260, 0.060],  # mid green
    [0.170, 0.340, 0.075],  # fresh green
    [0.250, 0.420, 0.095],  # yellow-green
    [0.330, 0.470, 0.120],  # sunlit lime
    [0.090, 0.220, 0.080],  # bluish green
], dtype=np.float32)


def leaf_profile(u: np.ndarray) -> np.ndarray:
    """Half-width profile (0..1) for u in [-1, 1] (u=-1 base, u=+1 pointed tip)."""
    au = np.abs(u)
    au = np.where(u > 0, au ** 1.55, au ** 2.6)
    return np.clip(1.0 - au, 0.0, 1.0) ** 0.72


def leaf_color_params(rng, bright=1.0):
    i0 = rng.integers(0, len(TROPICAL_PALETTE) - 1)
    t = rng.random()
    base = TROPICAL_PALETTE[i0] * (1 - t) + TROPICAL_PALETTE[i0 + 1] * t
    base = base * bright * rng.uniform(0.85, 1.12)
    hue_shift = rng.uniform(-0.012, 0.020)
    base = base + np.array([hue_shift, hue_shift * 0.3, -hue_shift * 0.5], dtype=np.float32)
    vein = np.clip(base * 1.45 + np.array([0.10, 0.10, 0.035], dtype=np.float32), 0, 1)
    midrib = np.clip(base * 1.7 + np.array([0.16, 0.15, 0.05], dtype=np.float32), 0, 1)
    return base.astype(np.float32), vein.astype(np.float32), midrib.astype(np.float32)


def draw_leaf(rgb, height, rough, mask, cx, cy, angle, length, width, rng,
              wrap=None, bright=1.0, margin=0, clip_to_bounds=True, z=0.0):
    """Rasterize one leaf onto the canvases. wrap=(H, W) tiles across edges."""
    H, W = height.shape
    ca, sa = np.cos(angle), np.sin(angle)
    half_l = length * 0.5
    ext = half_l + width + 4
    x0 = int(np.floor(cx - ext)); x1 = int(np.ceil(cx + ext)) + 1
    y0 = int(np.floor(cy - ext)); y1 = int(np.ceil(cy + ext)) + 1
    if wrap is None:
        x0, x1 = max(margin, x0), min(W - margin, x1)
        y0, y1 = max(margin, y0), min(H - margin, y1)
    # with wrap the bbox may stick out of [0,W)x[0,H); modulo indexing wraps it seamlessly
    if x1 <= x0 or y1 <= y0:
        return
    ys = np.arange(y0, y1)
    xs = np.arange(x0, x1)
    Y, X = np.meshgrid(ys + 0.5, xs + 0.5, indexing="ij")
    dx = X - cx
    dy = Y - cy
    a = dx * ca + dy * sa
    b = -dx * sa + dy * ca
    u = a / half_l
    bend = rng.uniform(-0.22, 0.22)
    v = (b / width) - bend * (u * u - 0.35)
    ph1, ph2 = rng.uniform(0, 6.28, 2)
    wav = 1.0 + 0.035 * np.sin(u * 17.0 + ph1) + 0.022 * np.sin(u * 31.0 + ph2)
    half = leaf_profile(u) * wav
    edge = (half - np.abs(v)) * width  # pixels inside the outline
    u_px = (1.0 - np.abs(u)) * half_l  # pixels inside the base/tip ends
    cov = np.clip(edge + 0.5, 0.0, 1.0) * np.clip(u_px + 0.5, 0.0, 1.0)
    if not cov.any():
        return

    qv = np.abs(v)
    # veins
    n_veins = rng.uniform(7.0, 11.0)
    phase = (u - 0.52 * np.power(np.clip(qv, 0, 1.5), 1.15)) * n_veins
    frac = np.mod(phase + 0.5, 1.0) - 0.5
    sec_vein = np.exp(-(frac / 0.085) ** 2)
    mid = np.exp(-(qv / 0.055) ** 2)
    # quilted surface between veins + fine tertiary vein grain
    tertiary = 0.5 + 0.5 * np.sin((u * 34.0 + qv * 26.0 + rng.uniform(0, 6.28)))
    tertiary *= 0.5 + 0.5 * np.sin((-u * 19.0 + qv * 41.0 + rng.uniform(0, 6.28)))

    # height (in arbitrary relief units)
    h_local = (
        0.55 * mid
        + 0.26 * sec_vein
        + 0.10 * (1.0 - 4.0 * frac * frac)
        + 0.035 * tertiary
        - 0.30 * np.clip(qv / np.maximum(half, 0.08), 0, 1.2) ** 2
        + 0.05 * np.clip(u, -1, 1)
    )
    z_off = 0.45 + z * 0.12 + rng.uniform(-0.04, 0.04)
    h_local = h_local + z_off

    # albedo
    base, vein_col, mid_col = leaf_color_params(rng, bright)
    # gradient base->tip and along the midrib fold
    along = 0.86 + 0.22 * (u * 0.5 + 0.5)
    across = 0.92 + 0.14 * np.exp(-(qv / 0.75) ** 2)
    col = base[None, None, :] * (along * across)[..., None]
    # veins lighten
    col = col * (1 - 0.55 * sec_vein[..., None]) + vein_col[None, None, :] * (0.55 * sec_vein[..., None])
    col = col * (1 - 0.75 * mid[..., None]) + mid_col[None, None, :] * (0.75 * mid[..., None])
    # tertiary micro-relief shading
    col *= (0.94 + 0.08 * tertiary)[..., None]
    # subtle mottling + occasional yellowing near the tip / rim
    mott = (np.sin((X * 0.021 + Y * 0.013) + rng.uniform(0, 6.28)) *
            np.cos((X * 0.011 - Y * 0.019) + rng.uniform(0, 6.28))).astype(np.float32)
    col *= (1.0 + 0.10 * mott)[..., None]
    rim = np.clip(1.0 - edge / 9.0, 0, 1)
    col = col * (1 - 0.28 * rim[..., None]) + np.array([0.30, 0.34, 0.08], dtype=np.float32) * (0.10 * rim[..., None] * rng.random())
    # specular spots / dryness
    dry = np.clip(1.0 - edge / 30.0, 0, 1) * np.clip((mott - 0.7) * 2.0, 0, 1) * (0.5 if rng.random() < 0.35 else 0.0)
    col = col * (1 - dry[..., None]) + np.array([0.36, 0.26, 0.08], dtype=np.float32) * dry[..., None]
    col = np.clip(col, 0.0, 1.0)

    # roughness: waxy blade 0.34..0.55, veins rougher
    r_local = 0.38 + 0.10 * (1.0 - np.exp(-(qv / 0.5) ** 2)) + 0.12 * sec_vein + 0.10 * mid + 0.05 * tertiary

    if wrap is not None:
        yy = ys[:, None] % H
        xx = xs[None, :] % W
        # guard against duplicate indices when bbox wraps (never larger than tile here)
        idx = np.ix_(yy[:, 0], xx[0])
        sub_rgb = rgb[idx]; sub_h = height[idx]; sub_r = rough[idx]; sub_m = mask[idx]
        cc = cov[..., None]
        rgb[idx] = sub_rgb * (1 - cc) + col * cc
        height[idx] = sub_h * (1 - cov) + h_local * cov
        rough[idx] = sub_r * (1 - cov) + r_local * cov
        mask[idx] = np.maximum(sub_m, cov)
    else:
        sl = (slice(y0, y1), slice(x0, x1))
        cc = cov[..., None]
        rgb[sl] = rgb[sl] * (1 - cc) + col * cc
        height[sl] = height[sl] * (1 - cov) + h_local * cov
        rough[sl] = rough[sl] * (1 - cov) + r_local * cov
        mask[sl] = np.maximum(mask[sl], cov)


# ------------------------------------------------------------- tileable leaf sheet
def build_tileable(seed=7):
    rng = np.random.default_rng(seed)
    S = TILE_SIZE
    n1 = periodic_noise((S, S), 60.0, rng)
    n2 = periodic_noise((S, S), 16.0, rng)
    n3 = periodic_noise((S, S), 5.0, rng)
    n4 = periodic_noise((S, S), 2.0, rng)

    rgb = np.zeros((S, S, 3), dtype=np.float32)
    bg = np.array([0.040, 0.085, 0.030], dtype=np.float32)
    rgb[...] = bg[None, None, :] * (0.75 + 0.22 * n1 + 0.08 * n2 + 0.04 * n3)[..., None]
    height = (0.06 * n1 + 0.035 * n2 + 0.02 * n3).astype(np.float32)
    rough = np.clip(0.82 + 0.06 * n2 + 0.03 * n3, 0, 1).astype(np.float32)
    mask = np.zeros((S, S), dtype=np.float32)

    leaves = []
    # background layer: smaller darker leaves on a jittered grid
    grid = 7
    cell = S / grid
    for gy in range(grid):
        for gx in range(grid):
            cx = (gx + 0.5 + rng.uniform(-0.38, 0.38)) * cell
            cy = (gy + 0.5 + rng.uniform(-0.38, 0.38)) * cell
            ang = rng.uniform(0, 2 * np.pi)
            length = cell * rng.uniform(1.25, 1.85)
            leaves.append((0, cx, cy, ang, length, length * rng.uniform(0.28, 0.36), 0.72, 0.0))
    # foreground layer: big lush leaves, offsets so they cover background
    grid2 = 5
    cell2 = S / grid2
    for gy in range(grid2):
        for gx in range(grid2):
            cx = (gx + 0.5 + rng.uniform(-0.3, 0.3)) * cell2 + 37
            cy = (gy + 0.5 + rng.uniform(-0.3, 0.3)) * cell2 + 19
            ang = rng.uniform(0, 2 * np.pi)
            length = cell2 * rng.uniform(1.15, 1.65)
            leaves.append((1, cx, cy, ang, length, length * rng.uniform(0.27, 0.36), 0.95, 0.5))
    rng.shuffle(leaves)
    for layer, cx, cy, ang, length, width, bright, z in leaves:
        draw_leaf(rgb, height, rough, mask, cx % S, cy % S, ang, length, width, rng,
                  wrap=(S, S), bright=bright, z=z)

    # global organic variation + gentle lighting from the relief
    rgb *= (0.92 + 0.10 * n1 + 0.05 * n3)[..., None]
    # slight yellow-green sunlit patches
    sun = np.clip(n1 * 0.5 + 0.5, 0, 1) ** 2
    rgb = rgb + np.array([0.035, 0.045, 0.010], dtype=np.float32) * sun[..., None] * (0.3 + 0.7 * mask[..., None])
    rgb = np.clip(rgb, 0, 1)

    # height smoothing for normals
    h_smooth = blur(height, 0.8)
    normal = height_to_normal(h_smooth * 22.0, 1.0, periodic=True)

    albedo_u8 = to_u8(rgb)
    normal_u8 = to_u8(normal)
    rough_u8 = to_u8(np.clip(rough, 0, 1))
    return albedo_u8, normal_u8, rough_u8


# --------------------------------------------------------------- sprig atlas 2x2
def bezier(p0, p1, p2, t):
    t = np.asarray(t)[..., None]
    p0, p1, p2 = (np.asarray(p, dtype=np.float32) for p in (p0, p1, p2))
    return (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t ** 2 * p2


def bezier_tangent(p0, p1, p2, t):
    t = np.asarray(t)[..., None]
    return 2 * (1 - t) * (np.asarray(p1, dtype=np.float32) - p0) + 2 * t * (np.asarray(p2, dtype=np.float32) - p1)


def draw_stem(rgb, height, rough, mask, p0, p1, p2, width_px, rng, steps=80):
    H, W = height.shape
    ts = np.linspace(0, 1, steps)
    pts = bezier(p0, p1, p2, ts)
    tang = bezier_tangent(p0, p1, p2, ts)
    ang = np.arctan2(tang[:, 1], tang[:, 0])
    base_col = np.array([0.20, 0.17, 0.075], dtype=np.float32) * rng.uniform(0.8, 1.15)
    for i in range(steps - 1):
        px, py = pts[i]
        a = ang[i]
        # oriented capsule approximated by a short segment line evaluation
        lw = width_px * (0.75 + 0.35 * (1 - ts[i])) * 0.5
        r = lw + 2
        x0, x1 = max(0, int(px - r)), min(W, int(px + r) + 1)
        y0, y1 = max(0, int(py - r)), min(H, int(py + r) + 1)
        if x1 <= x0 or y1 <= y0:
            continue
        Y, X = np.meshgrid(np.arange(y0, y1) + 0.5, np.arange(x0, x1) + 0.5, indexing="ij")
        dx, dy = X - px, Y - py
        ca, sa = np.cos(a), np.sin(a)
        along = dx * ca + dy * sa
        across = -dx * sa + dy * ca
        # distance to segment from pts[i] to pts[i+1]
        nx_, ny_ = pts[i + 1]
        seglen = max(1e-3, np.hypot(nx_ - px, ny_ - py))
        along = np.clip(along, 0, seglen)
        d = np.hypot(dx - along * ca, dy - along * sa)
        cov = np.clip(lw - d + 0.5, 0, 1)
        if not cov.any():
            continue
        col = base_col[None, None, :] * (0.85 + 0.25 * (along / seglen))[..., None]
        col = np.broadcast_to(col, (y1 - y0, x1 - x0, 3)).copy()
        sl = (slice(y0, y1), slice(x0, x1))
        cc = cov[..., None]
        rgb[sl] = rgb[sl] * (1 - cc) + col * cc
        height[sl] = height[sl] * (1 - cov) + (0.55 + 0.08 * across / max(lw, 1e-3)) * cov
        rough[sl] = rough[sl] * (1 - cov) + 0.72 * cov
        mask[sl] = np.maximum(mask[sl], cov)


def render_sprig(cell: int, variant: int, rng) -> tuple[np.ndarray, np.ndarray]:
    """Render one sprig at supersampled cell resolution. Returns (rgba_float, height_float)."""
    S = cell
    rgb = np.zeros((S, S, 3), dtype=np.float32)
    height = np.full((S, S), -1.0, dtype=np.float32)
    rough = np.full((S, S), 0.7, dtype=np.float32)
    mask = np.zeros((S, S), dtype=np.float32)

    margin = int(0.028 * S)
    stems = []
    leaves = []

    # main stem, bottom center to upper area
    lean = [0.04, -0.09, 0.11, -0.02][variant]
    top_y = [0.20, 0.27, 0.30, 0.17][variant]
    p0 = np.array([0.50 * S, 0.975 * S])
    p2 = np.array([(0.50 + lean) * S, top_y * S])
    p1 = np.array([(0.50 - lean * 1.8) * S, (0.60 + 0.04 * variant) * S])
    main_w = 0.013 * S
    stems.append((p0, p1, p2, main_w))

    def place_leaf(base_xy, direction_angle, length, width_ratio, bright, z, droop=0.0):
        ang = direction_angle + droop
        cx = base_xy[0] + np.cos(ang) * length * 0.5
        cy = base_xy[1] + np.sin(ang) * length * 0.5
        w = length * width_ratio
        # keep silhouette inside the cell margin (shrink around the attachment point)
        for _ in range(14):
            hx = abs(np.cos(ang)) * length * 0.5 + w * abs(np.sin(ang)) * 0.85 + 6
            hy = abs(np.sin(ang)) * length * 0.5 + w * abs(np.cos(ang)) * 0.85 + 6
            if (cx - hx >= margin and cx + hx <= S - margin and
                    cy - hy >= margin and cy + hy <= S - margin):
                break
            length *= 0.9
            w *= 0.9
            cx = base_xy[0] + np.cos(ang) * length * 0.5
            cy = base_xy[1] + np.sin(ang) * length * 0.5
        else:
            return False
        leaves.append((cx, cy, ang, length, w, bright, z))
        return True

    # side twigs
    twig_specs = {
        0: [(0.34, -1, 0.52), (0.60, 1, 0.50)],
        1: [(0.30, 1, 0.46), (0.50, -1, 0.56), (0.68, 1, 0.44)],
        2: [(0.36, 1, 0.55), (0.58, -1, 0.50)],
        3: [(0.30, -1, 0.58), (0.44, 1, 0.60), (0.62, -1, 0.52), (0.72, 1, 0.42)],
    }[variant]

    twigs = []
    for (t_att, side, out_len) in twig_specs:
        bp = bezier(p0, p1, p2, t_att)
        tg = bezier_tangent(p0, p1, p2, t_att)
        base_ang = np.arctan2(tg[1], tg[0])
        # twig goes outward and upward: side -1 = left, +1 = right (angles in image coords: -pi/2 is up)
        ang_t = base_ang + side * rng.uniform(0.65, 0.95)
        tip = bp + np.array([np.cos(ang_t), np.sin(ang_t)]) * out_len * S
        tip[1] -= 0.10 * S  # twigs curve upward
        midp = 0.5 * (bp + tip) + np.array([0.0, -0.06 * S])
        # clamp twig control/tip inside margins
        for arr in (tip, midp):
            arr[0] = np.clip(arr[0], margin + 0.06 * S, S - margin - 0.06 * S)
            arr[1] = np.clip(arr[1], margin + 0.10 * S, S - margin - 0.12 * S)
        twigs.append((bp, midp, tip))
        stems.append((bp, midp, tip, main_w * 0.62))

    # draw stems first (so leaves sit on top)
    for (a, b, c, w) in stems:
        draw_stem(rgb, height, rough, mask, a, b, c, w, rng)

    # leaves along the main stem (alternate sides, pointing outward/up)
    n_main = {0: 4, 1: 3, 2: 4, 3: 3}[variant]
    t_list = np.linspace(0.94, 0.60, n_main) if variant != 1 else np.linspace(0.95, 0.70, n_main)
    for i, t_att in enumerate(t_list):
        bp = bezier(p0, p1, p2, t_att)
        tg = bezier_tangent(p0, p1, p2, t_att)
        base_ang = np.arctan2(tg[1], tg[0])
        side = -1 if i % 2 == 0 else 1
        ang = base_ang + side * rng.uniform(0.85, 1.15)
        length = S * rng.uniform(0.26, 0.36) * (0.88 + 0.2 * t_att)
        place_leaf(bp, ang, length, rng.uniform(0.30, 0.38), 0.92 + 0.10 * rng.random(), i * 0.3)

    # terminal leaf at the stem tip
    tip_m = bezier(p0, p1, p2, 1.0)
    tg = bezier_tangent(p0, p1, p2, 1.0)
    ang_tip = np.arctan2(tg[1], tg[0]) + rng.uniform(-0.12, 0.12)
    place_leaf(tip_m, ang_tip, S * rng.uniform(0.30, 0.38), rng.uniform(0.29, 0.36), 1.02, 4.0)

    # leaves along twigs
    for ti, (a, b, c) in enumerate(twigs):
        side = -1 if a[0] > b[0] else 1  # twig going left -> leaves droop left
        for j, t_att in enumerate((0.55, 0.82, 1.0)):
            bp = bezier(a, b, c, t_att)
            tg = bezier_tangent(a, b, c, t_att)
            base_ang = np.arctan2(tg[1], tg[0])
            ang = base_ang + (side * rng.uniform(0.35, 0.75) if j == 1 else rng.uniform(-0.35, 0.35))
            length = S * (rng.uniform(0.24, 0.32) if j < 2 else rng.uniform(0.27, 0.34))
            place_leaf(bp, ang, length, rng.uniform(0.30, 0.38), 0.86 + 0.16 * rng.random(), 1.5 + ti * 0.4 + j * 0.2)

    # draw leaves: back to front
    order = sorted(range(len(leaves)), key=lambda i: leaves[i][6])
    for i in order:
        cx, cy, ang, length, w, bright, z = leaves[i]
        w_ratio = w / max(length, 1e-3)
        # draw_leaf takes full length & half-width*2? It expects width = half width in px
        draw_leaf(rgb, height, rough, mask, cx, cy, ang, length, w, rng,
                  wrap=None, bright=bright, margin=margin, z=z * 0.3)

    # soften height + color grade
    m = np.clip(mask, 0, 1)
    rgba = np.dstack([np.clip(rgb, 0, 1), m]).astype(np.float32)
    return rgba, height, m


def build_atlas(seed=23):
    rng = np.random.default_rng(seed)
    cell_ss = (ATLAS_SIZE // ATLAS_CELLS) * SS  # 512*2 = 1024
    atlas_ss = cell_ss * ATLAS_CELLS  # 2048
    albedo_ss = np.zeros((atlas_ss, atlas_ss, 4), dtype=np.float32)
    height_ss = np.zeros((atlas_ss, atlas_ss), dtype=np.float32)
    mask_ss = np.zeros((atlas_ss, atlas_ss), dtype=np.float32)

    for variant in range(ATLAS_CELLS * ATLAS_CELLS):
        rgba, hgt, m = render_sprig(cell_ss, variant, rng)
        r, c = divmod(variant, ATLAS_CELLS)
        ys = slice(r * cell_ss, (r + 1) * cell_ss)
        xs = slice(c * cell_ss, (c + 1) * cell_ss)
        albedo_ss[ys, xs] = rgba
        height_ss[ys, xs] = hgt
        mask_ss[ys, xs] = m
        print(f"  sprig {variant} rendered")

    # 2x downsample (box filter)
    def down(a):
        if a.ndim == 2:
            return 0.25 * (a[0::2, 0::2] + a[0::2, 1::2] + a[1::2, 0::2] + a[1::2, 1::2])
        return 0.25 * (a[0::2, 0::2] + a[0::2, 1::2] + a[1::2, 0::2] + a[1::2, 1::2])

    alpha = down(mask_ss)
    # box-downsample rgb weighted by mask so edge pixels don't darken with empty black
    rgb_pm = albedo_ss[..., :3] * mask_ss[..., None]
    rgb_d = down(rgb_pm)
    m_d = down(mask_ss)
    rgb_d = rgb_d / np.maximum(m_d[..., None], 1e-4)

    # color bleed into transparent texels (avoid dark fringes under bilinear filtering)
    H, W = alpha.shape
    solid = alpha > 0.02
    bleed = rgb_d.copy()
    valid = solid.copy()
    for _ in range(28):
        if valid.all():
            break
        acc = np.zeros_like(bleed)
        cnt = np.zeros((H, W), dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sv = np.roll(valid, (dy, dx), axis=(0, 1))
            sb = np.roll(bleed, (dy, dx), axis=(0, 1))
            acc += sb * sv[..., None]
            cnt += sv
        upd = (~valid) & (cnt > 0)
        bleed[upd] = acc[upd] / cnt[upd, None]
        valid = valid | upd
    rgb_out = np.where(solid[..., None], rgb_d, bleed)
    # soften the alpha a touch so alphaTest=0.5 keeps a clean silhouette
    alpha = np.clip(alpha, 0, 1)

    # normal map from the supersampled height, downsampled
    h_d = down(np.where(mask_ss > 0.05, height_ss, 0.0) * mask_ss)
    h_d = blur(h_d, 0.7)
    normal_d = height_to_normal(h_d * 26.0, 1.0, periodic=False)
    normal_d = 0.5 + (normal_d - 0.5) * np.clip(alpha[..., None] * 3.0, 0, 1)
    normal_d = np.where(alpha[..., None] > 0.02, normal_d, np.array([0.5, 0.5, 1.0], dtype=np.float32))

    rgba_u8 = np.dstack([to_u8(rgb_out), to_u8(alpha)])
    return rgba_u8, to_u8(normal_d)


# ------------------------------------------------------------------------------ main
def main() -> int:
    SRC_DIR.mkdir(parents=True, exist_ok=True)
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)

    print("Tileable leaf sheet...")
    albedo, normal, rough = build_tileable(seed=7)
    p_albedo = SRC_DIR / "leaf_albedo.png"
    p_normal = SRC_DIR / "leaf_normal.png"
    p_rough = SRC_DIR / "leaf_roughness.png"
    write_png(p_albedo, albedo)
    write_png(p_normal, normal)
    write_png(p_rough, rough[..., None])
    print("  wrote", p_albedo.name, p_normal.name, p_rough.name)

    print("Broadleaf sprig atlas...")
    atlas_rgba, atlas_normal = build_atlas(seed=23)
    p_atlas = SRC_DIR / "leaf_cluster_albedo.png"
    p_atlas_n = SRC_DIR / "leaf_cluster_normal.png"
    write_png(p_atlas, atlas_rgba)
    write_png(p_atlas_n, atlas_normal)
    # preview contact sheet of atlas on mid-gray, plus tileable 2x2 preview
    prev = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), 0.5, dtype=np.float32)
    a = atlas_rgba[..., 3:4].astype(np.float32) / 255.0
    prev = prev * (1 - a) + atlas_rgba[..., :3].astype(np.float32) / 255.0 * a
    renders = ROOT / "assets" / "renders"
    renders.mkdir(parents=True, exist_ok=True)
    write_png(renders / "leaf_cluster_preview.png", to_u8(prev))
    tile_prev = np.tile(albedo, (2, 2, 1))[::2, ::2]
    write_png(renders / "leaf_tile_preview.png", tile_prev)

    print("Encoding runtime WebP...")
    encode_webp(albedo, RUNTIME_DIR / "leaf_albedo.webp", 90)
    encode_webp(normal, RUNTIME_DIR / "leaf_normal.webp", 92)
    encode_webp(rough, RUNTIME_DIR / "leaf_roughness.webp", 90)
    encode_webp(atlas_rgba, RUNTIME_DIR / "leaf_cluster_albedo.webp", 92)
    encode_webp(atlas_normal, RUNTIME_DIR / "leaf_cluster_normal.webp", 90)

    # update manifest
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {}
    def ent(name, rel, res, desc):
        p = TERRAIN_DIR / rel
        return {"path": rel, "resolution": res, "size": p.stat().st_size, "sha256": sha256_file(p), "description": desc}
    leaf_sec = {
        "generated": _dt.date.today().isoformat(),
        "generator": "assets/blender/scripts/generate_leaf_textures.py (procedural, original, CC0)",
        "source": {
            "leaf_albedo": ent("leaf_albedo", "source/leaf/leaf_albedo.png", TILE_SIZE, "tileable tropical leaf sheet, RGB sRGB"),
            "leaf_normal": ent("leaf_normal", "source/leaf/leaf_normal.png", TILE_SIZE, "tileable tangent normal, OpenGL +Y up, linear"),
            "leaf_roughness": ent("leaf_roughness", "source/leaf/leaf_roughness.png", TILE_SIZE, "tileable grayscale roughness"),
            "leaf_cluster_albedo": ent("leaf_cluster_albedo", "source/leaf/leaf_cluster_albedo.png", ATLAS_SIZE, "2x2 sprig atlas RGBA, alpha-test friendly"),
            "leaf_cluster_normal": ent("leaf_cluster_normal", "source/leaf/leaf_cluster_normal.png", ATLAS_SIZE, "atlas normal map, OpenGL +Y up"),
        },
        "runtime": {
            "leaf_albedo": ent("leaf_albedo", "runtime/leaf_albedo.webp", TILE_SIZE, "sRGB albedo for palm/fern/grass geometry (opaque)"),
            "leaf_normal": ent("leaf_normal", "runtime/leaf_normal.webp", TILE_SIZE, "linear tangent normal (OpenGL +Y up)"),
            "leaf_roughness": ent("leaf_roughness", "runtime/leaf_roughness.webp", TILE_SIZE, "linear grayscale roughness (decode R channel)"),
            "leaf_cluster_albedo": ent("leaf_cluster_albedo", "runtime/leaf_cluster_albedo.webp", ATLAS_SIZE, "RGBA 2x2 sprig atlas, alphaTest ~0.4-0.5, DoubleSide, sRGB"),
            "leaf_cluster_normal": ent("leaf_cluster_normal", "runtime/leaf_cluster_normal.webp", ATLAS_SIZE, "linear tangent normal for sprig cards (optional)"),
        },
        "atlas_layout": "2x2 cells, 512x512 px each, row-major: cell index = row*2 + col (0=top-left). Card UVs map a quad to [col/2..(col+1)/2] x [1-(row+1)/2..1-row/2] (v up).",
        "notes": "leaf_albedo/normal/roughness tile seamlessly (wrap RepeatWrapping). Atlas has bleed-extended RGB in transparent texels; alpha is crisp binary-like (alphaTest friendly).",
    }
    manifest["leaf_textures"] = leaf_sec
    manifest["updated"] = _dt.date.today().isoformat()
    tmp = MANIFEST_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, MANIFEST_PATH)
    for f in sorted(RUNTIME_DIR.glob("leaf*.webp")):
        print(f"  {f.name}: {f.stat().st_size / 1024:.0f} KB")
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
