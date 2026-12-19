#!/usr/bin/env python3
"""Render a Cycles preview sheet of island_props.blend (LOD0 only) with preview textures.

    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/render_props_preview.py -- \
        --out /tmp/opencode/props_preview.png --width 1024 --height 576 --samples 32

Does not modify/save island_props.blend.
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
BLEND = ROOT / "assets" / "blender" / "island_props.blend"
TEX = ROOT / "assets" / "textures" / "terrain"


def argv_after_dd():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def image(path, non_color=False, alpha=False):
    img = bpy.data.images.load(str(path), check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    if alpha:
        img.alpha_mode = "STRAIGHT"
    return img


def make_pbr(name, albedo_path, normal_path=None, rough_path=None, alpha_clip=None, tint=(1, 1, 1),
             extra_scale=(1.0, 1.0)):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image(albedo_path)
    mapping = None
    if extra_scale != (1.0, 1.0):
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = (extra_scale[0], extra_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mapping.inputs["Vector"])
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    if tint != (1, 1, 1):
        mix = nt.nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs["Fac"].default_value = 1.0
        mix.inputs["Color2"].default_value = (*tint, 1.0)
        nt.links.new(tex.outputs["Color"], mix.inputs["Color1"])
        nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if normal_path is not None and Path(normal_path).exists():
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = image(normal_path, non_color=True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 1.0
        nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        if mapping is not None:
            nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
    if rough_path is not None and Path(rough_path).exists():
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = image(rough_path, non_color=True)
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])
        if mapping is not None:
            nt.links.new(mapping.outputs["Vector"], rtex.inputs["Vector"])
    if alpha_clip is not None:
        gt = nt.nodes.new("ShaderNodeMath")
        gt.operation = "GREATER_THAN"
        gt.inputs[1].default_value = alpha_clip
        nt.links.new(tex.outputs["Alpha"], gt.inputs[0])
        transp = nt.nodes.new("ShaderNodeBsdfTransparent")
        mixs = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(gt.outputs["Value"], mixs.inputs["Fac"])
        nt.links.new(transp.outputs["BSDF"], mixs.inputs[1])
        nt.links.new(bsdf.outputs["BSDF"], mixs.inputs[2])
        nt.links.new(mixs.outputs["Shader"], out.inputs["Surface"])
    else:
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_plain(name, color, rough=0.6):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    return mat


def setup_cycles(scene, samples, gpu=True):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.transparent_max_bounces = 8
    if gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "CUDA"
            prefs.refresh_devices()
            for d in prefs.devices:
                d.use = True
            scene.cycles.device = "GPU"
            print("[render] CUDA devices:", [d.name for d in prefs.devices if d.use])
        except Exception as exc:  # noqa: BLE001
            print("[render] GPU setup failed, falling back to CPU:", exc)
            scene.cycles.device = "CPU"
    else:
        scene.cycles.device = "CPU"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/opencode/props_preview.png")
    ap.add_argument("--width", type=int, default=1024)
    ap.add_argument("--height", type=int, default=576)
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--cpu", action="store_true")
    ap.add_argument("--lod1", action="store_true", help="render LOD1 instead of LOD0")
    ap.add_argument("--layout", choices=["all", "small", "rocks", "trees", "shells"], default="all")
    args = ap.parse_args(argv_after_dd())

    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
    scene = bpy.context.scene

    # preview materials (custom previews only; the .blend itself keeps texture-less mat_* slots)
    src = TEX / "source"
    leaf_src = src / "leaf"
    preview = {
        "mat_bark": make_pbr("pv_bark", src / "bark/bark_albedo.jpg", src / "bark/bark_normal.jpg",
                             src / "bark/bark_roughness.jpg"),
        "mat_palm_bark": make_pbr("pv_palm_bark", src / "palm_bark/palm_bark_albedo.jpg",
                                  src / "palm_bark/palm_bark_normal.jpg", src / "palm_bark/palm_bark_roughness.jpg"),
        "mat_leaf": make_pbr("pv_leaf", leaf_src / "leaf_albedo.png", leaf_src / "leaf_normal.png",
                             leaf_src / "leaf_roughness.png"),
        "mat_leaf_alpha": make_pbr("pv_leaf_alpha", leaf_src / "leaf_cluster_albedo.png",
                                   leaf_src / "leaf_cluster_normal.png", alpha_clip=0.45),
        "mat_grass": make_pbr("pv_grass", leaf_src / "leaf_albedo.png", leaf_src / "leaf_normal.png",
                              leaf_src / "leaf_roughness.png", tint=(1.15, 1.08, 0.72), extra_scale=(0.6, 0.6)),
        "mat_rock": make_pbr("pv_rock", src / "rock/rock_albedo.jpg", src / "rock/rock_normal.jpg",
                             src / "rock/rock_roughness.jpg"),
        "mat_rock_moss": make_pbr("pv_rock_moss", src / "moss/moss_albedo.jpg",
                                  src / "moss/moss_normal.jpg", src / "moss/moss_roughness.jpg"),
        "mat_shell": make_plain("pv_shell", (0.82, 0.74, 0.62), 0.35),
        "mat_coconut": make_plain("pv_coconut", (0.28, 0.19, 0.09), 0.8),
    }
    leaf_blend = bpy.data.materials.new("pv_leaf_blend")
    leaf_blend.use_nodes = True
    nt = leaf_blend.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image(leaf_src / "leaf_albedo.png")
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs["Fac"].default_value = 1.0
    mix.inputs["Color2"].default_value = (0.85, 1.15, 0.9, 1.0)
    nt.links.new(tex.outputs["Color"], mix.inputs["Color1"])
    nt.links.new(mix.outputs["Color"], bsdf.inputs["Base Color"])
    preview["mat_leaf_blend"] = leaf_blend

    # hide lod1 unless requested, override materials per object for preview
    layout = {}
    for ob in list(scene.objects):
        if not ob.name.endswith("_lod0") and not args.lod1:
            ob.hide_render = True
            ob.hide_viewport = True
        if ob.name.endswith("_lod1") and args.lod1:
            ob.hide_render = False
            ob.hide_viewport = False
        if args.lod1 and ob.name.endswith("_lod0"):
            ob.hide_render = True
            ob.hide_viewport = True

    def assign(ob, mapping):
        for i, slot in enumerate(ob.material_slots):
            src_name = slot.material.name if slot.material else ""
            key = mapping.get(src_name, src_name)
            if key in preview:
                slot.material = preview[key]

    # layout: (row_y, column positions)
    trees_big = ["tree_palm_a", "tree_palm_b", "tree_palm_c", "tree_broadleaf_a", "tree_broadleaf_b"]
    trees_small = ["tree_pine_a", "tree_pine_b", "tree_dead_a", "tree_dead_b"]
    mid = ["rock_boulder_a", "rock_boulder_b", "rock_cluster_a", "rock_cliff_slab_a", "prop_driftwood_a",
           "prop_driftwood_b"]
    small = ["plant_fern_a", "plant_fern_b", "grass_clump_a", "grass_clump_b",
             "prop_shell_a", "prop_shell_b", "prop_pebbles_a", "prop_pebbles_b"]
    suffix = "_lod1" if args.lod1 else "_lod0"
    positions = {}
    cam_loc, cam_target = (0.5, -19.5, 8.2), Vector((0.5, 4.5, 3.4))
    if args.layout == "all":
        for i, key in enumerate(trees_big):
            positions[key] = (-9.0 + i * 4.5, 6.5, 0.0)
        for i, key in enumerate(trees_small):
            positions[key] = (-6.4 + i * 4.3, 11.5, 0.0)
        for i, key in enumerate(mid):
            positions[key] = (-8.6 + i * 3.45, 1.0, 0.0)
        for i, key in enumerate(small):
            positions[key] = (-7.0 + i * 2.0, -3.0, 0.0)
    elif args.layout == "small":
        positions = {
            "plant_fern_a": (-3.3, 2.3, 0), "plant_fern_b": (-1.2, 2.4, 0),
            "grass_clump_a": (0.5, 2.6, 0), "grass_clump_b": (1.7, 2.5, 0),
            "prop_driftwood_a": (3.0, 2.2, 0), "prop_driftwood_b": (-2.2, -0.9, 0),
            "prop_shell_a": (-0.6, -1.05, 0), "prop_shell_b": (0.25, -1.1, 0),
            "prop_pebbles_a": (1.2, -0.95, 0), "prop_pebbles_b": (2.3, -0.9, 0),
        }
        cam_loc, cam_target = (0.4, -6.8, 2.7), Vector((0.4, 0.6, 0.65))
    elif args.layout == "rocks":
        positions = {
            "rock_cluster_a": (-1.6, 1.2, 0), "rock_cliff_slab_a": (3.0, 1.8, 0),
            "rock_boulder_a": (-4.8, 0.4, 0), "rock_boulder_b": (0.7, 0.2, 0),
            "prop_driftwood_a": (-3.6, -1.7, 0), "prop_driftwood_b": (0.3, -1.7, 0),
        }
        cam_loc, cam_target = (0.0, -11.5, 4.6), Vector((0.0, 1.0, 1.3))
    elif args.layout == "trees":
        positions = {
            "tree_broadleaf_a": (-4.6, 0.0, 0), "tree_broadleaf_b": (3.8, 1.5, 0),
            "tree_palm_b": (-0.6, 3.5, 0), "tree_pine_b": (7.8, 3.0, 0),
            "tree_dead_a": (1.2, -0.5, 0), "tree_pine_a": (-9.0, 3.5, 0),
        }
        cam_loc, cam_target = (0.5, -13.5, 6.0), Vector((0.5, 2.0, 3.1))
    else:  # shells
        positions = {
            "prop_shell_a": (-0.42, 0.0, 0), "prop_shell_b": (0.0, 0.12, 0),
            "prop_pebbles_a": (0.55, 0.0, 0), "prop_pebbles_b": (1.20, 0.08, 0),
        }
        cam_loc, cam_target = (0.38, -1.75, 0.62), Vector((0.38, 0.05, 0.06))

    for key, pos in positions.items():
        ob = scene.objects.get(key + suffix)
        if ob is None:
            continue
        ob.location = pos
        ob.hide_render = False
        ob.hide_viewport = False
        mapping = {}
        if key.startswith("tree_palm"):
            mapping["mat_bark"] = "mat_palm_bark"
        if key.startswith("plant_fern") or key.startswith("tree_pine"):
            mapping["mat_leaf"] = "mat_leaf_blend"
        assign(ob, mapping)
    keep = {k + suffix for k in positions}
    for ob in scene.objects:
        if ob.type == "MESH" and ob.name not in keep:
            ob.hide_render = True

    # ground plane with sand texture
    bpy.ops.mesh.primitive_plane_add(size=120, location=(0, 4, 0))
    ground = bpy.context.active_object
    sand = make_pbr("pv_sand", src / "sand/sand_albedo.jpg",
                    src / "sand/sand_normal.jpg", src / "sand/sand_roughness.jpg",
                    extra_scale=(0.25, 0.25))
    ground.data.materials.append(sand)

    # sun + sky
    bpy.ops.object.light_add(type="SUN", location=(-10, -12, 18))
    sun = bpy.context.active_object
    sun.data.energy = 4.0
    sun.data.angle = math.radians(2.5)
    sun.data.color = (1.0, 0.93, 0.82)
    sun.rotation_euler = (math.radians(52), math.radians(8), math.radians(-38))
    world = bpy.data.worlds.new("pv_world")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.52, 0.68, 0.88, 1.0)
    bg.inputs["Strength"].default_value = 0.9

    # camera
    cam_data = bpy.data.cameras.new("pv_cam")
    cam_data.lens = 32 if args.layout != "all" else 30
    cam = bpy.data.objects.new("pv_cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = cam_loc
    target = cam_target
    direction = target - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:  # noqa: BLE001
        pass
    setup_cycles(scene, args.samples, gpu=not args.cpu)
    scene.render.filepath = args.out
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print("[render] wrote", args.out)


if __name__ == "__main__":
    main()
