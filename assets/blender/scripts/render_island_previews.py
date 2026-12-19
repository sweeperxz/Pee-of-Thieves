#!/usr/bin/env python3
"""Render Cycles (CUDA) 1280x720 preview stills of the island terrain pipeline into assets/renders/*.webp.

    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/render_island_previews.py -- [--only shot1,shot2] [--samples 32]

Shots:
    island_quiet_cove_aerial.webp   hero blend, camera_aerial
    island_quiet_cove_beach.webp    hero blend, camera_beach
    island_quiet_cove_cliff.webp    hero blend, camera_cliff
    island_quiet_cove_grass.webp    hero blend, camera_grass
    island_black_sand_aerial.webp   black_sand scene built in memory (source PNG maps), aerial camera
The hero blend (assets/blender/island_terrain_source.blend) is opened read-only (never saved here).
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_pipeline as ip  # noqa: E402
import bpy  # noqa: E402

TMP_DIR = Path("/tmp/opencode/island_preview")

QUIET_COVE_SHOTS = {
    # elevation_deg, sun_az_offset_deg (relative to "behind camera"), sun_strength, sky_light, sky_camera, exposure
    "island_quiet_cove_aerial": dict(camera="camera_aerial", sky=(44.0, 55.0, 5.0, 0.06, 0.5, 0.35), samples=32),
    "island_quiet_cove_beach": dict(camera="camera_beach", sky=(23.0, 28.0, 4.4, 0.04, 0.75, 0.45), samples=32),
    "island_quiet_cove_cliff": dict(camera="camera_cliff", sky=(40.0, 50.0, 5.2, 0.06, 0.5, 0.25), samples=32),
    "island_quiet_cove_grass": dict(camera="camera_grass", sky=(34.0, 42.0, 5.0, 0.06, 0.55, 0.35), samples=32),
}



def auto_sun_rotation(cam, offset_deg: float = 0.0) -> float:
    """Sun azimuth (deg) placed behind the camera (+ offset) from the camera's world forward vector."""
    from mathutils import Vector
    bpy.context.view_layer.update()
    fwd = cam.matrix_world.to_quaternion() @ Vector((0.0, 0.0, -1.0))
    return math.degrees(math.atan2(-fwd.x, fwd.y)) + offset_deg


def png_to_webp(png: Path, webp: Path, quality: int = 88) -> None:
    res = subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-i", str(png),
        "-c:v", "libwebp", "-quality", str(quality), "-compression_level", "5",
        "-pix_fmt", "yuv420p", "-frames:v", "1", str(webp),
    ], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError(res.stderr.decode(errors="replace")[-800:])


def check_images_loaded(tag: str):
    missing = []
    for img in bpy.data.images:
        if img.source != "FILE" or not img.filepath:
            continue
        if img.size[0] == 0 or img.size[1] == 0:
            missing.append(img.name + ":" + img.filepath)
    if missing:
        print(f"[preview] WARN {tag}: images not resolved: {missing[:6]}")
    else:
        print(f"[preview] {tag}: {sum(1 for i in bpy.data.images if i.source == 'FILE')} images resolved")


def render_quiet_cove(selected: list[str], samples_override: int | None, res=(1280, 720)) -> list[dict]:
    bpy.ops.wm.open_mainfile(filepath=str(ip.HERO_BLEND))
    scene = bpy.context.scene
    check_images_loaded("hero blend")
    # GN instance count sanity
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    terrain = bpy.data.objects.get("terrain_quiet_cove")
    n_inst = sum(1 for i in dg.object_instances if i.is_instance and i.parent and i.parent.original == terrain)
    print(f"[preview] hero blend GN instances on terrain_quiet_cove: {n_inst}")
    results = []
    for name, cfg in QUIET_COVE_SHOTS.items():
        if selected and name not in selected:
            continue
        cam = bpy.data.objects.get(cfg["camera"])
        if cam is None:
            print(f"[preview] missing camera {cfg['camera']}, skipping {name}")
            continue
        elev, az_off, sun_s, sky_s, cam_sky, exp = cfg["sky"]
        rot = auto_sun_rotation(cam, az_off)
        ip.setup_sky_and_sun(scene, elev, rot, sun_strength=sun_s, sky_strength=sky_s,
                             cam_sky_strength=cam_sky, exposure=exp)
        samples = samples_override or cfg["samples"]
        png = TMP_DIR / f"{name}.png"
        r = ip.render_to(scene, cam, png, samples=samples, res=res, gpu=True)
        webp = ip.RENDERS_DIR / f"{name}.webp"
        png_to_webp(png, webp, 88)
        print(f"[preview] {name}: {r['seconds']}s ({r['device']}), webp {webp.stat().st_size / 1024:.0f} KB")
        results.append({"shot": name, "webp": str(webp.relative_to(ip.ROOT)), "bytes": webp.stat().st_size,
                        "seconds": r["seconds"], "camera": cfg["camera"], "sky": list(cfg["sky"])})
    return results


def render_black_sand(selected: list[str], samples_override: int | None, res=(1280, 720)) -> list[dict]:
    name = "island_black_sand_aerial"
    if selected and name not in selected:
        return []
    meta, _ = ip.load_island_meta()
    isl = meta["black_sand"]
    tid = isl["id"]
    splat_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_splat.png"
    normal_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_normal.png"
    ao_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_ao.png"
    for p in (splat_png, normal_png, ao_png):
        if not p.exists():
            raise FileNotFoundError(p)
    H = ip.load_heights(isl)
    arrays = ip.build_low_arrays(isl, H)
    targets = ip.SCATTER_TARGETS.get(isl["biome"], ip.SCATTER_TARGETS["lush"])
    densities = ip.compute_scatter_densities(isl, arrays, targets)
    scatter = None
    spath = ip.SCATTER_DIR / f"island_{tid}_scatter.json"
    if spath.exists():
        scatter = json.loads(spath.read_text(encoding="utf-8"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cams = ip.hero_cameras(isl, H, arrays, densities, scatter)
    objs = ip.build_scene_for_island(isl, H, arrays, densities, splat_png, normal_png, ao_png,
                                     with_highpoly=False, cameras=cams)
    scene = bpy.context.scene
    check_images_loaded("black_sand")
    cam = objs["cameras"]["camera_aerial"]
    rot = auto_sun_rotation(cam, 55.0)
    ip.setup_sky_and_sun(scene, 44.0, rot, sun_strength=5.0, sky_strength=0.06,
                         cam_sky_strength=0.5, exposure=0.35, dust=2.5)
    samples = samples_override or 32
    png = TMP_DIR / f"{name}.png"
    r = ip.render_to(scene, cam, png, samples=samples, res=res, gpu=True)
    webp = ip.RENDERS_DIR / f"{name}.webp"
    png_to_webp(png, webp, 88)
    print(f"[preview] {name}: {r['seconds']}s ({r['device']}), webp {webp.stat().st_size / 1024:.0f} KB")
    return [{"shot": name, "webp": str(webp.relative_to(ip.ROOT)), "bytes": webp.stat().st_size,
             "seconds": r["seconds"], "camera": "camera_aerial", "sky": [44.0, 55.0, 5.0, 0.06, 0.5, 0.35]}]


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="comma-separated shot names")
    ap.add_argument("--samples", type=int, default=0)
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=720)
    args = ap.parse_args(argv)
    selected = [s.strip() for s in args.only.split(",") if s.strip()]
    samples = args.samples or None
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    ip.RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    results = []
    if not selected or any(s in QUIET_COVE_SHOTS for s in selected):
        results += render_quiet_cove(selected, samples, res=(args.width, args.height))
    if not selected or "island_black_sand_aerial" in selected:
        results += render_black_sand(selected, samples, res=(args.width, args.height))
    print(f"[preview] done {len(results)} shots in {time.time() - t0:.1f}s")
    report_path = ip.ROOT / "assets" / "blender" / "island_previews_report.json"
    old = {}
    if report_path.exists():
        try:
            old = {e["shot"]: e for e in json.loads(report_path.read_text(encoding="utf-8")).get("shots", [])}
        except Exception:  # noqa: BLE001
            old = {}
    for e in results:
        old[e["shot"]] = e
    report_path.write_text(json.dumps({"shots": list(old.values())}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
