#!/usr/bin/env python3
"""Validate all Phase 2 island terrain outputs and update assets/blender/island_terrain_report.json.

Run inside Blender (uses bpy for GLB re-import + hero blend open, numpy for textures/masks):
    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/validate_island_assets.py

Checks:
  * 10 terrain GLBs: re-import into Blender, node name, tris 25k..110k, 2 UV layers, color attr,
    XZ bounds inside ±span/2, Y bounds vs heightmap, single material, no embedded images
  * 10 splat WebPs: 2048², 4 channels, decoded sum(R,G,B,A) <= 255, layer means, sand residual
  * 10 normal_ao WebPs: 2048², 4 channels, normal length ~1, steep-slope XY tilt / slope correlation,
    AO coverage/range
  * 10 height PNGs: 1024² 16-bit grayscale
  * 10 scatter JSONs: valid prop keys, fields, bounds, y ≈ heightmap surface, no points in
    avoidSpots / dockCorridor, plants above water, counts per key
  * runtime/standard textures: 20 files, 1024², leaf_cluster RGBA
  * hero blend opens, has low+high terrain, live GN scatter instances, 4 cameras, images resolved
  * renders exist (5 island shots 1280x720 + props_library.webp)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import island_pipeline as ip  # noqa: E402
import bpy  # noqa: E402

VALID_KEYS = {k for keys in ip.SCATTER_CATEGORIES.values() for k in keys}
PLANT_KEYS = {k for cat in ip.PLANT_CATEGORIES for k in ip.SCATTER_CATEGORIES[cat]}
STANDARD_FILES = [
    "rock_albedo.webp", "rock_normal.webp", "rock_rough.webp",
    "moss_albedo.webp", "moss_normal.webp", "moss_rough.webp",
    "bark_albedo.webp", "bark_normal.webp", "bark_rough.webp",
    "palm_bark_albedo.webp", "palm_bark_normal.webp", "palm_bark_rough.webp",
    "gravel_albedo.webp", "gravel_normal.webp", "gravel_rough.webp",
    "leaf_albedo.webp", "leaf_normal.webp", "leaf_rough.webp",
    "leaf_cluster_albedo.webp", "leaf_cluster_normal.webp",
]


def probe(path: Path) -> dict:
    try:
        return ip.ffprobe(path)
    except Exception as exc:  # noqa: BLE001
        return {"error": str(exc)}


def check_glb(isl: dict, H: np.ndarray, errs: list) -> dict:
    tid = isl["id"]
    path = ip.MODELS_DIR / f"island_{tid}_terrain.glb"
    if not path.exists():
        errs.append(f"{tid}: GLB missing")
        return {}
    info = ip.inspect_glb(path)
    node_name = f"terrain_{tid}"
    node = info["nodes"].get(node_name)
    if node is None:
        errs.append(f"{tid}: node {node_name} missing after parse")
    # real Blender re-import
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=str(path))
    except Exception as exc:  # noqa: BLE001
        errs.append(f"{tid}: gltf import failed: {exc}")
        return {}
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(meshes) != 1:
        errs.append(f"{tid}: expected 1 mesh on reimport, got {len(meshes)}")
    ob = meshes[0] if meshes else None
    res = {"glb": str(path.relative_to(ip.ROOT)), "bytes": path.stat().st_size}
    if ob is not None:
        me = ob.data
        me.calc_loop_triangles()
        tris = len(me.loop_triangles)
        zs = [(ob.matrix_world @ v.co).z for v in me.vertices]
        xs = [(ob.matrix_world @ v.co).x for v in me.vertices]
        ys = [(ob.matrix_world @ v.co).y for v in me.vertices]
        res.update({
            "node": ob.name, "tris": tris, "verts": len(me.vertices),
            "uv_layers": len(me.uv_layers), "color_attrs": len(me.color_attributes),
            "materials": [m.name for m in me.materials if m],
            "bounds_blender": [round(min(xs), 2), round(max(xs), 2), round(min(ys), 2), round(max(ys), 2),
                               round(min(zs), 2), round(max(zs), 2)],
        })
        if ob.name != node_name:
            errs.append(f"{tid}: reimported object name {ob.name} != {node_name}")
        if not (25000 <= tris <= 110000):
            errs.append(f"{tid}: tris {tris} outside 25k..110k")
        if len(me.uv_layers) != 2:
            errs.append(f"{tid}: reimported UV layers {len(me.uv_layers)} != 2")
        if len(me.color_attributes) < 1:
            errs.append(f"{tid}: reimported mesh has no color attribute")
        if len([m for m in me.materials if m]) != 1 or "mat_terrain" not in (me.materials[0].name if me.materials else ""):
            errs.append(f"{tid}: unexpected materials {[m.name if m else None for m in me.materials]}")
        half = float(isl["half"])
        if abs(min(xs)) > half + 0.05 or abs(max(xs)) > half + 0.05 or abs(min(ys)) > half + 0.05 or abs(max(ys)) > half + 0.05:
            errs.append(f"{tid}: reimported XZ bounds exceed ±{half:.1f}")
        if abs(max(zs) - float(H.max())) > 1.5 or min(zs) < ip.CLIP_THRESHOLD - 4.0 or min(zs) > 0.01:
            errs.append(f"{tid}: reimported Y bounds {min(zs):.2f}..{max(zs):.2f} vs H {H.min():.2f}..{H.max():.2f}")
        # imported images inside GLB must be 0
        if len(bpy.data.images) > 0:
            errs.append(f"{tid}: reimport created images: {[i.name for i in bpy.data.images][:4]}")
    if node is not None:
        for a in ("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0"):
            if a not in node["attrs"]:
                errs.append(f"{tid}: missing {a}")
        extra = [a for a in node["attrs"] if a not in ("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0")]
        if extra:
            errs.append(f"{tid}: extra attributes {extra}")
        res["attrs"] = node["attrs"]
        res["glb_images"] = info["images"]
        if info["images"] or info["textures"]:
            errs.append(f"{tid}: GLB embeds images/textures")
    return res


def check_textures(isl: dict, H: np.ndarray, errs: list) -> dict:
    tid = isl["id"]
    out = {}
    # splat
    sp = ip.TEX_ISLANDS_DIR / f"island_{tid}_splat.webp"
    if not sp.exists():
        errs.append(f"{tid}: splat missing")
    else:
        st = probe(sp)
        out["splat"] = {"bytes": sp.stat().st_size, "width": st.get("width"), "height": st.get("height"),
                        "pix_fmt": st.get("pix_fmt")}
        if (st.get("width"), st.get("height")) != (2048, 2048):
            errs.append(f"{tid}: splat size {st.get('width')}x{st.get('height')}")
        if st.get("pix_fmt") not in ("yuva420p", "argb", "bgra", "rgba"):
            errs.append(f"{tid}: splat pix_fmt {st.get('pix_fmt')}")
        rgba = ip.decode_image(sp, "rgba", 2048).astype(np.int32)
        s = rgba.sum(axis=-1)
        w = rgba.astype(np.float32) / 255.0
        sand = np.clip(1.0 - (w[..., :3].sum(-1) + w[..., 3]), 0.0, 1.0)
        means = {
            "grass": round(float(w[..., 0].mean()), 4), "rock": round(float(w[..., 1].mean()), 4),
            "dirt": round(float(w[..., 2].mean()), 4), "moss": round(float(w[..., 3].mean()), 4),
            "sand": round(float(sand.mean()), 4),
        }
        out["splat"].update({"max_sum_255": int(s.max()), "mean_weights": means,
                             "alpha_min": int(rgba[..., 3].min())})
        if int(s.max()) > 255:
            errs.append(f"{tid}: splat sum {int(s.max())} > 255")
        if int(rgba[..., 3].min()) == 0:
            errs.append(f"{tid}: splat alpha has zero texels (lossless WebP RGB protection broken)")
        for k, v in means.items():
            if v < 0.004:
                errs.append(f"{tid}: splat layer {k} almost empty ({v})")
    # normal + AO
    na = ip.TEX_ISLANDS_DIR / f"island_{tid}_normal_ao.webp"
    if not na.exists():
        errs.append(f"{tid}: normal_ao missing")
    else:
        st = probe(na)
        out["normal_ao"] = {"bytes": na.stat().st_size, "width": st.get("width"), "height": st.get("height"),
                            "pix_fmt": st.get("pix_fmt")}
        if (st.get("width"), st.get("height")) != (2048, 2048):
            errs.append(f"{tid}: normal_ao size {st.get('width')}x{st.get('height')}")
        if st.get("pix_fmt") != "yuva420p":
            errs.append(f"{tid}: normal_ao pix_fmt {st.get('pix_fmt')}")
        rgba = ip.decode_image(na, "rgba", 2048).astype(np.float32) / 255.0
        nl = rgba[..., :3] * 2.0 - 1.0
        nlen = np.sqrt((nl * nl).sum(-1))
        xy = np.hypot(nl[..., 0], nl[..., 1])
        ao = rgba[..., 3]
        cover = ao > 0.004
        ao_c = ao[cover]
        slope513 = ip.slope_grid(H, float(isl["span"]))
        sl = ip._resample_regular(slope513, 2048)[::-1]
        Hu = ip._resample_regular(H, 2048)[::-1]
        land = Hu > 0.3
        steep = land & (sl > 0.5); flat = land & (sl < 0.15)
        corr = float(np.corrcoef(xy[land][::5], sl[land][::5])[0, 1]) if steep.any() else 0.0
        res = {
            "normal_len_mean": round(float(nlen.mean()), 3),
            "dt_xy_mean": round(float(xy.mean()), 4),
            "steep_xy_mean": round(float(xy[steep].mean()), 3) if steep.any() else None,
            "flat_xy_mean": round(float(xy[flat].mean()), 3) if flat.any() else None,
            "slope_corr_land": round(corr, 3),
            "ao_cover_frac": round(float(cover.mean()), 3),
            "ao_mean": round(float(ao_c.mean()), 3), "ao_p05": round(float(np.percentile(ao_c, 5)), 3),
            "ao_p95": round(float(np.percentile(ao_c, 95)), 3),
        }
        out["normal_ao"].update(res)
        if not (0.8 <= res["normal_len_mean"] <= 1.1):
            errs.append(f"{tid}: normal length mean {res['normal_len_mean']}")
        if res["dt_xy_mean"] < 0.012:
            errs.append(f"{tid}: baked normal flat ({res['dt_xy_mean']})")
        if not steep.any() or res["steep_xy_mean"] is None or res["steep_xy_mean"] < 0.1:
            errs.append(f"{tid}: steep normal tilt too small ({res['steep_xy_mean']})")
        if res["slope_corr_land"] < 0.15:
            errs.append(f"{tid}: slope/normal corr low ({res['slope_corr_land']})")
        if res["ao_p95"] - res["ao_p05"] < 0.04 or not (0.55 <= res["ao_mean"] <= 0.995):
            errs.append(f"{tid}: AO range weak (p05 {res['ao_p05']} p95 {res['ao_p95']} mean {res['ao_mean']})")
    # height png
    hp = ip.ISLANDS_HEIGHT_DIR / f"island_{tid}_height.png"
    if not hp.exists():
        errs.append(f"{tid}: height PNG missing")
    else:
        st = probe(hp)
        out["height_png"] = {"bytes": hp.stat().st_size, "width": st.get("width"), "height": st.get("height"),
                             "pix_fmt": st.get("pix_fmt")}
        if (st.get("width"), st.get("height")) != (1024, 1024):
            errs.append(f"{tid}: height PNG size {st.get('width')}x{st.get('height')}")
        if st.get("pix_fmt") != "gray16be":
            errs.append(f"{tid}: height PNG pix_fmt {st.get('pix_fmt')} (need 16-bit gray)")
    return out


def check_scatter(isl: dict, H: np.ndarray, errs: list) -> dict:
    tid = isl["id"]
    sp = ip.SCATTER_DIR / f"island_{tid}_scatter.json"
    if not sp.exists():
        errs.append(f"{tid}: scatter JSON missing")
        return {}
    data = json.loads(sp.read_text(encoding="utf-8"))
    cx, cz = float(isl["cx"]), float(isl["cz"])
    dc = isl.get("dockCorridor") or {}
    sp_l = dc.get("shorePoint")
    counts = {}
    total = 0
    bad_avoid = bad_dock = bad_water = bad_height = bad_keys = bad_vals = 0
    half = float(isl["half"])
    for key, entries in data.items():
        if key not in VALID_KEYS:
            bad_keys += 1
            errs.append(f"{tid}: invalid scatter key {key}")
            if not (ip.PROPS_DIR / f"{key}.glb").exists():
                errs.append(f"{tid}: scatter key {key} has no prop GLB")
            continue
        if not (ip.PROPS_DIR / f"{key}.glb").exists():
            errs.append(f"{tid}: prop GLB missing for key {key}")
        counts[key] = len(entries)
        total += len(entries)
        for e in entries:
            for f in ("x", "y", "z", "ry", "s"):
                if f not in e or not isinstance(e[f], (int, float)) or not math.isfinite(e[f]):
                    bad_vals += 1
                    break
            x, y, z = float(e.get("x", 0)), float(e.get("y", 0)), float(e.get("z", 0))
            if abs(x) > half or abs(z) > half:
                bad_vals += 1
            if key in PLANT_KEYS and y < 1.0:
                bad_water += 1
            for a in isl.get("avoidSpots", []):
                if math.hypot(x - (a["x"] - cx), z - (a["z"] - cz)) < float(a.get("r", 0.0)) - 1e-3:
                    bad_avoid += 1
                    break
            if sp_l:
                sx_l, sz_l = sp_l["x"] - cx, sp_l["z"] - cz
                ss = (x - sx_l) * dc["out"]["x"] + (z - sz_l) * dc["out"]["z"]
                tt = (x - sx_l) * dc["right"]["x"] + (z - sz_l) * dc["right"]["z"]
                if float(dc["sMin"]) < ss < float(dc["sMax"]) and abs(tt) < float(dc["halfWidth"]):
                    bad_dock += 1
            # height consistency vs bilinear heightmap
            u = np.array([(x + half) / float(isl["span"])], dtype=np.float32)
            v = np.array([(z + half) / float(isl["span"])], dtype=np.float32)
            if abs(u[0]) <= 1 and abs(v[0]) <= 1:
                hh = float(ip.sample_grid(H, u, v)[0])
                if abs(y - hh) > 1.3:
                    bad_height += 1
    res = {"path": str(sp.relative_to(ip.ROOT)), "bytes": sp.stat().st_size, "total": total,
           "keys": len(counts), "counts": dict(sorted(counts.items())),
           "violations": {"bad_keys": bad_keys, "bad_values": bad_vals, "avoid": bad_avoid,
                          "dockCorridor": bad_dock, "plants_below_1m": bad_water, "height_mismatch": bad_height}}
    for k, v in res["violations"].items():
        if v:
            errs.append(f"{tid}: scatter violations {k}={v}")
    if total < 100:
        errs.append(f"{tid}: scatter total {total} < 100")
    return res


def main() -> int:
    meta, _raw = ip.load_island_meta()
    report_path = ip.REPORT_PATH
    report = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else {"islands": {}}
    errors: list[str] = []
    val = {"islands": {}}

    for tid, isl in meta.items():
        H = ip.load_heights(isl)
        e = report.get("islands", {}).get(tid, {})
        glb = check_glb(isl, H, errors)
        tex = check_textures(isl, H, errors)
        sc = check_scatter(isl, H, errors)
        val["islands"][tid] = {"glb": glb, "textures": tex, "scatter": sc}
        # cross-check with build report numbers
        if e.get("terrain_glb", {}).get("nodes", {}).get(f"terrain_{tid}", {}).get("tris") != glb.get("tris"):
            errors.append(f"{tid}: report tris != reimported tris")
        print(f"[validate] {tid:20s} tris={glb.get('tris')} uv={glb.get('uv_layers')} col={glb.get('color_attrs')} "
              f"splat_sum_max={tex.get('splat', {}).get('max_sum_255')} "
              f"steep_xy={tex.get('normal_ao', {}).get('steep_xy_mean')} corr={tex.get('normal_ao', {}).get('slope_corr_land')} "
              f"scatter={sc.get('total')} viol={sum(sc.get('violations', {}).values())}")

    # standard textures
    std = []
    std_dir = ip.TERRAIN_RUNTIME_DIR / "standard"
    for fn in STANDARD_FILES:
        p = std_dir / fn
        if not p.exists():
            errors.append(f"standard texture missing: {fn}")
            continue
        st = probe(p)
        ok = (st.get("width"), st.get("height")) == (1024, 1024)
        if not ok:
            errors.append(f"standard texture {fn} size {st.get('width')}x{st.get('height')}")
        if fn == "leaf_cluster_albedo.webp" and st.get("pix_fmt") not in ("yuva420p", "argb"):
            errors.append(f"standard {fn} has no alpha ({st.get('pix_fmt')})")
        std.append({"file": fn, "bytes": p.stat().st_size, "pix_fmt": st.get("pix_fmt")})
    val["standard_textures"] = {"count": len(std), "files": std,
                                "total_bytes": sum(s["bytes"] for s in std)}
    print(f"[validate] standard textures: {len(std)}/{len(STANDARD_FILES)} ok")

    # hero blend
    try:
        bpy.ops.wm.open_mainfile(filepath=str(ip.HERO_BLEND))
        scene = bpy.context.scene
        low = bpy.data.objects.get("terrain_quiet_cove")
        high = bpy.data.objects.get("terrain_quiet_cove_high")
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        n_inst = sum(1 for i in dg.object_instances if i.is_instance and i.parent and i.parent.original == low) if low else 0
        cams = [c for c in ("camera_aerial", "camera_beach", "camera_cliff", "camera_grass") if bpy.data.objects.get(c)]
        unresolved = [im.name for im in bpy.data.images if im.source == "FILE" and (im.size[0] == 0 or not im.filepath)]
        gn_mods = [m.node_group.name for m in low.modifiers if m.type == "NODES"] if low else []
        hero = {
            "path": str(ip.HERO_BLEND.relative_to(ip.ROOT)), "bytes": ip.HERO_BLEND.stat().st_size,
            "low_object": low.name if low else None, "high_object": high.name if high else None,
            "high_hidden": bool(high.hide_render and high.hide_viewport) if high else None,
            "high_tris": int(len(high.data.polygons)) if high else None,
            "gn_modifiers": gn_mods, "gn_instances": n_inst, "cameras": cams,
            "images": sum(1 for im in bpy.data.images if im.source == "FILE"), "unresolved_images": unresolved,
        }
        val["hero_blend"] = hero
        if not low or not high or n_inst < 100 or len(cams) != 4 or unresolved or not gn_mods:
            errors.append(f"hero blend check failed: {hero}")
        report["hero_blend"] = {**(report.get("hero_blend") or {}), "bytes": hero["bytes"], "cameras": cams,
                                "island": "quiet_cove", "gn_instances": n_inst, "high_tris": hero["high_tris"],
                                "note": "high-poly 513x513 hidden in viewport/render; GN scatter modifier on terrain_quiet_cove"}
        print(f"[validate] hero blend: low={hero['low_object']} high_tris={hero['high_tris']} gn={gn_mods} "
              f"instances={n_inst} cams={len(cams)} images={hero['images']} unresolved={len(unresolved)}")
    except Exception as exc:  # noqa: BLE001
        errors.append(f"hero blend open failed: {exc}")
        val["hero_blend"] = {"error": str(exc)}

    # renders
    render_files = [
        "island_quiet_cove_aerial.webp", "island_quiet_cove_beach.webp", "island_quiet_cove_cliff.webp",
        "island_quiet_cove_grass.webp", "island_black_sand_aerial.webp", "props_library.webp",
    ]
    renders = []
    for fn in render_files:
        p = ip.RENDERS_DIR / fn
        if not p.exists():
            errors.append(f"render missing: {fn}")
            continue
        st = probe(p)
        dims_ok = (st.get("width"), st.get("height")) == (1280, 720)
        if not dims_ok:
            errors.append(f"render {fn} size {st.get('width')}x{st.get('height')} (need 1280x720)")
        renders.append({"file": fn, "bytes": p.stat().st_size, "width": st.get("width"), "height": st.get("height")})
    val["renders"] = renders
    print(f"[validate] renders: {len(renders)}/{len(render_files)}")

    # chicken out if errors
    val["errors"] = errors
    val["ok"] = len(errors) == 0
    report["validation"] = val
    report.setdefault("checks", {})["validation_ok"] = len(errors) == 0
    report["checks"]["validation_errors"] = errors
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    ip.update_texture_manifest(report)
    print(f"[validate] {'PASS' if not errors else 'FAIL'} errors={len(errors)}")
    for e in errors[:20]:
        print("  ERROR:", e)
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
