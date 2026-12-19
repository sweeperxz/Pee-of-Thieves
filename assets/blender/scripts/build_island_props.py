#!/usr/bin/env python3
"""Build the procedural island prop library (trees, plants, rocks, beach props).

Headless Blender 5.3.1:
    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/build_island_props.py

Outputs:
    assets/blender/island_props.blend             one collection per asset, objects <key>_lod0/_lod1
    assets/models/islands/props/<key>.glb         one GLB per asset, nodes <key>_lod0 (and _lod1)
    assets/blender/island_props_report.json       measured stats (tris, bounds, materials, UV/COLOR)

Conventions:
    * metres, 1:1, base at z=0 in Blender -> min Y = 0 in glTF (+Y up)
    * materials are texture-less slots named mat_*; real textures/materials are bound in Three.js
    * UVs ready for tiling textures; active vertex color attribute "Col" exported as COLOR_0
      (neutral multipliers around 1.0: shading/variation; multiply with albedo)
    * leaf cards / blades are single-sided geometry with doubleSided material flag; solid meshes closed
"""
from __future__ import annotations

import json
import math
import os
import random
import struct
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Quaternion, noise

ROOT = Path(__file__).resolve().parents[3]
BLEND_PATH = ROOT / "assets" / "blender" / "island_props.blend"
GLB_DIR = ROOT / "assets" / "models" / "islands" / "props"
REPORT_PATH = ROOT / "assets" / "blender" / "island_props_report.json"

MAT_ORDER = ["mat_bark", "mat_leaf", "mat_leaf_alpha", "mat_grass", "mat_rock", "mat_rock_moss",
             "mat_shell", "mat_coconut"]
# base colors are placeholders for previews; runtime materials come from Three.js
MAT_DEFS = {
    "mat_bark":       ((0.24, 0.16, 0.10, 1.0), 0.85, True),
    "mat_leaf":       ((0.12, 0.28, 0.07, 1.0), 0.55, False),
    "mat_leaf_alpha": ((0.12, 0.28, 0.07, 1.0), 0.55, False),
    "mat_grass":      ((0.20, 0.34, 0.10, 1.0), 0.65, False),
    "mat_rock":       ((0.38, 0.37, 0.35, 1.0), 0.90, True),
    "mat_rock_moss":  ((0.22, 0.30, 0.14, 1.0), 0.88, True),
    "mat_shell":      ((0.78, 0.70, 0.60, 1.0), 0.45, True),
    "mat_coconut":    ((0.30, 0.20, 0.10, 1.0), 0.80, True),
}

# (LOD0 min, max), (LOD1 min, max) or None when the asset has a single LOD
BUDGETS = {
    "tree_palm_a": ((2000, 3800), (500, 900)),
    "tree_palm_b": ((2000, 3800), (500, 900)),
    "tree_palm_c": ((2000, 3800), (500, 900)),
    "tree_broadleaf_a": ((2500, 4500), (600, 1000)),
    "tree_broadleaf_b": ((2500, 4500), (600, 1000)),
    "tree_pine_a": ((1200, 2500), (300, 700)),
    "tree_pine_b": ((1200, 2500), (300, 700)),
    "tree_dead_a": ((500, 1400), (150, 400)),
    "tree_dead_b": ((500, 1400), (150, 400)),
    "plant_fern_a": ((300, 800), (60, 300)),
    "plant_fern_b": ((300, 800), (60, 300)),
    "grass_clump_a": ((80, 300), (20, 120)),
    "grass_clump_b": ((80, 300), (20, 120)),
    "rock_boulder_a": ((800, 2500), (200, 600)),
    "rock_boulder_b": ((800, 2500), (200, 600)),
    "rock_cluster_a": ((1200, 3500), (300, 800)),
    "rock_cliff_slab_a": ((800, 2500), (200, 600)),
    "prop_driftwood_a": ((300, 900), (80, 250)),
    "prop_driftwood_b": ((300, 900), (80, 250)),
    "prop_shell_a": ((150, 500), None),
    "prop_shell_b": ((150, 500), None),
    "prop_pebbles_a": ((100, 300), None),
    "prop_pebbles_b": ((100, 300), None),
}


# ============================================================================ materials
def make_materials() -> dict:
    mats = {}
    for name in MAT_ORDER:
        col, rough, cull = MAT_DEFS[name]
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = 0.0
        mat.use_backface_culling = cull
        mat.diffuse_color = col
        mats[name] = mat
    return mats


# ============================================================================ mesh builder
class MB:
    """Accumulates verts/faces/material/uv/vertex-color, then bakes into a Blender mesh."""

    def __init__(self):
        self.v = []
        self.vc = []
        self.f = []
        self.fm = []
        self.fuv = []

    def vert(self, p, c=(1.0, 1.0, 1.0)):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        self.vc.append((float(c[0]), float(c[1]), float(c[2]), 1.0))
        return len(self.v) - 1

    def face(self, idx, mat, uvs):
        self.f.append(tuple(int(i) for i in idx))
        self.fm.append(mat)
        self.fuv.append([(float(u), float(v)) for u, v in uvs])

    def quad(self, a, b, c, d, mat, uvs):
        self.face((a, b, c, d), mat, uvs)

    def tri(self, a, b, c, mat, uvs):
        self.face((a, b, c), mat, uvs)

    def tri_count(self):
        return sum(len(f) - 2 for f in self.f)


def make_object(name, mb: MB, mats: dict, smooth_angle=62.0, recalc=False, collection=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(mb.v, [], mb.f)
    me.update()
    used = [m for m in MAT_ORDER if m in set(mb.fm)]
    idx_map = {}
    for m in used:
        idx_map[m] = len(me.materials)
        me.materials.append(mats[m])
    me.polygons.foreach_set("material_index", [idx_map[m] for m in mb.fm])
    me.polygons.foreach_set("use_smooth", [True] * len(mb.f))
    uvl = me.uv_layers.new(name="UVMap")
    flat_uv = [c for face_uv in mb.fuv for uv in face_uv for c in uv]
    uvl.data.foreach_set("uv", flat_uv)
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    flat_c = [c for col in mb.vc for c in col]
    ca.data.foreach_set("color", flat_c)
    me.color_attributes.active_color = ca
    me.update()

    bm = bmesh.new()
    bm.from_mesh(me)
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()
    limit = math.radians(smooth_angle)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.link_faces[0].normal.angle(e.link_faces[1].normal, 0.0)
            e.smooth = ang < limit
    bm.to_mesh(me)
    bm.free()
    me.update()

    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def mesh_boundary_stats(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    boundary = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    bm.free()
    return boundary, nonman


# ============================================================================ generic geometry helpers
_ICO_CACHE = {}


def ico_unit(subdiv):
    if subdiv not in _ICO_CACHE:
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
        bm.verts.ensure_lookup_table()
        verts = [(v.co.x, v.co.y, v.co.z) for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        _ICO_CACHE[subdiv] = (verts, faces)
    return _ICO_CACHE[subdiv]


def add_ico(mb: MB, center, scale, subdiv, mat, col=(1, 1, 1), col_fn=None, uv_repeat=(1.0, 1.0), rot=None):
    verts, faces = ico_unit(subdiv)
    center = Vector(center)
    s = Vector(scale) if hasattr(scale, "__len__") else Vector((scale, scale, scale))
    idx_map = {}
    uv_map = {}
    for i, (x, y, z) in enumerate(verts):
        p = Vector((x * s.x, y * s.y, z * s.z))
        if rot is not None:
            p = rot @ p
        wp = center + p
        c = col_fn(Vector((x, y, z)), wp) if col_fn else col
        idx_map[i] = mb.vert(wp, c)
        u = math.atan2(y, x) / (2 * math.pi) + 0.5
        v = math.asin(max(-1.0, min(1.0, z))) / math.pi + 0.5
        uv_map[i] = (u * uv_repeat[0], v * uv_repeat[1])
    for f in faces:
        ids = [idx_map[i] for i in f]
        mb.face(ids, mat, [uv_map[i] for i in f])


def add_tube(mb: MB, spine, radii, sides, mat, u_repeat=1.0, v_scale=1.0,
             cap_start=True, cap_end=True, col_fn=None, uv_offset=0.0, twist=0.0, level_base=False):
    """Swept tube along spine with parallel-transport frames. Outward winding guaranteed."""
    n = len(spine)
    assert len(radii) == n and n >= 2
    spine = [Vector(p) for p in spine]
    tang = []
    for i in range(n):
        if i == 0:
            t = spine[1] - spine[0]
        elif i == n - 1:
            t = spine[-1] - spine[-2]
        else:
            t = spine[i + 1] - spine[i - 1]
        if t.length < 1e-9:
            t = Vector((0, 0, 1))
        tang.append(t.normalized())
    if level_base:
        tang[0] = Vector((0, 0, 1))  # keep the ground-contact ring horizontal at z = spine[0].z
    t0 = tang[0]
    ref = Vector((1, 0, 0)) if abs(t0.x) < 0.85 else Vector((0, 1, 0))
    Nv = (ref - t0 * ref.dot(t0)).normalized()
    frames = []
    prev_t = t0
    for i in range(n):
        t = tang[i]
        if i > 0:
            q = prev_t.rotation_difference(t)
            Nv = q @ Nv
            Nv = (Nv - t * Nv.dot(t)).normalized()
        Bv = t.cross(Nv)  # N x B = T
        frames.append((Nv.copy(), Bv.copy(), t.copy()))
        prev_t = t
    lens = [0.0]
    for i in range(1, n):
        lens.append(lens[-1] + (spine[i] - spine[i - 1]).length)
    ring_idx = []
    for i in range(n):
        N_, B_, T_ = frames[i]
        r = radii[i]
        tf = i / (n - 1)
        ring = []
        for j in range(sides):
            th = 2 * math.pi * j / sides + twist * tf
            p = spine[i] + (N_ * math.cos(th) + B_ * math.sin(th)) * r
            c = col_fn(tf, j, p) if col_fn else (1.0, 1.0, 1.0)
            ring.append(mb.vert(p, c))
        ring_idx.append(ring)
    vcoord = [l * v_scale + uv_offset for l in lens]
    for i in range(n - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            a, b, c, d = ring_idx[i][j], ring_idx[i][j2], ring_idx[i + 1][j2], ring_idx[i + 1][j]
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.quad(a, b, c, d, mat, [(u0, vcoord[i]), (u1, vcoord[i]), (u1, vcoord[i + 1]), (u0, vcoord[i + 1])])
    if cap_start:
        c0 = col_fn(0.0, 0, spine[0]) if col_fn else (1.0, 1.0, 1.0)
        ci = mb.vert(spine[0], c0)
        for j in range(sides):
            j2 = (j + 1) % sides
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.tri(ci, ring_idx[0][j2], ring_idx[0][j], mat,
                   [((u0 + u1) * 0.5, vcoord[0]), (u1, vcoord[0]), (u0, vcoord[0])])
    if cap_end:
        c1 = col_fn(1.0, 0, spine[-1]) if col_fn else (1.0, 1.0, 1.0)
        ci = mb.vert(spine[-1], c1)
        for j in range(sides):
            j2 = (j + 1) % sides
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.tri(ci, ring_idx[-1][j], ring_idx[-1][j2], mat,
                   [((u0 + u1) * 0.5, vcoord[-1]), (u0, vcoord[-1]), (u1, vcoord[-1])])


def uv_box_faces(mb: MB, f0: int, f1: int, scale: float, offset=(0.0, 0.0)):
    for fi in range(f0, f1):
        idx = mb.f[fi]
        pts = [Vector(mb.v[i]) for i in idx]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if n.length < 1e-12 and len(pts) > 3:
            n = (pts[2] - pts[0]).cross(pts[3] - pts[0])
        if n.length > 1e-12:
            n.normalize()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            proj = lambda p: (p.x * scale + offset[0], p.y * scale + offset[1])
        elif ax >= ay:
            proj = lambda p: (p.y * scale + offset[0], p.z * scale + offset[1])
        else:
            proj = lambda p: (p.x * scale + offset[0], p.z * scale + offset[1])
        mb.fuv[fi] = [proj(p) for p in pts]


def sample_polyline(pts, t):
    """Return (position, tangent) at normalised arc position t in [0,1]."""
    n = len(pts) - 1
    x = max(0.0, min(1.0, t)) * n
    i = min(int(x), n - 1)
    f = x - i
    p = pts[i].lerp(pts[i + 1], f)
    tg = (pts[i + 1] - pts[i])
    if tg.length < 1e-9:
        tg = Vector((0, 0, 1))
    return p, tg.normalized()


def add_strip(mb: MB, centers, sides, halfw, mat, v0=0.0, v_len=1.0, cols=None, u0=0.0, u1=1.0,
              fold=0.0, nrm=None):
    """Ribbon along centers; sides = per-station lateral unit vectors, halfw = per-station half widths."""
    n = len(centers)
    L = []
    R = []
    for i in range(n):
        c = centers[i]
        s = sides[i] * halfw[i]
        off = Vector((0, 0, 0))
        if fold and nrm is not None:
            off = nrm[i] * fold
        col = cols[i] if cols else (1.0, 1.0, 1.0)
        L.append(mb.vert(c - s + off, col))
        R.append(mb.vert(c + s + off, col))
    for i in range(n - 1):
        va = v0 + v_len * (i / (n - 1))
        vb = v0 + v_len * ((i + 1) / (n - 1))
        mb.quad(L[i], R[i], R[i + 1], L[i + 1], mat,
                [(u0, va), (u1, va), (u1, vb), (u0, vb)])


def col_shade(c, k):
    return (min(1.2, c[0] * k), min(1.2, c[1] * k), min(1.2, c[2] * k))


def lerp(a, b, t):
    return a + (b - a) * t


# ============================================================================ PALMS
PALM_SPECS = {
    "tree_palm_a": dict(seed=1101, height=7.4, lean=0.55, lean_az=0.6, bend=0.22, n_seg=8,
                        fronds=11, pairs=14, frond_len=3.9, lmax=0.72, r_base=0.30, cocos=4),
    "tree_palm_b": dict(seed=2202, height=5.8, lean=0.95, lean_az=2.1, bend=0.32, n_seg=9,
                        fronds=12, pairs=13, frond_len=3.5, lmax=0.68, r_base=0.28, cocos=5),
    "tree_palm_c": dict(seed=3303, height=8.7, lean=0.38, lean_az=4.0, bend=0.20, n_seg=9,
                        fronds=10, pairs=15, frond_len=4.4, lmax=0.78, r_base=0.32, cocos=3),
}


def build_palm(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 500))
    mb = MB()
    H = spec["height"]
    lean, az0 = spec["lean"], spec["lean_az"]
    bend = spec["bend"]
    n_seg = spec["n_seg"]
    rb = spec["r_base"]

    def centre(t):
        s = lean * t * t + bend * math.sin(math.pi * t)
        return Vector((math.cos(az0) * s, math.sin(az0) * s, t * H))

    def trunk_col(tf, j, p):
        if lod == 1:
            k = 0.86 + 0.10 * (p.z / H) + 0.04 * math.sin(j * 1.7)
            return (k, k, k)
        phase = (p.z / H * n_seg) % 1.0
        groove = math.exp(-((phase - 0.62) / 0.13) ** 2)
        flare = math.exp(-(p.z / 0.35) ** 2)
        k = 1.0 - 0.24 * groove + 0.10 * flare + 0.05 * math.sin(j * 2.1 + p.z)
        return (k, k * 0.99, k * 0.97)

    # --- trunk
    if lod == 0:
        ts = [0.0]
        radii = [rb * 1.55]
        for i in range(n_seg):
            tb = (i + 0.12) / n_seg
            tg = (i + 0.62) / n_seg
            ts += [tb, tg]
            radii.append(rb * (1 - 0.52 * tb) * 1.06)
            radii.append(rb * (1 - 0.52 * tg) * 0.90)
        t_end = 1.0
        # ensure spine reaches the crown even if last ring < 1
        ts.append(t_end)
        radii.append(rb * (1 - 0.52) * 1.02)
        spine = [centre(t) for t in ts]
        add_tube(mb, spine, radii, 10, "mat_bark", u_repeat=2.0, v_scale=0.30, col_fn=trunk_col, level_base=True)
    else:
        ts = [i / (n_seg + 1) for i in range(n_seg + 2)]
        radii = [rb * (1.55 if i == 0 else (1 - 0.52 * t) * 1.02) for i, t in enumerate(ts)]
        spine = [centre(t) for t in ts]
        add_tube(mb, spine, radii, 7, "mat_bark", u_repeat=1.0, v_scale=0.25, col_fn=trunk_col, level_base=True)
    top = centre(1.0)
    top_tangent = (centre(1.0) - centre(0.94)).normalized()

    # --- fronds
    n_fronds_lod = spec["fronds"] if lod == 0 else min(7, spec["fronds"])
    frond_ids = list(range(spec["fronds"])) if lod == 0 else \
        [int(round(k * (spec["fronds"] - 1) / (n_fronds_lod - 1))) for k in range(n_fronds_lod)]
    pairs = spec["pairs"] if lod == 0 else 8
    for fi, fid in enumerate(frond_ids):
        rf = random.Random(spec["seed"] * 17 + fid * 31)
        az = 2 * math.pi * fid / spec["fronds"] + rf.uniform(-0.16, 0.16)
        e0 = math.radians(rf.uniform(32, 58))
        e1 = -math.radians(rf.uniform(18, 44))
        Lf = spec["frond_len"] * rf.uniform(0.86, 1.08)
        # shorten fronds on the leaning side slightly for a natural crown
        Lf *= 1.0 - 0.10 * math.cos(az - az0)
        steps = 8 if lod == 0 else 5
        fpts = []
        p = top + Vector((math.cos(az) * 0.14, math.sin(az) * 0.14, rf.uniform(-0.02, 0.10)))
        fpts.append(p.copy())
        for i in range(1, steps + 1):
            tt = i / steps
            el = e0 + (e1 - e0) * (tt ** 1.35)
            d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
            p = p + d * (Lf / steps)
            fpts.append(p.copy())
        r_radii = [0.036 * (1 - 0.78 * (i / steps)) + 0.006 for i in range(steps + 1)]
        frond_k = rf.uniform(0.88, 1.04)

        def frond_col(tf, j, pp):
            k = frond_k * (0.85 + 0.2 * tf)
            return (k, k, k * 0.95)

        if lod == 0:
            add_tube(mb, fpts, r_radii, 4, "mat_leaf", u_repeat=1.0, v_scale=0.55, col_fn=frond_col)
        else:
            add_tube(mb, fpts, r_radii, 3, "mat_leaf", u_repeat=1.0, v_scale=0.40, col_fn=frond_col)

        side_base = Vector((-math.sin(az), math.cos(az), 0.0))
        for j in range(pairs):
            tt = 0.13 + 0.85 * (j / max(1, pairs - 1)) ** 0.95
            pos, tang = sample_polyline(fpts, tt)
            prof = 0.26 + 0.74 * math.sin(math.pi * (tt * 0.90 + 0.05)) ** 0.75
            ll = spec["lmax"] * prof * rf.uniform(0.88, 1.08)
            for sgn in (1.0, -1.0):
                ld = (tang * 0.45 + side_base * sgn * (0.95 + rf.uniform(-0.08, 0.08))
                      + Vector((0, 0, -0.28 + rf.uniform(-0.10, 0.10)))).normalized()
                ls = ld.cross(Vector((0, 0, 1)))
                if ls.length < 1e-4:
                    ls = side_base
                ls = ls.normalized()
                base = pos + side_base * sgn * 0.012 + Vector((0, 0, -0.01))
                ck = frond_k * (0.80 + 0.26 * tt) * rf.uniform(0.92, 1.06)
                if lod == 0:
                    ss = [0.0, 0.34, 0.68, 1.0]
                    hw = [0.22, 0.46, 0.36, 0.035]
                    centers = []
                    cols = []
                    for s in ss:
                        c = base + ld * (ll * s) + Vector((0, 0, -0.30 * ll * s * s))
                        centers.append(c)
                        cols.append(col_shade((ck, ck, ck * 0.94), 0.82 + 0.26 * s))
                    v0 = rf.uniform(0.0, 1.0)
                    add_strip(mb, centers, [ls] * 4, [w * ll for w in hw], "mat_leaf",
                              v0=v0, v_len=0.55 + ll * 0.9, cols=cols)
                else:
                    ss = [0.0, 1.0]
                    hw = [0.30, 0.04]
                    centers = [base + ld * (ll * s) + Vector((0, 0, -0.30 * ll * s * s)) for s in ss]
                    cols = [(ck * 0.85, ck * 0.85, ck * 0.8), (ck * 1.02, ck * 1.02, ck * 0.96)]
                    add_strip(mb, centers, [ls] * 2, [w * ll for w in hw], "mat_leaf",
                              v0=rf.uniform(0.0, 1.0), v_len=0.5 + ll, cols=cols)

    # --- coconuts
    n_coco = spec["cocos"] if lod == 0 else min(3, spec["cocos"])
    rc = random.Random(spec["seed"] + 77)
    for i in range(n_coco):
        ang = 2 * math.pi * i / n_coco + rc.uniform(-0.3, 0.3)
        rad = rc.uniform(0.13, 0.22)
        cz = top.z - rc.uniform(0.18, 0.34)
        c = Vector((top.x + math.cos(ang) * rad, top.y + math.sin(ang) * rad, cz))
        sc = rc.uniform(0.11, 0.145)
        add_ico(mb, c, (sc * 1.05, sc * 0.98, sc * 1.22), 2 if lod == 0 else 1, "mat_coconut",
                col_fn=lambda u, w: (0.92 + 0.10 * (w.z - cz) / sc, 0.9, 0.82), uv_repeat=(1, 1))
    return mb


# ============================================================================ BROADLEAF TREES
BROADLEAF_SPECS = {
    "tree_broadleaf_a": dict(seed=4101, trunk_h=4.2, r_base=0.27, rx=2.35, ry=2.25, rz=1.55,
                             canopy_z=4.9, cards=64, cards_l1=44, card_scale=1.0, fork_h=2.1, roots=4,
                             lean=(0.18, 0.10)),
    "tree_broadleaf_b": dict(seed=4202, trunk_h=2.1, r_base=0.33, rx=2.95, ry=2.55, rz=1.55,
                             canopy_z=4.3, cards=60, cards_l1=42, card_scale=1.05, fork_h=1.8, roots=5,
                             lean=(-0.22, 0.14)),
}


def add_card(mb: MB, center, normal, size, nu, nv, cell, mat, col, bend=0.22, twist=0.0, aspect=1.0):
    n = normal.normalized()
    up = Vector((0, 0, 1))
    u_axis = up.cross(n)
    if u_axis.length < 1e-3:
        u_axis = Vector((1, 0, 0))
    u_axis.normalize()
    if twist:
        u_axis = Quaternion(n, twist) @ u_axis
    v_axis = n.cross(u_axis).normalized()
    cu, cr = cell % 2, cell // 2
    inset = 0.006
    grid = []
    for j in range(nv + 1):
        row = []
        t = j / nv
        for i in range(nu + 1):
            s = i / nu
            ds = s - 0.5
            dt = t - 0.5
            off = bend * size * (ds * ds * 2.0 + dt * dt * 2.0 - 0.55)
            p = center + u_axis * (ds * size) + v_axis * (dt * size * aspect) + n * off
            c = col_shade(col, 0.86 + 0.18 * t + 0.05 * s)
            row.append((mb.vert(p, c), (0.5 * (cu + inset + s * (1 - 2 * inset)),
                                        0.5 * ((1 - cr) + inset + t * (1 - 2 * inset)))))
        grid.append(row)
    for j in range(nv):
        for i in range(nu):
            a, ua = grid[j][i]
            b, ub = grid[j][i + 1]
            c, uc = grid[j + 1][i + 1]
            d, ud = grid[j + 1][i]
            mb.quad(a, b, c, d, mat, [ua, ub, uc, ud])


def build_broadleaf(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 900))
    mb = MB()
    rb = spec["r_base"]

    def bark_col(base=1.0):
        def fn(tf, j, p):
            k = base * (0.86 + 0.10 * tf + 0.05 * math.sin(j * 1.9 + p.z * 2.0)) * (0.80 + 0.22 * min(1.0, p.z / 2.5))
            return (k, k * 0.98, k * 0.95)
        return fn

    def branch(start, direction, length, r0, r1, sides, steps, jitter, up, col_base=1.0, ground=False):
        d = Vector(direction).normalized()
        pts = [Vector(start)]
        step = length / steps
        for i in range(steps):
            jv = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter
            d = (d + jv + Vector((0, 0, up))).normalized()
            pts.append(pts[-1] + d * step)
        radii = [r0 + (r1 - r0) * ((i / steps) ** 0.85) for i in range(steps + 1)]
        if ground:
            for i, p in enumerate(pts):
                p.z = max(p.z, radii[i] * 1.02 + 0.01)
        add_tube(mb, pts, radii, sides, "mat_bark", u_repeat=1.0, v_scale=0.75, col_fn=bark_col(col_base))
        return pts

    lx, ly = spec["lean"]
    th = spec["trunk_h"]
    sides_t = 10 if lod == 0 else 5
    steps_t = 7 if lod == 0 else 4
    # trunk (slightly curved)
    tpts = [Vector((lx * (i / steps_t) ** 1.6 + 0.04 * math.sin(i * 1.3),
                    ly * (i / steps_t) ** 1.6, th * i / steps_t)) for i in range(steps_t + 1)]
    t_radii = [rb * (1.45 if i == 0 else (1.0 - 0.42 * (i / steps_t))) for i in range(steps_t + 1)]
    add_tube(mb, tpts, t_radii, sides_t, "mat_bark", u_repeat=2.0, v_scale=0.55, col_fn=bark_col(1.0), level_base=True)

    # roots
    n_roots = spec["roots"] if lod == 0 else min(3, spec["roots"])
    for i in range(n_roots):
        ang = 2 * math.pi * i / n_roots + rng.uniform(-0.25, 0.25)
        d = Vector((math.cos(ang), math.sin(ang), -0.28))
        rlen = rng.uniform(0.65, 1.0)
        branch(Vector((math.cos(ang) * rb * 0.5, math.sin(ang) * rb * 0.5, 0.24 + rng.uniform(-0.04, 0.06))),
               d, rlen, rb * 0.38, rb * 0.07, 5 if lod == 0 else 4, 4 if lod == 0 else 2,
               jitter=0.08, up=-0.04, col_base=0.92, ground=True)

    top = tpts[-1]
    fork_h = spec["fork_h"]
    if lod == 0:
        # main limbs from fork region + secondary branches + twigs
        n_main = 4
        for i in range(n_main):
            ang = 2 * math.pi * i / n_main + rng.uniform(-0.3, 0.3) + 0.4
            z_f = fork_h + 0.55 + 0.75 * (i / (n_main - 1))
            start = Vector((lx * (z_f / th) ** 1.6, ly * (z_f / th) ** 1.6, z_f))
            d = Vector((math.cos(ang) * 0.85, math.sin(ang) * 0.85, rng.uniform(0.55, 0.85))).normalized()
            ln = rng.uniform(1.7, 2.3)
            bpts = branch(start, d, ln, rb * 0.46, rb * 0.17, 6, 6, jitter=0.07, up=0.09)
            bend_tip = bpts[-1]
            for k in range(2):
                sa = ang + (1 if k == 0 else -1) * rng.uniform(0.55, 1.0)
                sd = Vector((math.cos(sa), math.sin(sa), rng.uniform(0.25, 0.6))).normalized()
                sp = bpts[-1] if k == 0 else bpts[len(bpts) * 2 // 3]
                spts = branch(sp, sd, rng.uniform(0.85, 1.25), rb * 0.19, rb * 0.07, 5, 4, jitter=0.09, up=0.08)
                for q in range(2):
                    qa = sa + rng.uniform(-0.9, 0.9)
                    qd = Vector((math.cos(qa) * 0.8, math.sin(qa) * 0.8, rng.uniform(0.2, 0.7))).normalized()
                    origin = spts[-1] if q == 0 else spts[len(spts) // 2]
                    branch(origin, qd, rng.uniform(0.45, 0.7), rb * 0.08, rb * 0.025, 4, 3, jitter=0.10, up=0.05)
        if spec["seed"] == BROADLEAF_SPECS["tree_broadleaf_b"]["seed"]:
            # low fork: a second thick limb splitting from the short trunk
            ang = 1.1 + rng.uniform(-0.2, 0.2)
            d = Vector((math.cos(ang) * 0.8, math.sin(ang) * 0.8, 0.75)).normalized()
            bpts = branch(Vector((lx * 0.7, ly * 0.7, th * 0.78)), d, 2.4, rb * 0.48, rb * 0.16, 6, 6,
                          jitter=0.07, up=0.08)
            for k in range(2):
                sa = ang + (1 if k == 0 else -1) * rng.uniform(0.55, 0.95)
                sd = Vector((math.cos(sa), math.sin(sa), rng.uniform(0.25, 0.55))).normalized()
                sp = bpts[-1] if k == 0 else bpts[len(bpts) * 2 // 3]
                spts = branch(sp, sd, rng.uniform(0.9, 1.3), rb * 0.18, rb * 0.07, 5, 4, jitter=0.09, up=0.07)
                for q in range(2):
                    qa = sa + rng.uniform(-0.9, 0.9)
                    qd = Vector((math.cos(qa) * 0.8, math.sin(qa) * 0.8, rng.uniform(0.2, 0.7))).normalized()
                    branch(spts[-1] if q == 0 else spts[len(spts) // 2], qd, rng.uniform(0.45, 0.7),
                           rb * 0.075, rb * 0.025, 4, 3, jitter=0.10, up=0.05)
    else:
        for i in range(3):
            ang = 2 * math.pi * i / 3 + rng.uniform(-0.3, 0.3) + 0.4
            z_f = fork_h + 0.7 + 0.55 * i
            start = Vector((lx * (z_f / th) ** 1.6, ly * (z_f / th) ** 1.6, z_f))
            d = Vector((math.cos(ang) * 0.85, math.sin(ang) * 0.85, rng.uniform(0.55, 0.85))).normalized()
            bpts = branch(start, d, rng.uniform(1.7, 2.2), rb * 0.42, rb * 0.14, 4, 3, jitter=0.06, up=0.08)
            for k in range(2):
                sa = ang + (1 if k == 0 else -1) * rng.uniform(0.55, 0.9)
                sd = Vector((math.cos(sa), math.sin(sa), rng.uniform(0.25, 0.55))).normalized()
                branch(bpts[-1] if k == 0 else bpts[len(bpts) // 2], sd, rng.uniform(0.8, 1.1),
                       rb * 0.14, rb * 0.05, 3, 2, jitter=0.07, up=0.06)

    # --- canopy cards (leaf_cluster atlas, 2x2 sprigs)
    glow = Vector((lx * 1.15, ly * 1.15, spec["canopy_z"]))
    Rx, Ry, Rz = spec["rx"], spec["ry"], spec["rz"]
    n_cards = spec["cards"] if lod == 0 else spec["cards_l1"]
    nu, nv = (4, 3) if lod == 0 else (2, 2)
    rng_c = random.Random(spec["seed"] + 41)
    for i in range(n_cards):
        zc = -0.34 + 1.34 * ((i + 0.5) / n_cards)
        rxy = math.sqrt(max(0.0, 1 - zc * zc))
        phi = i * 2.39996323 + rng_c.uniform(-0.25, 0.25)
        d = Vector((rxy * math.cos(phi), rxy * math.sin(phi), zc))
        rho = rng_c.uniform(0.58, 1.0) ** 0.75
        center = glow + Vector((d.x * Rx * rho, d.y * Ry * rho, d.z * Rz * rho))
        center += Vector((rng_c.uniform(-0.2, 0.2), rng_c.uniform(-0.2, 0.2), rng_c.uniform(-0.15, 0.15)))
        nrm = Vector((d.x / Rx, d.y / Ry, d.z / Rz)).normalized()
        nrm += Vector((rng_c.uniform(-0.3, 0.3), rng_c.uniform(-0.3, 0.3), rng_c.uniform(-0.25, 0.3)))
        # cards mostly face outward/up but allow some tilt to fill the silhouette
        size = rng_c.uniform(1.15, 1.8) * spec["card_scale"]
        cell = rng_c.randrange(4) if lod == 1 else (i % 4) ^ (1 if rng_c.random() < 0.35 else 0)
        bright = 0.80 + 0.22 * (zc * 0.5 + 0.5) + rng_c.uniform(-0.05, 0.05)
        col = (bright, bright, bright * 0.94)
        add_card(mb, center, nrm, size, nu, nv, cell, "mat_leaf_alpha", col,
                 bend=rng_c.uniform(-0.22, 0.22), twist=rng_c.uniform(-2.8, 2.8))
    return mb


# ============================================================================ PINES
PINE_SPECS = {
    "tree_pine_a": dict(seed=5101, height=9.4, r_base=0.27, r_top=0.045, tiers=13, branches=9,
                        rmax=2.25, z0=1.15, lean=0.25, wind=0.0),
    "tree_pine_b": dict(seed=5202, height=7.6, r_base=0.26, r_top=0.05, tiers=11, branches=8,
                        rmax=2.05, z0=1.25, lean=0.85, wind=0.95),
}


def add_pine_bough(mb: MB, origin, az, R, droop, wmax, segs, mat, rng, col_k=1.0):
    horiz = Vector((math.cos(az), math.sin(az), 0.0))
    side = Vector((-math.sin(az), math.cos(az), 0.0))
    pts = []
    for i in range(segs + 1):
        s = i / segs
        p = origin + horiz * (R * s) + Vector((0, 0, 0.07 * R * math.sin(math.pi * s) - droop * R * s * s))
        pts.append(p)
    ws = []
    for i in range(segs + 1):
        s = i / segs
        w = wmax * (0.22 + 0.78 * math.sin(math.pi * min(1.0, s * 0.86 + 0.10)) ** 0.8)
        ws.append(w)
    L, Rr = [], []
    for i, p in enumerate(pts):
        s = i / segs
        c = (col_k * (0.72 + 0.32 * s), col_k * (0.72 + 0.34 * s), col_k * (0.68 + 0.30 * s))
        L.append(mb.vert(p - side * ws[i], c))
        Rr.append(mb.vert(p + side * ws[i], col_shade(c, 1.04)))
    vbase = rng.uniform(0.0, 1.0)
    for i in range(segs):
        va = vbase + 0.75 * (i / segs)
        vb = vbase + 0.75 * ((i + 1) / segs)
        mb.quad(L[i], Rr[i], Rr[i + 1], L[i + 1], mat, [(0.0, va), (1.0, va), (1.0, vb), (0.0, vb)])
        # needle teeth on both sides
        mid = (pts[i] + pts[i + 1]) * 0.5
        wm = (ws[i] + ws[i + 1]) * 0.5
        s_mid = (i + 0.5) / segs
        c = (col_k * (0.74 + 0.30 * s_mid), col_k * (0.76 + 0.32 * s_mid), col_k * (0.70 + 0.28 * s_mid))
        for sgn, arr, arr2 in ((1.0, Rr, L), (-1.0, L, Rr)):
            tip = mid + side * sgn * (wm * 2.55) + Vector((0, 0, -0.06 * R - 0.03 * wm))
            ti = mb.vert(tip, col_shade(c, 1.02))
            mb.tri(arr[i], arr[i + 1], ti, mat, [(0.8, va), (0.8, vb), (0.55, (va + vb) * 0.5)])


def build_pine(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 700))
    mb = MB()
    H = spec["height"]
    rb, rt = spec["r_base"], spec["r_top"]
    lean = spec["lean"]
    wind = spec["wind"]

    def centre(t):
        z = t * H
        return Vector((lean * t * t, 0.22 * lean * math.sin(math.pi * t), z))

    sides = 8 if lod == 0 else 5
    n_pts = 9 if lod == 0 else 5
    spine = [centre(i / (n_pts - 1)) for i in range(n_pts)]
    radii = []
    for i in range(n_pts):
        t = i / (n_pts - 1)
        r = rb * (1 - 0.80 * t) + rt * t
        if i == 0:
            r *= 1.5
        radii.append(r)

    def bark_col(tf, j, p):
        k = 0.84 + 0.12 * (p.z / H) + 0.05 * math.sin(j * 2.3 + p.z * 3.1)
        return (k, k * 0.97, k * 0.94)

    add_tube(mb, spine, radii, sides, "mat_bark", u_repeat=1.5, v_scale=0.55, col_fn=bark_col, level_base=True)

    tiers = spec["tiers"] if lod == 0 else 7
    branches = spec["branches"] if lod == 0 else 6
    segs = 4 if lod == 0 else 2
    z0 = spec["z0"]
    for k in range(tiers):
        tk = k / max(1, tiers - 1)
        z = z0 + (H - z0 - 0.45) * tk
        tt = z / H
        c = centre(tt)
        # cone radius decreasing with height
        Rk = spec["rmax"] * (0.96 - 0.86 * tk) + 0.22
        az_off = k * 1.13 + rng.uniform(-0.15, 0.15)
        for b in range(branches):
            az = az_off + 2 * math.pi * b / branches + rng.uniform(-0.12, 0.12)
            R = Rk * rng.uniform(0.84, 1.10)
            if wind:
                R *= 1.0 + 0.42 * math.cos(az) * (0.4 + 0.6 * tk) - 0.18 * max(0.0, -math.cos(az))
            droop = rng.uniform(0.14, 0.26) + 0.08 * (1 - tk)
            wmax = (0.14 + 0.075 * R) * (0.92 if lod == 0 else 1.22)
            origin = c + Vector((math.cos(az) * 0.06, math.sin(az) * 0.06, 0))
            add_pine_bough(mb, origin, az, R, droop, wmax, segs, "mat_leaf", rng,
                           col_k=rng.uniform(0.86, 1.04) * (0.88 + 0.16 * tk))
    # top spire: small upright boughs
    top = centre(1.0)
    n_top = 5 if lod == 0 else 3
    for i in range(n_top):
        az = 2 * math.pi * i / n_top + rng.uniform(-0.2, 0.2)
        origin = top + Vector((0, 0, -0.35))
        R = 0.62 if i % 2 == 0 else 0.48
        horiz = Vector((math.cos(az), math.sin(az), 0.0))
        side = Vector((-math.sin(az), math.cos(az), 0.0))
        pts = [origin, origin + horiz * (R * 0.5) + Vector((0, 0, 0.20)), origin + horiz * R + Vector((0, 0, 0.42))]
        ws = [0.07, 0.13, 0.03]
        L = [mb.vert(pts[i] - side * ws[i], (0.95, 0.95, 0.9)) for i in range(3)]
        Rr = [mb.vert(pts[i] + side * ws[i], (1.0, 1.0, 0.95)) for i in range(3)]
        for i in range(2):
            mb.quad(L[i], Rr[i], Rr[i + 1], L[i + 1], "mat_leaf",
                    [(0.0, 0.2 * i), (1.0, 0.2 * i), (1.0, 0.2 * (i + 1)), (0.0, 0.2 * (i + 1))])
    return mb


# ============================================================================ DEAD TREES
DEAD_SPECS = {
    "tree_dead_a": dict(seed=6101, height=4.9, r_base=0.25, lean=(0.35, 0.12), roots=3, arms=5, twist=0.6),
    "tree_dead_b": dict(seed=6202, height=3.2, r_base=0.30, lean=(-0.4, 0.2), roots=4, arms=4, twist=0.9),
}


def build_dead(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 300))
    mb = MB()
    H = spec["height"]
    rb = spec["r_base"]
    lx, ly = spec["lean"]

    def bark_col(tf, j, p):
        k = (0.80 + 0.18 * tf) * (0.82 + 0.22 * min(1.0, p.z / 2.2)) + 0.05 * math.sin(j * 2.7 + p.z * 4.0)
        return (k, k * 0.97, k * 0.93)

    def gnarled(start, direction, length, r0, r1, sides, steps, jitter, up, twist=1.0, ground=False):
        d = Vector(direction).normalized()
        pts = [Vector(start)]
        step = length / steps
        ph = rng.uniform(0, 6.28)
        for i in range(steps):
            t = (i + 1) / steps
            side_sw = Vector((math.sin(ph + t * 4.0 * twist), math.cos(ph * 1.3 + t * 3.4 * twist), 0)) * jitter
            jv = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter * 0.55
            d = (d + side_sw + jv + Vector((0, 0, up))).normalized()
            pts.append(pts[-1] + d * step)
        radii = [r0 + (r1 - r0) * ((i / steps) ** 0.8) for i in range(steps + 1)]
        if ground:
            for i, p in enumerate(pts):
                p.z = max(p.z, radii[i] * 1.02 + 0.01)
        add_tube(mb, pts, radii, sides, "mat_bark", u_repeat=1.0, v_scale=0.8, col_fn=bark_col)
        return pts

    sides_t = 8 if lod == 0 else 5
    steps_t = 7 if lod == 0 else 4
    tpts = [Vector((lx * (i / steps_t) ** 1.5 + 0.12 * (math.sin(i * 1.7 + spec["seed"]) - math.sin(spec["seed"])),
                    ly * (i / steps_t) ** 1.5 + 0.10 * (math.cos(i * 1.3) - 1.0), H * i / steps_t))
            for i in range(steps_t + 1)]
    t_radii = [rb * (1.55 if i == 0 else (1.0 - 0.62 * (i / steps_t) ** 0.9)) for i in range(steps_t + 1)]
    add_tube(mb, tpts, t_radii, sides_t, "mat_bark", u_repeat=1.5, v_scale=0.6, col_fn=bark_col, level_base=True)
    # broken top stub
    if lod == 0:
        gnarled(tpts[-1], (0.3, -0.2, 0.9), 0.55, t_radii[-1], 0.02, 6, 2, 0.05, 0.02)

    # roots
    n_roots = spec["roots"] if lod == 0 else min(2, spec["roots"])
    for i in range(n_roots):
        ang = 2 * math.pi * i / n_roots + rng.uniform(-0.35, 0.35) + 0.3
        d = Vector((math.cos(ang), math.sin(ang), -0.35))
        gnarled(Vector((math.cos(ang) * rb * 0.45, math.sin(ang) * rb * 0.45, 0.24 + rng.uniform(-0.02, 0.08))),
                d, rng.uniform(0.55, 0.95), rb * 0.42, rb * 0.06, 5 if lod == 0 else 4, 3 if lod == 0 else 2,
                0.11, 0.0, 0.8, ground=True)

    # gnarled arms
    n_arms = spec["arms"] if lod == 0 else min(3, spec["arms"])
    for i in range(n_arms):
        ang = 2 * math.pi * i / n_arms + rng.uniform(-0.35, 0.35) + 1.1
        zf = H * (0.42 + 0.50 * (i / max(1, n_arms - 1)))
        idx = min(steps_t, max(1, int(round(zf / H * steps_t))))
        start = tpts[idx]
        d = Vector((math.cos(ang) * 0.9, math.sin(ang) * 0.9, rng.uniform(0.15, 0.65))).normalized()
        ln = rng.uniform(1.35, 2.15) * (0.75 + 0.35 * H / 5.0)
        r0 = rb * rng.uniform(0.36, 0.5)
        apts = gnarled(start, d, ln, r0, r0 * 0.22, 6 if lod == 0 else 4, 5 if lod == 0 else 3,
                       rng.uniform(0.22, 0.38), rng.uniform(0.02, 0.14), spec["twist"])
        if lod == 0:
            for k in range(2):
                sa = ang + (1 if k == 0 else -1) * rng.uniform(0.6, 1.2)
                sd = Vector((math.cos(sa) * 0.85, math.sin(sa) * 0.85, rng.uniform(0.05, 0.6))).normalized()
                sp = apts[-1] if k == 0 else apts[len(apts) * 2 // 3]
                gnarled(sp, sd, rng.uniform(0.55, 0.95), r0 * 0.34, r0 * 0.06, 4, 3, 0.26, rng.uniform(-0.04, 0.12),
                        spec["twist"] * 1.2)
    return mb


# ============================================================================ FERNS / BUSHES
def build_fern(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 100))
    mb = MB()
    kind = spec["kind"]
    if kind == "frond":
        # small central crown so the fern touches the ground at y = 0
        add_tube(mb, [Vector((0, 0, 0.0)), Vector((0, 0, 0.055)), Vector((0, 0, 0.11))],
                 [0.045, 0.036, 0.022], 5, "mat_leaf", u_repeat=1.0, v_scale=1.5,
                 col_fn=lambda tf, j, p: (0.78, 0.82, 0.72), level_base=True)
        n_fronds = spec["fronds"] if lod == 0 else 4
        pairs = spec["pairs"] if lod == 0 else 7
        steps = 6 if lod == 0 else 3
        for f in range(n_fronds):
            rf = random.Random(spec["seed"] * 13 + f * 17 + lod * 1000)
            az = 2 * math.pi * f / spec["fronds"] + rf.uniform(-0.25, 0.25)
            e0 = math.radians(rf.uniform(50, 74))
            e1 = -math.radians(rf.uniform(4, 34))
            Lf = spec["len"] * rf.uniform(0.82, 1.12)
            p = Vector((math.cos(az) * 0.04, math.sin(az) * 0.04, 0.04))
            pts = [p.copy()]
            for i in range(1, steps + 1):
                tt = i / steps
                el = e0 + (e1 - e0) * (tt ** 1.25)
                d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
                p = p + d * (Lf / steps)
                pts.append(p.copy())
            # rachis as thin ribbon
            side_h = Vector((-math.sin(az), math.cos(az), 0.0))
            fk = rf.uniform(0.88, 1.05)
            centers = pts[:]
            halfw = [0.014 * (1 - 0.75 * i / steps) + 0.003 for i in range(steps + 1)]
            add_strip(mb, centers, [side_h] * len(pts), halfw, "mat_leaf", v0=rf.uniform(0, 1),
                      v_len=Lf * 0.5, cols=[(fk * (0.8 + 0.25 * i / steps),) * 2 + (fk * 0.82,)
                                            for i in range(steps + 1)])
            for j in range(pairs):
                tt = 0.16 + 0.82 * (j / max(1, pairs - 1)) ** 0.95
                pos, tang = sample_polyline(pts, tt)
                prof = 0.22 + 0.78 * math.sin(math.pi * (tt * 0.88 + 0.06)) ** 0.8
                ll = spec["lmax"] * prof * rf.uniform(0.88, 1.06)
                for sgn in (1.0, -1.0):
                    ld = (tang * 0.35 + side_h * sgn * 0.95 + Vector((0, 0, -0.18))).normalized()
                    ls = ld.cross(Vector((0, 0, 1)))
                    ls = ls.normalized() if ls.length > 1e-4 else side_h
                    base = pos + side_h * sgn * 0.01
                    ck = fk * (0.82 + 0.24 * tt)
                    if lod == 0:
                        centers = [base + ld * (ll * s) + Vector((0, 0, -0.16 * ll * s * s)) for s in (0.0, 0.5, 1.0)]
                        hw = [0.20 * ll, 0.17 * ll, 0.012 * ll]
                        add_strip(mb, centers, [ls] * 3, hw, "mat_leaf", v0=rf.uniform(0, 1), v_len=0.35 + ll,
                                  cols=[(ck * 0.85,) * 3, (ck,) * 3, (ck * 1.04, ck * 1.04, ck * 0.98)])
                    else:
                        centers = [base, base + ld * ll + Vector((0, 0, -0.16 * ll))]
                        add_strip(mb, centers, [ls] * 2, [0.20 * ll, 0.02 * ll], "mat_leaf",
                                  v0=rf.uniform(0, 1), v_len=0.4 + ll, cols=[(ck * 0.85,) * 3, (ck * 1.02,) * 3])
        return mb

    # broad-leaf shrub
    n_leaves = spec["leaves"] if lod == 0 else 14
    stems = 4 if lod == 0 else 2
    rl = random.Random(spec["seed"] + (0 if lod == 0 else 333))
    for s in range(stems):
        az = 2 * math.pi * s / stems + rl.uniform(-0.4, 0.4)
        tilt = rl.uniform(0.25, 0.55)
        ln = spec["stem_len"] * rl.uniform(0.85, 1.1)
        d = Vector((math.cos(az) * math.sin(tilt), math.sin(az) * math.sin(tilt), math.cos(tilt)))
        sp = [Vector((math.cos(az) * 0.03, math.sin(az) * 0.03, 0.0))]
        for i in range(3):
            sp.append(sp[-1] + (d + Vector((0, 0, 0.15 * i))).normalized() * (ln / 3))
        add_tube(mb, sp, [0.022, 0.018, 0.013, 0.007], 4 if lod == 0 else 3, "mat_leaf",
                 v_scale=0.5, col_fn=lambda tf, j, p: (0.82, 0.86, 0.76))
    for i in range(n_leaves):
        az = rl.uniform(0, 2 * math.pi)
        el = rl.uniform(0.15, 0.95)
        ll = spec["lmax"] * rl.uniform(0.78, 1.18)
        base = Vector((math.cos(az) * 0.10 * (1 - math.sin(el) * 0.4), math.sin(az) * 0.10, 0.12 + rl.uniform(0.0, 0.55)))
        ld = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el) + 0.25)).normalized()
        ls = ld.cross(Vector((0, 0, 1)))
        ls = ls.normalized() if ls.length > 1e-4 else Vector((1, 0, 0))
        ck = rl.uniform(0.84, 1.04)
        if lod == 0:
            ss = [0.0, 0.34, 0.68, 1.0]
            hw_p = [0.15, 0.30, 0.24, 0.02]
            centers = [base + ld * (ll * s) + Vector((0, 0, -0.24 * ll * s * s)) for s in ss]
            add_strip(mb, centers, [ls] * 4, [w * ll for w in hw_p], "mat_leaf",
                      v0=rl.uniform(0, 1), v_len=0.45 + ll * 0.8,
                      cols=[(ck * (0.82 + 0.22 * s),) * 3 for s in ss])
        else:
            centers = [base, base + ld * ll + Vector((0, 0, -0.24 * ll))]
            add_strip(mb, centers, [ls] * 2, [0.28 * ll, 0.02 * ll], "mat_leaf",
                      v0=rl.uniform(0, 1), v_len=0.4 + ll, cols=[(ck * 0.85,) * 3, (ck,) * 3])
    return mb


# ============================================================================ GRASS CLUMPS
def build_grass(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 50))
    mb = MB()
    n_blades = spec["blades"] if lod == 0 else 12
    segs = spec["segs"] if lod == 0 else 2
    for b in range(n_blades):
        rb_ = random.Random(spec["seed"] * 7 + b * 13 + lod * 500)
        az = rb_.uniform(0, 2 * math.pi)
        rad = rb_.uniform(0.01, spec["spread"])
        base = Vector((math.cos(az) * rad, math.sin(az) * rad, 0.0))
        h = spec["height"] * rb_.uniform(0.6, 1.12)
        lean = rb_.uniform(0.12, 0.55)
        w = spec["width"] * rb_.uniform(0.7, 1.15)
        # blade spine: start near-vertical, arch outward with height
        out = Vector((math.cos(az), math.sin(az), 0.0))
        side = Vector((-math.sin(az), math.cos(az), 0.0))
        centers = []
        widths = []
        for i in range(segs + 1):
            s = i / segs
            p = base + out * (lean * h * s * s) + Vector((0, 0, h * (s - 0.22 * lean * s * s)))
            centers.append(p)
            widths.append(w * (1.0 - 0.88 * s ** 1.6) * (0.75 + 0.35 * math.sin(math.pi * min(1, s * 1.2 + 0.2))))
        ck = rb_.uniform(0.88, 1.08)
        cols = []
        for i in range(segs + 1):
            s = i / segs
            k = ck * (0.58 + 0.55 * s ** 0.8)
            cols.append((k * 0.92, k, k * 0.82))
        add_strip(mb, centers, [side] * (segs + 1), widths, "mat_grass", v0=0.0, v_len=1.0, cols=cols)
    if spec.get("seeds") and lod == 0:
        for k in range(spec["seeds"]):
            rb_ = random.Random(spec["seed"] * 11 + k * 5)
            az = rb_.uniform(0, 2 * math.pi)
            out = Vector((math.cos(az), math.sin(az), 0.0))
            h = spec["height"] * rb_.uniform(1.05, 1.3)
            base = out * rb_.uniform(0.0, spec["spread"] * 0.5)
            stem = [base, base + out * (0.10 * h) + Vector((0, 0, h * 0.55)), base + out * (0.24 * h) + Vector((0, 0, h))]
            w = 0.008
            add_strip(mb, stem, [Vector((-math.sin(az), math.cos(az), 0))] * 3, [w, w, w * 0.6], "mat_grass",
                      cols=[(0.75, 0.82, 0.62), (0.92, 0.95, 0.72), (1.0, 0.98, 0.75)])
            # seed head (small diamond quad)
            tip = stem[-1]
            sh = Vector((0.045, 0.0, 0.0)).rotate(Quaternion(out, 0))
            l = tip - out * 0.01
            r = tip + out * 0.01
            r2 = tip + out * 0.085 + Vector((0, 0, -0.02))
            side_v = Vector((-math.sin(az), math.cos(az), 0)) * 0.022
            a = mb.vert(tip + side_v, (1.0, 0.96, 0.72))
            b_ = mb.vert(tip - side_v, (0.88, 0.88, 0.64))
            c_ = mb.vert(r2 + side_v * 0.3, (0.94, 0.90, 0.68))
            d_ = mb.vert(r2 - side_v * 0.3, (0.82, 0.82, 0.60))
            mb.quad(a, b_, d_, c_, "mat_grass", [(0, 0.9), (1, 0.9), (1, 1), (0, 1)])
    return mb


GRASS_SPECS = {
    "grass_clump_a": dict(seed=7101, blades=34, segs=4, height=0.52, width=0.038, spread=0.15, seeds=0),
    "grass_clump_b": dict(seed=7202, blades=20, segs=4, height=0.78, width=0.062, spread=0.17, seeds=8),
}


# ============================================================================ ROCKS
def add_rock(mb: MB, seed, radius, subdiv, scale=(1.0, 1.0, 0.78), rough=0.30, freq=1.45,
             pos=(0.0, 0.0, 0.0), rot_z=0.0, flatten=0.22, planes=3, base_col=0.95, uv_scale=0.42,
             mat="mat_rock", moss_top=None, ridged=True):
    rng = random.Random(seed * 7919 + 13)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    off = Vector((seed * 1.731 + 0.37, seed * 0.917 + 1.1, seed * 2.33 + 0.5))
    cut_normals = []
    for _ in range(planes):
        n = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.8, 0.8)))
        if n.length < 1e-3:
            n = Vector((1, 0, 0))
        cut_normals.append((n.normalized(), rng.uniform(0.60, 0.88)))
    for v in bm.verts:
        p = v.co.normalized()
        n1 = noise.noise(p * freq + off)
        n2 = noise.noise(p * (freq * 2.5) + off * 1.7)
        n3 = noise.noise(p * (freq * 0.55) + off * 0.53)
        ridge = (1.0 - abs(noise.noise(p * (freq * 1.6) + off * 2.3)) * 1.8) if ridged else 0.0
        disp = 1.0 + rough * (1.55 * n1 + 0.55 * n2 + 1.05 * n3) + rough * 0.42 * ridge
        v.co = p * (disp * radius)
    for n, d in cut_normals:
        dd = d * radius
        for v in bm.verts:
            k = v.co.dot(n) - dd
            if k > 0:
                v.co -= n * k
    cz, sz = math.cos(rot_z), math.sin(rot_z)
    zfloor = -0.30 * radius * scale[2]
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
        if v.co.z < zfloor:
            v.co.z = zfloor + (v.co.z - zfloor) * (1.0 - flatten)
        x, y = v.co.x, v.co.y
        v.co.x = x * cz - y * sz
        v.co.y = x * sz + y * cz
    minz = min(v.co.z for v in bm.verts)
    offset = Vector((pos[0], pos[1], pos[2] - minz))
    zrange = max(1e-4, max(v.co.z for v in bm.verts) - minz)
    start_face = len(mb.f)
    vmap = {}
    for v in bm.verts:
        wp = v.co + offset
        zn = (v.co.z - minz) / zrange
        k = base_col * (0.74 + 0.18 * zn + 0.10 * noise.noise(wp * 1.3 + off) + 0.06)
        c = (max(0.35, min(1.1, k)), max(0.35, min(1.1, k * 0.99)), max(0.35, min(1.1, k * 0.96)))
        vmap[v.index] = mb.vert(wp, c)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        ids = [vmap[v.index] for v in f.verts]
        matname = mat
        if moss_top is not None:
            if f.normal.z > 0.42 and (f.calc_center_median().z + offset.z - pos[2]) > moss_top[0]:
                matname = moss_top[1]
        mb.face(ids, matname, [(0.0, 0.0)] * len(ids))
    uv_box_faces(mb, start_face, len(mb.f), uv_scale, offset=(pos[0] * 0.15, pos[1] * 0.15))
    bm.free()


def build_boulder(spec, lod):
    mb = MB()
    subdiv = spec["subdiv"] if lod == 0 else spec["subdiv"] - 1
    add_rock(mb, spec["seed"], spec["radius"], max(1, subdiv), scale=spec["scale"], rough=spec["rough"],
             freq=spec["freq"], planes=spec["planes"], rot_z=spec["rot"], base_col=0.96)
    # small companion stone for a more natural silhouette
    if lod == 0:
        add_rock(mb, spec["seed"] + 17, spec["radius"] * 0.32, 3, scale=(1.1, 0.9, 0.7), rough=0.28,
                 pos=(spec["radius"] * 0.85, -spec["radius"] * 0.45, 0.0), rot_z=1.2, planes=2, base_col=0.92)
    return mb


BOULDER_SPECS = {
    "rock_boulder_a": dict(seed=8101, radius=0.95, subdiv=4, scale=(1.25, 1.0, 0.86), rough=0.26, freq=1.35,
                           planes=3, rot=0.3),
    "rock_boulder_b": dict(seed=8202, radius=0.78, subdiv=4, scale=(1.05, 0.92, 1.05), rough=0.24, freq=1.5,
                           planes=4, rot=1.1),
}


def build_rock_cluster(lod):
    mb = MB()
    if lod == 0:
        rocks = [
            (8301, 1.05, 4, (1.15, 0.95, 0.82), 0.0, 0.0, 0.2, "mat_rock"),
            (8302, 0.78, 3, (0.95, 1.05, 0.80), 1.15, 0.35, 1.1, "mat_rock"),
            (8303, 0.62, 3, (1.10, 0.90, 0.85), -0.95, 0.55, 2.0, "mat_rock"),
            (8304, 0.50, 3, (1.0, 1.0, 0.9), 0.25, -1.05, 0.6, "mat_rock"),
            (8305, 0.44, 3, (1.2, 0.85, 0.7), -0.45, -0.72, 2.7, "mat_rock"),
            (8306, 0.34, 3, (1.0, 1.0, 0.8), 0.95, 1.05, 1.5, "mat_rock"),
            (8307, 0.26, 2, (1.0, 1.0, 0.8), -1.35, -0.15, 0.9, "mat_rock"),
        ]
    else:
        rocks = [
            (8301, 1.05, 3, (1.15, 0.95, 0.82), 0.0, 0.0, 0.2, "mat_rock"),
            (8302, 0.78, 2, (0.95, 1.05, 0.80), 1.15, 0.35, 1.1, "mat_rock"),
            (8303, 0.62, 2, (1.10, 0.90, 0.85), -0.95, 0.55, 2.0, "mat_rock"),
            (8304, 0.50, 2, (1.0, 1.0, 0.9), 0.25, -1.05, 0.6, "mat_rock"),
            (8305, 0.44, 2, (1.2, 0.85, 0.7), -0.45, -0.72, 2.7, "mat_rock"),
            (8306, 0.34, 2, (1.0, 1.0, 0.8), 0.95, 1.05, 1.5, "mat_rock"),
        ]
    for (seed, rad, sub, sc, px, py, rz, mat) in rocks:
        add_rock(mb, seed, rad, sub, scale=sc, rough=0.27, freq=1.4, pos=(px, py, 0.0), rot_z=rz,
                 planes=3, base_col=0.95)
    return mb


def build_cliff_slab(lod):
    mb = MB()
    cuts = 11 if lod == 0 else 5
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    W, D, H = 4.4, 2.0, 2.9
    off = Vector((3.1, 1.7, 0.9))
    for v in bm.verts:
        px, py, pz = v.co.x, v.co.y, v.co.z * 0.5 + 0.5  # px,py in [-1,1], pz in 0..1
        n1 = noise.noise(Vector((px * 1.2, py * 0.9, pz * 1.1)) + off)
        n2 = noise.noise(Vector((px * 3.6, py * 3.0, pz * 3.4)) + off * 1.9)
        ridge = 1.0 - abs(noise.noise(Vector((px * 1.0, py * 0.8, pz * 2.0)) + off * 0.7)) * 1.8
        # silhouette: uneven jagged crest, sloping shoulders, wider base, bulging front face
        hprof = 0.70 + 0.24 * math.cos((px + 0.15) * 0.9) + 0.24 * n1 + 0.12 * n2 + 0.09 * ridge
        taper = 1.0 - 0.28 * pz + 0.20 * n1 + 0.08 * n2
        x = px * W * 0.5 * taper + 0.20 * math.sin(pz * 3.1 + px * 1.2) + 0.08 * n2
        strata = 0.10 * math.tanh(3.0 * math.sin(pz * 8.0 + 0.5 * px + 0.4))
        bulge = 0.18 * math.sin(pz * 5.5 + px * 1.5 + 0.4) + 0.16 * n1 + 0.10 * n2 + strata
        y = py * D * 0.5 * taper * (0.78 + 0.22 * (1 - pz * 0.5))
        if py < 0:
            y -= 0.26 * math.sin(math.pi * min(1.0, pz * 1.12)) + bulge * 0.62
        else:
            y += 0.10 * bulge
        z = pz * H * hprof
        if pz > 0.70:
            z += ((pz - 0.70) / 0.30) * H * (0.26 * n1 + 0.12 * ridge + 0.05 * n2)
        v.co = Vector((x, y, z))
    minz = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= minz
    q = Quaternion(Vector((0, 0, 1)), 0.16)
    for v in bm.verts:
        v.co = q @ v.co
    zmax = max(v.co.z for v in bm.verts)
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    ox, oy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
    for v in bm.verts:
        v.co.x -= ox
        v.co.y -= oy
    bm.normal_update()
    start_face = len(mb.f)
    vmap = {}
    for v in bm.verts:
        zn = v.co.z / max(zmax, 1e-4)
        k = 0.82 + 0.18 * zn + 0.06 * noise.noise(v.co * 0.8 + off)
        k = max(0.4, min(1.1, k))
        c = (k, k * 0.99, k * 0.96)
        vmap[v.index] = mb.vert(v.co, c)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        ids = [vmap[v.index] for v in f.verts]
        matname = "mat_rock_moss" if (f.normal.z > 0.45 and f.calc_center_median().z > zmax * 0.55) else "mat_rock"
        mb.face(ids, matname, [(0.0, 0.0)] * len(ids))
    uv_box_faces(mb, start_face, len(mb.f), 0.32)
    bm.free()
    return mb


# ============================================================================ DRIFTWOOD
def build_driftwood(spec, lod):
    rng = random.Random(spec["seed"] + (0 if lod == 0 else 200))
    mb = MB()
    r0 = spec["r"]
    sides = 8 if lod == 0 else 5
    n = 12 if lod == 0 else 5
    L = spec["len"]

    def bark_col(base=1.0):
        def fn(tf, j, p):
            k = base * (0.78 + 0.20 * tf + 0.10 * math.sin(j * 2.3 + p.x * 2.2)) * (0.78 + 0.22 * min(1.0, p.z / 0.4))
            return (min(1.1, k), min(1.1, k * 0.98), min(1.1, k * 0.94))
        return fn

    # main log lying along X, slightly curved, resting on ground
    pts = []
    radii = []
    for i in range(n + 1):
        t = i / n
        x = (t - 0.5) * L
        y = 0.16 * math.sin(t * math.pi * 1.2 + 0.4) * (L / 2.0)
        r = r0 * (1.0 - 0.32 * t) * (1.0 + 0.20 * math.exp(-((t - 0.32) / 0.07) ** 2)) \
            * (1.0 - 0.14 * math.exp(-((t - 0.68) / 0.05) ** 2))
        radii.append(r)
        pts.append(Vector((x, y, r * 0.92 + 0.02)))
    add_tube(mb, pts, radii, sides, "mat_bark", u_repeat=1.5, v_scale=1.0, col_fn=bark_col(0.95))

    # broken stubs
    stubs = spec["stubs"] if lod == 0 else spec["stubs"][:1]
    for (ti, az, el, ln, rr) in stubs:
        idx = min(n, max(0, int(round(ti * n))))
        base = pts[idx] + Vector((0, 0, radii[idx] * 0.5))
        d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))).normalized()
        steps = 4 if lod == 0 else 2
        sp = [base]
        dd = d
        for i in range(steps):
            dd = (dd + Vector((rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), 0.05))).normalized()
            sp.append(sp[-1] + dd * (ln / steps))
        sr = [radii[idx] * rr * (1 - 0.72 * i / steps) + 0.012 for i in range(steps + 1)]
        add_tube(mb, sp, sr, 6 if lod == 0 else 4, "mat_bark", u_repeat=1.0, v_scale=1.0, col_fn=bark_col(0.90))
    # root snag / fork at one end
    if lod == 0:
        for k in range(spec["fork"]):
            base = pts[0] + Vector((0.05, 0.04 * (k - 0.5), 0.0))
            az = math.pi + (k - 0.5) * 1.0 + rng.uniform(-0.2, 0.2)
            d = Vector((math.cos(az) * 0.8, math.sin(az) * 0.8, 0.35 + rng.uniform(-0.15, 0.25))).normalized()
            sp = [base]
            dd = d
            for i in range(4):
                dd = (dd + Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(-0.02, 0.12)))).normalized()
                sp.append(sp[-1] + dd * (0.19 * L / 2.9))
            sr = [radii[0] * 0.50 * (1 - 0.72 * i / 4) + 0.012 for i in range(5)]
            for i, p in enumerate(sp):
                p.z = max(p.z, sr[i] * 1.02 + 0.01)
            add_tube(mb, sp, sr, 5, "mat_bark", u_repeat=1.0, v_scale=1.0, col_fn=bark_col(0.88))
    return mb


DRIFT_SPECS = {
    "prop_driftwood_a": dict(seed=10101, len=3.2, r=0.20, fork=3,
                             stubs=[(0.34, 1.2, 0.95, 0.62, 0.55), (0.66, -2.1, -0.15, 0.42, 0.42),
                                    (0.82, 0.8, 0.6, 0.32, 0.35)]),
    "prop_driftwood_b": dict(seed=10202, len=1.75, r=0.27, fork=4,
                             stubs=[(0.30, 2.3, 1.0, 0.58, 0.50), (0.62, -1.0, 0.5, 0.38, 0.4)]),
}


# ============================================================================ SHELLS
def build_shell(spec, lod):
    mb = MB()
    if spec["kind"] == "conch":
        n = 24
        sides = 8
        spine = []
        radii = []
        for i in range(n + 1):
            t = i / n
            ang = t * 2 * math.pi * 2.9
            rh = 0.050 * (1 - t) ** 1.25 + 0.004
            ax = t * 0.20
            c = Vector((math.cos(ang) * rh, math.sin(ang) * rh, ax))
            spine.append(c)
            radii.append(0.009 + 0.060 * (t ** 1.55))
        # lay the conch on its side: rotate so the axis is horizontal and shift to ground
        q = Quaternion(Vector((0, 1, 0)), math.radians(78)) @ Quaternion(Vector((1, 0, 0)), 0.35)
        spine = [q @ p for p in spine]
        minz = min(p.z for p in spine)
        for p in spine:
            p.z -= minz
        # lift by about the max tube radius so the body sits on the ground
        lift = max(radii) * 0.72
        spine = [p + Vector((0, 0, lift)) for p in spine]
        cx = sum(p.x for p in spine) / len(spine)
        cy = sum(p.y for p in spine) / len(spine)
        spine = [p - Vector((cx, cy, 0.0)) for p in spine]
        add_tube(mb, spine, radii, sides, "mat_shell", u_repeat=1.0, v_scale=3.5,
                 col_fn=lambda tf, j, p: (0.86 + 0.16 * tf + 0.05 * math.sin(j * 2.1 + tf * 30),) * 3)
        minz = min(v[2] for v in mb.v)
        xs = [v[0] for v in mb.v]
        ys = [v[1] for v in mb.v]
        ox, oy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
        for i, (x, y, z) in enumerate(mb.v):
            mb.v[i] = (x - ox, y - oy, z - minz)
    else:
        # scallop: closed fan shell with radial ribs
        th_max = 1.18
        nt = 18
        nr = 4
        R = 0.125
        ribs = 7.5
        thick = 0.018

        def surf(rn, th, back=False):
            x = R * rn * math.sin(th)
            y = R * (rn * math.cos(th) - 0.34)
            dome = 0.044 * math.sin(math.pi * min(1.0, rn * 0.95)) ** 0.85 * (0.55 + 0.45 * math.cos(th))
            rib = 0.0065 * math.cos(th * ribs * 2.0) * (rn ** 1.4)
            edge_curl = 0.010 * rn ** 3
            z = dome + rib - edge_curl
            if back:
                z -= thick * (0.55 + 0.45 * math.cos(th)) * max(0.0, 1.0 - rn ** 3)
            return Vector((x, y, z))

        apex_f = mb.vert(surf(0.0, 0.0, False), (0.95, 0.95, 0.94))
        apex_b = mb.vert(surf(0.0, 0.0, True), (0.80, 0.80, 0.78))
        rings_f = []
        for i in range(1, nr + 1):
            rn = (i / nr) ** 0.85
            rf = []
            for j in range(nt + 1):
                th = -th_max + 2 * th_max * j / nt
                ck = 0.86 + 0.10 * math.cos(th * ribs * 2.0) + 0.06 * rn
                rf.append(mb.vert(surf(rn, th, False), (ck, ck * 0.98, ck * 0.95)))
            rings_f.append(rf)
        # back rings for r < 1 (nr-1 rings), then the back rim ring at r = 1
        rings_b = []
        for i in range(1, nr):
            rn = (i / nr) ** 0.85
            rb_ = []
            for j in range(nt + 1):
                th = -th_max + 2 * th_max * j / nt
                ck = 0.86 + 0.10 * math.cos(th * ribs * 2.0) + 0.06 * rn
                rb_.append(mb.vert(surf(rn, th, True), (ck * 0.78, ck * 0.78, ck * 0.76)))
            rings_b.append(rb_)
        rim_f = rings_f[-1]
        rim_b = []
        for j in range(nt + 1):
            th = -th_max + 2 * th_max * j / nt
            p = surf(1.0, th, False) + Vector((0, 0, -thick * 0.25))
            rim_b.append(mb.vert(p, (0.72, 0.72, 0.70)))
        back_rings = rings_b + [rim_b]
        uv = lambda j, i: (0.5 + 0.45 * (j / nt - 0.5) * 2 * (i / nr), 0.1 + 0.8 * (i / nr))
        for j in range(nt):
            mb.tri(apex_f, rings_f[0][j], rings_f[0][j + 1], "mat_shell", [uv(j + 0.5, 0), uv(j, 1), uv(j + 1, 1)])
            mb.tri(apex_b, back_rings[0][j + 1], back_rings[0][j], "mat_shell", [uv(j + 0.5, 0), uv(j + 1, 1), uv(j, 1)])
        for i in range(nr - 1):
            for j in range(nt):
                mb.quad(rings_f[i][j], rings_f[i + 1][j], rings_f[i + 1][j + 1], rings_f[i][j + 1], "mat_shell",
                        [uv(j, i + 1), uv(j, i + 2), uv(j + 1, i + 2), uv(j + 1, i + 1)])
                mb.quad(back_rings[i][j], back_rings[i][j + 1], back_rings[i + 1][j + 1], back_rings[i + 1][j],
                        "mat_shell", [uv(j, i + 1), uv(j + 1, i + 1), uv(j + 1, i + 2), uv(j, i + 2)])
        # rim: stitch front outer ring to back rim ring
        for j in range(nt):
            mb.quad(rim_f[j], rim_f[j + 1], rim_b[j + 1], rim_b[j], "mat_shell",
                    [uv(j, nr), uv(j + 1, nr), uv(j + 1, nr), uv(j, nr)])
        # side walls at theta = -th_max and +th_max to close the fan
        front_rings = [[apex_f] * (nt + 1)] + rings_f
        back_rings_full = [[apex_b] * (nt + 1)] + rings_b + [rim_b]
        for j in (0, nt):
            for k in range(nr):
                mb.quad(front_rings[k][j], back_rings_full[k][j], back_rings_full[k + 1][j], front_rings[k + 1][j],
                        "mat_shell", [uv(j, k), uv(j, k), uv(j, k + 1), uv(j, k + 1)])
        # drop to ground and centre
        minz = min(mb.v[i][2] for i in range(len(mb.v)))
        cx = sum(v[0] for v in mb.v) / len(mb.v)
        cy = sum(v[1] for v in mb.v) / len(mb.v)
        for i in range(len(mb.v)):
            x, y, z = mb.v[i]
            mb.v[i] = (x - cx, y - cy, z - minz)
    return mb


SHELL_SPECS = {"prop_shell_a": dict(kind="conch"), "prop_shell_b": dict(kind="scallop")}


# ============================================================================ PEBBLES
def build_pebbles(spec, lod):
    mb = MB()
    rng = random.Random(spec["seed"])
    for (px, py, rad, sub, sc, rz) in spec["stones"]:
        add_rock(mb, spec["seed"] + int(px * 100 + py * 10), rad, sub, scale=sc, rough=0.14, freq=1.6,
                 pos=(px, py, 0.0), rot_z=rz, flatten=0.08, planes=0, base_col=0.98, uv_scale=0.85,
                 mat="mat_rock", ridged=False)
    return mb


PEBBLE_SPECS = {
    "prop_pebbles_a": dict(seed=12101, stones=[
        (0.0, 0.0, 0.11, 2, (1.2, 1.0, 0.75), 0.3),
        (0.20, 0.08, 0.075, 2, (1.1, 0.95, 0.8), 1.2),
        (-0.16, 0.10, 0.07, 1, (1.15, 1.0, 0.8), 2.1),
        (0.05, -0.18, 0.065, 1, (1.0, 1.1, 0.85), 0.7),
        (-0.14, -0.14, 0.055, 1, (1.1, 1.0, 0.8), 1.6),
        (0.25, -0.12, 0.05, 1, (1.0, 1.15, 0.8), 2.6),
    ]),
    "prop_pebbles_b": dict(seed=12202, stones=[
        (0.0, 0.0, 0.125, 2, (1.25, 1.05, 0.68), 0.5),
        (0.22, -0.05, 0.09, 2, (1.2, 1.0, 0.66), 1.4),
        (-0.20, 0.06, 0.08, 1, (1.2, 1.05, 0.7), 2.2),
        (0.04, 0.21, 0.07, 1, (1.05, 1.15, 0.7), 0.9),
        (-0.06, -0.21, 0.06, 1, (1.1, 1.0, 0.72), 1.9),
    ]),
}


# ============================================================================ registry
def build_all_assets():
    builders = {}

    def add(key, fn0, fn1=None, smooth=62.0, recalc=False):
        builders[key] = (fn0, fn1, smooth, recalc)

    for key, spec in PALM_SPECS.items():
        add(key, lambda s=spec: build_palm(s, 0), lambda s=spec: build_palm(s, 1), smooth=70.0, recalc=True)
    for key, spec in BROADLEAF_SPECS.items():
        add(key, lambda s=spec: build_broadleaf(s, 0), lambda s=spec: build_broadleaf(s, 1), smooth=64.0, recalc=False)
    for key, spec in PINE_SPECS.items():
        add(key, lambda s=spec: build_pine(s, 0), lambda s=spec: build_pine(s, 1), smooth=66.0, recalc=False)
    for key, spec in DEAD_SPECS.items():
        add(key, lambda s=spec: build_dead(s, 0), lambda s=spec: build_dead(s, 1), smooth=64.0, recalc=True)
    fern_specs = {
        "plant_fern_a": dict(seed=7141, kind="frond", fronds=7, pairs=10, len=1.05, lmax=0.30),
        "plant_fern_b": dict(seed=7242, kind="bush", leaves=34, stems=4, stem_len=0.62, lmax=0.40),
    }
    for key, spec in fern_specs.items():
        add(key, lambda s=spec: build_fern(s, 0), lambda s=spec: build_fern(s, 1), smooth=75.0, recalc=False)
    for key, spec in GRASS_SPECS.items():
        add(key, lambda s=spec: build_grass(s, 0), lambda s=spec: build_grass(s, 1), smooth=75.0, recalc=False)
    for key, spec in BOULDER_SPECS.items():
        add(key, lambda s=spec: build_boulder(s, 0), lambda s=spec: build_boulder(s, 1), smooth=58.0, recalc=True)
    add("rock_cluster_a", lambda: build_rock_cluster(0), lambda: build_rock_cluster(1), smooth=58.0, recalc=True)
    add("rock_cliff_slab_a", lambda: build_cliff_slab(0), lambda: build_cliff_slab(1), smooth=34.0, recalc=True)
    for key, spec in DRIFT_SPECS.items():
        add(key, lambda s=spec: build_driftwood(s, 0), lambda s=spec: build_driftwood(s, 1), smooth=66.0, recalc=True)
    for key, spec in SHELL_SPECS.items():
        add(key, lambda s=spec: build_shell(s, 0), None, smooth=72.0, recalc=(spec["kind"] == "scallop"))
    for key, spec in PEBBLE_SPECS.items():
        add(key, lambda s=spec: build_pebbles(s, 0), None, smooth=78.0, recalc=True)
    return builders


# ============================================================================ export / verify
def export_glb(key, objs):
    path = GLB_DIR / f"{key}.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    GLB_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=True,
        export_yup=True, export_apply=True, export_texcoords=True, export_normals=True,
        export_tangents=False, export_materials="EXPORT", export_vertex_color="ACTIVE",
        export_all_vertex_colors=False, export_animations=False, export_skins=False,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
        export_image_format="NONE",
    )
    return path


def parse_glb(path: Path) -> dict:
    data = path.read_bytes()
    magic, version, length = struct.unpack("<III", data[:12])
    assert magic == 0x46546C67 and version == 2
    clen, ctype = struct.unpack("<II", data[12:20])
    js = json.loads(data[20:20 + clen])
    nodes = {}
    for node in js.get("nodes", []):
        if "mesh" not in node:
            continue
        mesh = js["meshes"][node["mesh"]]
        tris = 0
        bmin = [1e9, 1e9, 1e9]
        bmax = [-1e9, -1e9, -1e9]
        mats = []
        has_uv = has_col = True
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            if "indices" in prim:
                tris += js["accessors"][prim["indices"]]["count"] // 3
            else:
                tris += js["accessors"][attrs["POSITION"]]["count"] // 3
            pos_acc = js["accessors"][attrs["POSITION"]]
            if "min" in pos_acc:
                for i in range(3):
                    bmin[i] = min(bmin[i], pos_acc["min"][i])
                    bmax[i] = max(bmax[i], pos_acc["max"][i])
            has_uv = has_uv and "TEXCOORD_0" in attrs
            has_col = has_col and "COLOR_0" in attrs
            if "material" in prim:
                mats.append(js["materials"][prim["material"]]["name"])
        nodes[node["name"]] = {
            "tris": tris, "bounds_min_yup": [round(v, 4) for v in bmin],
            "bounds_max_yup": [round(v, 4) for v in bmax],
            "size_xyz_yup": [round(bmax[i] - bmin[i], 4) for i in range(3)],
            "materials": sorted(set(mats)), "has_uv": has_uv, "has_color0": has_col,
            "double_sided_mats": sorted({js["materials"][prim["material"]]["name"]
                                          for prim in mesh["primitives"] if "material" in prim
                                          and js["materials"][prim["material"]].get("doubleSided", False)}),
        }
    return {
        "file_size": len(data), "nodes": nodes,
        "images": len(js.get("images", [])), "textures": len(js.get("textures", [])),
        "materials": [m["name"] for m in js.get("materials", [])],
    }


def glb_node_bounds_check_pass(key, info, budgets):
    errs = []
    lod0_name, lod1_name = f"{key}_lod0", f"{key}_lod1"
    if lod0_name not in info["nodes"]:
        errs.append(f"missing node {lod0_name}")
    if budgets[key][1] is not None and lod1_name not in info["nodes"]:
        errs.append(f"missing node {lod1_name}")
    if budgets[key][1] is None and lod1_name in info["nodes"]:
        errs.append(f"unexpected node {lod1_name}")
    if info["images"] or info["textures"]:
        errs.append("GLB embeds images/textures")
    for name, nd in info["nodes"].items():
        lod = 0 if name.endswith("_lod0") else 1
        b = budgets[key][lod]
        if b is not None and not (b[0] <= nd["tris"] <= b[1]):
            errs.append(f"{name}: {nd['tris']} tris outside budget {b}")
        if abs(nd["bounds_min_yup"][1]) > 0.03:
            errs.append(f"{name}: min Y = {nd['bounds_min_yup'][1]} (expected ~0, Y-up)")
        if not nd["has_uv"]:
            errs.append(f"{name}: no TEXCOORD_0")
        if not nd["has_color0"]:
            errs.append(f"{name}: no COLOR_0")
    return errs


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    mats = make_materials()
    builders = build_all_assets()

    root_coll = scene.collection
    report = {"units": "meters", "up": "glTF +Y up (Blender Z up)", "assets": {}}
    all_objs = {}
    for key in BUDGETS:
        fn0, fn1, smooth, recalc = builders[key]
        coll = bpy.data.collections.new(key)
        root_coll.children.link(coll)
        objs = []
        for lod, fn in ((0, fn0), (1, fn1)):
            if fn is None:
                continue
            name = f"{key}_lod{lod}"
            mb = fn()
            ob = make_object(name, mb, mats, smooth_angle=smooth, recalc=recalc, collection=coll)
            boundary, nonman = mesh_boundary_stats(ob)
            objs.append(ob)
            report["assets"].setdefault(key, {"lods": {}})["lods"][name] = {
                "tris": mb.tri_count(), "verts": len(mb.v),
                "materials": sorted(set(mb.fm)),
                "boundary_edges": boundary, "non_manifold_edges": nonman,
            }
            print(f"[build] {name}: {mb.tri_count()} tris, {len(mb.v)} verts, mats={sorted(set(mb.fm))}, "
                  f"boundary={boundary}, nonmanifold={nonman}")
        all_objs[key] = objs

    # save blend with clean asset collections
    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH), compress=True)
    print(f"[save] {BLEND_PATH}")

    # export GLBs + verify by re-import and GLB parse
    errors = []
    for key, objs in all_objs.items():
        path = export_glb(key, objs)
        info = parse_glb(path)
        errs = glb_node_bounds_check_pass(key, info, BUDGETS)
        for name, nd in info["nodes"].items():
            lod = 0 if name.endswith("_lod0") else 1
            report["assets"][key]["lods"][name].update({
                "bounds_min_yup": nd["bounds_min_yup"], "bounds_max_yup": nd["bounds_max_yup"],
                "size_xyz_yup": nd["size_xyz_yup"],
                "double_sided_mats": nd["double_sided_mats"],
            })
        report["assets"][key]["glb"] = {
            "path": str(path.relative_to(ROOT)), "bytes": path.stat().st_size,
            "tri_lod0": info["nodes"][f"{key}_lod0"]["tris"],
            "tri_lod1": info["nodes"].get(f"{key}_lod1", {}).get("tris"),
            "materials": info["materials"],
            "size_xyz_yup_lod0": info["nodes"][f"{key}_lod0"]["size_xyz_yup"],
        }
        report["assets"][key]["errors"] = errs
        errors.extend(f"{key}: {e}" for e in errs)
        print(f"[glb] {key}.glb {path.stat().st_size / 1024:.0f} KB, lod0={info['nodes'][f'{key}_lod0']['tris']} tris, "
              f"lod1={info['nodes'].get(f'{key}_lod1', {}).get('tris')} tris, size={info['nodes'][f'{key}_lod0']['size_xyz_yup']}"
              + (f"  ERRORS: {errs}" if errs else ""))

    # re-import every GLB into an empty scene as an independent sanity check
    reimport_report = {}
    for key in BUDGETS:
        path = GLB_DIR / f"{key}.glb"
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path))
        objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        entry = {}
        for o in sorted(objs, key=lambda x: x.name):
            me = o.data
            me.calc_loop_triangles()
            zs = [(o.matrix_world @ v.co).z for v in me.vertices]
            entry[o.name] = {
                "tris": len(me.loop_triangles),
                "zmin": round(min(zs), 4), "zmax": round(max(zs), 4),
                "materials": [m.name for m in me.materials if m],
                "uv_layers": len(me.uv_layers), "color_attrs": len(me.color_attributes),
            }
        reimport_report[key] = entry
    report["reimport_check"] = reimport_report

    # final summary table of budgets
    report["budget_check"] = {
        "errors": errors, "all_ok": len(errors) == 0,
        "budgets": {k: v for k, v in BUDGETS.items()},
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[report] {REPORT_PATH}")
    print(f"[done] assets={len(BUDGETS)} errors={len(errors)}")
    if errors:
        for e in errors:
            print("  ERROR:", e)
        sys.exit(1)


if __name__ == "__main__":
    main()
