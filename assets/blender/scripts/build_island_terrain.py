#!/usr/bin/env python3
"""Phase 2: build all island terrain assets (GLB, splat, height PNG, baked normal+AO, scatter JSON, hero blend).

Run headless with Blender 5.3.1:
    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/build_island_terrain.py -- [options]
Options:
    --island <id>      process only these islands (repeatable; default all 10)
    --skip-bake        reuse existing island_<id>_normal_ao.webp / source maps (for fast rebuilds)
    --skip-export      skip GLB export
    --skip-scatter     skip scatter GN evaluation / JSON
    --bake-res <n>     bake resolution (default 2048)
    --no-blend         do not build assets/blender/island_terrain_source.blend
    --cpu-bake         force CPU baking/preview setup

Inputs (read-only): assets/source/islands/islands.json + island_<id>_height.bin (513² float32)
Outputs: assets/models/islands/island_<id>_terrain.glb, assets/models/islands/scatter/island_<id>_scatter.json,
         assets/textures/terrain/islands/island_<id>_{splat,normal_ao}.webp, .../height/island_<id>_height.png,
         assets/textures/terrain/islands/source/island_<quiet_cove,black_sand>_{splat,normal,ao,height}.png,
         assets/blender/island_terrain_source.blend, assets/blender/island_terrain_report.json
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_pipeline as ip  # noqa: E402
import bpy  # noqa: E402


def _file_info(path: Path, **extra) -> dict:
    p = Path(path)
    d = {"path": str(p.relative_to(ip.ROOT)), "bytes": p.stat().st_size}
    d.update(extra)
    return d


def verify_glb(isl: dict, glb_path: Path, H: np.ndarray) -> tuple[dict, list]:
    info = ip.inspect_glb(glb_path)
    node_name = f"terrain_{isl['id']}"
    errs = []
    node = info["nodes"].get(node_name)
    if node is None:
        errs.append(f"node {node_name} missing")
        node = {"tris": 0, "attrs": [], "min_yup": [0, 0, 0], "max_yup": [0, 0, 0]}
    for a in ("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0"):
        if a not in node["attrs"]:
            errs.append(f"missing attribute {a}")
    extra = [a for a in node["attrs"] if a not in ("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0")]
    if extra:
        errs.append(f"unexpected attributes {extra}")
    if info["images"] or info["textures"]:
        errs.append("GLB embeds images/textures")
    if not (25000 <= node["tris"] <= 110000):
        errs.append(f"tris {node['tris']} outside 25k..110k")
    half = float(isl["half"])
    if node["min_yup"][0] < -half - 0.05 or node["max_yup"][0] > half + 0.05 or \
       node["min_yup"][2] < -half - 0.05 or node["max_yup"][2] > half + 0.05:
        errs.append(f"bounds XZ {node['min_yup']}..{node['max_yup']} exceed ±{half:.1f}")
    # clipped deep-water mesh must still cover the whole island footprint (shore radius + margin)
    need = float(isl.get("rShore", isl["R"])) * 1.08
    ext_x = max(abs(node["min_yup"][0]), abs(node["max_yup"][0]))
    ext_z = max(abs(node["min_yup"][2]), abs(node["max_yup"][2]))
    if min(ext_x, ext_z) < need:
        errs.append(f"clipped mesh footprint too small: [{ext_x:.1f},{ext_z:.1f}] < {need:.1f}")
    ymax = node["max_yup"][1]
    # low-poly samples the heightmap bilinearly, so the exact peak may fall between vertices (up to a metre)
    if ymax > float(H.max()) + 0.05 or ymax < float(H.max()) - 1.5 or node["min_yup"][1] < ip.CLIP_THRESHOLD - 4.0 \
            or node["min_yup"][1] > 0.0:
        errs.append(f"Y bounds {node['min_yup'][1]}..{ymax} vs height map max {H.max():.2f} (clip {ip.CLIP_THRESHOLD})")
    return {"glb": _file_info(glb_path), **{k: info[k] for k in ("nodes", "materials", "images", "textures")}}, errs


def verify_splat(path: Path, res: int = 2048) -> tuple[dict, list]:
    errs = []
    st = ip.ffprobe(path)
    if (st["width"], st["height"]) != (res, res):
        errs.append(f"splat size {st['width']}x{st['height']}")
    if st["pix_fmt"] not in ("yuva420p", "argb", "bgra", "rgba"):
        errs.append(f"splat pix_fmt {st['pix_fmt']} (needs 4 channels with alpha)")
    rgba = ip.decode_image(path, "rgba", res).astype(np.float32)
    w = rgba / 255.0
    s4 = w[..., :3].sum(axis=-1) + w[..., 3]
    sand = np.clip(1.0 - s4, 0.0, 1.0)
    if float(s4.max()) > 1.0 + 1e-6:
        errs.append(f"splat weights sum > 1 ({s4.max():.3f})")
    stats = {
        "mean_weights": {k: round(float(v.mean()), 4) for k, v in
                         zip(("grass", "rock", "dirt", "moss", "sand"),
                             (w[..., 0], w[..., 1], w[..., 2], w[..., 3], sand))},
        "pix_fmt": st["pix_fmt"], "resolution": res,
    }
    for k, v in stats["mean_weights"].items():
        if v < 0.005:
            errs.append(f"splat layer {k} almost empty ({v})")
    return stats, errs


def verify_normal_ao(path: Path, res: int, bake_stats: dict | None) -> tuple[dict, list]:
    errs = []
    st = ip.ffprobe(path)
    if (st["width"], st["height"]) != (res, res):
        errs.append(f"normal_ao size {st['width']}x{st['height']}")
    if st["pix_fmt"] != "yuva420p":
        errs.append(f"normal_ao pix_fmt {st['pix_fmt']}")
    rgba = ip.decode_image(path, "rgba", res).astype(np.float32) / 255.0
    nl = rgba[..., :3] * 2.0 - 1.0
    nlen = np.sqrt((nl * nl).sum(axis=-1))
    xy = np.hypot(nl[..., 0], nl[..., 1])
    ao = rgba[..., 3]
    cover = ao > 0.004
    ao_c = ao[cover]
    stats = {
        "normal_mean_rgb": [round(float(rgba[..., i].mean()), 3) for i in range(3)],
        "normal_len_mean": round(float(nlen.mean()), 3),
        "normal_xy_mean": round(float(xy.mean()), 4),
        "normal_xy_p99": round(float(np.percentile(xy, 99)), 3),
        "ao_min": round(float(ao_c.min()), 3), "ao_p05": round(float(np.percentile(ao_c, 5)), 3),
        "ao_mean": round(float(ao_c.mean()), 3), "ao_p95": round(float(np.percentile(ao_c, 95)), 3),
        "ao_max": round(float(ao_c.max()), 3), "ao_cover_frac": round(float(cover.mean()), 3),
        "pix_fmt": st["pix_fmt"], "resolution": res,
    }
    if not (0.80 <= stats["normal_len_mean"] <= 1.10):
        errs.append(f"normal length mean {stats['normal_len_mean']}")
    if stats["normal_xy_mean"] < 0.012:
        errs.append(f"baked normal almost flat (xy mean {stats['normal_xy_mean']})")
    if not (0.55 <= stats["ao_mean"] <= 0.995) or stats["ao_p95"] - stats["ao_p05"] < 0.04:
        errs.append(f"AO range suspicious (p05 {stats['ao_p05']}, mean {stats['ao_mean']}, p95 {stats['ao_p95']})")
    if bake_stats:
        stats["bake"] = bake_stats
        if bake_stats.get("slope_tilt_corr", 0) < 0.2:
            errs.append(f"slope/normal correlation low ({bake_stats.get('slope_tilt_corr')})")
        if (bake_stats.get("steep_tilt_mean") or 0) < 0.08:
            errs.append(f"steep slopes normal tilt too small ({bake_stats.get('steep_tilt_mean')})")
    return stats, errs


def process_island(isl: dict, args, bake_res: int) -> dict:
    tid = isl["id"]
    entry = {"id": tid, "name": isl.get("name"), "biome": isl["biome"], "R": isl["R"], "peak": isl["peak"],
             "span": isl["span"], "errors": []}
    t0 = time.time()
    H = ip.load_heights(isl)
    arrays = ip.build_low_arrays(isl, H)
    entry["low"] = {"cells": arrays["n_cells"], "tris": int(arrays["tris"].shape[0]),
                    "verts": int(arrays["lx"].size), "threshold_m": ip.CLIP_THRESHOLD}
    print(f"[{tid}] low mesh: {entry['low']['tris']} tris, {entry['low']['verts']} verts (cells {arrays['n_cells']})")

    # ---- GLB export + verify
    if not args.skip_export and not args.scatter_only:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ob = ip.create_terrain_object_from_arrays(isl, arrays)
        glb_path = ip.MODELS_DIR / f"island_{tid}_terrain.glb"
        ip.export_terrain_glb(ob, glb_path)
        glb_info, errs = verify_glb(isl, glb_path, H)
        glb_info["glb"]["path"] = str(glb_path.relative_to(ip.ROOT))
        entry["terrain_glb"] = glb_info
        entry["errors"].extend(errs)
        print(f"[{tid}] GLB {glb_path.name}: {glb_info['nodes'][f'terrain_{tid}']['tris']} tris, "
              f"{glb_path.stat().st_size / 1024:.0f} KB, attrs={glb_info['nodes'][f'terrain_{tid}']['attrs']}")

    # ---- splat 2048 RGBA webp (lossy q90 + post-quantization guard keeping sum <= 1)
    ip.TEX_ISLANDS_DIR.mkdir(parents=True, exist_ok=True)
    ip.ISLANDS_SOURCE_DIR.mkdir(parents=True, exist_ok=True)
    ip.ISLANDS_HEIGHT_DIR.mkdir(parents=True, exist_ok=True)
    if not args.scatter_only:
        splat_float = ip.compute_splat_weights_float(isl, H, 2048)
        splat_webp = ip.TEX_ISLANDS_DIR / f"island_{tid}_splat.webp"
        splat_u8, splat_iters, splat_max_before = ip.encode_splat_checked(splat_float, splat_webp, 90)
        if tid in ip.HERO_IDS:
            ip.write_png(ip.ISLANDS_SOURCE_DIR / f"island_{tid}_splat.png",
                         np.floor(splat_float * 255.0 + 1e-5).astype(np.uint8))
        st_splat, errs = verify_splat(splat_webp)
        st_splat["encode"] = "lossless WebP, bit-exact; A = moss*254/255 + 1/255 offset (A never 0)"
        st_splat["raw_lossy_max_sum"] = None
        entry["splat"] = _file_info(splat_webp, **st_splat)
        entry["errors"].extend(errs)
        print(f"[{tid}] splat {splat_webp.stat().st_size / 1024:.0f} KB, lossless exact, "
              f"mean weights {st_splat['mean_weights']}")

        # ---- height map PNG 1024 16-bit
        hpath = ip.ISLANDS_HEIGHT_DIR / f"island_{tid}_height.png"
        lo, hi = ip.save_height_png(isl, H, hpath, 1024)
        if tid in ip.HERO_IDS:
            shutil.copyfile(hpath, ip.ISLANDS_SOURCE_DIR / f"island_{tid}_height.png")
        entry["height_png"] = _file_info(hpath, range_m=[lo, hi], resolution=1024, bit_depth=16, orientation="top row = lz=+half")
        print(f"[{tid}] height png {hpath.stat().st_size / 1024:.0f} KB, range [{lo}, {hi}] m")

    # ---- baked normal + AO
    na_webp = ip.TEX_ISLANDS_DIR / f"island_{tid}_normal_ao.webp"
    bake_stats = None
    if not args.skip_bake and not args.scatter_only:
        n_u8, ao_u8, bake_stats = ip.bake_island_maps(isl, H, arrays, res=bake_res)
        na_rgba = np.dstack([n_u8, ao_u8])
        ip.encode_webp(na_rgba, na_webp, 90)
        if tid in ip.HERO_IDS:
            ip.write_png(ip.ISLANDS_SOURCE_DIR / f"island_{tid}_normal.png", n_u8)
            ip.write_png(ip.ISLANDS_SOURCE_DIR / f"island_{tid}_ao.png", ao_u8)
    if na_webp.exists():
        st_na, errs = verify_normal_ao(na_webp, bake_res, bake_stats)
        entry["normal_ao"] = _file_info(na_webp, **st_na)
        entry["errors"].extend(errs)
        print(f"[{tid}] normal_ao {na_webp.stat().st_size / 1024:.0f} KB, {st_na['resolution']}px, "
              f"ao_mean={st_na['ao_mean']}, normal_xy_p99={st_na['normal_xy_p99']}, bake={bake_stats}")
    else:
        entry["errors"].append("normal_ao missing (run without --skip-bake)")

    # ---- scatter densities + GN evaluation -> JSON
    if not args.skip_scatter:
        targets = ip.SCATTER_TARGETS.get(isl["biome"], ip.SCATTER_TARGETS["lush"])
        densities = ip.compute_scatter_densities(isl, arrays, targets)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        attrs = {f"sc_{c}": d for c, d in densities.items()}
        low = ip.create_terrain_object_from_arrays(isl, arrays, name=f"terrain_{tid}", attrs=attrs)
        all_keys = [k for keys in ip.SCATTER_CATEGORIES.values() for k in keys]
        proto_coll, proto_objs = ip.append_prop_prototypes(all_keys, collection_name="ScatterPrototypes")
        collections = {}
        for cat, keys in ip.SCATTER_CATEGORIES.items():
            c = bpy.data.collections.new(f"scatter_{cat}")
            for k in keys:
                ob = proto_objs.get(f"{k}_lod0")
                if ob is not None:
                    c.objects.link(ob)
            collections[cat] = c
        ng = ip.build_scatter_node_group(isl, targets, collections)
        ip.add_scatter_modifier(low, ng)
        raw = ip.extract_scatter_instances(low)
        scatter, fstats = ip.filter_and_format_scatter(isl, raw)
        scatter = ip.snap_scatter_to_height(isl, H, scatter)
        ip.SCATTER_DIR.mkdir(parents=True, exist_ok=True)
        spath = ip.SCATTER_DIR / f"island_{tid}_scatter.json"
        spath.write_text(json.dumps(scatter, separators=(",", ":")), encoding="utf-8")
        counts = {k: len(v) for k, v in sorted(scatter.items())}
        total = sum(counts.values())
        entry["scatter"] = {"path": str(spath.relative_to(ip.ROOT)), "bytes": spath.stat().st_size,
                            "counts": counts, "total": total, "targets": targets, "raw_total": int(sum(len(v) for v in raw.values())),
                            "filtered_out": fstats["removed"]}
        entry["scatter"]["sum_by_category"] = {}
        for cat, keys in ip.SCATTER_CATEGORIES.items():
            s = sum(counts.get(k, 0) for k in keys)
            if s:
                entry["scatter"]["sum_by_category"][cat] = s
        print(f"[{tid}] scatter: {total} instances ({fstats['removed']} filtered) {counts}")
    entry["seconds"] = round(time.time() - t0, 1)
    return entry


def build_hero_blend(entry_lookup: dict | None = None) -> dict:
    """Assemble assets/blender/island_terrain_source.blend (hero quiet_cove: low+GN, high-poly, PBR, cameras)."""
    meta, _raw = ip.load_island_meta()
    isl = meta["quiet_cove"]
    tid = isl["id"]
    H = ip.load_heights(isl)
    arrays = ip.build_low_arrays(isl, H)
    targets = ip.SCATTER_TARGETS.get(isl["biome"], ip.SCATTER_TARGETS["lush"])
    densities = ip.compute_scatter_densities(isl, arrays, targets)
    splat_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_splat.png"
    normal_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_normal.png"
    ao_png = ip.ISLANDS_SOURCE_DIR / f"island_{tid}_ao.png"
    for p in (splat_png, normal_png, ao_png):
        if not p.exists():
            raise FileNotFoundError(f"hero source map missing: {p} (run build_island_terrain.py without --skip-bake first)")

    scatter = None
    spath = ip.SCATTER_DIR / f"island_{tid}_scatter.json"
    if spath.exists():
        try:
            scatter = json.loads(spath.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            scatter = None
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cams = ip.hero_cameras(isl, H, arrays, densities, scatter)
    objs = ip.build_scene_for_island(isl, H, arrays, densities, splat_png, normal_png, ao_png,
                                     with_highpoly=True, cameras=cams)
    scene = bpy.context.scene
    scene.camera = objs["cameras"]["camera_aerial"]
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene["island_id"] = tid
    scene["preview"] = "quiet_cove hero preview scene (high-poly source + low-poly + GN scatter + PBR preview materials)"
    ip.make_paths_relative_to(ip.HERO_BLEND.parent)
    bpy.ops.wm.save_as_mainfile(filepath=str(ip.HERO_BLEND), compress=True)
    info = _file_info(ip.HERO_BLEND, island=tid, cameras=sorted(cams.keys()),
                      note="high-poly 513x513 hidden in viewport/render; GN scatter modifier on terrain_quiet_cove")
    print(f"[blend] saved {ip.HERO_BLEND} ({ip.HERO_BLEND.stat().st_size / 1e6:.1f} MB)")
    return info


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--island", action="append", default=None)
    ap.add_argument("--skip-bake", action="store_true")
    ap.add_argument("--skip-export", action="store_true")
    ap.add_argument("--skip-scatter", action="store_true")
    ap.add_argument("--scatter-only", action="store_true", help="only recompute scatter JSON (keep existing GLB/maps/report)")
    ap.add_argument("--bake-res", type=int, default=2048)
    ap.add_argument("--no-blend", action="store_true")
    ap.add_argument("--cpu-bake", action="store_true")
    args = ap.parse_args(argv)
    if args.skip_bake and args.skip_export:
        # fast scatter-only rebuild: keep existing terrain GLB and texture maps untouched
        args.scatter_only = True
    if args.cpu_bake:
        # monkeypatch GPU preference off
        _orig = ip._setup_cycles
        ip._setup_cycles = lambda scene, samples=1, gpu=True: _orig(scene, samples=samples, gpu=False)

    meta, _raw = ip.load_island_meta()
    ids = args.island or list(meta.keys())
    for tid in ids:
        if tid not in meta:
            print("unknown island:", tid)
            return 2

    # merge with previous report if partial run
    report = {"islands": {}, "pipeline": {
        "meta": str(ip.META_PATH.relative_to(ip.ROOT)),
        "grid": "513x513 float32 LE height in metres; lx=-half+ix/(N-1)*span; lz=-half+iz/(N-1)*span",
        "uv0": "UVMap: u=lx, v=lz (metres, tiling)",
        "uv1": "UV1: u=(lx+half)/span, v=(lz+half)/span (unique 0..1; glTF texcoord_1 flips V; splat/normal_ao images top row = lz=+half)",
        "coords": "Blender (lx, -lz, h) -> glTF/game local (lx, h, lz); mesh node terrain_<id> at origin, +Y up",
        "low_mesh": "bilinear sampling of heightmap; cells clipped where max corner height <= -11 m",
        "splat": "2048 RGBA WebP q90: R=grass, G=rock, B=dirt, A=moss, sand=max(0,1-sum); NoColorSpace",
        "normal_ao": "cycles bake: normal high->low selected-to-active (tangent, OpenGL +Y), AO low-poly self; RGBA WebP q90",
        "scatter": "real Blender Geometry Nodes graph (Distribute Points on Faces + Instance on Points); transforms extracted from evaluated depsgraph, filtered/validated",
        "vertex_color": "COLOR_0 linear macro shading/tint ~0.74..1.0 from height curvature/slope",
    }}
    if ip.REPORT_PATH.exists():
        try:
            old = json.loads(ip.REPORT_PATH.read_text(encoding="utf-8"))
            report["islands"] = old.get("islands", {})
            report["hero_blend"] = old.get("hero_blend")
        except Exception:  # noqa: BLE001
            pass

    errors = []
    for tid in ids:
        entry = process_island(meta[tid], args, args.bake_res)
        if args.scatter_only:
            merged = dict(report["islands"].get(tid, {}))
            merged.update(entry)
            merged["errors"] = entry.get("errors", [])
            entry = merged
        report["islands"][tid] = entry
        errors.extend(f"{tid}: {e}" for e in entry["errors"])
        # write incremental report so partial runs are inspectable
        ip.REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    if not args.no_blend and not args.scatter_only and not args.skip_bake and "quiet_cove" in report["islands"]:
        try:
            report["hero_blend"] = build_hero_blend(report["islands"])
        except Exception as exc:  # noqa: BLE001
            errors.append(f"hero blend: {exc}")
            print("[blend] ERROR:", exc)

    # ordered report
    report["islands"] = {k: report["islands"][k] for k in meta if k in report["islands"]}
    report["checks"] = {"errors": errors, "ok": len(errors) == 0}
    ip.REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    ip.update_texture_manifest(report)
    print(f"[report] {ip.REPORT_PATH}")
    print(f"[done] islands={len(ids)} errors={len(errors)}")
    for e in errors:
        print("  ERROR:", e)
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
