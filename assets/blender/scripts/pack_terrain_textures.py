#!/usr/bin/env python3
"""Pack downloaded Poly Haven terrain PBR maps into 2-channel-style RGBA WebP files.

Runtime format (lossy WebP q90, 4 channels, alpha = grayscale data channel):
    <layer>_albedo_rough.webp : RGB = sRGB albedo, A = linear roughness
    <layer>_normal_ao.webp    : RGB = tangent-space normal (OpenGL, +Y up), A = linear AO

Requires numpy (use Blender's bundled Python: 5.3/python/bin/python3.13) and ffmpeg with libwebp.
Run:
    ~/Documents/blender-5.3.1-linux-x64/5.3/python/bin/python3.13 \
        assets/blender/scripts/pack_terrain_textures.py [--layer sand ...] [--quality 90]
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
TERRAIN_DIR = ROOT / "assets" / "textures" / "terrain"
SOURCE_DIR = TERRAIN_DIR / "source"
RUNTIME_DIR = TERRAIN_DIR / "runtime"
MANIFEST_PATH = TERRAIN_DIR / "MANIFEST.json"

LAYERS = ["sand", "wet_sand", "grass", "dirt", "rock", "moss", "gravel", "palm_bark", "bark"]
# bark layers are only seen on 3D props, 1024 is enough there
RUNTIME_SIZE = {layer: (1024 if layer in ("palm_bark", "bark") else 2048) for layer in LAYERS}
QUALITY = 90


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw)
    if res.returncode != 0:
        raise RuntimeError(f"command failed: {' '.join(cmd)}\n{res.stderr.decode(errors='replace')[-2000:]}")
    return res


def decode(path: Path, pix_fmt: str, size: int | None) -> np.ndarray:
    """Decode an image to raw pixels of given pix_fmt, optionally scaled to size x size."""
    vf = ["-vf", f"scale={size}:{size}:flags=lanczos"] if size else []
    cmd = ["ffmpeg", "-v", "error", "-i", str(path), *vf, "-f", "rawvideo", "-pix_fmt", pix_fmt, "-"]
    raw = run(cmd).stdout
    channels = {"rgb24": 3, "gray": 1, "rgba": 4}[pix_fmt]
    arr = np.frombuffer(raw, dtype=np.uint8)
    if channels > 1:
        if arr.size % channels:
            raise RuntimeError(f"{path}: raw size {arr.size} not divisible by {channels}")
        # derive dimensions when not scaling
        pixels = arr.size // channels
        if size is None:
            side = int(round(pixels ** 0.5))
            size = side
        if pixels != size * size:
            raise RuntimeError(f"{path}: expected {size}x{size}x{channels}, got {arr.size} bytes")
        return arr.reshape(size, size, channels)
    pixels = arr.size
    if size is None:
        size = int(round(pixels ** 0.5))
    if pixels != size * size:
        raise RuntimeError(f"{path}: expected {size}x{size} gray, got {arr.size} bytes")
    return arr.reshape(size, size)


def encode_webp(rgba: np.ndarray, out_path: Path, quality: int) -> None:
    h, w, c = rgba.shape
    assert c == 4, "RGBA expected"
    cmd = [
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w}x{h}", "-i", "-",
        "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "4",
        "-pix_fmt", "yuva420p", "-frames:v", "1", str(out_path),
    ]
    res = subprocess.run(cmd, input=np.ascontiguousarray(rgba).tobytes(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg webp encode failed: {res.stderr.decode(errors='replace')[-1500:]}")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_webp(path: Path, expected_size: int) -> dict:
    probe = run([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,pix_fmt,codec_name", "-of", "json", str(path),
    ])
    info = json.loads(probe.stdout.decode())["streams"][0]
    if (info["width"], info["height"]) != (expected_size, expected_size):
        raise RuntimeError(f"{path}: unexpected size {info['width']}x{info['height']}")
    if info["pix_fmt"] != "yuva420p":
        raise RuntimeError(f"{path}: expected yuva420p (4 channels with alpha), got {info['pix_fmt']}")
    rgba = decode(path, "rgba", expected_size)
    alpha = rgba[..., 3]
    if int(alpha.max()) - int(alpha.min()) < 4 or float(alpha.std()) < 0.25:
        raise RuntimeError(f"{path}: alpha channel looks degenerate (min={alpha.min()}, max={alpha.max()}, std={alpha.std():.2f})")
    return {
        "width": info["width"],
        "height": info["height"],
        "pix_fmt": info["pix_fmt"],
        "alpha_min": int(alpha.min()),
        "alpha_max": int(alpha.max()),
        "alpha_mean": round(float(alpha.mean()), 2),
        "rgb_mean": [round(float(v), 1) for v in rgba[..., :3].reshape(-1, 3).mean(axis=0)],
    }


def pack_layer(layer: str, quality: int, force: bool) -> dict:
    src = SOURCE_DIR / layer
    size = RUNTIME_SIZE[layer]
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    out_ar = RUNTIME_DIR / f"{layer}_albedo_rough.webp"
    out_na = RUNTIME_DIR / f"{layer}_normal_ao.webp"

    albedo = decode(src / f"{layer}_albedo.jpg", "rgb24", size if size != 2048 else None)
    rough = decode(src / f"{layer}_roughness.jpg", "gray", size if size != 2048 else None)
    normal = decode(src / f"{layer}_normal.jpg", "rgb24", size if size != 2048 else None)
    ao = decode(src / f"{layer}_ao.jpg", "gray", size if size != 2048 else None)

    # sanity: normal maps are OpenGL (+Y up) tangent-space, blue must dominate
    n_mean = normal.reshape(-1, 3).mean(axis=0)
    if n_mean[2] < 140 or abs(n_mean[0] - 128) > 25 or abs(n_mean[1] - 128) > 25:
        raise RuntimeError(f"{layer}: normal map does not look like a neutral tangent-space normal map ({n_mean})")
    if albedo.reshape(-1, 3).std(axis=0).max() < 5:
        raise RuntimeError(f"{layer}: albedo looks flat/blank")

    if force or not out_ar.exists():
        rgba = np.dstack([albedo, rough])
        encode_webp(rgba, out_ar, quality)
    if force or not out_na.exists():
        rgba = np.dstack([normal, ao])
        encode_webp(rgba, out_na, quality)

    info_ar = verify_webp(out_ar, size)
    info_na = verify_webp(out_na, size)
    print(f"[{layer}] {size}px albedo+rough {out_ar.stat().st_size / 1e6:.2f} MB | normal+ao {out_na.stat().st_size / 1e6:.2f} MB")
    return {
        "albedo_rough": {"path": f"runtime/{out_ar.name}", "size": out_ar.stat().st_size, "sha256": sha256_file(out_ar), **info_ar},
        "normal_ao": {"path": f"runtime/{out_na.name}", "size": out_na.stat().st_size, "sha256": sha256_file(out_na), **info_na},
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--layer", action="append", choices=LAYERS)
    ap.add_argument("--quality", type=int, default=QUALITY)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    manifest_path = MANIFEST_PATH
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    layers = manifest.get("layers", {})
    packing = manifest.get("runtime_packing") or {
        "format": "WebP lossy (libwebp), 4 channels (alpha preserved)",
        "quality": args.quality,
        "resolution": {l: RUNTIME_SIZE[l] for l in LAYERS},
        "albedo_rough": "RGB = sRGB albedo (import as SRGBColorSpace); A = linear roughness (do not color-manage)",
        "normal_ao": "RGB = tangent-space normal map, OpenGL +Y up (linear); A = linear AO (do not color-manage)",
        "threejs_hint": "texture.colorSpace = THREE.SRGBColorSpace for albedo_rough, THREE.NoColorSpace for normal_ao; sample A via texture sampler in custom shader or split channel in JS.",
    }
    packing["quality"] = args.quality
    manifest["runtime_packing"] = packing

    for layer in args.layer or LAYERS:
        print(f"== {layer}")
        if layer not in layers:
            raise RuntimeError(f"{layer}: not in MANIFEST layers (run download script first)")
        r = pack_layer(layer, args.quality, args.force)
        layers[layer]["runtime"] = r

    manifest["layers"] = layers
    manifest["updated"] = _dt.date.today().isoformat()
    tmp = manifest_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, manifest_path)
    print("Manifest updated:", manifest_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
