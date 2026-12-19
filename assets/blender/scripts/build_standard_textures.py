#!/usr/bin/env python3
"""Build the 1024² standard (non-packed) prop textures in runtime/standard/.

For the game's MeshStandardMaterial path (IslandAssets.findPropTex):
    <layer>_albedo.webp   sRGB albedo            (rock, moss, bark, palm_bark, gravel)
    <layer>_normal.webp   OpenGL +Y normal map   (linear)
    <layer>_rough.webp    grayscale roughness in G/R/B (linear; roughnessMap reads G)
    leaf_albedo.webp, leaf_normal.webp, leaf_rough.webp
    leaf_cluster_albedo.webp (RGBA with alpha), leaf_cluster_normal.webp

All 1024x1024 WebP (libwebp via ffmpeg, q90/92). Run with Blender's bundled python (numpy):
    ~/Documents/blender-5.3.1-linux-x64/5.3/python/bin/python3.13 \
        assets/blender/scripts/build_standard_textures.py
"""
from __future__ import annotations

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
SRC_DIR = TERRAIN_DIR / "source"
RUNTIME_DIR = TERRAIN_DIR / "runtime"
STD_DIR = RUNTIME_DIR / "standard"
MANIFEST_PATH = TERRAIN_DIR / "MANIFEST.json"

SIZE = 1024
LAYERS = ["rock", "moss", "bark", "palm_bark", "gravel"]


def run(cmd, **kw):
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **kw)
    if res.returncode != 0:
        raise RuntimeError(f"command failed: {' '.join(map(str, cmd))}\n{res.stderr.decode(errors='replace')[-1500:]}")
    return res


def decode(path: Path, pix_fmt: str, size: int) -> np.ndarray:
    vf = ["-vf", f"scale={size}:{size}:flags=lanczos"]
    raw = run(["ffmpeg", "-v", "error", "-i", str(path), *vf, "-f", "rawvideo", "-pix_fmt", pix_fmt, "-"]).stdout
    ch = {"rgb24": 3, "gray": 1, "rgba": 4}[pix_fmt]
    a = np.frombuffer(raw, np.uint8)
    return a.reshape(size, size, ch) if ch > 1 else a.reshape(size, size)


def encode_webp(img: np.ndarray, out_path: Path, quality: int) -> None:
    if img.ndim == 2:
        img = np.dstack([img, img, img])
    h, w, c = img.shape
    pix = "rgba" if c == 4 else "rgb24"
    out_pix = "yuva420p" if c == 4 else "yuv420p"
    res = subprocess.run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", pix, "-s", f"{w}x{h}", "-i", "-",
        "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "4",
        "-pix_fmt", out_pix, "-frames:v", "1", str(out_path),
    ], input=np.ascontiguousarray(img).tobytes(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError(res.stderr.decode(errors="replace")[-1200:])


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def verify(path: Path, want_alpha=False) -> dict:
    probe = run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                 "-show_entries", "stream=width,height,pix_fmt", "-of", "json", str(path)])
    st = json.loads(probe.stdout.decode())["streams"][0]
    if (st["width"], st["height"]) != (SIZE, SIZE):
        raise RuntimeError(f"{path}: bad size {st['width']}x{st['height']}")
    fmt = st["pix_fmt"]
    if want_alpha and fmt != "yuva420p":
        raise RuntimeError(f"{path}: expected alpha (yuva420p), got {fmt}")
    if not want_alpha and fmt not in ("yuv420p", "yuva420p"):
        raise RuntimeError(f"{path}: unexpected pix_fmt {fmt}")
    return {"width": st["width"], "height": st["height"], "pix_fmt": fmt}


def entry(path: Path, desc: str, extra=None) -> dict:
    d = {"path": str(path.relative_to(TERRAIN_DIR)), "resolution": SIZE,
         "size": path.stat().st_size, "sha256": sha256_file(path), "description": desc}
    if extra:
        d.update(extra)
    return d


def main() -> int:
    STD_DIR.mkdir(parents=True, exist_ok=True)
    out = {}
    report = {}

    for layer in LAYERS:
        src = SRC_DIR / layer
        alb = decode(src / f"{layer}_albedo.jpg", "rgb24", SIZE)
        nrm = decode(src / f"{layer}_normal.jpg", "rgb24", SIZE)
        rgh = decode(src / f"{layer}_roughness.jpg", "gray", SIZE)
        alb_path = STD_DIR / f"{layer}_albedo.webp"
        nrm_path = STD_DIR / f"{layer}_normal.webp"
        rgh_path = STD_DIR / f"{layer}_rough.webp"
        encode_webp(alb, alb_path, 90)
        encode_webp(nrm, nrm_path, 92)
        encode_webp(rgh, rgh_path, 90)

        # verification against source
        v_alb = decode(alb_path, "rgb24", SIZE).astype(np.float32)
        v_rgh = decode(rgh_path, "rgb24", SIZE).astype(np.float32)[..., 1]
        v_nrm = decode(nrm_path, "rgb24", SIZE).astype(np.float32)
        mae_alb = float(np.abs(v_alb - alb.astype(np.float32)).mean())
        mae_rgh = float(np.abs(v_rgh - rgh.astype(np.float32)).mean())
        n_mean = v_nrm.reshape(-1, 3).mean(0)
        if mae_alb > 6 or mae_rgh > 3 or n_mean[2] < 180:
            raise RuntimeError(f"{layer}: quality check failed alb={mae_alb:.2f} rough={mae_rgh:.2f} n={n_mean}")
        for p in (alb_path, nrm_path, rgh_path):
            verify(p)
        out[f"{layer}_albedo"] = entry(alb_path, f"{layer} albedo 1024 sRGB")
        out[f"{layer}_normal"] = entry(nrm_path, f"{layer} normal map 1024 OpenGL +Y (linear)")
        out[f"{layer}_rough"] = entry(rgh_path, f"{layer} roughness 1024 grayscale in G (linear)")
        report[layer] = {"albedo_mae": round(mae_alb, 2), "rough_g_mae": round(mae_rgh, 2),
                         "normal_mean_rgb": [round(float(v), 1) for v in n_mean]}
        print(f"[{layer}] albedo MAE {mae_alb:.2f} | rough(G) MAE {mae_rgh:.2f} | normal mean {np.round(n_mean, 1)}")

    # foliage
    leaf_src = SRC_DIR / "leaf"
    encode_webp(decode(leaf_src / "leaf_albedo.png", "rgb24", SIZE), STD_DIR / "leaf_albedo.webp", 90)
    encode_webp(decode(leaf_src / "leaf_normal.png", "rgb24", SIZE), STD_DIR / "leaf_normal.webp", 92)
    encode_webp(decode(leaf_src / "leaf_roughness.png", "gray", SIZE), STD_DIR / "leaf_rough.webp", 90)
    # atlas with alpha
    atlas = decode(leaf_src / "leaf_cluster_albedo.png", "rgba", SIZE)
    encode_webp(atlas, STD_DIR / "leaf_cluster_albedo.webp", 92)
    encode_webp(decode(leaf_src / "leaf_cluster_normal.png", "rgb24", SIZE), STD_DIR / "leaf_cluster_normal.webp", 92)

    v_atlas = decode(STD_DIR / "leaf_cluster_albedo.webp", "rgba", SIZE)
    a_frac = float((v_atlas[..., 3] > 128).mean())
    if not (0.05 < a_frac < 0.9):
        raise RuntimeError(f"leaf cluster alpha looks wrong (frac>128={a_frac})")
    verify(STD_DIR / "leaf_cluster_albedo.webp", want_alpha=True)
    for n in ("leaf_albedo.webp", "leaf_normal.webp", "leaf_rough.webp", "leaf_cluster_normal.webp"):
        verify(STD_DIR / n)
    print(f"[leaf] cluster alpha coverage {a_frac:.3f}")

    out["leaf_albedo"] = entry(STD_DIR / "leaf_albedo.webp", "leaf sheet albedo 1024 sRGB")
    out["leaf_normal"] = entry(STD_DIR / "leaf_normal.webp", "leaf sheet normal 1024 OpenGL +Y")
    out["leaf_rough"] = entry(STD_DIR / "leaf_rough.webp", "leaf sheet roughness 1024 grayscale in G")
    out["leaf_cluster_albedo"] = entry(STD_DIR / "leaf_cluster_albedo.webp", "2x2 sprig atlas 1024 RGBA (alpha-test), sRGB")
    out["leaf_cluster_normal"] = entry(STD_DIR / "leaf_cluster_normal.webp", "sprig atlas normal 1024 OpenGL +Y")

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8")) if MANIFEST_PATH.exists() else {}
    manifest["standard_textures"] = {
        "generated": _dt.date.today().isoformat(),
        "generator": "assets/blender/scripts/build_standard_textures.py",
        "format": ("1024x1024 WebP for Three.js MeshStandardMaterial: <layer>_albedo.webp (sRGB), "
                   "<layer>_normal.webp (OpenGL +Y, linear), <layer>_rough.webp (grayscale in G, linear); "
                   "leaf_* and leaf_cluster_* (albedo RGBA atlas with alpha)"),
        "layers": LAYERS,
        "files": out,
        "verification": report,
    }
    manifest["updated"] = _dt.date.today().isoformat()
    tmp = MANIFEST_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, MANIFEST_PATH)
    total = sum(p.stat().st_size for p in STD_DIR.glob("*.webp"))
    print(f"[done] {len(out)} files in {STD_DIR} ({total / 1e6:.2f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
