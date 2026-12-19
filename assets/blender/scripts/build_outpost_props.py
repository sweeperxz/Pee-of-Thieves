#!/usr/bin/env python3
"""Build the outpost / ship / tropical plant prop library (Sea-of-Thieves-style set).

Headless Blender 5.3.1:
    ~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/build_outpost_props.py

Outputs:
    assets/blender/island_outpost_props.blend       one collection per asset, objects <key>_lod0/_lod1
    assets/models/islands/props/<key>.glb           one GLB per asset, nodes <key>_lod0 (and _lod1)
    assets/blender/island_outpost_props_report.json measured stats (tris, bounds, slots, UV/COLOR)

Conventions (same as build_island_props.py):
    * metres, 1:1, base at z=0 in Blender -> min Y = 0 in glTF (+Y up), origin at base centre
    * front faces +Y in Blender -> -Z in glTF/game
    * texture-less material slots `mat_*`; Three.js binds real materials/textures per slot name
    * UVs for tiling textures; vertex colours ("Col") exported as COLOR_0 (neutral ~0.75..1.05 shading)
    * cloth / leaf / grass cards are single-sided geometry on double-sided materials (doubleSided: true)
"""
from __future__ import annotations

import json
import math
import random
import struct
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Quaternion, Matrix, noise

ROOT = Path(__file__).resolve().parents[3]
BLEND_PATH = ROOT / "assets" / "blender" / "island_outpost_props.blend"
GLB_DIR = ROOT / "assets" / "models" / "islands" / "props"
REPORT_PATH = ROOT / "assets" / "blender" / "island_outpost_props_report.json"

MAT_SLOTS = [
    "mat_bark", "mat_wood", "mat_leaf", "mat_leaf_alpha", "mat_grass", "mat_rock", "mat_rock_moss",
    "mat_shell", "mat_pebble", "mat_coconut",
    "mat_plank", "mat_plank_dark", "mat_roof", "mat_metal", "mat_brass", "mat_rope",
    "mat_cloth_red", "mat_cloth_cream", "mat_glow", "mat_flower",
]
# (base color, roughness, metallic, cull backfaces, emission color/strength)
MAT_DEFS = {
    "mat_bark":        ((0.24, 0.16, 0.10, 1.0), 0.85, 0.0, True, None),
    "mat_wood":        ((0.30, 0.20, 0.12, 1.0), 0.80, 0.0, True, None),
    "mat_leaf":        ((0.14, 0.32, 0.08, 1.0), 0.55, 0.0, False, None),
    "mat_leaf_alpha":  ((0.13, 0.30, 0.08, 1.0), 0.55, 0.0, False, None),
    "mat_grass":       ((0.22, 0.38, 0.11, 1.0), 0.65, 0.0, False, None),
    "mat_rock":        ((0.38, 0.37, 0.35, 1.0), 0.90, 0.0, True, None),
    "mat_rock_moss":   ((0.22, 0.30, 0.14, 1.0), 0.88, 0.0, True, None),
    "mat_shell":       ((0.78, 0.70, 0.60, 1.0), 0.45, 0.0, True, None),
    "mat_pebble":      ((0.48, 0.45, 0.40, 1.0), 0.85, 0.0, True, None),
    "mat_coconut":     ((0.30, 0.20, 0.10, 1.0), 0.80, 0.0, True, None),
    "mat_plank":       ((0.40, 0.28, 0.17, 1.0), 0.78, 0.0, True, None),
    "mat_plank_dark":  ((0.20, 0.14, 0.09, 1.0), 0.82, 0.0, True, None),
    "mat_roof":        ((0.27, 0.19, 0.12, 1.0), 0.86, 0.0, True, None),
    "mat_metal":       ((0.12, 0.13, 0.14, 1.0), 0.52, 0.85, True, None),
    "mat_brass":       ((0.68, 0.48, 0.18, 1.0), 0.34, 0.90, True, None),
    "mat_rope":        ((0.58, 0.45, 0.27, 1.0), 0.90, 0.0, True, None),
    "mat_cloth_red":   ((0.56, 0.09, 0.07, 1.0), 0.82, 0.0, False, None),
    "mat_cloth_cream": ((0.84, 0.76, 0.57, 1.0), 0.86, 0.0, False, None),
    "mat_glow":        ((1.00, 0.62, 0.24, 1.0), 0.30, 0.0, True, ((1.0, 0.55, 0.20, 1.0), 2.4)),
    "mat_flower":      ((0.82, 0.13, 0.08, 1.0), 0.55, 0.0, False, None),
}

# (LOD0 min, max), (LOD1 min, max) or None when the asset has a single LOD
BUDGETS = {
    "outpost_hut_a": ((3500, 6000), (800, 1500)),
    "outpost_hut_b": ((4500, 7000), (1000, 1800)),
    "outpost_stall_a": ((1800, 3000), (500, 900)),
    "prop_lantern_post_a": ((400, 900), (120, 250)),
    "prop_signpost_a": ((300, 600), None),
    "prop_barrel_a": ((500, 900), None),
    "prop_crate_a": ((250, 600), None),
    "prop_crate_stack_a": ((400, 900), None),
    "prop_rope_coil_a": ((300, 500), None),
    "prop_vanity_chest_a": ((800, 1400), None),
    "prop_cannon_a": ((1800, 3000), (500, 800)),
    "plant_bush_a": ((600, 1400), (150, 350)),
    "plant_bush_b": ((600, 1400), (150, 350)),
    "grass_tall_a": ((200, 350), None),
}


# ============================================================================ materials
def make_materials() -> dict:
    mats = {}
    for name in MAT_SLOTS:
        col, rough, metal, cull, emis = MAT_DEFS[name]
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = col
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if emis is not None:
            try:
                bsdf.inputs["Emission Color"].default_value = emis[0]
                bsdf.inputs["Emission Strength"].default_value = emis[1]
            except Exception:  # noqa: BLE001
                pass
        mat.use_backface_culling = cull
        mat.diffuse_color = col
        mats[name] = mat
    return mats


# ============================================================================ mesh builder
class MB:
    """Accumulates verts/faces/material/uv/vertex-colour, then bakes into a Blender mesh."""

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
        assert mat in MAT_DEFS, mat
        self.f.append(tuple(int(i) for i in idx))
        self.fm.append(mat)
        self.fuv.append([(float(u), float(v)) for u, v in uvs])

    def quad(self, a, b, c, d, mat, uvs):
        self.face((a, b, c, d), mat, uvs)

    def tri(self, a, b, c, mat, uvs):
        self.face((a, b, c), mat, uvs)

    def tri_count(self):
        return sum(len(f) - 2 for f in self.f)

    def normalize_base(self, center_xy=False):
        """Shift geometry so min z = 0 (and optionally centre X/Y)."""
        minz = min(v[2] for v in self.v)
        if center_xy:
            xs = [v[0] for v in self.v]
            ys = [v[1] for v in self.v]
            ox, oy = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5
        else:
            ox = oy = 0.0
        if abs(minz) > 1e-9 or ox or oy:
            self.v = [(x - ox, y - oy, z - minz) for (x, y, z) in self.v]


def make_object(name, mb: MB, mats: dict, smooth_angle=48.0, recalc=False, collection=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(mb.v, [], mb.f)
    me.update()
    used = [m for m in MAT_SLOTS if m in set(mb.fm)]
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
def ck(k, warm=0.0):
    k = max(0.05, min(1.25, k))
    return (k, k * (0.985 + warm * 0.01), k * (0.955 - warm * 0.01))


def shade_col(col, k):
    return (min(1.25, col[0] * k), min(1.25, col[1] * k), min(1.25, col[2] * k))


def lerp(a, b, t):
    return a + (b - a) * t


def sample_polyline(pts, t):
    n = len(pts) - 1
    x = max(0.0, min(1.0, t)) * n
    i = min(int(x), n - 1)
    f = x - i
    p = pts[i].lerp(pts[i + 1], f)
    tg = pts[i + 1] - pts[i]
    if tg.length < 1e-9:
        tg = Vector((0, 0, 1))
    return p, tg.normalized()


def rot_euler(rx=0.0, ry=0.0, rz=0.0):
    return (Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X"))


def add_box(mb: MB, center, size, mat, rot=None, uv_scale=1.0, col=(1.0, 1.0, 1.0), jitter=0.0,
            rng=None, uv_off=(0.0, 0.0), col_grad=None):
    """6-quad box (12 tris). rot = 3x3 Matrix / Quaternion / 4x4 Matrix applied to local coords."""
    sx, sy, sz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    loc = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
           (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    if jitter and rng is not None:
        loc = [(x + rng.uniform(-jitter, jitter), y + rng.uniform(-jitter, jitter),
                z + rng.uniform(-jitter, jitter)) for x, y, z in loc]
    c = Vector(center)
    pts = []
    for (x, y, z) in loc:
        v = Vector((x, y, z))
        if rot is not None:
            if isinstance(rot, Quaternion):
                v = rot @ v
            else:
                v = rot @ v
        pts.append(c + v)
    vcols = []
    for i, (x, y, z) in enumerate(loc):
        k = 1.0
        if col_grad is not None:
            k = col_grad[0] + (col_grad[1] - col_grad[0]) * ((z + sz) / (2 * sz + 1e-9))
        vcols.append((col[0] * k, col[1] * k, col[2] * k))
    idx = [mb.vert(pts[i], vcols[i]) for i in range(8)]
    faces = ((0, 3, 2, 1, 0), (4, 5, 6, 7, 0), (0, 1, 5, 4, 1), (2, 3, 7, 6, 1), (3, 0, 4, 7, 2), (1, 2, 6, 5, 2))
    for (ia, ib, ic, id_, plane) in faces:
        def uvof(i):
            p = loc[i]
            if plane == 0:
                return (p[0] * uv_scale + uv_off[0], p[1] * uv_scale + uv_off[1])
            if plane == 1:
                return (p[0] * uv_scale + uv_off[0], p[2] * uv_scale + uv_off[1])
            return (p[1] * uv_scale + uv_off[0], p[2] * uv_scale + uv_off[1])
        mb.quad(idx[ia], idx[ib], idx[ic], idx[id_], mat, [uvof(ia), uvof(ib), uvof(ic), uvof(id_)])
    return idx


def add_beam(mb: MB, a, b, w, h, mat, up_hint=(0, 0, 1), chamfer=0.018, col=(1.0, 1.0, 1.0),
             uv_scale=1.0, rng=None, jitter=0.0, col_fn=None, uv_off=(0.0, 0.0)):
    """Chamfered beam (octagon cross-section, 32 tris) or plain box beam (chamfer=0, 12 tris) from a to b.
    w = width along (up_hint x axis), h = thickness along up_hint."""
    a = Vector(a)
    b = Vector(b)
    axis = b - a
    L = axis.length
    if L < 1e-9:
        return
    d = axis / L
    uh = Vector(up_hint)
    up = uh - d * uh.dot(d)
    if up.length < 1e-5:
        uh = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
        up = uh - d * uh.dot(d)
    up.normalize()
    side = up.cross(d)  # (side, up, d) right-handed
    side.normalize()
    if chamfer and min(w, h) > 2.2 * chamfer:
        c = chamfer
        hw, hh = w * 0.5, h * 0.5
        prof = [(hw, hh - c), (hw - c, hh), (-hw + c, hh), (-hw, hh - c),
                (-hw, -hh + c), (-hw + c, -hh), (hw - c, -hh), (hw, -hh + c)]
    else:
        hw, hh = w * 0.5, h * 0.5
        prof = [(hw, hh), (-hw, hh), (-hw, -hh), (hw, -hh)]
    n = len(prof)
    perim = [0.0]
    for i in range(n):
        p0, p1 = prof[i], prof[(i + 1) % n]
        perim.append(perim[-1] + math.hypot(p1[0] - p0[0], p1[1] - p0[1]))
    rings = []
    cols = []
    for end, base in ((0, a), (1, b)):
        tf = float(end)
        ring = []
        for j, (ps, pu) in enumerate(prof):
            jx = rng.uniform(-jitter, jitter) if (jitter and rng) else 0.0
            p = base + side * (ps + jx) + up * (pu + jx * 0.5)
            c = col_fn(tf, j, p) if col_fn else col
            u = perim[j] * uv_scale + uv_off[0]
            v = tf * L * uv_scale + uv_off[1]
            ring.append((mb.vert(p, c), (u, v)))
        rings.append(ring)
    for j in range(n):
        j2 = (j + 1) % n
        a0, ua0 = rings[0][j]
        a1, ua1 = rings[0][j2]
        b1, ub1 = rings[1][j2]
        b0, ub0 = rings[1][j]
        mb.quad(a0, a1, b1, b0, mat, [ua0, ua1, ub1, ub0])
    # caps
    c0 = col_fn(0.0, 0, a) if col_fn else col
    c1 = col_fn(1.0, 0, b) if col_fn else col
    if n == 4:
        v0 = [rings[0][i][0] for i in range(4)]
        v1 = [rings[1][i][0] for i in range(4)]
        uv = lambda i: (prof[i][0] * uv_scale + uv_off[0], prof[i][1] * uv_scale + uv_off[1])
        mb.quad(v0[0], v0[3], v0[2], v0[1], mat, [uv(0), uv(3), uv(2), uv(1)])
        mb.quad(v1[0], v1[1], v1[2], v1[3], mat, [uv(0), uv(1), uv(2), uv(3)])
    else:
        ca_i = mb.vert(a, c0)
        cb_i = mb.vert(b, c1)
        for j in range(n):
            j2 = (j + 1) % n
            u0 = (prof[j][0] * uv_scale + uv_off[0], prof[j][1] * uv_scale + uv_off[1])
            u1 = (prof[j2][0] * uv_scale + uv_off[0], prof[j2][1] * uv_scale + uv_off[1])
            mb.tri(ca_i, rings[0][j2][0], rings[0][j][0], mat, [u0, u1, u0])
            mb.tri(cb_i, rings[1][j][0], rings[1][j2][0], mat, [u0, u0, u1])


def add_board(mb: MB, a, b, w, t, mat, up_hint=(0, 0, 1), rng=None, col=(1, 1, 1),
              uv=1.0, jitter=0.0, chamfer=0.0, col_fn=None):
    add_beam(mb, a, b, w, t, mat, up_hint=up_hint, chamfer=chamfer, col=col, uv_scale=uv,
             rng=rng, jitter=jitter, col_fn=col_fn,
             uv_off=(rng.uniform(0, 4) if rng else 0.0, rng.uniform(0, 4) if rng else 0.0))


def add_tube(mb: MB, spine, radii, sides, mat, u_repeat=1.0, v_scale=1.0, cap_start=True, cap_end=True,
             col_fn=None, twist=0.0, level_base=False, col=(1, 1, 1)):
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
        tang[0] = Vector((0, 0, 1))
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
        Bv = t.cross(Nv)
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
            c = col_fn(tf, j, p) if col_fn else col
            ring.append(mb.vert(p, c))
        ring_idx.append(ring)
    vcoord = [l * v_scale for l in lens]
    for i in range(n - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            a, b, c, d = ring_idx[i][j], ring_idx[i][j2], ring_idx[i + 1][j2], ring_idx[i + 1][j]
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.quad(a, b, c, d, mat, [(u0, vcoord[i]), (u1, vcoord[i]), (u1, vcoord[i + 1]), (u0, vcoord[i + 1])])
    if cap_start:
        c0 = col_fn(0.0, 0, spine[0]) if col_fn else col
        ci = mb.vert(spine[0], c0)
        for j in range(sides):
            j2 = (j + 1) % sides
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.tri(ci, ring_idx[0][j2], ring_idx[0][j], mat,
                   [((u0 + u1) * 0.5, vcoord[0]), (u1, vcoord[0]), (u0, vcoord[0])])
    if cap_end:
        c1 = col_fn(1.0, 0, spine[-1]) if col_fn else col
        ci = mb.vert(spine[-1], c1)
        for j in range(sides):
            j2 = (j + 1) % sides
            u0 = j / sides * u_repeat
            u1 = (j + 1) / sides * u_repeat
            mb.tri(ci, ring_idx[-1][j], ring_idx[-1][j2], mat,
                   [((u0 + u1) * 0.5, vcoord[-1]), (u0, vcoord[-1]), (u1, vcoord[-1])])


def add_revolved(mb: MB, p0, axis, rings, sides, col_fn=None, uv_scale=1.0, cap_start=True, cap_end=True,
                 cap_col=None):
    """Surface of revolution. rings = [(t, radius, mat), ...] along axis (t in metres from p0)."""
    p0 = Vector(p0)
    d = Vector(axis).normalized()
    uh = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((0, 1, 0))
    up = (uh - d * uh.dot(d)).normalized()
    side = up.cross(d).normalized()
    prof_r = []
    ring_idx = []
    for k, (t, r, mat) in enumerate(rings):
        tf = k / max(1, len(rings) - 1)
        ring = []
        prof_r.append((t, r))
        for j in range(sides):
            th = 2 * math.pi * j / sides
            p = p0 + d * t + (side * math.cos(th) + up * math.sin(th)) * r
            c = col_fn(tf, j, p) if col_fn else (1, 1, 1)
            ring.append(mb.vert(p, c))
        ring_idx.append(ring)
    # arc length for v
    vlen = [0.0]
    for k in range(1, len(rings)):
        dt = rings[k][0] - rings[k - 1][0]
        dr = rings[k][1] - rings[k - 1][1]
        vlen.append(vlen[-1] + math.hypot(dt, dr))
    for k in range(len(rings) - 1):
        mat = rings[k][2]
        for j in range(sides):
            j2 = (j + 1) % sides
            a, b = ring_idx[k][j], ring_idx[k][j2]
            c, dd = ring_idx[k + 1][j2], ring_idx[k + 1][j]
            u0 = j / sides * max(1.0, 2 * math.pi * max(rings[k][1], rings[k + 1][1]) * uv_scale)
            u1 = (j + 1) / sides * max(1.0, 2 * math.pi * max(rings[k][1], rings[k + 1][1]) * uv_scale)
            mb.quad(a, b, c, dd, mat, [(u0, vlen[k] * uv_scale), (u1, vlen[k] * uv_scale),
                                       (u1, vlen[k + 1] * uv_scale), (u0, vlen[k + 1] * uv_scale)])
    if cap_start:
        col = cap_col if cap_col is not None else ((col_fn(0.0, 0, p0) if col_fn else (1, 1, 1)))
        ci = mb.vert(p0, col)
        for j in range(sides):
            j2 = (j + 1) % sides
            mb.tri(ci, ring_idx[0][j2], ring_idx[0][j], rings[0][2], [(0, 0), (1, 0), (1, 1)])
    if cap_end:
        pe = p0 + d * rings[-1][0]
        col = cap_col if cap_col is not None else ((col_fn(1.0, 0, pe) if col_fn else (1, 1, 1)))
        ci = mb.vert(pe, col)
        for j in range(sides):
            j2 = (j + 1) % sides
            mb.tri(ci, ring_idx[-1][j], ring_idx[-1][j2], rings[-1][2], [(0, 0), (1, 0), (1, 1)])


def add_torus(mb: MB, center, axis, R, r, N, M, mat, col=(1, 1, 1), uv_scale=1.0, rot=None):
    axis = Vector(axis).normalized()
    ref = Vector((1, 0, 0)) if abs(axis.x) < 0.85 else Vector((0, 1, 0))
    u = (ref - axis * ref.dot(axis)).normalized()
    v = axis.cross(u)
    center = Vector(center)
    rings = []
    for i in range(N):
        th = 2 * math.pi * i / N
        rad = u * math.cos(th) + v * math.sin(th)
        ring = []
        for j in range(M):
            ph = 2 * math.pi * j / M
            p = center + rad * (R + r * math.cos(ph)) + axis * (r * math.sin(ph))
            if rot is not None:
                p = center + (rot @ (p - center))
            uu = i / N * 2 * math.pi * R * uv_scale
            vv = j / M * 2 * math.pi * r * uv_scale
            ring.append((mb.vert(p, col), (uu, vv)))
        rings.append(ring)
    for i in range(N):
        i2 = (i + 1) % N
        for j in range(M):
            j2 = (j + 1) % M
            a, ua = rings[i][j]
            b, ub = rings[i2][j]
            c, uc = rings[i2][j2]
            d, ud = rings[i][j2]
            mb.quad(a, b, c, d, mat, [ua, ub, uc, ud])


def add_helix(mb: MB, base, radius, pitch, turns, tube_r, sides, mat, segs_per_turn=8,
              col=(1, 1, 1), rng=None):
    """Rope lashing wrapped around a vertical post (axis Z)."""
    base = Vector(base)
    n = max(4, int(round(turns * segs_per_turn)))
    spine = []
    radii = []
    for i in range(n + 1):
        t = i / n
        ang = 2 * math.pi * turns * t
        wob = 0.012 * math.sin(ang * 2.3 + 0.7) if rng else 0.0
        p = base + Vector((math.cos(ang) * (radius + wob), math.sin(ang) * (radius + wob), pitch * turns * t))
        spine.append(p)
        radii.append(tube_r)
    add_tube(mb, spine, radii, sides, mat, u_repeat=1.0, v_scale=6.0,
             col_fn=lambda tf, j, p: shade_col(col, 0.85 + 0.12 * math.sin(tf * 60.0 + j)))


def add_strip(mb: MB, centers, sides, halfw, mat, v0=0.0, v_len=1.0, cols=None, u0=0.0, u1=1.0):
    n = len(centers)
    L, R = [], []
    for i in range(n):
        c = centers[i]
        s = sides[i] * halfw[i]
        col = cols[i] if cols else (1.0, 1.0, 1.0)
        L.append(mb.vert(c - s, col))
        R.append(mb.vert(c + s, col))
    for i in range(n - 1):
        va = v0 + v_len * (i / (n - 1))
        vb = v0 + v_len * ((i + 1) / (n - 1))
        mb.quad(L[i], R[i], R[i + 1], L[i + 1], mat, [(u0, va), (u1, va), (u1, vb), (u0, vb)])


def add_ico(mb: MB, center, scale, subdiv, mat, col=(1, 1, 1), col_fn=None, uv_repeat=(1.0, 1.0), rot=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    bm.verts.ensure_lookup_table()
    verts = [(v.co.x, v.co.y, v.co.z) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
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


def add_rock(mb: MB, seed, radius, subdiv, scale=(1.0, 1.0, 0.78), rough=0.30, freq=1.45,
             pos=(0.0, 0.0, 0.0), rot_z=0.0, flatten=0.22, planes=3, base_col=0.95, uv_scale=0.5,
             mat="mat_rock", ridged=True):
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
    for n, dd in cut_normals:
        d = dd * radius
        for v in bm.verts:
            k = v.co.dot(n) - d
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
        vmap[v.index] = mb.vert(wp, ck(k))
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        ids = [vmap[v.index] for v in f.verts]
        pts = [Vector(mb.v[i]) for i in ids]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if n.length > 1e-12:
            n.normalize()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            uv = lambda p: (p.x * uv_scale + pos[0] * 0.13, p.y * uv_scale + pos[1] * 0.13)
        elif ax >= ay:
            uv = lambda p: (p.y * uv_scale + pos[0] * 0.13, p.z * uv_scale)
        else:
            uv = lambda p: (p.x * uv_scale + pos[0] * 0.13, p.z * uv_scale)
        mb.face(ids, mat, [uv(p) for p in pts])
    bm.free()


def add_bolt(mb: MB, pos, normal, r=0.022, h=0.016, mat="mat_metal", col=(0.9, 0.9, 0.9)):
    """Closed 5-sided bolt head / nail: pentagon base embedded in the surface + 5 side tris (15 tris)."""
    pos = Vector(pos)
    n = Vector(normal).normalized()
    uh = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    u = (uh - n * uh.dot(n)).normalized()
    v = n.cross(u)
    base = pos - n * 0.005
    ring = []
    for i in range(5):
        th = 2 * math.pi * i / 5
        ring.append(mb.vert(base + (u * math.cos(th) + v * math.sin(th)) * r, col))
    tip = mb.vert(pos + n * h, shade_col(col, 1.05))
    for i in range(5):
        mb.tri(ring[i], ring[(i + 1) % 5], tip, mat, [(0, 0), (1, 0), (0.5, 1)])
    bc = mb.vert(base - n * 0.002, shade_col(col, 0.7))
    for i in range(5):
        mb.tri(bc, ring[(i + 1) % 5], ring[i], mat, [(0.5, 0.5), (1, 0), (0, 0)])


def add_quad(mb, pts, mat, uvs=None, col=(1, 1, 1), cols=None):
    idx = []
    for i, p in enumerate(pts):
        idx.append(mb.vert(p, cols[i] if cols else col))
    if uvs is None:
        uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
    mb.face(idx, mat, uvs)


# ============================================================================ composite props
def add_lantern(mb: MB, anchor, size=1.0, lod=0, rng=None, col=(1, 1, 1)):
    """Iron lantern hanging from `anchor` (top of the hanging ring). Glowing glass core + frame."""
    ax, ay, az = anchor
    s = size
    c = Vector((ax, ay, az))
    metal = shade_col(col, 0.9)
    if lod == 0:
        add_torus(mb, c + Vector((0, 0, -0.045 * s)), (1, 0, 0), 0.045 * s, 0.012 * s, 6, 3, "mat_metal", metal)
        add_box(mb, c + Vector((0, 0, -0.115 * s)), (0.03 * s, 0.03 * s, 0.08 * s), "mat_metal", col=metal)
    else:
        add_box(mb, c + Vector((0, 0, -0.09 * s)), (0.04 * s, 0.04 * s, 0.16 * s), "mat_metal", col=metal)
    top = c + Vector((0, 0, -0.14 * s))
    if lod == 0:
        add_revolved(mb, top, (0, 0, -1), [
            (0.0, 0.045 * s, "mat_metal"), (0.02 * s, 0.065 * s, "mat_metal"),
            (0.115 * s, 0.235 * s, "mat_metal"), (0.128 * s, 0.225 * s, "mat_metal")],
            6, col_fn=lambda tf, j, p: shade_col(metal, 0.9 + 0.15 * tf))
    else:
        add_revolved(mb, top, (0, 0, -1), [
            (0.0, 0.045 * s, "mat_metal"), (0.11 * s, 0.235 * s, "mat_metal")],
            4, col_fn=lambda tf, j, p: shade_col(metal, 0.92 + 0.12 * tf))
    gz = top.z - 0.125 * s - 0.15 * s
    add_box(mb, (ax, ay, gz), (0.23 * s, 0.23 * s, 0.30 * s), "mat_glow", col=col)
    add_box(mb, (ax, ay, gz - 0.17 * s), (0.30 * s, 0.30 * s, 0.045 * s), "mat_metal", col=metal)
    if lod == 0:
        add_box(mb, (ax, ay, gz - 0.215 * s), (0.11 * s, 0.11 * s, 0.05 * s), "mat_metal", col=shade_col(metal, 0.8))
        for sx, sy in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
            add_box(mb, (ax + sx * 0.145 * s, ay + sy * 0.145 * s, gz), (0.032 * s, 0.032 * s, 0.32 * s),
                    "mat_metal", col=metal)
        add_box(mb, (ax, ay, gz + 0.03 * s), (0.315 * s, 0.315 * s, 0.028 * s), "mat_metal", col=shade_col(metal, 0.95))
    return gz, gz - 0.24 * s


def add_barrel(mb: MB, base, height=1.0, radius=0.38, staves=14, hoops=3, lod=0, seed=0,
               mat_stave="mat_plank", lips=True, plug=True):
    """Bulging wooden barrel standing on `base` (x,y,z of bottom centre)."""
    rng = random.Random(seed * 31 + 7)
    base = Vector(base)
    H = height
    R = radius
    ts = [0.0, 0.24, 0.5, 0.76, 1.0]
    def rad(t):
        return R * (0.80 + 0.20 * math.sin(math.pi * t) ** 0.85)
    # scalloped staves: shared edge radius at stave borders (no gaps), each stave bulges radially & has its own tone
    stave_top = []
    stave_bot = []
    for s_i in range(staves):
        a0 = 2 * math.pi * s_i / staves
        am = 2 * math.pi * (s_i + 0.5) / staves
        a1 = 2 * math.pi * (s_i + 1) / staves
        bulge = rng.uniform(0.010, 0.022)
        k = rng.uniform(0.84, 1.04)
        col = ck(k, 0.5)
        rows = []
        for t in ts:
            re = rad(t) * 0.992
            rm = rad(t) * (0.992 + bulge / R * 0.5)
            pc = shade_col(col, 0.88 + 0.10 * t)
            v0 = mb.vert(base + Vector((math.cos(a0) * re, math.sin(a0) * re, t * H)), pc)
            vm = mb.vert(base + Vector((math.cos(am) * rm, math.sin(am) * rm, t * H)), shade_col(pc, 1.05))
            v1 = mb.vert(base + Vector((math.cos(a1) * re, math.sin(a1) * re, t * H)), pc)
            rows.append((v0, vm, v1))
        stave_bot.append(rows[0])
        stave_top.append(rows[-1])
        u0, um, u1 = a0 * R * 1.01, am * R * 1.01, a1 * R * 1.01
        for i in range(len(ts) - 1):
            va, vb = ts[i] * H, ts[i + 1] * H
            mb.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0], mat_stave,
                    [(u0, va), (um, va), (um, vb), (u0, vb)])
            mb.quad(rows[i][1], rows[i][2], rows[i + 1][2], rows[i + 1][1], mat_stave,
                    [(um, va), (u1, va), (u1, vb), (um, vb)])
    # flat lids: scalloped fans sharing the stave rim vertices exactly (no gaps, no overhang)
    ctr_top = mb.vert((base.x, base.y, base.z + H + 0.004), ck(0.62, 0.4))
    ctr_bot = mb.vert((base.x, base.y, base.z - 0.004), ck(0.58, 0.4))
    for s_i in range(staves):
        v0, vm, v1 = stave_top[s_i]
        mb.tri(ctr_top, v0, vm, "mat_plank_dark", [(0.5, 0.5), (0.2, 0.2), (0.4, 0.2)])
        mb.tri(ctr_top, vm, v1, "mat_plank_dark", [(0.5, 0.5), (0.4, 0.2), (0.6, 0.2)])
        b0, bm, b1 = stave_bot[s_i]
        mb.tri(ctr_bot, bm, b0, "mat_plank_dark", [(0.5, 0.5), (0.4, 0.2), (0.2, 0.2)])
        mb.tri(ctr_bot, b1, bm, "mat_plank_dark", [(0.5, 0.5), (0.6, 0.2), (0.4, 0.2)])
    # iron hoops
    if hoops > 0:
        hoop_ts = [0.10, 0.50, 0.90] if hoops >= 3 else ([0.16, 0.84] if hoops == 2 else [0.5])
        N = staves if lod == 0 else max(8, staves - 4)
        M = 4 if lod == 0 else 3
        for ht in hoop_ts[:hoops]:
            r = rad(ht) + 0.014
            add_torus(mb, (base.x, base.y, base.z + ht * H), (0, 0, 1), r, 0.026, N, M, "mat_metal",
                      col=ck(0.82 + rng.uniform(-0.05, 0.05), 0.2))
    # top bung plug
    if lod == 0 and plug:
        add_box(mb, (base.x + 0.10, base.y + 0.02, base.z + H + 0.014), (0.09, 0.09, 0.05), "mat_wood",
                rot=rot_euler(rz=0.4), col=ck(0.84))


def add_crate(mb: MB, base, size=(0.8, 0.8, 0.8), yaw=0.0, detail=1, seed=0, rng=None,
              mat_frame="mat_plank_dark", mat_plank="mat_plank"):
    """Wooden crate: detail 1 = full planks/frame/nails, 0 = medium, -1 = lite (core + frame)."""
    rng = rng or random.Random(seed * 17 + 3)
    sx, sy, sz = size
    c = Vector(base) + Vector((0, 0, sz * 0.5))
    R = Matrix.Rotation(yaw, 3, "Z")
    def wpt(x, y, z):
        return c + R @ Vector((x, y, z))
    post = 0.065
    rail = 0.055
    if detail < 0:
        # lite crate: solid core + corner posts + top/bottom frame
        add_box(mb, c, (sx - 0.05, sy - 0.05, sz - 0.05), mat_plank, rot=R,
                col=ck(rng.uniform(0.88, 1.0), 0.5), uv_scale=1.0, uv_off=(rng.uniform(0, 3), rng.uniform(0, 3)))
        for sx_, sy_ in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
            px, py = sx_ * (sx * 0.5 - post * 0.5 + 0.008), sy_ * (sy * 0.5 - post * 0.5 + 0.008)
            add_beam(mb, wpt(px, py, -sz * 0.5 - 0.002), wpt(px, py, sz * 0.5 + 0.008), post, post, mat_frame,
                     up_hint=R @ Vector((0, 1, 0)), chamfer=0.0, col=ck(rng.uniform(0.86, 1.0), 0.8), uv_scale=1.0)
        for zsign in (-1, 1):
            zc = zsign * (sz * 0.5 - rail * 0.5)
            for sgn in (-1, 1):
                yc = sgn * (sy * 0.5 + 0.002 - rail * 0.5)
                add_beam(mb, wpt(-sx * 0.5 + post * 0.5 - 0.006, yc, zc),
                         wpt(sx * 0.5 - post * 0.5 + 0.006, yc, zc),
                         rail, rail, mat_frame, up_hint=R @ Vector((0, 0, 1)), chamfer=0.0,
                         col=ck(rng.uniform(0.86, 1.0), 0.8), uv_scale=1.0)
                xc = sgn * (sx * 0.5 + 0.002 - rail * 0.5)
                add_beam(mb, wpt(xc, -sy * 0.5 + post * 0.5 - 0.006, zc),
                         wpt(xc, sy * 0.5 - post * 0.5 + 0.006, zc),
                         rail, rail, mat_frame, up_hint=R @ Vector((0, 0, 1)), chamfer=0.0,
                         col=ck(rng.uniform(0.86, 1.0), 0.8), uv_scale=1.0)
        return
    n_planks = 3 if detail >= 1 else 2
    pw = (sz - 0.055) / n_planks
    for side in range(4):
        ang = side * math.pi / 2
        nrm = Vector((math.cos(ang), math.sin(ang), 0))
        tan = Vector((-math.sin(ang), math.cos(ang), 0))
        half_face = (sx if side % 2 == 0 else sy) * 0.5
        face_w = (sy if side % 2 == 0 else sx) - 0.03
        for i in range(n_planks):
            zc = -sz * 0.5 + 0.04 + pw * (i + 0.5)
            k = rng.uniform(0.86, 1.03)
            center = c + R @ (tan * rng.uniform(-0.012, 0.012) + nrm * (half_face - 0.014) + Vector((0, 0, zc)))
            # columns (nrm, tan, z) are right-handed (nrm x tan = +z)
            M = R @ Matrix(((nrm.x, tan.x, 0), (nrm.y, tan.y, 0), (0, 0, 1)))
            add_box(mb, center, (0.028, face_w, pw - 0.012), mat_plank, rot=M,
                    uv_scale=1.0, col=ck(k, 0.5), uv_off=(rng.uniform(0, 3), rng.uniform(0, 3)))
    nb = 3 if detail >= 1 else 2
    for zsign in (-1, 1):
        zc = zsign * (sz * 0.5 - 0.016)
        for i in range(nb):
            yc = -sy * 0.5 + sy * (i + 0.5) / nb
            add_box(mb, c + R @ Vector((0, yc, zc)), (sx - 0.03, sy / nb - 0.012, 0.03), mat_plank, rot=R,
                    uv_scale=1.0, col=ck(rng.uniform(0.84, 1.0), 0.5))
    # frame: 4 corner posts + top/bottom rails (rails tucked into the posts, flush-ish outer faces)
    for sx_, sy_ in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
        px, py = sx_ * (sx * 0.5 - post * 0.5 + 0.008), sy_ * (sy * 0.5 - post * 0.5 + 0.008)
        add_beam(mb, wpt(px, py, -sz * 0.5 - 0.002), wpt(px, py, sz * 0.5 + 0.008), post, post, mat_frame,
                 up_hint=R @ Vector((0, 1, 0)), chamfer=0.012 if detail >= 1 else 0.0,
                 col=ck(rng.uniform(0.85, 1.0), 0.8), uv_scale=1.0, rng=rng, jitter=0.003 if detail >= 1 else 0.0)
    for zsign in (-1, 1):
        zc = zsign * (sz * 0.5 - rail * 0.5 + 0.0)
        for sgn in (-1, 1):
            yc = sgn * (sy * 0.5 + 0.002 - rail * 0.5)
            add_beam(mb, wpt(-sx * 0.5 + post * 0.5 - 0.006, yc, zc),
                     wpt(sx * 0.5 - post * 0.5 + 0.006, yc, zc),
                     rail, rail, mat_frame, up_hint=R @ Vector((0, 0, 1)), chamfer=0.0,
                     col=ck(rng.uniform(0.86, 1.0), 0.8), uv_scale=1.0)
            xc = sgn * (sx * 0.5 + 0.002 - rail * 0.5)
            add_beam(mb, wpt(xc, -sy * 0.5 + post * 0.5 - 0.006, zc),
                     wpt(xc, sy * 0.5 - post * 0.5 + 0.006, zc),
                     rail, rail, mat_frame, up_hint=R @ Vector((0, 0, 1)), chamfer=0.0,
                     col=ck(rng.uniform(0.86, 1.0), 0.8), uv_scale=1.0)
    if detail >= 1:
        # diagonal braces on the two X faces
        for sgn in (-1, 1):
            offx = sgn * (sx * 0.5 + 0.012)
            L2 = sy - 0.16
            a = c + R @ Vector((offx, -L2 * 0.5, -sz * 0.5 + 0.09))
            b_ = c + R @ Vector((offx, L2 * 0.5, sz * 0.5 - 0.09))
            add_beam(mb, a, b_, 0.075, 0.026, mat_frame, up_hint=R @ Vector((1, 0, 0)), chamfer=0.0,
                     col=ck(0.9, 0.8), uv_scale=1.0)
        for sx_ in (1, -1):
            for sy_ in (1, -1):
                for zz in (sz * 0.5 - 0.03, -sz * 0.5 + 0.03):
                    p = wpt(sx_ * (sx * 0.5 + 0.012), sy_ * (sy * 0.5 - post * 0.5 + 0.002), zz)
                    add_bolt(mb, p, R @ Vector((sx_, 0, 0)), r=0.018, h=0.012, col=ck(0.85, 0.2))


# ============================================================================ outpost_hut_a
def build_hut_a(lod: int) -> MB:
    rng = random.Random(9101 + lod * 500)
    mb = MB()
    # --- geometry constants
    dx, dy = 3.15, 2.35          # deck half extents (6.3 x 4.7)
    deck_z = 1.12
    cab_x, cab_y0, cab_y1 = 2.15, -1.85, 0.75   # cabin footprint 4.3 x 2.6
    wall_top = 3.35
    ridge_y, ridge_z = -0.55, 4.72
    posts_x = (-2.85, -0.95, 0.95, 2.85) if lod == 0 else (-2.8, 0.0, 2.8)
    posts_y = (-2.1, 2.05) if lod == 0 else (-2.1, 2.05)

    # --- stilts + braces
    stilt_sides = 7 if lod == 0 else 5
    for px in posts_x:
        for py in posts_y:
            hshift = rng.uniform(-0.05, 0.05)
            sp = [Vector((px + hshift, py, 0.0)), Vector((px, py, deck_z - 0.16))]
            add_tube(mb, sp, [0.17, 0.14], stilt_sides, "mat_wood", u_repeat=1.0, v_scale=0.8,
                     col_fn=lambda tf, j, p: ck(0.78 + 0.14 * tf + 0.04 * math.sin(j * 1.7 + p.z * 3)))
            if lod == 0:
                add_torus(mb, (px, py, 0.10), (0, 0, 1), 0.18, 0.03, 6, 3, "mat_wood", col=ck(0.82))
    # rim beams under deck
    for py in posts_y:
        add_beam(mb, (-3.0, py, deck_z - 0.10), (3.0, py, deck_z - 0.10), 0.18, 0.18, "mat_wood",
                 up_hint=(0, 0, 1), chamfer=0.02, col=ck(0.82), uv_scale=0.8, rng=rng, jitter=0.006)
    for px in (-2.85, 0.0, 2.85):
        add_beam(mb, (px, -2.2, deck_z - 0.11), (px, 2.15, deck_z - 0.11), 0.16, 0.16, "mat_wood",
                 up_hint=(0, 0, 1), chamfer=0.02, col=ck(0.8), uv_scale=0.8, rng=rng, jitter=0.006)
    # diagonal braces (front + sides)
    braces = [((-2.85, 2.05, 0.28), (-0.95, 2.05, deck_z - 0.2)),
              ((2.85, 2.05, 0.28), (0.95, 2.05, deck_z - 0.2)),
              ((-2.85, -2.1, 0.3), (-2.85, 2.05, deck_z - 0.2)),
              ((2.85, -2.1, 0.3), (2.85, 2.05, deck_z - 0.2))]
    if lod == 0:
        braces += [((-2.85, 2.05, deck_z - 0.22), (-2.0, 2.05, 0.22)),
                   ((2.85, -2.1, 0.35), (-2.85, -2.1, deck_z - 0.25)),
                   ((2.85, 2.05, 0.35), (2.85, -2.1, deck_z - 0.25))]
    for a, b_ in braces:
        add_beam(mb, a, b_, 0.085, 0.075, "mat_wood", up_hint=(0, 1, 0) if abs(a[1] - b_[1]) > 1.0 else (1, 0, 0),
                 chamfer=0.0, col=ck(0.8), uv_scale=0.8, rng=rng, jitter=0.004)

    # --- deck boards (along X, uneven)
    n_db = 15 if lod == 0 else 7
    board_w = (2 * dy + 0.3) / n_db
    for i in range(n_db):
        y = -dy - 0.12 + board_w * (i + 0.5)
        x_end = dx + rng.uniform(-0.12, 0.14)
        x_start = -dx + rng.uniform(-0.14, 0.12)
        z = deck_z + rng.uniform(-0.012, 0.012)
        tilt = rng.uniform(-0.012, 0.012)
        add_beam(mb, (x_start, y, z + tilt), (x_end, y, z - tilt), board_w - 0.035, 0.07, "mat_plank",
                 up_hint=(0, 0, 1), chamfer=0.0, col=ck(rng.uniform(0.82, 1.02), 0.5),
                 uv_scale=0.9, rng=rng, jitter=0.006 if lod == 0 else 0.0)
    # fascia beam front
    add_beam(mb, (-dx, dy + 0.02, deck_z - 0.09), (dx, dy + 0.02, deck_z - 0.09), 0.14, 0.17, "mat_wood",
             chamfer=0.018, col=ck(0.78), uv_scale=0.8, rng=rng, jitter=0.005)

    # --- steps (front, x from -1.5 to 0.1)
    if lod == 0:
        for k, (yy, zz) in enumerate(((2.66, 0.76), (2.98, 0.40))):
            add_beam(mb, (-1.5, yy, zz), (0.1, yy, zz), 0.30, 0.065, "mat_plank",
                     up_hint=(0, 0, 1), chamfer=0.014, col=ck(0.86 + 0.05 * k, 0.5),
                     uv_scale=0.9, rng=rng, jitter=0.006)
        for sx in (-1.42, 0.02):
            add_beam(mb, (sx, 2.28, deck_z - 0.13), (sx, 3.12, 0.06), 0.10, 0.16, "mat_wood",
                     up_hint=(1, 0, 0), chamfer=0.014, col=ck(0.78), uv_scale=0.8)
    else:
        add_beam(mb, (-1.4, 2.8, 0.55), (0.0, 2.8, 0.55), 0.32, 0.09, "mat_plank", chamfer=0, col=ck(0.86, 0.5))

    # --- cabin walls helper
    def wall_planks(axis, fixed, t0, t1, z0, z1, thickness=0.05, width=0.27, mat="mat_plank_dark",
                    facing=1, skip_spans=()):
        """Vertical boards along `axis` ('x' or 'y') at coordinate `fixed`."""
        if lod == 1:
            width = width * 1.8
        n = max(1, int(round((t1 - t0) / width)))
        bw = (t1 - t0) / n
        for i in range(n):
            a = t0 + i * bw
            b_ = a + bw
            mid = (a + b_) / 2
            if any(s0 <= mid <= s1 for (s0, s1) in skip_spans):
                continue
            zb = z0 + rng.uniform(-0.01, 0.01)
            zt = z1 + rng.uniform(-0.05, 0.05)
            if lod == 0:
                w_ = bw - 0.018
                k = rng.uniform(0.82, 1.04)
                if axis == "x":
                    p0 = Vector((a + 0.009, fixed + rng.uniform(-0.012, 0.012), zb))
                    p1 = Vector((b_ - 0.009, fixed + rng.uniform(-0.012, 0.012), zt))
                else:
                    p0 = Vector((fixed + rng.uniform(-0.012, 0.012), a + 0.009, zb))
                    p1 = Vector((fixed + rng.uniform(-0.012, 0.012), b_ - 0.009, zt))
                # board from p0 to p1 with width = thickness, thickness = band width? build as box
                if axis == "x":
                    cx, cy = (a + b_) * 0.5, fixed
                    size = (w_, thickness, zt - zb)
                else:
                    cx, cy = fixed, (a + b_) * 0.5
                    size = (thickness, w_, zt - zb)
                add_box(mb, (cx, cy, (zb + zt) * 0.5), size, mat, col=ck(k, 0.7),
                        col_grad=(0.86, 1.02), uv_scale=1.0)
            else:
                # LOD1: coarser wider boards
                if axis == "x":
                    cx, cy, size = (a + b_) * 0.5, fixed, (bw - 0.02, thickness, zt - zb)
                else:
                    cx, cy, size = fixed, (a + b_) * 0.5, (thickness, bw - 0.02, zt - zb)
                add_box(mb, (cx, cy, (zb + zt) * 0.5), size, mat, col=ck(0.9, 0.7), col_grad=(0.86, 1.0))

    # back wall (y = -1.85)
    wall_planks("x", cab_y0, -cab_x, cab_x, deck_z, wall_top, skip_spans=())
    # left wall (x = -2.15)
    wall_planks("y", -cab_x, cab_y0, cab_y1, deck_z, wall_top)
    # right wall with window (y from -0.55 to 0.25, z 2.25..3.0) -> split into lower / upper board sections
    win_y0, win_y1, win_z0, win_z1 = -0.55, 0.25, 2.25, 3.0
    wall_planks("y", cab_x, cab_y0, cab_y1, deck_z, wall_top, skip_spans=((win_y0, win_y1),))
    # lower & upper boards in window strip
    for (za, zb) in ((deck_z, win_z0), (win_z1, wall_top)):
        if lod == 0:
            for bi in range(3):
                yy = win_y0 + (win_y1 - win_y0) * (bi + 0.5) / 3
                add_box(mb, (cab_x, yy, (za + zb) * 0.5), (0.05, (win_y1 - win_y0) / 3 - 0.016, zb - za),
                        "mat_plank_dark", col=ck(rng.uniform(0.82, 0.98), 0.7), col_grad=(0.86, 1.0))
        else:
            add_box(mb, (cab_x, (win_y0 + win_y1) * 0.5, (za + zb) * 0.5), (0.05, win_y1 - win_y0, zb - za),
                    "mat_plank_dark", col=ck(0.9, 0.7))
    # front wall (y = 0.75): door x[-1.7,-0.9] z to 3.05; counter opening x[-0.4,1.5] z 2.05..3.15
    door_x0, door_x1, door_z1 = -1.7, -0.9, 3.02
    c_x0, c_x1, c_z0, c_z1 = -0.4, 1.5, 2.05, 3.12
    # full-height strips left/right of openings
    wall_planks("x", cab_y1, -cab_x, door_x0, deck_z, wall_top)
    wall_planks("x", cab_y1, door_x1, c_x0, deck_z, wall_top)
    wall_planks("x", cab_y1, c_x1, cab_x, deck_z, wall_top)
    # above door
    wall_planks("x", cab_y1, door_x0, door_x1, door_z1, wall_top)
    # below/above counter opening
    wall_planks("x", cab_y1, c_x0, c_x1, deck_z, c_z0)
    wall_planks("x", cab_y1, c_x0, c_x1, c_z1, wall_top)

    # dark interior shell (seals plank gaps; reads as shadowed interior)
    add_box(mb, (0.0, (cab_y0 + cab_y1) * 0.5, (deck_z + wall_top) * 0.5),
            (2 * cab_x - 0.12, cab_y1 - cab_y0 - 0.12, wall_top - deck_z - 0.06), "mat_plank_dark",
            col=ck(0.52, 0.5))

    # corner posts & wall plates
    cp = 0.15
    for px, py in ((cab_x, cab_y0), (cab_x, cab_y1), (-cab_x, cab_y0), (-cab_x, cab_y1)):
        add_beam(mb, (px, py, deck_z), (px, py, wall_top + 0.10), cp, cp, "mat_wood",
                 up_hint=(0, 1, 0), chamfer=0.022 if lod == 0 else 0, col=ck(rng.uniform(0.84, 0.96)),
                 uv_scale=0.9, rng=rng, jitter=0.006 if lod == 0 else 0.0)
    for py in (cab_y0, cab_y1):
        add_beam(mb, (-cab_x - 0.08, py, wall_top), (cab_x + 0.08, py, wall_top), 0.13, 0.12, "mat_wood",
                 chamfer=0.016 if lod == 0 else 0, col=ck(0.84), uv_scale=0.9, rng=rng, jitter=0.005)
    for px in (-cab_x, cab_x):
        add_beam(mb, (px, cab_y0 - 0.06, wall_top), (px, cab_y1 + 0.06, wall_top), 0.13, 0.12, "mat_wood",
                 up_hint=(0, 0, 1), chamfer=0.016 if lod == 0 else 0, col=ck(0.84), uv_scale=0.9)
    # horizontal belt beam across front below counter
    add_beam(mb, (-cab_x, cab_y1 + 0.02, c_z0 - 0.12), (cab_x, cab_y1 + 0.02, c_z0 - 0.12), 0.10, 0.10,
             "mat_wood", chamfer=0.014 if lod == 0 else 0, col=ck(0.84), uv_scale=0.9)

    # --- counter shelf + brackets + cream curtain
    if lod == 0:
        add_beam(mb, (c_x0 - 0.12, cab_y1 + 0.19, c_z0), (c_x1 + 0.12, cab_y1 + 0.19, c_z0), 0.36, 0.07,
                 "mat_plank", up_hint=(0, 0, 1), chamfer=0.018, col=ck(0.94, 0.5), uv_scale=0.9, rng=rng, jitter=0.006)
        for bx in (c_x0 + 0.10, (c_x0 + c_x1) * 0.5, c_x1 - 0.10):
            add_beam(mb, (bx, cab_y1, c_z0 - 0.28), (bx, cab_y1 + 0.32, c_z0 - 0.04), 0.06, 0.07, "mat_wood",
                     up_hint=(1, 0, 0), chamfer=0.01, col=ck(0.8), uv_scale=0.9)
        # cream curtain inside counter opening (ragged bottom)
        cols_n = 5
        for ci in range(cols_n):
            x0 = c_x0 + 0.05 + (c_x1 - c_x0 - 0.1) * ci / cols_n
            x1 = c_x0 + 0.05 + (c_x1 - c_x0 - 0.1) * (ci + 1) / cols_n
            ztop = c_z1 - 0.02
            zbot = c_z0 + 0.06 + rng.uniform(0.0, 0.12)
            add_quad(mb, [Vector((x0, cab_y1 - 0.045, zbot)), Vector((x1, cab_y1 - 0.045, zbot)),
                          Vector((x1, cab_y1 - 0.025, ztop)), Vector((x0, cab_y1 - 0.025, ztop))],
                     "mat_cloth_cream", [(0, 0), (0.5, 0), (0.5, 1), (0, 1)], col=ck(rng.uniform(0.88, 1.0)))
    else:
        add_box(mb, ((c_x0 + c_x1) * 0.5, cab_y1 + 0.16, c_z0), (c_x1 - c_x0 + 0.15, 0.30, 0.08), "mat_plank",
                col=ck(0.92, 0.5))

    # --- door (partially open) + dark interior back
    if lod == 0:
        add_box(mb, ((door_x0 + door_x1) * 0.5, cab_y0 + 0.3, (deck_z + door_z1) * 0.5),
                (door_x1 - door_x0, 0.05, door_z1 - deck_z), "mat_plank_dark", col=ck(0.45, 0.5))
        # open door leaf hinged at x=door_x0
        hinge = Vector((door_x0, cab_y1 + 0.02, deck_z))
        ang = -1.15
        R = Matrix.Rotation(ang, 3, "Z")
        for i in range(3):
            w_ = (door_x1 - door_x0) / 3 - 0.015
            off = R @ Vector(((i + 0.5) * (w_ + 0.015), 0, 0))
            add_box(mb, hinge + off + Vector((0, 0, 0.92)), (w_, 0.055, 1.85), "mat_plank",
                    rot=R, col=ck(rng.uniform(0.82, 0.98), 0.6), col_grad=(0.86, 1.0))
        for zz in (0.35, 1.45):
            p = hinge + R @ Vector((0.36, 0.035, zz))
            add_box(mb, p, (0.62, 0.025, 0.075), "mat_metal", rot=R, col=ck(0.78, 0.2))
    # window frame (right wall)
    if lod == 0:
        wf = 0.075
        for zz in (win_z0 - 0.02, win_z1 + 0.02):
            add_beam(mb, (cab_x + 0.045, win_y0 - 0.06, zz), (cab_x + 0.045, win_y1 + 0.06, zz), 0.09, wf,
                     "mat_wood", up_hint=(0, 0, 1), chamfer=0.0, col=ck(0.86))
        for yy in (win_y0 - 0.02, win_y1 + 0.02):
            add_beam(mb, (cab_x + 0.045, yy, win_z0 - 0.06), (cab_x + 0.045, yy, win_z1 + 0.06), 0.09, wf,
                     "mat_wood", up_hint=(0, 0, 1), chamfer=0.0, col=ck(0.86))
        add_beam(mb, (cab_x + 0.05, win_y0, win_z0), (cab_x + 0.05, win_y1, win_z0), 0.14, 0.05, "mat_plank",
                 chamfer=0.01, col=ck(0.92, 0.5))

    # --- roof
    roof_x = cab_x + 0.72
    eave_front = (1.95, 3.02)
    eave_back = (-2.65, 3.08)
    def roof_z(y):
        if y >= ridge_y:
            t = (y - ridge_y) / (eave_front[0] - ridge_y)
            return lerp(ridge_z, eave_front[1], t)
        t = (y - ridge_y) / (eave_back[0] - ridge_y)
        return lerp(ridge_z, eave_back[1], t)
    # roof deck slabs (thin boxes along slope)
    for (ya, yb_) in ((ridge_y, eave_front[0]), (ridge_y, eave_back[0])):
        za, zb = roof_z(ya), roof_z(yb_)
        mid = Vector((0, (ya + yb_) * 0.5, (za + zb) * 0.5 - 0.05))
        Ls = math.hypot(yb_ - ya, zb - za)
        pitch = math.atan2(za - zb, abs(yb_ - ya)) * (1 if yb_ > ya else -1)
        R = Matrix.Rotation(pitch, 3, "X")
        add_box(mb, mid, (roof_x * 2 - 0.10, Ls, 0.07), "mat_roof", rot=R, col=ck(0.72, 0.4), uv_scale=0.8)
    # shingles (rows along slope, staggered, jittered)
    if lod == 0:
        rows_per_slope = 3
        n_sh = 11
        for slope_i, (ya, yb_) in enumerate(((ridge_y, eave_front[0]), (ridge_y, eave_back[0]))):
            for r_i in range(rows_per_slope):
                ta = r_i / rows_per_slope
                tb_ = (r_i + 1) / rows_per_slope + 0.05
                ya_s = lerp(ya, yb_, ta)
                yb_s = lerp(ya, yb_, min(1.0, tb_))
                za_s, zb_s = roof_z(ya_s) + 0.04, roof_z(yb_s) + 0.04
                for j in range(n_sh):
                    x0 = -roof_x + (roof_x * 2) * (j + (0.5 if r_i % 2 else 0.0)) / n_sh
                    x1 = x0 + (roof_x * 2) / n_sh
                    x0 = max(-roof_x, x0)
                    x1 = min(roof_x, x1)
                    if x1 - x0 < 0.15:
                        continue
                    jz = rng.uniform(-0.015, 0.015)
                    dxj = rng.uniform(-0.03, 0.03)
                    p0 = Vector((x0 + 0.012 + dxj, ya_s, za_s + jz + 0.02))
                    p1 = Vector((x1 - 0.012 + dxj, yb_s + 0.06, zb_s + jz + 0.02))
                    # shingle slab as beam: width along X, thickness along normal
                    mid = (p0 + p1) * 0.5
                    Ls = (p1 - p0).length
                    dirv = (p1 - p0)
                    dirv.z = 0
                    if dirv.length < 1e-6:
                        continue
                    dvec = (p1 - p0).normalized()
                    # up normal of roof: perpendicular in YZ plane
                    nrm = Vector((0, -dvec.z, dvec.y))
                    if nrm.z < 0:
                        nrm = -nrm
                    side = nrm.cross(dvec).normalized()
                    M = Matrix(((dvec.x, side.x, nrm.x), (dvec.y, side.y, nrm.y), (dvec.z, side.z, nrm.z)))
                    add_box(mb, mid + nrm * 0.012, (Ls, abs(x1 - x0) - 0.025, 0.045), "mat_roof", rot=M,
                            col=ck(rng.uniform(0.78, 1.04), 0.4), uv_scale=1.0,
                            jitter=0.012, rng=rng, uv_off=(rng.uniform(0, 2), rng.uniform(0, 2)))
    # ridge beam + bargeboards + gable ends
    add_beam(mb, (-roof_x, ridge_y, ridge_z + 0.08), (roof_x, ridge_y, ridge_z + 0.08), 0.20, 0.12, "mat_wood",
             chamfer=0.02 if lod == 0 else 0, col=ck(0.82), uv_scale=0.8, rng=rng, jitter=0.006)
    if lod == 0:
        for sx in (-roof_x, roof_x):
            for (ya, yb_) in ((ridge_y, eave_front[0]), (ridge_y, eave_back[0])):
                za, zb = roof_z(ya) - 0.02, roof_z(yb_) - 0.02
                add_beam(mb, (sx, ya, za), (sx, yb_, zb), 0.09, 0.16, "mat_wood", up_hint=(1, 0, 0), chamfer=0.014,
                         col=ck(0.8), uv_scale=0.8)
    # gable triangles (planks) at x = +-cab_x
    for sx in (-cab_x, cab_x):
        n_g = 5
        y_span0, y_span1 = cab_y0, cab_y1
        for gi in range(n_g):
            ga = y_span0 + (y_span1 - y_span0) * gi / n_g
            gb = y_span0 + (y_span1 - y_span0) * (gi + 1) / n_g
            gm = (ga + gb) * 0.5
            ztop = roof_z(gm) - 0.06
            if lod == 0:
                add_box(mb, (sx, gm, (wall_top + ztop) * 0.5), (0.05, gb - ga - 0.02, ztop - wall_top),
                        "mat_plank_dark", col=ck(rng.uniform(0.78, 0.94), 0.7), col_grad=(0.84, 1.0))
            else:
                add_box(mb, (sx, gm, (wall_top + ztop) * 0.5), (0.05, gb - ga, ztop - wall_top),
                        "mat_plank_dark", col=ck(0.86, 0.7))

    # --- porch awning (lower roof strip over front deck) + posts
    aw_x = 1.90
    aw_y0, aw_z0 = 1.80, roof_z(1.80) + 0.02
    aw_y1, aw_z1 = 2.72, 2.72
    for sx in (-1.55, 1.55):
        add_beam(mb, (sx, 2.15, deck_z), (sx, 2.15, 2.78), 0.15, 0.15, "mat_wood", up_hint=(0, 1, 0),
                 chamfer=0.022 if lod == 0 else 0, col=ck(0.86), uv_scale=0.9, rng=rng, jitter=0.006 if lod == 0 else 0.0)
        # knee braces
        add_beam(mb, (sx, 2.15, 2.15), (sx, 1.55, 2.74), 0.075, 0.075, "mat_wood", up_hint=(1, 0, 0),
                 chamfer=0.01 if lod == 0 else 0, col=ck(0.8), uv_scale=0.9)
    add_beam(mb, (-1.72, 2.15, 2.74), (1.72, 2.15, 2.74), 0.14, 0.14, "mat_wood",
             chamfer=0.018 if lod == 0 else 0, col=ck(0.84), uv_scale=0.9, rng=rng, jitter=0.005)
    # awning slab
    Ls = math.hypot(aw_y1 - aw_y0, aw_z1 - aw_z0)
    pitch = math.atan2(aw_z0 - aw_z1, aw_y1 - aw_y0)
    M = Matrix.Rotation(pitch, 3, "X")
    mid = Vector((0, (aw_y0 + aw_y1) * 0.5, (aw_z0 + aw_z1) * 0.5))
    add_box(mb, mid, (aw_x * 2, Ls, 0.055), "mat_roof", rot=M, col=ck(0.74, 0.4), uv_scale=0.8)
    if lod == 0:
        n_aw = 7
        for j in range(n_aw):
            x0 = -aw_x + (aw_x * 2) * j / n_aw
            x1 = x0 + (aw_x * 2) / n_aw
            dvec = Vector((0, aw_y1 - aw_y0, aw_z1 - aw_z0)).normalized()
            nrm = Vector((0, -dvec.z, dvec.y))
            if nrm.z < 0:
                nrm = -nrm
            side = nrm.cross(dvec).normalized()
            M2 = Matrix(((dvec.x, side.x, nrm.x), (dvec.y, side.y, nrm.y), (dvec.z, side.z, nrm.z)))
            add_box(mb, mid + Vector(((x0 + x1) * 0.5, 0, 0)) + nrm * 0.035,
                    (Ls * 0.96, (x1 - x0) - 0.025, 0.04), "mat_roof", rot=M2,
                    col=ck(rng.uniform(0.78, 1.04), 0.4), jitter=0.01, rng=rng)

    # --- hanging sign (front right, from porch post)
    if lod == 0:
        bx = Vector((1.55, 2.15, 2.58))
        add_beam(mb, bx, bx + Vector((0.25, 0.85, 0.05)), 0.045, 0.045, "mat_metal", up_hint=(0, 0, 1),
                 chamfer=0.008, col=ck(0.85, 0.2), uv_scale=1.0)
        add_beam(mb, bx + Vector((0.10, 0.10, -0.38)), bx + Vector((0.10, 0.58, 0.0)), 0.035, 0.035, "mat_metal",
                 up_hint=(1, 0, 0), chamfer=0.006, col=ck(0.8, 0.2))
        sx_c = Vector((1.72, 2.86, 2.36))
        for off in (-0.28, 0.28):
            add_tube(mb, [Vector((1.72 + off, 2.86, 2.64)), sx_c + Vector((off, 0, 0.3))], [0.018, 0.018], 4,
                     "mat_rope", v_scale=6.0, col=ck(0.92))
        add_box(mb, sx_c, (0.80, 0.055, 0.58), "mat_plank", rot=rot_euler(rx=0.04, ry=0.03, rz=0.04),
                col=ck(0.96, 0.5), uv_scale=1.0)
        for zz in (-0.255, 0.255):
            add_box(mb, sx_c + Vector((0, -0.034, zz)), (0.82, 0.03, 0.055), "mat_plank_dark",
                    rot=rot_euler(rx=0.04), col=ck(0.82, 0.5))
        for xx in (-0.375, 0.375):
            add_box(mb, sx_c + Vector((xx, -0.034, 0)), (0.055, 0.03, 0.58), "mat_plank_dark",
                    rot=rot_euler(rx=0.04), col=ck(0.82, 0.5))
        # emblem: brass disc + crossed oars
        add_revolved(mb, sx_c + Vector((0, -0.055, 0)), (0, -1, 0),
                     [(0.0, 0.12, "mat_brass"), (0.02, 0.115, "mat_brass"), (0.03, 0.09, "mat_brass")],
                     10, col_fn=lambda tf, j, p: ck(0.95, 0.3),
                     cap_end=True, cap_col=ck(0.9, 0.3))
        for ang in (0.6, -0.6):
            R = rot_euler(ry=ang)
            add_box(mb, sx_c + Vector((0, -0.045, 0)), (0.52, 0.018, 0.045), "mat_plank_dark", rot=R,
                    col=ck(0.7, 0.5))

    # --- flag on pole at front right roof corner
    pole_b = Vector((2.72, 1.15, eave_front[1] - 0.16))
    pole_t = Vector((2.80, 1.05, 4.86))
    add_tube(mb, [pole_b, pole_b.lerp(pole_t, 0.5) + Vector((0.02, 0, 0)), pole_t], [0.045, 0.04, 0.032],
             6, "mat_wood", v_scale=1.0, col_fn=lambda tf, j, p: ck(0.82))
    if lod == 0:
        add_tube(mb, [pole_b, pole_b + Vector((0, 0.0, -0.25))], [0.05, 0.04], 5, "mat_metal", col=ck(0.8, 0.2))
        add_ico(mb, pole_t + Vector((0, 0, 0.04)), 0.055, 1, "mat_brass", col=ck(0.95, 0.3))
        # waving red flag (3x2 quads)
        nu, nv = 4, 2
        gw, gh = 0.86, 0.52
        p_top = pole_t + Vector((0, 0, -0.08))
        dirv = Vector((0.25, -0.95, 0.0)).normalized()
        grid = []
        for jj in range(nv + 1):
            row = []
            for ii in range(nu + 1):
                s, t = ii / nu, jj / nv
                wave = 0.11 * math.sin(s * 5.2 + t * 1.3) * s
                p = p_top + dirv * (gw * s) + Vector((0, 0, -gh * t + 0.10 * s * s)) + Vector((wave * 0.4, wave, -0.05 * s))
                row.append((mb.vert(p, ck(0.85 + 0.15 * s)), (s * 1.5, t * 0.8)))
            grid.append(row)
        for jj in range(nv):
            for ii in range(nu):
                a, ua = grid[jj][ii]
                b_, ub = grid[jj][ii + 1]
                c_, uc = grid[jj + 1][ii + 1]
                d, ud = grid[jj + 1][ii]
                mb.quad(a, b_, c_, d, "mat_cloth_red", [ua, ub, uc, ud])
    else:
        add_quad(mb, [pole_t + Vector((0.02, -0.02, -0.10)), pole_t + Vector((0.25, -0.75, -0.16)),
                      pole_t + Vector((0.25, -0.75, -0.62)), pole_t + Vector((0.02, -0.02, -0.58))], "mat_cloth_red")

    # --- lantern on awning beam (front of counter)
    add_beam(mb, (0.55, 2.15, 2.68), (0.55, 2.55, 2.68), 0.04, 0.04, "mat_metal", up_hint=(0, 0, 1),
             chamfer=0.006 if lod == 0 else 0, col=ck(0.82, 0.2))
    add_beam(mb, (0.55, 2.38, 2.68), (0.55, 2.15, 2.40), 0.035, 0.035, "mat_metal", up_hint=(1, 0, 0),
             chamfer=0.006 if lod == 0 else 0, col=ck(0.82, 0.2))
    add_lantern(mb, (0.55, 2.48, 2.66), size=0.92, lod=lod, rng=rng)

    # --- rope wraps on porch posts
    if lod == 0:
        for sx in (-1.55, 1.55):
            add_helix(mb, (sx, 2.15, deck_z + 0.35), 0.115, 0.05, 1.8, 0.028, 5, "mat_rope",
                      segs_per_turn=6, rng=rng)

    # --- barrel + crate on deck/porch
    if lod == 0:
        add_barrel(mb, (2.35, 1.45, deck_z + 0.035), height=0.86, radius=0.30, staves=8, hoops=2, lod=0,
                   seed=91, lips=False, plug=False)
        add_crate(mb, (-2.2, 1.35, deck_z + 0.035), size=(0.62, 0.62, 0.58), yaw=0.25, detail=-1, seed=92, rng=rng)
    else:
        add_box(mb, (2.35, 1.45, deck_z + 0.45), (0.52, 0.52, 0.84), "mat_plank", col=ck(0.86, 0.4))

    # --- base rocks
    if lod == 0:
        for (rx, ry, rr, rz) in ((-2.5, 2.25, 0.42, 0.4), (-1.3, 2.4, 0.30, 1.7), (2.65, 2.2, 0.46, 2.4),
                                 (2.3, -2.35, 0.34, 0.9)):
            add_rock(mb, 9100 + int(rx * 10), rr, 2, scale=(1.25, 1.0, 0.72), rough=0.26, freq=1.5,
                     pos=(rx, ry, 0.0), rot_z=rz, planes=2, base_col=0.94, uv_scale=0.55)
    else:
        add_rock(mb, 9100, 0.42, 1, scale=(1.25, 1.0, 0.72), pos=(-2.5, 2.25, 0.0), rot_z=0.4, planes=2, base_col=0.94)
        add_rock(mb, 9101, 0.46, 1, scale=(1.25, 1.0, 0.72), pos=(2.65, 2.2, 0.0), rot_z=2.4, planes=2, base_col=0.94)

    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ outpost_hut_b
def build_hut_b(lod: int) -> MB:
    rng = random.Random(9202 + lod * 500)
    mb = MB()
    dx, dy = 3.45, 2.45           # deck 6.9 x 4.9
    deck_z = 1.06
    # main cabin on the right, annex on the left
    mx0, mx1, my0, my1 = -0.85, 2.55, -1.85, 0.55
    ax0, ax1 = -3.15, -0.85       # annex x range (lean-to)
    wall_top = 3.45
    ridge_y, ridge_z = -0.65, 5.20

    # --- stilts + stone foundation blocks
    stilt_pos = [(-3.15, -2.2), (-1.05, -2.2), (1.05, -2.2), (3.15, -2.2),
                 (-3.15, 2.15), (-1.05, 2.15), (1.05, 2.15), (3.15, 2.15)]
    if lod == 1:
        stilt_pos = [(-3.15, -2.2), (0.0, -2.2), (3.15, -2.2), (-3.15, 2.15), (1.0, 2.15), (3.15, 2.15)]
    for (px, py) in stilt_pos:
        sp = [Vector((px + rng.uniform(-0.04, 0.04), py, 0.0)), Vector((px, py, deck_z - 0.15))]
        add_tube(mb, sp, [0.19, 0.155], 7 if lod == 0 else 5, "mat_wood", u_repeat=1.0, v_scale=0.8,
                 col_fn=lambda tf, j, p: ck(0.76 + 0.15 * tf + 0.04 * math.sin(j * 1.9 + p.z * 2.6)))
    for py in (-2.2, 2.15):
        add_beam(mb, (-3.28, py, deck_z - 0.10), (3.28, py, deck_z - 0.10), 0.19, 0.19, "mat_wood",
                 chamfer=0.02, col=ck(0.8), uv_scale=0.8, rng=rng, jitter=0.006)
    for px in (-3.15, -0.2, 3.15):
        add_beam(mb, (px, -2.25, deck_z - 0.11), (px, 2.2, deck_z - 0.11), 0.17, 0.17, "mat_wood",
                 chamfer=0.02, col=ck(0.78), uv_scale=0.8, rng=rng, jitter=0.006)
    braces = [((-3.15, 2.15, 0.25), (-1.05, 2.15, deck_z - 0.2)),
              ((3.15, 2.15, 0.25), (1.05, 2.15, deck_z - 0.2)),
              ((-3.15, -2.2, 0.3), (-3.15, 0.0, deck_z - 0.2)),
              ((3.15, -2.2, 0.3), (3.15, 0.0, deck_z - 0.2)),
              ((3.15, 2.15, 0.35), (3.15, -2.2, deck_z - 0.2))]
    if lod == 0:
        braces += [((-1.05, 2.15, 0.3), (-1.05, 2.15, deck_z - 0.2)),
                   ((-3.15, 2.15, deck_z - 0.22), (-3.15, 0.4, 0.25))]
    for a, b_ in braces:
        up = (0, 1, 0) if abs(a[1] - b_[1]) > 0.9 else (1, 0, 0)
        add_beam(mb, a, b_, 0.09, 0.08, "mat_wood", up_hint=up, chamfer=0.0,
                 col=ck(0.78), uv_scale=0.8)

    # --- deck boards
    n_db = 16 if lod == 0 else 7
    bw = (2 * dy + 0.3) / n_db
    for i in range(n_db):
        y = -dy - 0.12 + bw * (i + 0.5)
        x_end = dx + rng.uniform(-0.14, 0.14)
        x_start = -dx + rng.uniform(-0.14, 0.12)
        z = deck_z + rng.uniform(-0.012, 0.012)
        add_beam(mb, (x_start, y, z), (x_end, y, z + rng.uniform(-0.012, 0.012)), bw - 0.035, 0.075,
                 "mat_plank", chamfer=0.0, col=ck(rng.uniform(0.82, 1.02), 0.5),
                 uv_scale=0.9, rng=rng, jitter=0.006 if lod == 0 else 0.0)
    add_beam(mb, (-dx, dy + 0.02, deck_z - 0.09), (dx, dy + 0.02, deck_z - 0.09), 0.15, 0.18, "mat_wood",
             chamfer=0.018, col=ck(0.78), uv_scale=0.8, rng=rng, jitter=0.005)

    # --- wide steps at the front (x from 0.5 to 2.5)
    if lod == 0:
        for k, (yy, zz) in enumerate(((2.74, 0.72), (3.06, 0.37))):
            add_beam(mb, (0.55, yy, zz), (2.55, yy, zz), 0.34, 0.07, "mat_plank", chamfer=0.015,
                     col=ck(0.88 + 0.04 * k, 0.5), uv_scale=0.9, rng=rng, jitter=0.006)
        for sx in (0.68, 2.42):
            add_beam(mb, (sx, 2.36, deck_z - 0.13), (sx, 3.22, 0.05), 0.11, 0.17, "mat_wood",
                     up_hint=(1, 0, 0), chamfer=0.014, col=ck(0.78), uv_scale=0.8)
    else:
        add_beam(mb, (0.5, 2.9, 0.52), (2.55, 2.9, 0.52), 0.36, 0.1, "mat_plank", chamfer=0, col=ck(0.86, 0.5))

    # --- wall planks helper (same as hut a)
    def wall_planks(axis, fixed, t0, t1, z0, z1, thickness=0.05, width=0.30, mat="mat_plank_dark"):
        if lod == 1:
            width = width * 1.8
        n = max(1, int(round((t1 - t0) / width)))
        bw_ = (t1 - t0) / n
        for i in range(n):
            a = t0 + i * bw_
            b_ = a + bw_
            zb = z0 + rng.uniform(-0.01, 0.01)
            zt = z1 + rng.uniform(-0.05, 0.05)
            if lod == 0:
                w_ = bw_ - 0.018
                if axis == "x":
                    cx, cy = (a + b_) * 0.5, fixed
                    size = (w_, thickness, zt - zb)
                else:
                    cx, cy = fixed, (a + b_) * 0.5
                    size = (thickness, w_, zt - zb)
                add_box(mb, (cx, cy, (zb + zt) * 0.5), size, mat, col=ck(rng.uniform(0.82, 1.02), 0.7),
                        col_grad=(0.86, 1.02), uv_scale=1.0)
            else:
                if axis == "x":
                    cx, cy, size = (a + b_) * 0.5, fixed, (bw_ - 0.02, thickness, zt - zb)
                else:
                    cx, cy, size = fixed, (a + b_) * 0.5, (thickness, bw_ - 0.02, zt - zb)
                add_box(mb, (cx, cy, (zb + zt) * 0.5), size, mat, col=ck(0.9, 0.7), col_grad=(0.86, 1.0))

    # main cabin walls: back, right, front (door x 0.55..1.45, window x -0.35..0.35 z 2.2..2.95),
    # left wall shared with annex (x=-0.85, partly covered by annex roof)
    wall_planks("x", my0, mx0, mx1, deck_z, wall_top)
    wall_planks("y", mx1, my0, my1, deck_z, wall_top)
    wall_planks("y", mx0, my0, my1, deck_z, wall_top)
    # front wall with door & window
    door_x0, door_x1, door_z1 = 0.60, 1.48, 3.08
    win_x0, win_x1, win_z0, win_z1 = -0.38, 0.32, 2.18, 2.95
    wall_planks("x", my1, mx0, win_x0, deck_z, wall_top)
    wall_planks("x", my1, win_x1, door_x0, deck_z, wall_top)
    wall_planks("x", my1, door_x1, mx1, deck_z, wall_top)
    wall_planks("x", my1, win_x0, win_x1, deck_z, win_z0)
    wall_planks("x", my1, win_x0, win_x1, win_z1, wall_top)
    wall_planks("x", my1, door_x0, door_x1, door_z1, wall_top)

    # annex walls (lower, x from ax0 to ax1, front at y=0.2, back at y=-1.55)
    an_y0, an_y1 = -1.55, 0.25
    an_top = 2.92
    wall_planks("x", an_y0, ax0, ax1, deck_z, an_top, mat="mat_plank")
    wall_planks("y", ax0, an_y0, an_y1, deck_z, an_top, mat="mat_plank")
    wall_planks("x", an_y1, ax0, ax1 - 0.75, deck_z, an_top, mat="mat_plank")
    # open serving hatch on annex front right (x -1.5..-0.95) with lower boards + top lintel
    wall_planks("x", an_y1, ax1 - 0.75, ax1, deck_z, deck_z + 0.95, mat="mat_plank")
    wall_planks("x", an_y1, ax1 - 0.75, ax1, an_top - 0.28, an_top, mat="mat_plank")
    if lod == 0:
        add_beam(mb, (ax1 - 0.85, an_y1 + 0.16, deck_z + 0.95), (ax1 + 0.08, an_y1 + 0.16, deck_z + 0.95),
                 0.34, 0.065, "mat_plank", chamfer=0.015, col=ck(0.94, 0.5), uv_scale=0.9, rng=rng, jitter=0.005)
        add_box(mb, (ax1 - 0.4, an_y0 + 0.25, (deck_z + an_top) * 0.5), (0.7, 0.04, an_top - deck_z),
                "mat_plank_dark", col=ck(0.45, 0.5))
    else:
        add_box(mb, (ax1 - 0.4, an_y1 + 0.14, deck_z + 0.95), (0.9, 0.28, 0.08), "mat_plank", col=ck(0.92, 0.5))

    # dark interior shells (seal plank gaps)
    add_box(mb, ((mx0 + mx1) * 0.5, (my0 + my1) * 0.5, (deck_z + wall_top) * 0.5),
            (mx1 - mx0 - 0.12, my1 - my0 - 0.12, wall_top - deck_z - 0.06), "mat_plank_dark", col=ck(0.5, 0.5))
    add_box(mb, ((ax0 + ax1) * 0.5, (an_y0 + an_y1) * 0.5, (deck_z + an_top) * 0.5),
            (ax1 - ax0 - 0.12, an_y1 - an_y0 - 0.12, an_top - deck_z - 0.06), "mat_plank_dark", col=ck(0.5, 0.5))

    # corner posts
    cp = 0.16
    for (px, py, ztop) in ((mx1, my0, wall_top + 0.1), (mx1, my1, wall_top + 0.1), (mx0, my0, wall_top + 0.1),
                           (mx0, my1, wall_top + 0.1), (ax0, an_y0, an_top + 0.05), (ax0, an_y1, an_top + 0.05)):
        add_beam(mb, (px, py, deck_z), (px, py, ztop), cp, cp, "mat_wood", up_hint=(0, 1, 0),
                 chamfer=0.022 if lod == 0 else 0, col=ck(rng.uniform(0.84, 0.96)), uv_scale=0.9,
                 rng=rng, jitter=0.006 if lod == 0 else 0.0)

    # door frame, window frame, bulkhead sign
    if lod == 0:
        add_box(mb, ((door_x0 + door_x1) * 0.5, my0 + 0.28, (deck_z + door_z1) * 0.5),
                (door_x1 - door_x0, 0.05, door_z1 - deck_z), "mat_plank_dark", col=ck(0.4, 0.5))
        # door leaf closed-ish with planks + iron hinges
        for i in range(3):
            dx_ = door_x0 + 0.05 + (door_x1 - door_x0 - 0.1) * (i + 0.5) / 3
            add_box(mb, (dx_, my1 + 0.04, (deck_z + door_z1) * 0.5 - 0.04),
                    ((door_x1 - door_x0 - 0.1) / 3 - 0.015, 0.055, door_z1 - deck_z - 0.08), "mat_plank",
                    col=ck(rng.uniform(0.84, 0.98), 0.6), col_grad=(0.86, 1.0))
        for zz in (deck_z + 0.45, deck_z + 1.45):
            add_box(mb, (door_x0 + 0.22, my1 + 0.075, zz), (0.34, 0.025, 0.07), "mat_metal", col=ck(0.8, 0.2))
        # window frame + shutters
        for zz in (win_z0 - 0.02, win_z1 + 0.02):
            add_beam(mb, (win_x0 - 0.08, my1 + 0.045, zz), (win_x1 + 0.08, my1 + 0.045, zz), 0.10, 0.075,
                     "mat_wood", chamfer=0.0, col=ck(0.86))
        for xx in (win_x0 - 0.02, win_x1 + 0.02):
            add_beam(mb, (xx, my1 + 0.045, win_z0 - 0.05), (xx, my1 + 0.045, win_z1 + 0.05), 0.10, 0.075,
                     "mat_wood", up_hint=(0, 0, 1), chamfer=0.0, col=ck(0.86))
        add_beam(mb, (win_x0 - 0.12, my1 + 0.075, win_z0), (win_x1 + 0.12, my1 + 0.075, win_z0), 0.16, 0.055,
                 "mat_plank", chamfer=0.01, col=ck(0.92, 0.5))
        # open shutters (plank, tilted out)
        for sgn, xh in ((-1, win_x0 - 0.07), (1, win_x1 + 0.07)):
            R = rot_euler(rz=sgn * 0.55)
            add_box(mb, (xh + sgn * 0.10, my1 + 0.12, (win_z0 + win_z1) * 0.5),
                    (0.34, 0.04, win_z1 - win_z0 + 0.06), "mat_plank_dark", rot=R, col=ck(0.84, 0.7))
        # window glow (warm interior)
        add_box(mb, ((win_x0 + win_x1) * 0.5, my1 + 0.01, (win_z0 + win_z1) * 0.5),
                (win_x1 - win_x0 - 0.04, 0.03, win_z1 - win_z0 - 0.04), "mat_glow", col=ck(0.9))

    # --- main gable roof
    roof_x0, roof_x1 = mx0 - 0.62, mx1 + 0.66
    eave_f = (my1 + 1.05, 3.12)
    eave_b = (my0 - 0.72, 3.18)
    def roof_z(y):
        if y >= ridge_y:
            t = (y - ridge_y) / (eave_f[0] - ridge_y)
            return lerp(ridge_z, eave_f[1], t)
        t = (y - ridge_y) / (eave_b[0] - ridge_y)
        return lerp(ridge_z, eave_b[1], t)
    for (ya, yb_) in ((ridge_y, eave_f[0]), (ridge_y, eave_b[0])):
        za, zb = roof_z(ya), roof_z(yb_)
        Ls = math.hypot(yb_ - ya, zb - za)
        pitch = math.atan2(za - zb, abs(yb_ - ya)) * (1 if yb_ > ya else -1)
        R = Matrix.Rotation(pitch, 3, "X")
        add_box(mb, ((roof_x0 + roof_x1) * 0.5, (ya + yb_) * 0.5, (za + zb) * 0.5 - 0.05),
                (roof_x1 - roof_x0 - 0.1, Ls, 0.075), "mat_roof", rot=R, col=ck(0.72, 0.4), uv_scale=0.8)
    if lod == 0:
        rows_per_slope = 3
        n_sh = 11
        for slope_i, (ya, yb_) in enumerate(((ridge_y, eave_f[0]), (ridge_y, eave_b[0]))):
            for r_i in range(rows_per_slope):
                ta = r_i / rows_per_slope
                tb_ = min(1.0, (r_i + 1) / rows_per_slope + 0.05)
                ya_s, yb_s = lerp(ya, yb_, ta), lerp(ya, yb_, tb_)
                za_s, zb_s = roof_z(ya_s) + 0.04, roof_z(yb_s) + 0.04
                for j in range(n_sh):
                    x0 = roof_x0 + (roof_x1 - roof_x0) * (j + (0.5 if r_i % 2 else 0.0)) / n_sh
                    x1 = x0 + (roof_x1 - roof_x0) / n_sh
                    x0 = max(roof_x0, x0)
                    x1 = min(roof_x1, x1)
                    if x1 - x0 < 0.15:
                        continue
                    jz = rng.uniform(-0.016, 0.016)
                    dxj = rng.uniform(-0.03, 0.03)
                    p0 = Vector((x0 + 0.012 + dxj, ya_s, za_s + jz + 0.02))
                    p1 = Vector((x1 - 0.012 + dxj, yb_s + 0.06, zb_s + jz + 0.02))
                    dvec = (p1 - p0).normalized()
                    nrm = Vector((0, -dvec.z, dvec.y))
                    if nrm.z < 0:
                        nrm = -nrm
                    side = nrm.cross(dvec).normalized()
                    M = Matrix(((dvec.x, side.x, nrm.x), (dvec.y, side.y, nrm.y), (dvec.z, side.z, nrm.z)))
                    add_box(mb, (p0 + p1) * 0.5 + nrm * 0.012, ((p1 - p0).length, abs(x1 - x0) - 0.025, 0.045),
                            "mat_roof", rot=M, col=ck(rng.uniform(0.78, 1.04), 0.4), uv_scale=1.0,
                            jitter=0.012, rng=rng, uv_off=(rng.uniform(0, 2), rng.uniform(0, 2)))
    add_beam(mb, (roof_x0, ridge_y, ridge_z + 0.09), (roof_x1, ridge_y, ridge_z + 0.09), 0.22, 0.13, "mat_wood",
             chamfer=0.02 if lod == 0 else 0, col=ck(0.82), uv_scale=0.8, rng=rng, jitter=0.006)
    if lod == 0:
        for sx in (roof_x0, roof_x1):
            for (ya, yb_) in ((ridge_y, eave_f[0]), (ridge_y, eave_b[0])):
                za, zb = roof_z(ya) - 0.02, roof_z(yb_) - 0.02
                add_beam(mb, (sx, ya, za), (sx, yb_, zb), 0.095, 0.17, "mat_wood", up_hint=(1, 0, 0),
                         chamfer=0.014, col=ck(0.8), uv_scale=0.8)
    # gable walls at x=mx0 & mx1
    for sx in (mx0, mx1):
        n_g = 4 if lod == 0 else 3
        for gi in range(n_g):
            ga = my0 + (my1 - my0) * gi / n_g
            gb = my0 + (my1 - my0) * (gi + 1) / n_g
            gm = (ga + gb) * 0.5
            ztop = roof_z(gm) - 0.06
            if lod == 0:
                add_box(mb, (sx, gm, (wall_top + ztop) * 0.5), (0.05, gb - ga - 0.02, ztop - wall_top),
                        "mat_plank_dark", col=ck(rng.uniform(0.78, 0.94), 0.7), col_grad=(0.84, 1.0))
            else:
                add_box(mb, (sx, gm, (wall_top + ztop) * 0.5), (0.05, gb - ga, ztop - wall_top),
                        "mat_plank_dark", col=ck(0.86, 0.7))
    # attic hatch / loft door on the right gable (x=mx1) + small awning
    if lod == 0:
        add_box(mb, (mx1 + 0.045, -0.65, 3.82), (0.06, 0.52, 0.72), "mat_plank", col=ck(0.86, 0.6))
        add_box(mb, (mx1 + 0.078, -0.65, 3.82), (0.03, 0.58, 0.06), "mat_plank_dark", col=ck(0.78, 0.6))
        add_box(mb, (mx1 + 0.078, -0.65, 3.82), (0.03, 0.06, 0.78), "mat_plank_dark", col=ck(0.78, 0.6))
        # dormer hook lantern under gable
        add_beam(mb, (mx1 + 0.04, -0.30, 4.32), (mx1 + 0.55, -0.30, 4.32), 0.04, 0.04, "mat_metal",
                 up_hint=(0, 0, 1), chamfer=0.006, col=ck(0.82, 0.2))
        add_lantern(mb, (mx1 + 0.48, -0.30, 4.30), size=0.85, lod=lod, rng=rng)

    # --- annex lean-to roof (shed): from x=ax0-0.3 sloping down from z=3.28 to z=2.72 at x=ax1+0.25
    ar_x0, ar_x1 = ax0 - 0.35, ax1 + 0.35
    ar_y0, ar_y1 = an_y0 - 0.35, an_y1 + 0.55
    ar_z0, ar_z1 = 3.32, 2.78
    Ls = math.hypot(ar_x1 - ar_x0, ar_z0 - ar_z1)
    pitch = math.atan2(ar_z0 - ar_z1, ar_x1 - ar_x0)
    R = Matrix.Rotation(0, 3, "Z") @ Matrix.Rotation(-pitch, 3, "Y") @ Matrix.Rotation(0, 3, "X")
    # slab tilted: local Y along world Y, local X along slope in XZ
    dvec = Vector((ar_x1 - ar_x0, 0, ar_z1 - ar_z0)).normalized()
    upn = Vector((-dvec.z, 0, dvec.x))
    if upn.z < 0:
        upn = -upn
    side = upn.cross(dvec).normalized()  # ~ +Y or -Y
    M = Matrix(((dvec.x, side.x, upn.x), (dvec.y, side.y, upn.y), (dvec.z, side.z, upn.z)))
    mid = Vector(((ar_x0 + ar_x1) * 0.5, (ar_y0 + ar_y1) * 0.5, (ar_z0 + ar_z1) * 0.5))
    add_box(mb, mid, (Ls, ar_y1 - ar_y0, 0.07), "mat_roof", rot=M, col=ck(0.7, 0.4), uv_scale=0.8)
    if lod == 0:
        n_ar = 8
        for j in range(n_ar):
            y0 = ar_y0 + (ar_y1 - ar_y0) * j / n_ar
            y1 = y0 + (ar_y1 - ar_y0) / n_ar
            for row in range(2):
                ta = row / 2.0 - 0.04
                tb_ = row / 2.0 + 0.55
                pa = Vector((ar_x0, (y0 + y1) * 0.5, ar_z0)) + Vector((ar_x1 - ar_x0, 0, ar_z1 - ar_z0)) * max(0.0, ta)
                pb = Vector((ar_x0, (y0 + y1) * 0.5, ar_z0)) + Vector((ar_x1 - ar_x0, 0, ar_z1 - ar_z0)) * min(1.0, tb_)
                if row == 0:
                    pa = Vector((ar_x0, (y0 + y1) * 0.5, ar_z0))
                # build shingle along slope dvec with width in Y
                dvec2 = (pb - pa).normalized()
                nrm2 = Vector((-dvec2.z, 0, dvec2.x))
                if nrm2.z < 0:
                    nrm2 = -nrm2
                side2 = nrm2.cross(dvec2).normalized()
                M2 = Matrix(((dvec2.x, side2.x, nrm2.x), (dvec2.y, side2.y, nrm2.y), (dvec2.z, side2.z, nrm2.z)))
                add_box(mb, (pa + pb) * 0.5 + nrm2 * 0.03, ((pb - pa).length, (y1 - y0) - 0.025, 0.04),
                        "mat_roof", rot=M2, col=ck(rng.uniform(0.78, 1.04), 0.4), uv_scale=1.0,
                        jitter=0.01, rng=rng)
        add_beam(mb, (ar_x0 - 0.02, ar_y0, ar_z0 - 0.02), (ar_x0 - 0.02, ar_y1, ar_z0 - 0.02), 0.07, 0.14,
                 "mat_wood", up_hint=(0, 0, 1), chamfer=0.012, col=ck(0.8), uv_scale=0.8)
    # annex support posts (front)
    for px in (ax0 + 0.08, ax1 - 0.06):
        add_beam(mb, (px, an_y1 + 0.38, deck_z), (px, an_y1 + 0.38, 2.78 if px < ax1 - 0.3 else 2.72),
                 0.12, 0.12, "mat_wood", up_hint=(0, 1, 0), chamfer=0.016 if lod == 0 else 0,
                 col=ck(0.84), uv_scale=0.9)

    # --- main porch awning over door area (x 0.25 .. 2.85) plus posts
    ft_x0, ft_x1 = 0.15, 2.95
    ft_y0, ft_z0 = my1 + 0.65, roof_z(my1 + 0.65) + 0.01
    ft_y1, ft_z1 = 2.82, 2.72
    for px in (0.35, 2.55):
        add_beam(mb, (px, 2.25, deck_z), (px, 2.25, 2.78), 0.15, 0.15, "mat_wood", up_hint=(0, 1, 0),
                 chamfer=0.02 if lod == 0 else 0, col=ck(0.86), uv_scale=0.9, rng=rng, jitter=0.005)
        add_beam(mb, (px, 2.25, 2.18), (px, 1.75, 2.78), 0.075, 0.075, "mat_wood", up_hint=(1, 0, 0),
                 chamfer=0.01 if lod == 0 else 0, col=ck(0.8), uv_scale=0.9)
    add_beam(mb, (ft_x0 - 0.1, 2.25, 2.74), (ft_x1 + 0.1, 2.25, 2.74), 0.15, 0.14, "mat_wood",
             chamfer=0.018 if lod == 0 else 0, col=ck(0.84), uv_scale=0.9)
    dvec = Vector((0, ft_y1 - ft_y0, ft_z1 - ft_z0)).normalized()
    nrm = Vector((0, -dvec.z, dvec.y))
    if nrm.z < 0:
        nrm = -nrm
    side = nrm.cross(dvec).normalized()
    M = Matrix(((dvec.x, side.x, nrm.x), (dvec.y, side.y, nrm.y), (dvec.z, side.z, nrm.z)))
    mid = Vector(((ft_x0 + ft_x1) * 0.5, (ft_y0 + ft_y1) * 0.5, (ft_z0 + ft_z1) * 0.5))
    add_box(mb, mid, (ft_x1 - ft_x0, (Vector((0, ft_y1 - ft_y0, ft_z1 - ft_z0))).length, 0.06), "mat_roof",
            rot=M, col=ck(0.72, 0.4), uv_scale=0.8)
    if lod == 0:
        n_ft = 8
        for j in range(n_ft):
            x0 = ft_x0 + (ft_x1 - ft_x0) * j / n_ft
            x1 = x0 + (ft_x1 - ft_x0) / n_ft
            add_box(mb, mid + Vector(((x0 + x1) * 0.5 - mid.x, 0, 0)) + nrm * 0.035,
                    ((Vector((0, ft_y1 - ft_y0, ft_z1 - ft_z0))).length * 0.98, (x1 - x0) - 0.025, 0.04),
                    "mat_roof", rot=M, col=ck(rng.uniform(0.78, 1.04), 0.4), uv_scale=1.0, jitter=0.01, rng=rng)

    # --- big hanging sign at front left (from awning beam)
    if lod == 0:
        bar_from = Vector((0.35, 2.25, 2.58))
        add_beam(mb, bar_from, bar_from + Vector((-0.65, 0.55, 0.06)), 0.05, 0.05, "mat_metal",
                 up_hint=(0, 0, 1), chamfer=0.008, col=ck(0.84, 0.2))
        add_beam(mb, bar_from + Vector((-0.05, 0.10, -0.42)), bar_from + Vector((-0.45, 0.40, 0.0)), 0.035, 0.035,
                 "mat_metal", up_hint=(1, 0, 0), chamfer=0.006, col=ck(0.8, 0.2))
        sc = Vector((0.0, 2.92, 2.30))
        for off in (-0.36, 0.36):
            add_tube(mb, [Vector((-0.28 + off, 2.72, 2.66)), sc + Vector((off, 0, 0.33))], [0.02, 0.02], 4,
                     "mat_rope", v_scale=6.0, col=ck(0.92))
        add_box(mb, sc, (1.05, 0.06, 0.68), "mat_plank", rot=rot_euler(rx=0.03, rz=0.03), col=ck(0.95, 0.5),
                uv_scale=1.0)
        for zz in (-0.30, 0.30):
            add_box(mb, sc + Vector((0, -0.038, zz)), (1.08, 0.03, 0.06), "mat_plank_dark",
                    rot=rot_euler(rx=0.03), col=ck(0.8, 0.5))
        for xx in (-0.50, 0.50):
            add_box(mb, sc + Vector((xx, -0.038, 0)), (0.06, 0.03, 0.68), "mat_plank_dark",
                    rot=rot_euler(rx=0.03), col=ck(0.8, 0.5))
        # emblem: brass anchor-ish (ring + bar + flukes) on the board
        add_torus(mb, sc + Vector((0, -0.065, 0.10)), (0, 1, 0), 0.075, 0.022, 10, 4, "mat_brass", col=ck(0.95, 0.3))
        add_box(mb, sc + Vector((0, -0.065, -0.03)), (0.035, 0.03, 0.26), "mat_brass", col=ck(0.92, 0.3))
        add_box(mb, sc + Vector((0, -0.065, 0.03)), (0.20, 0.03, 0.035), "mat_brass", col=ck(0.92, 0.3))
        add_box(mb, sc + Vector((0, -0.065, -0.16)), (0.26, 0.03, 0.04), "mat_brass",
                rot=rot_euler(ry=0.0), col=ck(0.9, 0.3))

    # --- pennant string across the front (red/cream triangles)
    if lod == 0:
        pa = Vector((0.35, 2.3, 2.72))
        pb = Vector((2.55, 2.3, 2.72))
        # sagging rope
        rope_pts = []
        for i in range(7):
            t = i / 6
            p = pa.lerp(pb, t) + Vector((0, 0.05 * math.sin(math.pi * t), -0.16 * math.sin(math.pi * t)))
            rope_pts.append(p)
        add_tube(mb, rope_pts, [0.016] * 7, 4, "mat_rope", v_scale=4.0, col=ck(0.9), cap_start=True, cap_end=True)
        for i in range(8):
            t = (i + 0.5) / 8
            p = pa.lerp(pb, t) + Vector((0, 0.04, -0.16 * math.sin(math.pi * t) - 0.01))
            mat = "mat_cloth_red" if i % 2 == 0 else "mat_cloth_cream"
            w_ = 0.095
            h_ = 0.24 + rng.uniform(-0.03, 0.03)
                # single triangle pennant
            v0 = mb.vert(p + Vector((-w_, 0, 0)), ck(0.95))
            v1 = mb.vert(p + Vector((w_, 0, 0)), ck(0.95))
            v2 = mb.vert(p + Vector((0, 0.07, -h_)), ck(0.9))
            mb.tri(v0, v1, v2, mat, [(0, 1), (1, 1), (0.5, 0)])

    # --- flag pole on the roof ridge
    pole_b = Vector((2.35, ridge_y, ridge_z - 0.05))
    pole_t = Vector((2.42, ridge_y - 0.08, 5.68))
    add_tube(mb, [pole_b, pole_b.lerp(pole_t, 0.5), pole_t], [0.05, 0.042, 0.03], 6, "mat_wood",
             v_scale=1.0, col_fn=lambda tf, j, p: ck(0.82))
    if lod == 0:
        add_ico(mb, pole_t + Vector((0, 0, 0.05)), 0.06, 1, "mat_brass", col=ck(0.95, 0.3))
        nu, nv = 4, 2
        gw, gh = 0.95, 0.58
        p_top = pole_t + Vector((0, 0, -0.08))
        dirv = Vector((-0.15, -0.98, 0.0)).normalized()
        grid = []
        for jj in range(nv + 1):
            row = []
            for ii in range(nu + 1):
                s, t = ii / nu, jj / nv
                wave = 0.12 * math.sin(s * 5.0 + t * 1.2) * s
                p = p_top + dirv * (gw * s) + Vector((wave * 0.4, wave, -gh * t + 0.10 * s * s))
                row.append((mb.vert(p, ck(0.86 + 0.14 * s)), (s * 1.6, t * 0.9)))
            grid.append(row)
        for jj in range(nv):
            for ii in range(nu):
                a, ua = grid[jj][ii]
                b_, ub = grid[jj][ii + 1]
                c_, uc = grid[jj + 1][ii + 1]
                d, ud = grid[jj + 1][ii]
                mb.quad(a, b_, c_, d, "mat_cloth_cream", [ua, ub, uc, ud])
        # red cross stripe on the flag
        add_box(mb, p_top + dirv * (gw * 0.5) + Vector((0.02, 0, -gh * 0.5)), (0.16, 0.01, gh * 0.98),
                "mat_cloth_red", rot=rot_euler(rz=math.atan2(dirv.y, dirv.x) - 0.02), col=ck(0.92))
    else:
        add_quad(mb, [pole_t + Vector((0, -0.03, -0.10)), pole_t + Vector((-0.15, -0.8, -0.14)),
                      pole_t + Vector((-0.15, -0.8, -0.66)), pole_t + Vector((0, -0.03, -0.62))], "mat_cloth_cream")

    # --- chimney (stone stack at the back) + metal stove pipe?
    ch_x, ch_y = 0.95, -1.35
    add_box(mb, (ch_x, ch_y, ridge_z + 0.05), (0.52, 0.52, 0.95), "mat_rock", col=ck(0.86), uv_scale=0.7,
            jitter=0.02, rng=rng)
    if lod == 0:
        for i in range(2):
            add_box(mb, (ch_x, ch_y, ridge_z + 0.42 + i * 0.30), (0.58, 0.56, 0.12), "mat_rock",
                    col=ck(0.78 + 0.05 * i), rot=rot_euler(rz=0.1 * i), uv_scale=0.7)
        add_box(mb, (ch_x, ch_y, ridge_z + 0.62), (0.66, 0.66, 0.08), "mat_plank_dark", col=ck(0.82), rot=rot_euler(rz=0.2))
    else:
        add_box(mb, (ch_x, ch_y, ridge_z + 0.6), (0.6, 0.6, 0.1), "mat_plank_dark", col=ck(0.8))

    # --- barrels & crates at the entrance / porch
    if lod == 0:
        add_barrel(mb, (2.45, 1.70, deck_z + 0.035), height=0.92, radius=0.32, staves=8, hoops=2, lod=0,
                   seed=95, lips=False, plug=False)
        add_barrel(mb, (2.25, 2.62, 0.0), height=0.9, radius=0.31, staves=8, hoops=2, lod=0, seed=97,
                   lips=False, plug=False)
        add_crate(mb, (-2.55, 1.55, deck_z + 0.035), size=(0.72, 0.72, 0.64), yaw=-0.18, detail=0, seed=98, rng=rng)
        add_crate(mb, (-2.5, 1.55, deck_z + 0.70), size=(0.50, 0.50, 0.44), yaw=0.42, detail=-1, seed=99, rng=rng)
        # rope coil on deck near barrels
        add_torus(mb, (1.35, 1.75, deck_z + 0.07), (0, 0, 1), 0.24, 0.045, 8, 4, "mat_rope", col=ck(0.9))
        add_torus(mb, (1.35, 1.75, deck_z + 0.15), (0, 0, 1), 0.20, 0.04, 8, 4, "mat_rope", col=ck(0.88))
    else:
        add_box(mb, (2.3, 1.8, deck_z + 0.48), (0.58, 0.58, 0.92), "mat_plank", col=ck(0.86, 0.4))
        add_box(mb, (-2.5, 1.55, deck_z + 0.38), (0.68, 0.68, 0.68), "mat_plank", rot=rot_euler(rz=-0.18), col=ck(0.82, 0.5))

    # --- rope wraps on porch posts + lantern
    if lod == 0:
        for px in (0.35, 2.55):
            add_helix(mb, (px, 2.25, deck_z + 0.35), 0.115, 0.05, 1.7, 0.028, 4, "mat_rope",
                      segs_per_turn=6, rng=rng)
    add_beam(mb, (2.55, 2.25, 2.66), (2.55, 2.72, 2.66), 0.04, 0.04, "mat_metal", up_hint=(0, 0, 1),
             chamfer=0.006 if lod == 0 else 0, col=ck(0.82, 0.2))
    add_lantern(mb, (2.55, 2.62, 2.64), size=0.9, lod=lod, rng=rng)
    # --- base rocks
    if lod == 0:
        for (rx, ry, rr, rz) in ((-2.9, 2.3, 0.46, 0.6), (-1.6, 2.45, 0.32, 1.9), (3.1, 2.25, 0.44, 2.7),
                                 (3.2, -0.3, 0.34, 2.1)):
            add_rock(mb, 9200 + int(rx * 10), rr, 2, scale=(1.25, 1.0, 0.72), rough=0.27, freq=1.5,
                     pos=(rx, ry, 0.0), rot_z=rz, planes=2, base_col=0.93, uv_scale=0.55)
    else:
        add_rock(mb, 9200, 0.46, 1, scale=(1.25, 1.0, 0.72), pos=(-2.9, 2.3, 0.0), rot_z=0.6, planes=2, base_col=0.93)
        add_rock(mb, 9201, 0.44, 1, scale=(1.25, 1.0, 0.72), pos=(3.1, 2.25, 0.0), rot_z=2.7, planes=2, base_col=0.93)

    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ outpost_stall_a
def build_stall_a(lod: int) -> MB:
    rng = random.Random(9303 + lod * 500)
    mb = MB()
    # footprint ~3.0 x 2.5, front at +Y
    hx, hy = 1.5, 1.25
    post_h = (2.72, 2.35)  # front, back
    # posts
    for px in (-hx + 0.08, hx - 0.08):
        for py, ph in ((hy - 0.1, post_h[0]), (-hy + 0.08, post_h[1])):
            sp = [Vector((px + rng.uniform(-0.03, 0.03), py, 0.0)), Vector((px, py, ph))]
            add_tube(mb, sp, [0.085, 0.062], 6 if lod == 0 else 4, "mat_wood", u_repeat=1.0, v_scale=1.0,
                     col_fn=lambda tf, j, p: ck(0.78 + 0.16 * tf))
    # cross bars
    for (yy, zz) in ((hy - 0.1, post_h[0] - 0.14), (-hy + 0.08, post_h[1] - 0.14)):
        add_beam(mb, (-hx - 0.12, yy, zz), (hx + 0.12, yy, zz), 0.09, 0.09, "mat_wood", chamfer=0.014 if lod == 0 else 0,
                 col=ck(0.82), uv_scale=0.9, rng=rng, jitter=0.004)
    for px in (-hx + 0.08, hx - 0.08):
        add_beam(mb, (px, -hy - 0.12, post_h[1] - 0.16), (px, hy + 0.10, post_h[0] - 0.16), 0.075, 0.075, "mat_wood",
                 up_hint=(0, 0, 1), chamfer=0.012 if lod == 0 else 0, col=ck(0.8), uv_scale=0.9)
    # counter (front): top board + front planks
    ct_z = 0.96
    add_beam(mb, (-hx, hy - 0.22, ct_z), (hx, hy - 0.22, ct_z), 0.62, 0.07, "mat_plank", chamfer=0.016 if lod == 0 else 0,
             col=ck(0.95, 0.5), uv_scale=0.9, rng=rng, jitter=0.006)
    if lod == 0:
        n_fb = 7
        for i in range(n_fb):
            x0 = -hx + 0.08 + (2 * hx - 0.16) * i / n_fb
            add_box(mb, (x0 + (2 * hx - 0.16) / n_fb * 0.5, hy - 0.03, 0.50),
                    ((2 * hx - 0.16) / n_fb - 0.018, 0.05, 0.80), "mat_plank_dark",
                    col=ck(rng.uniform(0.82, 1.02), 0.7), col_grad=(0.84, 1.0))
        # front rail + shelf underneath
        add_beam(mb, (-hx, hy + 0.02, 0.16), (hx, hy + 0.02, 0.16), 0.07, 0.10, "mat_wood", chamfer=0.012, col=ck(0.8))
        add_beam(mb, (-hx + 0.1, 0.1, 0.42), (hx - 0.1, 0.1, 0.42), 0.5, 0.05, "mat_plank", col=ck(0.86, 0.5))
    else:
        add_box(mb, (0, hy - 0.03, 0.50), (2 * hx - 0.2, 0.06, 0.84), "mat_plank_dark", col=ck(0.88, 0.7))
        for i in range(3):
            xx = -0.9 + i * 0.9
            add_box(mb, (xx, hy + 0.025, 0.50), (0.86, 0.04, 0.78), "mat_plank_dark", col=ck(0.84, 0.7))

    # back shelves (against back posts)
    sh_y = -hy + 0.28
    for zz in (0.55, 1.10, 1.58):
        if lod == 0:
            add_beam(mb, (-hx + 0.18, sh_y, zz), (hx - 0.18, sh_y, zz), 0.42, 0.055, "mat_plank", chamfer=0.012,
                     col=ck(0.9, 0.5), uv_scale=0.9, rng=rng, jitter=0.004)
        elif zz != 0.55:
            add_box(mb, (0, sh_y, zz), (2 * hx - 0.36, 0.38, 0.055), "mat_plank", col=ck(0.88, 0.5))
    if lod == 1:
        for px in (-hx + 0.3, hx - 0.3):
            add_box(mb, (px, sh_y, 0.95), (0.07, 0.08, 1.55), "mat_wood", col=ck(0.82))
        for (gx, gz, gs, gm) in ((-0.7, 1.10, 0.16, "mat_cloth_red"), (-0.25, 1.10, 0.14, "mat_cloth_cream"),
                                 (0.4, 1.58, 0.15, "mat_plank"), (-0.45, 1.58, 0.14, "mat_cloth_red")):
            add_box(mb, (gx, sh_y, gz + gs * 0.5), (gs, gs * 0.9, gs * 1.5), gm, col=ck(0.94, 0.4))
    if lod == 0:
        for px in (-hx + 0.3, 0.0, hx - 0.3):
            add_box(mb, (px, sh_y, 0.80), (0.06, 0.07, 1.72), "mat_wood", col=ck(0.82))
        # shelf goods: small boxes/bottles

        goods = [(-1.05, 1.10, 0.16, "mat_cloth_red"), (-0.75, 1.10, 0.13, "mat_cloth_cream"),
                 (-0.20, 1.10, 0.17, "mat_plank"), (0.28, 1.10, 0.12, "mat_brass"),
                 (-0.9, 1.58, 0.14, "mat_plank_dark"), (-0.35, 1.58, 0.15, "mat_cloth_cream"),
                 (0.55, 1.58, 0.13, "mat_cloth_red")]
        for gx, gz, gs, gm in goods:
            add_box(mb, (gx, sh_y, gz + gs * 0.5), (gs, gs * 0.9, gs * 1.5), gm, col=ck(0.94, 0.4),
                    rot=rot_euler(rz=rng.uniform(-0.3, 0.3)))

    # tent canopy: pitched cloth panels (red / cream alternating), sagging with ragged edge
    if lod == 0:
        cn, cs = 6, 2
        ridge_z = 2.98
        ridge_y = 0.05
        front_eave = (hy + 0.28, 2.52)
        back_eave = (-hy - 0.30, 2.12)
        for eave, sgn in ((front_eave, 1), (back_eave, -1)):
            ey, ez = eave
            for ci in range(cn):
                mat = "mat_cloth_red" if ci % 2 == 0 else "mat_cloth_cream"
                x0 = -hx - 0.05 + (2 * hx + 0.1) * ci / cn
                x1 = -hx - 0.05 + (2 * hx + 0.1) * (ci + 1) / cn
                # 2 segments along slope, 1 across; sag in z + wave
                rows = []
                for j in range(3):
                    t = j / 2
                    y = lerp(ridge_y, ey, t)
                    z = lerp(ridge_z, ez, t) - 0.10 * math.sin(math.pi * t) + rng.uniform(-0.01, 0.02)
                    row = []
                    for i in range(2):
                        s = i
                        xx = lerp(x0, x1, s)
                        zz = z - 0.05 * (0.5 - abs(s - 0.5)) - (0.05 if j == 2 else 0.0) * rng.uniform(0, 2)
                        row.append(mb.vert((xx, y + 0.03 * sgn * (1 - t), zz), ck(0.86 + 0.14 * t)))
                    rows.append(row)
                vbase = 0.0
                for j in range(2):
                    a_, b_ = rows[j]
                    c_, d_ = rows[j + 1]
                    if sgn > 0:
                        mb.quad(a_, b_, d_, c_, mat, [(x0 * 0.3, j * 0.5), (x1 * 0.3, j * 0.5),
                                                      (x1 * 0.3, (j + 1) * 0.5), (x0 * 0.3, (j + 1) * 0.5)])
                    else:
                        mb.quad(b_, a_, c_, d_, mat, [(x1 * 0.3, j * 0.5), (x0 * 0.3, j * 0.5),
                                                      (x0 * 0.3, (j + 1) * 0.5), (x1 * 0.3, (j + 1) * 0.5)])
        # ragged valance strips along front eave (alternating red/cream)
        for i in range(10):
            x0 = -hx - 0.02 + (2 * hx + 0.04) * i / 10
            x1 = x0 + (2 * hx + 0.04) / 10
            mat = "mat_cloth_red" if i % 2 == 0 else "mat_cloth_cream"
            drop = rng.uniform(0.16, 0.30)
            yy = hy + 0.27
            zz = 2.55
            a_ = mb.vert((x0, yy, zz), ck(0.86))
            b_ = mb.vert((x1, yy, zz), ck(0.86))
            c_ = mb.vert(((x0 + x1) * 0.5, yy + 0.04, zz - drop), ck(0.8))
            mb.tri(a_, b_, c_, mat, [(0, 0), (1, 0), (0.5, 1)])
    else:
        # LOD1: pitched roof panels (4 panels per slope, 2 segments) + valance tabs
        for sgn, (ey, ez) in ((1, (hy + 0.25, 2.52)), (-1, (-hy - 0.28, 2.12))):
            for ci in range(4):
                mat = "mat_cloth_red" if ci % 2 == 0 else "mat_cloth_cream"
                xa = -hx - 0.05 + (2 * hx + 0.1) * ci / 4
                xb = -hx - 0.05 + (2 * hx + 0.1) * (ci + 1) / 4
                xm = (xa + xb) * 0.5
                for j in range(2):
                    ta, tb_ = j * 0.5, (j + 1) * 0.5
                    ya_, za_ = lerp(0.05, ey, ta), lerp(2.98, ez, ta) - (0.06 if j == 0 else 0.0)
                    yb_, zb_ = lerp(0.05, ey, tb_), lerp(2.98, ez, tb_) - (0.06 if j == 0 else 0.0)
                    zmid_a = za_ - 0.05 * math.sin(math.pi * ta) - (0.04 if j == 0 else 0.0)
                    zmid_b = zb_ - 0.05 * math.sin(math.pi * tb_)
                    a0 = mb.vert((xa, ya_, za_), ck(0.9)); a1 = mb.vert((xb, ya_, za_), ck(0.9))
                    b0 = mb.vert((xa, yb_, zb_), ck(0.96)); b1 = mb.vert((xb, yb_, zb_), ck(0.96))
                    m0 = mb.vert((xm, (ya_ + yb_) * 0.5, (zmid_a + zmid_b) * 0.5 - 0.03), ck(0.93))
                    uvs = [(xa * 0.3, ta), (xb * 0.3, ta), (xb * 0.3, tb_), (xa * 0.3, tb_)]
                    if sgn > 0:
                        mb.tri(a0, a1, m0, mat, [uvs[0], uvs[1], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(a1, b1, m0, mat, [uvs[1], uvs[2], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(b1, b0, m0, mat, [uvs[2], uvs[3], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(b0, a0, m0, mat, [uvs[3], uvs[0], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                    else:
                        mb.tri(a1, a0, m0, mat, [uvs[1], uvs[0], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(b1, a1, m0, mat, [uvs[2], uvs[1], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(b0, a0, m0, mat, [uvs[3], uvs[0], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
                        mb.tri(b1, b0, m0, mat, [uvs[2], uvs[3], ((uvs[0][0] + uvs[1][0]) * 0.5, (ta + tb_) * 0.5)])
        for i in range(6):
            xa = -hx + (2 * hx) * i / 6
            xb = xa + (2 * hx) / 6
            mat = "mat_cloth_red" if i % 2 == 0 else "mat_cloth_cream"
            a_ = mb.vert((xa, hy + 0.27, 2.54), ck(0.86)); b_ = mb.vert((xb, hy + 0.27, 2.54), ck(0.86))
            c_ = mb.vert(((xa + xb) * 0.5, hy + 0.31, 2.32), ck(0.8))
            mb.tri(a_, b_, c_, mat, [(0, 0), (1, 0), (0.5, 1)])
        # simplified sign + lantern + lite crate + base rocks + rope wraps
        add_box(mb, (-0.25, hy + 0.06, 2.10), (0.68, 0.05, 0.40), "mat_plank", col=ck(0.92, 0.5))
        add_box(mb, (-0.25, hy + 0.03, 2.10), (0.46, 0.03, 0.22), "mat_plank_dark", col=ck(0.8, 0.5))
        add_beam(mb, (hx - 0.08, hy - 0.10, 2.46), (hx - 0.08, hy + 0.32, 2.46), 0.035, 0.035, "mat_metal",
                 up_hint=(0, 0, 1), chamfer=0, col=ck(0.82, 0.2))
        add_lantern(mb, (hx - 0.08, hy + 0.24, 2.44), size=0.66, lod=1, rng=rng)
        add_crate(mb, (-0.75, hy - 0.30, ct_z + 0.035), size=(0.46, 0.40, 0.36), yaw=0.15, detail=-1, seed=31, rng=rng)
        add_box(mb, (-hx + 0.28, hy + 0.12, 0.22), (0.44, 0.44, 0.42), "mat_plank", col=ck(0.9, 0.6),
                rot=rot_euler(rz=0.35))
        add_box(mb, (0.60, hy - 0.22, ct_z + 0.13), (0.34, 0.30, 0.20), "mat_plank_dark", col=ck(0.86, 0.6))
        add_box(mb, (0.20, hy - 0.28, ct_z + 0.16), (0.20, 0.20, 0.24), "mat_cloth_cream", col=ck(0.94, 0.4))
        for px in (-hx + 0.08, hx - 0.08):
            add_torus(mb, (px, hy - 0.1, 1.02), (0, 0, 1), 0.085, 0.026, 6, 3, "mat_rope", col=ck(0.9))
            add_torus(mb, (px, -hy + 0.08, 1.10), (0, 0, 1), 0.08, 0.024, 6, 3, "mat_rope", col=ck(0.9))
        add_rock(mb, 9303, 0.22, 1, scale=(1.2, 1.0, 0.7), pos=(hx - 0.2, -hy + 0.15, 0.0), rot_z=1.2, planes=2, base_col=0.94)
        add_rock(mb, 9304, 0.18, 1, scale=(1.2, 1.0, 0.7), pos=(-hx + 0.3, -hy + 0.05, 0.0), rot_z=2.4, planes=2, base_col=0.94)

    # sign (small board hanging from front beam)
    if lod == 0:
        add_tube(mb, [Vector((-0.55, hy - 0.10, 2.44)), Vector((-0.5, hy + 0.06, 2.30))], [0.015, 0.015], 4,
                 "mat_rope", v_scale=6.0, col=ck(0.92))
        add_tube(mb, [Vector((0.05, hy - 0.10, 2.44)), Vector((0.0, hy + 0.06, 2.30))], [0.015, 0.015], 4,
                 "mat_rope", v_scale=6.0, col=ck(0.92))
        add_box(mb, (-0.25, hy + 0.08, 2.08), (0.72, 0.05, 0.44), "mat_plank", rot=rot_euler(rx=0.08, rz=-0.05),
                col=ck(0.95, 0.5), uv_scale=1.0)
        add_box(mb, (-0.25, hy + 0.055, 2.08), (0.52, 0.025, 0.24), "mat_plank_dark",
                rot=rot_euler(rx=0.08, rz=-0.05), col=ck(0.8, 0.5))
        # emblem: red cloth circle-ish diamond + brass dot
        add_box(mb, (-0.25, hy + 0.035, 2.08), (0.22, 0.02, 0.22), "mat_brass",
                rot=rot_euler(rx=0.08, ry=0.0, rz=0.785), col=ck(0.93, 0.3))
        # lantern hanging front right
        add_beam(mb, (hx - 0.08, hy - 0.10, 2.46), (hx - 0.08, hy + 0.32, 2.46), 0.035, 0.035, "mat_metal",
                 up_hint=(0, 0, 1), chamfer=0.006, col=ck(0.82, 0.2))
        add_lantern(mb, (hx - 0.08, hy + 0.24, 2.44), size=0.66, lod=lod, rng=rng)
        # goods on the counter
        add_crate(mb, (-0.85, hy - 0.25, ct_z + 0.035), size=(0.46, 0.40, 0.36), yaw=0.15, detail=0, seed=31, rng=rng)
        add_crate(mb, (-0.45, hy - 0.15, ct_z + 0.035), size=(0.30, 0.30, 0.28), yaw=-0.28, detail=0, seed=32, rng=rng)
        add_box(mb, (0.65, hy - 0.22, ct_z + 0.14), (0.34, 0.30, 0.20), "mat_plank_dark", col=ck(0.86, 0.6),
                rot=rot_euler(rz=0.2))
        add_box(mb, (0.20, hy - 0.28, ct_z + 0.17), (0.20, 0.20, 0.26), "mat_cloth_cream", col=ck(0.94, 0.4))
        add_box(mb, (0.24, hy - 0.24, ct_z + 0.33), (0.15, 0.15, 0.06), "mat_cloth_red", col=ck(0.88, 0.4))
        # rope lashings at post tops
        for px in (-hx + 0.08, hx - 0.08):
            for py in (hy - 0.1, -hy + 0.08):
                add_helix(mb, (px, py, 0.86 if py > 0 else 1.0), 0.085, 0.036, 1.8, 0.022, 4, "mat_rope",
                          segs_per_turn=6, rng=rng)
        # crate on ground left front
        add_crate(mb, (-hx + 0.28, hy + 0.12, 0.0), size=(0.48, 0.48, 0.44), yaw=0.35, detail=0, seed=33, rng=rng)
        # small base rocks
        add_rock(mb, 9303, 0.22, 1, scale=(1.2, 1.0, 0.7), pos=(hx - 0.2, -hy + 0.15, 0.0), rot_z=1.2, planes=2, base_col=0.94)
        add_rock(mb, 9304, 0.18, 1, scale=(1.2, 1.0, 0.7), pos=(-hx + 0.3, -hy + 0.05, 0.0), rot_z=2.4, planes=2, base_col=0.94)

    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_lantern_post_a
def build_lantern_post(lod: int) -> MB:
    rng = random.Random(9404 + lod * 100)
    mb = MB()
    H = 3.2
    # slightly crooked tapered post
    pts = [Vector((0, 0, 0.0)), Vector((0.02, 0.01, 1.1)), Vector((-0.02, 0.02, 2.2)), Vector((0.0, 0.0, H))]
    if lod == 0:
        add_tube(mb, pts, [0.115, 0.10, 0.088, 0.075], 8, "mat_wood", u_repeat=1.0, v_scale=0.9,
                 col_fn=lambda tf, j, p: ck(0.78 + 0.16 * tf + 0.04 * math.sin(j * 1.7 + p.z * 2.4)))
    else:
        add_tube(mb, [Vector((0, 0, 0)), Vector((0, 0, H))], [0.11, 0.075], 5, "mat_wood", v_scale=0.9,
                 col_fn=lambda tf, j, p: ck(0.8 + 0.15 * tf))
    # rope wraps
    if lod == 0:
        add_helix(mb, (0.01, 0.005, 0.42), 0.125, 0.055, 3.0, 0.032, 5, "mat_rope", segs_per_turn=6, rng=rng)
        add_helix(mb, (0.015, 0.01, 1.38), 0.112, 0.052, 1.8, 0.03, 5, "mat_rope", segs_per_turn=6, rng=rng)
    else:
        add_torus(mb, (0.01, 0.005, 0.62), (0, 0, 1), 0.125, 0.034, 6, 3, "mat_rope", col=ck(0.9))
    # iron band near top
    if lod == 0:
        add_torus(mb, (0, 0, 2.78), (0, 0, 1), 0.088, 0.024, 8, 3, "mat_metal", col=ck(0.84, 0.2))
    # crossbeam + diagonal brace
    arm_z = 2.98
    add_beam(mb, (-0.18, 0, arm_z), (0.92, 0, arm_z + 0.02), 0.085, 0.095, "mat_wood", up_hint=(0, 0, 1),
             chamfer=0.014 if lod == 0 else 0, col=ck(0.82), uv_scale=0.9, rng=rng, jitter=0.005)
    add_beam(mb, (0.02, 0, 2.62), (0.48, 0, arm_z - 0.03), 0.06, 0.06, "mat_metal",
             up_hint=(0, 1, 0), chamfer=0.0, col=ck(0.82, 0.2))
    # curled hook at end of arm + hanging lantern
    add_torus(mb, (0.88, 0, arm_z - 0.09), (0, 1, 0), 0.075, 0.022, 6, 4, "mat_metal",
              col=ck(0.84, 0.2))
    add_lantern(mb, (0.88, 0, arm_z - 0.15), size=1.12, lod=lod, rng=rng)
    # cap finial
    add_ico(mb, (0, 0, H + 0.04), (0.085, 0.085, 0.10), 1, "mat_wood", col=ck(0.86))
    # stone base (2 rocks)
    n_rk = 2 if lod == 0 else 1
    rocks = [(-0.22, 0.10, 0.24, 0.4, 2), (0.20, 0.16, 0.21, 1.8, 2), (0.04, -0.22, 0.22, 2.9, 2)]
    for i in range(n_rk):
        rx, ry, rr, rz, sub = rocks[i]
        add_rock(mb, 9400 + i, rr, sub if lod == 0 else 1, scale=(1.25, 1.0, 0.68), rough=0.25, freq=1.5,
                 pos=(rx, ry, 0.0), rot_z=rz, planes=2, base_col=0.94, uv_scale=0.6)
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_signpost_a
def build_signpost(lod: int = 0) -> MB:
    # single LOD (budget 300-600)
    rng = random.Random(9505)
    mb = MB()
    H = 2.6
    pts = [Vector((0, 0, 0.0)), Vector((0.03, 0.01, 0.8)), Vector((-0.03, -0.01, 1.65)), Vector((0.02, 0.02, H))]
    add_tube(mb, pts, [0.095, 0.085, 0.075, 0.06], 7, "mat_wood", u_repeat=1.0, v_scale=0.9,
             col_fn=lambda tf, j, p: ck(0.78 + 0.16 * tf + 0.05 * math.sin(j * 1.9 + p.z * 2.2)))
    add_helix(mb, (0.01, 0.0, 0.36), 0.105, 0.055, 2.0, 0.028, 5, "mat_rope", segs_per_turn=6, rng=rng)
    add_torus(mb, (0.0, 0.0, 2.52), (0, 0, 1), 0.068, 0.02, 6, 3, "mat_metal", col=ck(0.84, 0.2))
    # 3 direction boards with pointed tips
    boards = [(1.88, 0.72, 0.26, 0.14, "mat_plank", "", 0.03),
              (2.24, 0.66, 0.24, 3.02, "mat_plank_dark", "", 0.0),
              (2.04, 0.60, 0.22, 1.42, "mat_plank", "", 0.0)]
    for (zz, blen, bh, yaw, mat, _, _t) in boards:
        # board along X, arrow tip at +X
        gx = 0.06
        R = Matrix.Rotation(yaw, 3, "Z") @ Matrix.Rotation(rng.uniform(-0.04, 0.04), 3, "Y")
        origin = Vector((0, 0, zz))
        # main board (from x=-0.1 to x=blen-0.22)
        seg_l = blen - 0.22
        mid = origin + R @ Vector((-0.10 + seg_l * 0.5, 0.0, 0.0))
        add_box(mb, mid, (seg_l, 0.05, bh), mat, rot=R, col=ck(rng.uniform(0.86, 1.0), 0.5),
                uv_scale=1.0, jitter=0.012, rng=rng)
        # pointed tip: triangular prism
        tip_x = -0.10 + seg_l
        tip_len = 0.22
        p_base = origin + R @ Vector((tip_x - 0.035, 0, 0))
        tip_end = origin + R @ Vector((tip_x + tip_len, 0, 0))
        vf = [mb.vert(p_base + R @ Vector((0, 0.028, -bh * 0.5)), ck(0.9, 0.5)),
              mb.vert(tip_end + R @ Vector((0, 0.0, 0.0)), ck(0.94, 0.5)),
              mb.vert(p_base + R @ Vector((0, 0.028, bh * 0.5)), ck(0.9, 0.5))]
        vb = [mb.vert(p_base + R @ Vector((0, -0.028, -bh * 0.5)), ck(0.82, 0.5)),
              mb.vert(tip_end + R @ Vector((0, 0.0, 0.0)), ck(0.86, 0.5)),
              mb.vert(p_base + R @ Vector((0, -0.028, bh * 0.5)), ck(0.82, 0.5))]
        mb.tri(vf[0], vf[2], vf[1], mat, [(0, 0), (0, 0.5), (0.3, 0.5)])
        mb.tri(vb[0], vb[1], vb[2], mat, [(0, 0.5), (0.3, 0.5), (0, 0)])
        mb.quad(vf[2], vb[2], vb[1], vf[1], mat, [(0, 0), (0, 0.05), (0.3, 0.05), (0.3, 0)])
        mb.quad(vf[0], vf[1], vb[1], vb[0], mat, [(0, 0), (0.3, 0), (0.3, 0.05), (0, 0.05)])
        # nails
        for nx in (-0.02, 0.16):
            add_bolt(mb, origin + R @ Vector((nx, 0.026, 0.0)), R @ Vector((0, 1, 0)), r=0.016, h=0.012,
                     col=ck(0.85, 0.2))
    # small red pennant on top
    pole_top = Vector((0.02, 0.02, H))
    add_quad(mb, [pole_top + Vector((0, 0, -0.06)), pole_top + Vector((0.38, -0.06, -0.12)),
                  pole_top + Vector((0.38, -0.06, -0.34)), pole_top + Vector((0, 0, -0.36))], "mat_cloth_red",
             [(0, 1), (1, 1), (1, 0), (0, 0)], col=ck(0.94), cols=[ck(0.95), ck(0.88), ck(0.84), ck(0.92)])
    # little emblem medallion on upper board
    add_revolved(mb, Vector((0.0, 0.055, 2.04)), (0, 1, 0),
                 [(0.0, 0.065, "mat_brass"), (0.02, 0.055, "mat_brass")], 8, cap_end=True, cap_col=ck(0.9, 0.3))
    # base rocks
    add_rock(mb, 9501, 0.22, 1, scale=(1.25, 1.0, 0.7), pos=(-0.20, 0.08, 0.0), rot_z=0.6, planes=2, base_col=0.94)
    add_rock(mb, 9502, 0.19, 1, scale=(1.25, 1.0, 0.7), pos=(0.20, -0.10, 0.0), rot_z=2.1, planes=2, base_col=0.94)
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_barrel_a
def build_barrel_a(lod: int = 0) -> MB:
    mb = MB()
    add_barrel(mb, (0, 0, 0), height=1.0, radius=0.375, staves=16, hoops=3, lod=0, seed=9601, lips=True, plug=True)
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ crates
def build_crate_a(lod: int = 0) -> MB:
    mb = MB()
    add_crate(mb, (0, 0, 0), size=(0.82, 0.82, 0.82), yaw=0.0, detail=1, seed=9701)
    mb.normalize_base(center_xy=True)
    return mb


def build_crate_stack_a(lod: int = 0) -> MB:
    rng = random.Random(9802)
    mb = MB()
    # bottom: two lite crates side by side, one rotated
    add_crate(mb, (-0.46, -0.10, 0.0), size=(0.86, 0.86, 0.76), yaw=0.08, detail=-1, seed=9811, rng=rng)
    add_crate(mb, (0.44, 0.12, 0.0), size=(0.74, 0.78, 0.68), yaw=-0.32, detail=-1, seed=9812, rng=rng)
    # middle crate on the left one (medium detail), slightly rotated
    add_crate(mb, (-0.48, -0.06, 0.77), size=(0.64, 0.64, 0.56), yaw=0.36, detail=0, seed=9813, rng=rng)
    # small lite crate on the right, twisted
    add_crate(mb, (0.40, 0.08, 0.69), size=(0.50, 0.52, 0.44), yaw=0.12, detail=-1, seed=9814, rng=rng)
    # rope draped over the top crate
    pts = [Vector((-0.95, 0.05, 0.55)), Vector((-0.86, -0.30, 1.18)), Vector((-0.55, -0.42, 1.38)),
           Vector((-0.15, -0.26, 1.34)), Vector((-0.14, 0.22, 1.14)), Vector((-0.30, 0.38, 0.96))]
    add_tube(mb, pts, [0.032] * 6, 4, "mat_rope", v_scale=6.0,
             col_fn=lambda tf, j, p: ck(0.84 + 0.12 * math.sin(tf * 23 + j * 1.3)))
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_rope_coil_a
def build_rope_coil(lod: int = 0) -> MB:
    rng = random.Random(9903)
    mb = MB()
    R = 0.24
    r = 0.056
    # stacked loops (3 full + smaller top loop)
    loops = [(0.0, 0.0, r, R, 12, 5), (0.02, -0.02, r * 2.0, R + 0.012, 12, 5),
             (-0.03, 0.02, r * 3.0, R - 0.012, 12, 5), (0.0, 0.0, r * 3.95, R - 0.04, 10, 4)]
    for idx, (ox, oy, z, rad, N, M) in enumerate(loops):
        add_torus(mb, (ox, oy, z + r), (0, 0, 1), rad, r, N, M, "mat_rope",
                  col=ck(0.9 + rng.uniform(-0.05, 0.05)), uv_scale=1.0)
    # loose end curling out over the side
    sp = [Vector((R * 0.72, -R * 0.72, r * 3.2)), Vector((R + 0.05, -R - 0.05, r * 2.6)),
          Vector((R + 0.14, -R - 0.02, 0.09)), Vector((R + 0.22, -R + 0.10, 0.04)),
          Vector((R + 0.26, -R + 0.20, 0.035))]
    add_tube(mb, sp, [r, r * 0.95, r * 0.9, r * 0.85, r * 0.75], 4, "mat_rope", v_scale=6.0,
             col_fn=lambda tf, j, p: ck(0.86 + 0.1 * tf))
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_vanity_chest_a
def build_vanity_chest(lod: int = 0) -> MB:
    rng = random.Random(10004)
    mb = MB()
    # 1.1 (X) x 0.70 (Y) x 0.82 (Z) including arched lid
    W, D, Hbody = 1.10, 0.70, 0.42
    base_z = 0.03
    # feet / base skids
    for sx in (-0.46, 0.46):
        add_box(mb, (sx, 0, base_z + 0.035), (0.12, D + 0.04, 0.07), "mat_plank_dark", col=ck(0.82, 0.6))
    # body: plank walls
    zb0, zb1 = base_z + 0.07, base_z + 0.07 + Hbody
    # front (+Y) & back (-Y): 3 horizontal planks each
    for yy, sgn in ((D * 0.5, 1), (-D * 0.5, -1)):
        for i in range(3):
            zc = lerp(zb0 + 0.07, zb1 - 0.07, i / 2)
            add_box(mb, (0, yy - sgn * 0.015, zc), (W - 0.06, 0.045, (zb1 - zb0) / 3 - 0.014), "mat_plank",
                    col=ck(rng.uniform(0.86, 1.0), 0.5), uv_scale=1.0)
    # sides: 2 planks each
    for xx in (W * 0.5, -W * 0.5):
        for i in range(3):
            zc = lerp(zb0 + 0.07, zb1 - 0.07, i / 2)
            add_box(mb, (xx - math.copysign(0.015, xx), 0, zc), (0.045, D - 0.05, (zb1 - zb0) / 3 - 0.014),
                    "mat_plank", col=ck(rng.uniform(0.86, 1.0), 0.5), uv_scale=1.0)
    # bottom + dark inner shell (seals gaps between body planks)
    add_box(mb, (0, 0, zb0 + 0.02), (W - 0.05, D - 0.05, 0.04), "mat_plank_dark", col=ck(0.74, 0.6))
    add_box(mb, (0, 0, (zb0 + zb1) * 0.5), (W - 0.13, D - 0.10, Hbody - 0.08), "mat_plank_dark", col=ck(0.5, 0.5))
    add_box(mb, (0, 0, zb1 + 0.06), (W - 0.10, D - 0.16, 0.14), "mat_plank_dark", col=ck(0.42, 0.5))
    # dark iron frame edges (4 vertical corners + top rails)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_beam(mb, (sx * (W * 0.5 - 0.025), sy * (D * 0.5 - 0.025), zb0), (sx * (W * 0.5 - 0.025), sy * (D * 0.5 - 0.025), zb1),
                     0.075, 0.075, "mat_metal", up_hint=(0, 1, 0), chamfer=0.012, col=ck(0.82, 0.2), uv_scale=1.0)
    for yy in (-D * 0.5 + 0.02, D * 0.5 - 0.02):
        add_beam(mb, (-W * 0.5, yy, zb1 - 0.03), (W * 0.5, yy, zb1 - 0.03), 0.08, 0.07, "mat_metal",
                 chamfer=0.012, col=ck(0.82, 0.2), uv_scale=1.0)
    for xx in (-W * 0.5 + 0.02, W * 0.5 - 0.02):
        add_beam(mb, (xx, -D * 0.5, zb1 - 0.03), (xx, D * 0.5, zb1 - 0.03), 0.08, 0.07, "mat_metal",
                 up_hint=(0, 0, 1), chamfer=0.012, col=ck(0.82, 0.2), uv_scale=1.0)
    # arched lid (barrel top): continuous outer shell grid + end caps sharing the rim vertices
    lid_h = 0.28
    n_arc = 6
    xs = [-W * 0.5, 0.0, W * 0.5]
    arc_outer = []
    for i in range(n_arc + 1):
        th = math.pi * i / n_arc
        ny, nz = -math.cos(th), math.sin(th)
        yy = -math.cos(th) * (D * 0.5 - 0.01) + ny * 0.035
        zz = zb1 + math.sin(th) * lid_h + nz * 0.035
        arc_outer.append((yy, zz))
    grid = []
    for xi, xx in enumerate(xs):
        row = []
        for i, (yy, zz) in enumerate(arc_outer):
            band = 0.90 + 0.10 * (i % 2) + 0.04 * ((xi * 3 + i) % 2)
            v_i = mb.vert((xx, yy, zz), ck(band, 0.5))
            row.append((v_i, (xx * 0.8 + 0.5, i / n_arc)))
        grid.append(row)
    for xi in range(2):
        for i in range(n_arc):
            a, ua = grid[xi][i]
            b, ub = grid[xi + 1][i]
            c, uc = grid[xi + 1][i + 1]
            d, ud = grid[xi][i + 1]
            # outward: +X x arc tangent (~+Y at top) = +Z
            mb.quad(a, b, c, d, "mat_plank", [ua, ub, uc, ud])
    # end caps: fan from (sx, 0, zb1) to the shared rim vertices
    for ci, sx, flip in ((0, -W * 0.5, True), (2, W * 0.5, False)):
        c_idx = mb.vert((sx, 0.0, zb1), ck(0.68, 0.5))
        for i in range(n_arc):
            v0, _ = grid[ci][i]
            v1, _ = grid[ci][i + 1]
            if flip:
                mb.tri(c_idx, v0, v1, "mat_plank_dark", [(0.5, 0.1), (0.6, 0.4), (0.8, 0.4)])
            else:
                mb.tri(c_idx, v1, v0, "mat_plank_dark", [(0.5, 0.1), (0.8, 0.4), (0.6, 0.4)])
    # iron straps over the lid (3 bands: x = -0.36, 0, 0.36) wrapping the arc; closed outer + side faces
    for sx in (-0.36, 0.0, 0.36):
        prev_o = prev_i = None
        for i in range(n_arc + 1):
            th = math.pi * i / n_arc
            ny, nz = -math.cos(th), math.sin(th)
            yy = -math.cos(th) * (D * 0.5 - 0.01) + ny * 0.035
            zz = zb1 + math.sin(th) * lid_h + nz * 0.035
            o = (yy + ny * 0.016, zz + nz * 0.016)
            n_ = (yy - ny * 0.012, zz - nz * 0.012)
            cur_o = (mb.vert((sx - 0.036, o[0], o[1]), ck(0.82, 0.2)),
                     mb.vert((sx + 0.036, o[0], o[1]), ck(0.82, 0.2)))
            cur_i = (mb.vert((sx - 0.036, n_[0], n_[1]), ck(0.62, 0.2)),
                     mb.vert((sx + 0.036, n_[0], n_[1]), ck(0.62, 0.2)))
            if prev_o is not None:
                ua = i * 0.3
                ub = (i + 1) * 0.3
                # outer face (faces radially outward)
                mb.quad(prev_o[0], prev_o[1], cur_o[1], cur_o[0], "mat_metal",
                        [(0, ua), (0.3, ua), (0.3, ub), (0, ub)])
                # left side face (-X)
                mb.quad(prev_o[0], cur_o[0], cur_i[0], prev_i[0], "mat_metal",
                        [(0.3, ua), (0.3, ub), (0.36, ub), (0.36, ua)])
                # right side face (+X)
                mb.quad(prev_o[1], prev_i[1], cur_i[1], cur_o[1], "mat_metal",
                        [(0.36, ua), (0.3, ua), (0.3, ub), (0.36, ub)])
            prev_o, prev_i = cur_o, cur_i
        # front drop of the strap onto the body front (+Y) and back
        yfront = D * 0.5 + 0.012
        add_box(mb, (sx, yfront, zb1 - 0.15), (0.07, 0.03, 0.30), "mat_metal", col=ck(0.82, 0.2))
        add_box(mb, (sx, -yfront, zb1 - 0.15), (0.07, 0.03, 0.30), "mat_metal", col=ck(0.82, 0.2))
    # brass corner caps & lock plate + emblem (front)
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(mb, (sx * (W * 0.5 - 0.035), sy * (D * 0.5 - 0.035), zb1 - 0.09),
                    (0.11, 0.11, 0.09), "mat_brass", col=ck(0.94, 0.3))
    # brass emblem (skull-ish round boss with crossed mops) on the front
    em_c = Vector((0, D * 0.5 + 0.045, zb1 - 0.17))
    add_revolved(mb, em_c, (0, 1, 0), [(0.0, 0.11, "mat_brass"), (0.025, 0.10, "mat_brass"), (0.04, 0.07, "mat_brass")],
                 12, cap_end=True, cap_col=ck(0.9, 0.3))
    for ang in (0.7, -0.7):
        add_box(mb, em_c + Vector((0, 0.01, 0)), (0.34, 0.02, 0.05), "mat_plank_dark",
                rot=rot_euler(ry=ang), col=ck(0.72, 0.5))
    # lock plate + hasp (brass) over the lid seam
    add_box(mb, (0, D * 0.5 + 0.05, zb1 - 0.015), (0.16, 0.045, 0.16), "mat_brass", col=ck(0.95, 0.3))
    add_box(mb, (0, D * 0.5 + 0.075, zb1 - 0.05), (0.07, 0.03, 0.10), "mat_metal", col=ck(0.86, 0.2))
    # side handles (iron rings on plates)
    for sx in (-W * 0.5 - 0.025, W * 0.5 + 0.025):
        add_box(mb, (sx, 0, zb1 - 0.16), (0.035, 0.16, 0.10), "mat_metal", col=ck(0.82, 0.2))
        add_torus(mb, (sx + math.copysign(0.045, sx), 0, zb1 - 0.20), (0, 0, 1), 0.075, 0.022, 10, 4, "mat_metal",
                  col=ck(0.86, 0.2), rot=Matrix.Rotation(math.pi / 2, 3, "Y") @ Matrix.Rotation(0.25 * math.copysign(1, sx), 3, "X"))
    # studs along the top rail
    for sx in (-0.5, -0.25, 0.25, 0.5):
        for sy in (-1, 1):
            add_bolt(mb, (sx, sy * (D * 0.5 + 0.005), zb1 - 0.03), (0, sy, 0), r=0.02, h=0.014, mat="mat_brass",
                     col=ck(0.9, 0.3))
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ prop_cannon_a
def build_cannon(lod: int) -> MB:
    rng = random.Random(11005 + lod * 100)
    mb = MB()
    # carriage dimensions: wheels radius 0.30, axle z=0.30; barrel axis at z=1.02
    wz = 0.30
    barrel_z = 1.02
    barrel_y0 = -1.18
    if lod == 0:
        sides = 12
        rings = [
            (0.00, 0.175, "mat_metal"), (0.06, 0.200, "mat_metal"),
            (0.12, 0.215, "mat_brass"), (0.18, 0.215, "mat_brass"), (0.23, 0.190, "mat_metal"),
            (0.57, 0.185, "mat_metal"), (0.66, 0.170, "mat_metal"),
            (0.81, 0.160, "mat_metal"), (1.18, 0.155, "mat_metal"),
            (1.23, 0.185, "mat_brass"), (1.32, 0.185, "mat_brass"), (1.38, 0.160, "mat_metal"),
            (1.82, 0.145, "mat_metal"), (1.88, 0.180, "mat_brass"), (1.99, 0.185, "mat_brass"),
            (2.04, 0.170, "mat_metal"), (2.23, 0.175, "mat_metal"), (2.30, 0.195, "mat_metal"),
            (2.355, 0.150, "mat_metal"), (2.17, 0.120, "mat_metal"),
        ]
    else:
        sides = 8
        rings = [
            (0.00, 0.175, "mat_metal"), (0.12, 0.215, "mat_brass"), (0.23, 0.190, "mat_metal"),
            (0.66, 0.170, "mat_metal"), (1.18, 0.155, "mat_metal"), (1.23, 0.185, "mat_brass"),
            (1.38, 0.160, "mat_metal"), (1.82, 0.145, "mat_metal"), (1.88, 0.180, "mat_brass"),
            (2.04, 0.170, "mat_metal"), (2.30, 0.195, "mat_metal"), (2.355, 0.150, "mat_metal"),
            (2.17, 0.120, "mat_metal"),
        ]
    def bcol(tf, j, p):
        # darker at underside/inside bore
        k = 0.86 + 0.10 * math.sin(tf * 9.0 + j * 0.4) - 0.10 * max(0.0, -math.sin(2 * math.pi * j / sides))
        if tf > 0.93:
            k *= 0.55
        return ck(k, 0.0)
    add_revolved(mb, (0, barrel_y0, barrel_z), (0, 1, 0), rings, sides, col_fn=bcol, uv_scale=0.6,
                 cap_start=True, cap_end=True, cap_col=ck(0.3))
    # cascabel knob at breech
    add_ico(mb, (0, barrel_y0 - 0.08, barrel_z), (0.09, 0.10, 0.09), 2 if lod == 0 else 1, "mat_brass",
            col_fn=lambda u, w: ck(0.9 + 0.08 * u.z, 0.3))
    if lod == 0:
        add_torus(mb, (0, barrel_y0 - 0.015, barrel_z), (0, 1, 0), 0.105, 0.025, 10, 4, "mat_metal", col=ck(0.85))
    # trunnions
    ty = barrel_y0 + 0.95
    if lod == 0:
        for sgn in (-1, 1):
            add_tube(mb, [(sgn * 0.16, ty, barrel_z), (sgn * 0.45, ty, barrel_z)], [0.10, 0.095], 10, "mat_metal",
                     u_repeat=1.0, v_scale=0.6, col_fn=lambda tf, j, p: ck(0.82))
            add_torus(mb, (sgn * 0.45, ty, barrel_z), (sgn, 0, 0), 0.095, 0.022, 8, 3, "mat_metal", col=ck(0.8))
    else:
        for sgn in (-1, 1):
            add_tube(mb, [(sgn * 0.16, ty, barrel_z), (sgn * 0.44, ty, barrel_z)], [0.095, 0.09], 6, "mat_metal",
                     col=ck(0.82))
    # --- carriage
    # side cheeks: two blocks each (rear tall, front lower) + step
    for sgn in (-1, 1):
        cx = sgn * 0.30
        # rear block (Y from -0.98 to -0.15, Z 0.30..1.16)
        add_box(mb, (cx, -0.56, 0.74), (0.10, 0.86, 0.88), "mat_plank_dark", col=ck(0.86, 0.8),
                col_grad=(0.78, 1.0), uv_scale=0.9, jitter=0.008, rng=rng)
        # front lower block (Y from -0.15 to 0.72, Z 0.30..0.86)
        add_box(mb, (cx, 0.28, 0.58), (0.10, 0.88, 0.56), "mat_plank_dark", col=ck(0.84, 0.8),
                col_grad=(0.78, 1.0), uv_scale=0.9, jitter=0.008, rng=rng)
        # step notch trim (trunnion cut-out area) + top curvature
        add_box(mb, (cx, -0.06, 0.96), (0.11, 0.26, 0.30), "mat_plank_dark", col=ck(0.82, 0.8), uv_scale=0.9)
        # cheek iron straps (horizontal bolts)
        if lod == 0:
            for zz, yy in ((0.42, -0.70), (0.42, 0.40), (1.05, -0.70), (1.05, -0.26)):
                add_bolt(mb, (cx + sgn * 0.056, yy, zz), (sgn, 0, 0), r=0.024, h=0.018, col=ck(0.86, 0.2))
                add_bolt(mb, (cx - sgn * 0.056, yy, zz), (-sgn, 0, 0), r=0.024, h=0.018, col=ck(0.86, 0.2))
        # cap square (brass bracket) over trunnion
        add_box(mb, (cx + sgn * 0.02, ty, barrel_z + 0.115), (0.17, 0.26, 0.05), "mat_brass", col=ck(0.9, 0.3))
        add_box(mb, (cx + sgn * 0.085, ty, barrel_z + 0.02), (0.04, 0.24, 0.20), "mat_brass", col=ck(0.88, 0.3))
    # axles + cross beams
    axle_y = (-0.68, 0.42)
    for yy in axle_y:
        if lod == 0:
            add_tube(mb, [(-0.47, yy, wz), (0.47, yy, wz)], [0.05, 0.05], 8, "mat_wood", u_repeat=1.0, v_scale=1.0,
                     col_fn=lambda tf, j, p: ck(0.78))
        else:
            add_beam(mb, (-0.46, yy, wz), (0.46, yy, wz), 0.09, 0.09, "mat_wood", chamfer=0, col=ck(0.78))
    if lod == 0:
        # bed cross beams
        add_beam(mb, (-0.26, -0.80, 0.40), (0.26, -0.80, 0.40), 0.09, 0.12, "mat_wood", chamfer=0.014, col=ck(0.8))
        add_beam(mb, (-0.26, -0.25, 0.36), (0.26, -0.25, 0.36), 0.09, 0.10, "mat_wood", chamfer=0.014, col=ck(0.8))
        add_beam(mb, (-0.26, 0.45, 0.38), (0.26, 0.45, 0.38), 0.09, 0.10, "mat_wood", chamfer=0.014, col=ck(0.8))
    # wheels
    for sgn in (-1, 1):
        for yy in axle_y:
            wx = sgn * 0.47
            N = 12 if lod == 0 else 8
            # wheel disc with bevelled rim, axis X
            if lod == 0:
                add_revolved(mb, (wx - 0.055, yy, wz), (1, 0, 0), [
                    (0.0, 0.205, "mat_plank_dark"), (0.022, 0.285, "mat_plank_dark"),
                    (0.088, 0.285, "mat_plank_dark"), (0.11, 0.205, "mat_plank_dark")],
                    N, col_fn=lambda tf, j, p: ck(0.82 + 0.08 * math.sin(j * 2.1 + tf * 5), 0.6), uv_scale=1.0)
                # rim iron tyre
                add_torus(mb, (wx, yy, wz), (1, 0, 0), 0.287, 0.024, 10, 3, "mat_metal", col=ck(0.82, 0.2))
                # hub
                add_revolved(mb, (wx - 0.065, yy, wz), (1, 0, 0), [
                    (0.0, 0.06, "mat_metal"), (0.015, 0.075, "mat_metal"), (0.115, 0.075, "mat_metal"),
                    (0.13, 0.06, "mat_metal")], 6, col_fn=lambda tf, j, p: ck(0.86, 0.2))
                # spokes (4 wooden spokes each side visible as raised boxes)
                for k in range(4):
                    ang = k * math.pi / 2 + 0.4
                    add_box(mb, (wx, yy + math.cos(ang) * 0.17, wz + math.sin(ang) * 0.17),
                            (0.125, 0.34, 0.055), "mat_plank", rot=Matrix.Rotation(ang, 3, "X"),
                            col=ck(0.84, 0.6))
            else:
                add_revolved(mb, (wx - 0.055, yy, wz), (1, 0, 0), [
                    (0.0, 0.26, "mat_plank_dark"), (0.11, 0.26, "mat_plank_dark")], 8, col_fn=lambda tf, j, p: ck(0.8, 0.6))
                add_revolved(mb, (wx - 0.065, yy, wz), (1, 0, 0), [
                    (0.0, 0.07, "mat_metal"), (0.13, 0.07, "mat_metal")], 6, col_fn=lambda tf, j, p: ck(0.84, 0.2))
    # quoin wedge under the breech (on the bed)
    add_box(mb, (0, -0.86, 0.60), (0.30, 0.22, 0.16), "mat_wood", rot=rot_euler(rx=0.25), col=ck(0.84))
    if lod == 0:
        add_box(mb, (0, -0.86, 0.68), (0.26, 0.05, 0.05), "mat_wood", rot=rot_euler(rx=0.25), col=ck(0.8))
        # rope: breech lashing + tackle coil hanging on right cheek
        add_torus(mb, (0, barrel_y0 + 0.50, barrel_z), (0, 1, 0), 0.205, 0.032, 12, 5, "mat_rope", col=ck(0.88))
        add_torus(mb, (0, barrel_y0 + 0.56, barrel_z), (0, 1, 0), 0.203, 0.030, 12, 5, "mat_rope", col=ck(0.84))
        # rope coil + loose end on the right side of carriage
        for k in range(2):
            add_torus(mb, (0.40 + 0.02 * k, 0.05, wz + 0.66 + 0.04 * k), (1, 0, 0), 0.13, 0.028, 10, 4, "mat_rope",
                      col=ck(0.86))
        sp = [Vector((0.40, 0.05, wz + 0.76)), Vector((0.44, 0.14, wz + 0.96)),
              Vector((0.47, 0.30, wz + 0.80)), Vector((0.46, 0.34, wz + 0.48))]
        add_tube(mb, sp, [0.026] * 4, 4, "mat_rope", v_scale=5.0, col=ck(0.86))
        # rear ring bolts (iron loops) on the cheeks
        for sgn in (-1, 1):
            add_torus(mb, (sgn * 0.37, -0.98, 0.62), (0, 1, 0), 0.065, 0.02, 8, 4, "mat_metal", col=ck(0.82, 0.2))
            add_bolt(mb, (sgn * 0.355, -0.98, 0.70), (sgn, 0, 0), r=0.03, h=0.03, col=ck(0.84, 0.2))
        # elevation wedge handle pin
        add_tube(mb, [(-0.20, -0.86, 0.60), (0.20, -0.86, 0.60)], [0.022, 0.022], 6, "mat_metal", col=ck(0.82, 0.2))
    # muzzle bore inner dark ring: small dark disc already via bore cap; add inner lip ring for lod0
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ plants: bushes / tall grass
def add_leaf_geo(mb: MB, base, az, el, length, width, mat, col, droop=0.55, fold=0.22, rng=None, segs=4):
    """Broad leaf built from a folded cross-section (centre spine raised, edges drooping)."""
    out = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    side = Vector((-math.sin(az), math.cos(az), 0.0))
    up = Vector((0, 0, 1))
    pts_c = []
    pts_l = []
    pts_r = []
    for i in range(segs + 1):
        s = i / segs
        # arch: rises slightly then droops
        p = base + out * (length * s) + Vector((0, 0, -droop * length * s * s + 0.10 * length * math.sin(math.pi * s)))
        w = width * math.sin(math.pi * (0.10 + 0.86 * s)) ** 0.75 * (1.0 - 0.25 * s)
        if i == 0:
            w = width * 0.10
        if i == segs:
            w = width * 0.04
        droop_side = -fold * w
        pts_c.append(p + up * (0.04 * width * math.sin(math.pi * s)))
        pts_l.append(p - side * w + up * droop_side * 0.6)
        pts_r.append(p + side * w + up * droop_side * 0.6)
    idx_c = [mb.vert(p, col) for p in pts_c]
    idx_l = [mb.vert(p, shade_col(col, 0.84)) for p in pts_l]
    idx_r = [mb.vert(p, shade_col(col, 0.96)) for p in pts_r]
    v0 = rng.uniform(0.0, 1.0) if rng else 0.0
    for i in range(segs):
        va = v0 + 0.8 * i / segs
        vb = v0 + 0.8 * (i + 1) / segs
        # left half: L -> C ordering for outward (+up) normal: (L_i, C_i, C_i+1, L_i+1)?
        # normal check: leaf along +X, side = +Y; L at -Y, R at +Y. Want normal ~ +Z.
        # quad (L_i, L_i+1, C_i+1, C_i): edge1 ~ +X, edge2 ~ +X+Y (from L to C), cross X x (X+Y) = +Z. good.
        mb.quad(idx_l[i], idx_l[i + 1], idx_c[i + 1], idx_c[i], mat,
                [(0.0, va), (0.0, vb), (0.5, vb), (0.5, va)])
        mb.quad(idx_c[i], idx_c[i + 1], idx_r[i + 1], idx_r[i], mat,
                [(0.5, va), (0.5, vb), (1.0, vb), (1.0, va)])


def add_card(mb: MB, center, normal, size, nu, nv, cell, mat, col, bend=0.2, twist=0.0, aspect=1.0):
    n = Vector(normal).normalized()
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
            ds, dt = s - 0.5, t - 0.5
            off = bend * size * (ds * ds * 2.0 + dt * dt * 2.0 - 0.55)
            p = Vector(center) + u_axis * (ds * size) + v_axis * (dt * size * aspect) + n * off
            c = shade_col(col, 0.86 + 0.18 * t + 0.05 * s)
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


def add_flower(mb: MB, center, normal, size, rng, petals=5, mat="mat_flower", center_mat="mat_brass",
               lod=0):
    """Stylised 5-petal tropical flower (petals + raised centre)."""
    center = Vector(center)
    n = Vector(normal).normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    u = (ref - n * ref.dot(n)).normalized()
    v = n.cross(u)
    ph = rng.uniform(0, 6.28)
    c_col = ck(rng.uniform(0.82, 1.02), 0.5)
    if lod == 0:
        for k in range(petals):
            ang = ph + 2 * math.pi * k / petals
            dirv = u * math.cos(ang) + v * math.sin(ang)
            tang = (-u * math.sin(ang) + v * math.cos(ang))
            tip = center + dirv * size + n * (0.12 * size)
            l = center + dirv * (0.35 * size) - tang * (0.26 * size) + n * (0.05 * size)
            r = center + dirv * (0.35 * size) + tang * (0.26 * size) + n * (0.05 * size)
            vt = mb.vert(tip, shade_col(c_col, 1.08))
            vl = mb.vert(l, shade_col(c_col, 0.8))
            vr = mb.vert(r, shade_col(c_col, 0.96))
            mb.tri(vl, vr, vt, mat, [(0, 0), (1, 0), (0.5, 1)])
        # centre dome
        add_box(mb, center + n * (0.05 * size), (0.16 * size, 0.16 * size, 0.10 * size), center_mat,
                rot=rot_euler(rz=ph), col=ck(0.94, 0.3))
    else:
        # cheap: 3 petals
        for k in range(3):
            ang = ph + 2 * math.pi * k / 3
            dirv = u * math.cos(ang) + v * math.sin(ang)
            tang = (-u * math.sin(ang) + v * math.cos(ang))
            tip = center + dirv * size + n * (0.1 * size)
            l = center + dirv * (0.3 * size) - tang * (0.28 * size)
            r = center + dirv * (0.3 * size) + tang * (0.28 * size)
            vt = mb.vert(tip, shade_col(c_col, 1.05))
            vl = mb.vert(l, shade_col(c_col, 0.82))
            vr = mb.vert(r, shade_col(c_col, 0.94))
            mb.tri(vl, vr, vt, mat, [(0, 0), (1, 0), (0.5, 1)])
        add_box(mb, center, (0.14 * size, 0.14 * size, 0.08 * size), center_mat, col=ck(0.94, 0.3))


def build_bush(variant: str, lod: int) -> MB:
    spec = {
        "plant_bush_a": dict(seed=12101, height=1.32, spread=0.68, leaves=20, cards=10, flowers=7, stems=4,
                             leaf_len=0.70, leaf_w=0.23, card_size=0.68),
        "plant_bush_b": dict(seed=12202, height=1.48, spread=0.72, leaves=24, cards=12, flowers=9, stems=5,
                             leaf_len=0.76, leaf_w=0.27, card_size=0.74),
    }[variant]
    rng = random.Random(spec["seed"] + lod * 400)
    mb = MB()
    H = spec["height"]
    spread = spec["spread"]
    # --- stems (woody, mat_bark)
    n_stems = spec["stems"] if lod == 0 else 2
    stem_tops = []
    for s in range(n_stems):
        rs = random.Random(spec["seed"] * 3 + s * 11)
        az = 2 * math.pi * s / n_stems + rs.uniform(-0.35, 0.35)
        tilt = rs.uniform(0.22, 0.52)
        ln = H * rs.uniform(0.48, 0.68)
        d = Vector((math.cos(az) * math.sin(tilt), math.sin(az) * math.sin(tilt), math.cos(tilt)))
        sp = [Vector((math.cos(az) * 0.05, math.sin(az) * 0.05, 0.0))]
        steps = 3 if lod == 0 else 2
        for i in range(steps):
            dd = (d + Vector((0, 0, 0.12 * (i + 1)))).normalized()
            sp.append(sp[-1] + dd * (ln / steps))
        rad = [0.055, 0.040, 0.026, 0.014][:steps + 1] if lod == 0 else [0.05, 0.035, 0.02][:steps + 1]
        add_tube(mb, sp, rad, 5 if lod == 0 else 4, "mat_bark", u_repeat=1.0, v_scale=1.5,
                 col_fn=lambda tf, j, p: ck(0.74 + 0.2 * tf, 0.6))
        stem_tops.append(sp[-1])
        if lod == 0:
            # one side branch per stem
            sp2 = [sp[-1]]
            d2 = (d + Vector((rs.uniform(-0.5, 0.5), rs.uniform(-0.5, 0.5), 0.35))).normalized()
            for i in range(2):
                sp2.append(sp2[-1] + d2 * (ln * 0.28))
            add_tube(mb, sp2, [0.030, 0.020, 0.010], 4, "mat_bark", v_scale=1.5,
                     col_fn=lambda tf, j, p: ck(0.78 + 0.18 * tf, 0.6))
            stem_tops.append(sp2[-1])

    # --- big broad leaves (geometry, mat_leaf) growing from stems
    n_leaves = spec["leaves"] if lod == 0 else 8
    for i in range(n_leaves):
        rl = random.Random(spec["seed"] * 7 + i * 17 + lod * 1000)
        # choose an anchor near a stem top or lower along a stem
        anchor = stem_tops[i % len(stem_tops)] if stem_tops else Vector((0, 0, H * 0.4))
        if lod == 0 and rl.random() < 0.35:
            anchor = anchor * rl.uniform(0.55, 0.9) + Vector((rl.uniform(-0.2, 0.2), rl.uniform(-0.2, 0.2), -0.15))
        az = 2 * math.pi * (i * 0.6180339) + rl.uniform(-0.3, 0.3)
        el = math.radians(rl.uniform(10, 62)) if lod == 0 else math.radians(rl.uniform(15, 55))
        length = spec["leaf_len"] * rl.uniform(0.7, 1.12) * (1.0 if lod == 0 else 1.1)
        width = spec["leaf_w"] * rl.uniform(0.75, 1.15) * (1.0 if lod == 0 else 1.25)
        base = anchor + Vector((rl.uniform(-0.08, 0.08), rl.uniform(-0.08, 0.08), rl.uniform(-0.06, 0.08)))
        base.z = max(base.z, 0.06)
        col = ck(rl.uniform(0.82, 1.02), 0.5)
        if lod == 0:
            add_leaf_geo(mb, base, az, el, length, width, "mat_leaf", col, droop=rl.uniform(0.42, 0.68),
                         fold=rl.uniform(0.18, 0.30), rng=rl, segs=4)
        else:
            add_leaf_geo(mb, base, az, el, length, width, "mat_leaf", col, droop=rl.uniform(0.45, 0.65),
                         fold=0.0, rng=rl, segs=2)
    # small rosette at the base to hide ground junction
    if lod == 0:
        for i in range(5):
            rl = random.Random(spec["seed"] + 300 + i)
            az = 2 * math.pi * i / 5 + rl.uniform(-0.2, 0.2)
            add_leaf_geo(mb, Vector((math.cos(az) * 0.06, math.sin(az) * 0.06, 0.02)), az, math.radians(rl.uniform(22, 42)),
                         spec["leaf_len"] * 0.62, spec["leaf_w"] * 0.85, "mat_leaf", ck(0.8, 0.5),
                         droop=0.55, fold=0.2, rng=rl, segs=3)

    # --- alpha cards (mat_leaf_alpha, 2x2 atlas cells) filling the silhouette
    n_cards = spec["cards"] if lod == 0 else 4
    rc = random.Random(spec["seed"] + 500)
    for i in range(n_cards):
        zc = rc.uniform(0.22, 0.95) * H
        az = 2 * math.pi * rc.random()
        rad = spread * rc.uniform(0.30, 0.78)
        center = Vector((math.cos(az) * rad, math.sin(az) * rad, zc))
        nrm = Vector((math.cos(az), math.sin(az), rc.uniform(0.1, 0.6))).normalized()
        size = spec["card_size"] * rc.uniform(0.72, 1.0) * (1.0 if lod == 0 else 1.1)
        cell = i % 4 if lod == 0 else rc.randrange(4)
        bright = rc.uniform(0.8, 1.0)
        add_card(mb, center, nrm, size, 2 if lod == 0 else 1, 2 if lod == 0 else 1, cell, "mat_leaf_alpha",
                 col=(bright, bright, bright * 0.95), bend=rc.uniform(-0.16, 0.16), twist=rc.uniform(-2.6, 2.6))

    # --- red / coral flowers (mat_flower) on top / outer leaves
    n_fl = spec["flowers"] if lod == 0 else 3
    rf = random.Random(spec["seed"] + 700)
    for i in range(n_fl):
        az = 2 * math.pi * (i * 0.6180339) + rf.uniform(-0.5, 0.5)
        rr = rf.uniform(0.2, 1.0)
        zc = H * rf.uniform(0.62, 1.05) if lod == 0 else H * rf.uniform(0.6, 0.95)
        rad = spread * (0.25 + 0.55 * rr)
        pos = Vector((math.cos(az) * rad, math.sin(az) * rad, min(zc, H * 1.03)))
        nrm = Vector((math.cos(az) * 0.65, math.sin(az) * 0.65, 0.75)).normalized()
        size = rf.uniform(0.085, 0.13) * (1.0 if lod == 0 else 1.25)
        add_flower(mb, pos, nrm, size, rf, petals=5, lod=lod)
        if lod == 0 and i < 2:
            # extra small bud next to it
            add_flower(mb, pos + Vector((rf.uniform(-0.12, 0.12), rf.uniform(-0.12, 0.12), -0.05)),
                       (nrm * 0.5 + Vector((0, 0, 0.6))).normalized(), size * 0.72, rf, petals=5, lod=0)
    mb.normalize_base(center_xy=True)
    return mb


def build_grass_tall(lod: int = 0) -> MB:
    rng = random.Random(13101)
    mb = MB()
    n_blades = 38
    segs = 4
    height = 0.76
    spread = 0.20
    for b in range(n_blades):
        rb = random.Random(13101 * 7 + b * 13)
        az = rb.uniform(0, 2 * math.pi)
        rad = rb.uniform(0.01, spread)
        base = Vector((math.cos(az) * rad, math.sin(az) * rad, 0.0))
        h = height * rb.uniform(0.62, 1.14)
        lean = rb.uniform(0.10, 0.46)
        w = rb.uniform(0.026, 0.052)
        out = Vector((math.cos(az), math.sin(az), 0.0))
        side = Vector((-math.sin(az), math.cos(az), 0.0))
        centers = []
        widths = []
        for i in range(segs + 1):
            s = i / segs
            p = base + out * (lean * h * s * s * 1.15) + Vector((0, 0, h * (s - 0.16 * lean * s * s)))
            centers.append(p)
            widths.append(w * (1.0 - 0.90 * s ** 1.5) * (0.72 + 0.35 * math.sin(math.pi * min(1.0, s * 1.15 + 0.18))))
        ck_ = rb.uniform(0.86, 1.06)
        cols = []
        for i in range(segs + 1):
            s = i / segs
            k = ck_ * (0.56 + 0.58 * s ** 0.75)
            cols.append((k * 0.93, k, k * 0.80))
        add_strip(mb, centers, [side] * (segs + 1), widths, "mat_grass", v0=0.0, v_len=1.0, cols=cols)
    # a few tall seed stalks with golden plumes
    for k in range(4):
        rb = random.Random(13101 * 11 + k * 7)
        az = rb.uniform(0, 2 * math.pi)
        out = Vector((math.cos(az), math.sin(az), 0.0))
        side = Vector((-math.sin(az), math.cos(az), 0.0))
        h = height * rb.uniform(1.02, 1.12)
        base = out * rb.uniform(0.02, spread * 0.5)
        p1 = base + out * (0.14 * h) + Vector((0, 0, h * 0.92))
        stem = [base, base + out * (0.05 * h) + Vector((0, 0, h * 0.5)), p1]
        add_strip(mb, stem, [side] * 3, [0.010, 0.008, 0.006], "mat_grass",
                  cols=[(0.72, 0.80, 0.58), (0.9, 0.94, 0.68), (1.0, 0.97, 0.72)])
        # plume (diamond)
        tip = p1 + out * 0.06 + Vector((0, 0, 0.14))
        v0 = mb.vert(p1 + side * 0.035, (1.0, 0.95, 0.68))
        v1 = mb.vert(p1 - side * 0.035, (0.9, 0.88, 0.62))
        v2 = mb.vert(tip - side * 0.02, (0.98, 0.92, 0.66))
        v3 = mb.vert(tip + side * 0.02, (1.0, 0.96, 0.72))
        mb.quad(v0, v1, v2, v3, "mat_grass", [(0, 0), (1, 0), (1, 1), (0, 1)])
        # extra side strand
        tip2 = p1 + out * 0.02 + side * 0.10 + Vector((0, 0, 0.08))
        w1 = mb.vert(p1 + side * 0.01, (0.95, 0.92, 0.66))
        w2 = mb.vert(p1 - side * 0.01, (0.88, 0.86, 0.6))
        w3 = mb.vert(tip2, (0.98, 0.93, 0.68))
        mb.tri(w1, w2, w3, "mat_grass", [(0, 0.5), (1, 0.5), (0.5, 1)])
    mb.normalize_base(center_xy=True)
    return mb


# ============================================================================ registry
def build_all_assets():
    builders = {}

    def add(key, fn0, fn1=None, smooth=48.0, recalc=False):
        builders[key] = (fn0, fn1, smooth, recalc)

    add("outpost_hut_a", lambda: build_hut_a(0), lambda: build_hut_a(1), smooth=50.0)
    add("outpost_hut_b", lambda: build_hut_b(0), lambda: build_hut_b(1), smooth=50.0)
    add("outpost_stall_a", lambda: build_stall_a(0), lambda: build_stall_a(1), smooth=52.0)
    add("prop_lantern_post_a", lambda: build_lantern_post(0), lambda: build_lantern_post(1), smooth=50.0)
    add("prop_signpost_a", lambda: build_signpost(0), None, smooth=50.0)
    add("prop_barrel_a", lambda: build_barrel_a(0), None, smooth=64.0)
    add("prop_crate_a", lambda: build_crate_a(0), None, smooth=44.0)
    add("prop_crate_stack_a", lambda: build_crate_stack_a(0), None, smooth=44.0)
    add("prop_rope_coil_a", lambda: build_rope_coil(0), None, smooth=70.0)
    add("prop_vanity_chest_a", lambda: build_vanity_chest(0), None, smooth=46.0)
    add("prop_cannon_a", lambda: build_cannon(0), lambda: build_cannon(1), smooth=58.0)
    add("plant_bush_a", lambda: build_bush("plant_bush_a", 0), lambda: build_bush("plant_bush_a", 1), smooth=66.0)
    add("plant_bush_b", lambda: build_bush("plant_bush_b", 0), lambda: build_bush("plant_bush_b", 1), smooth=66.0)
    add("grass_tall_a", lambda: build_grass_tall(0), None, smooth=76.0)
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
        has_uv = has_col = has_norm = True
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
            has_norm = has_norm and "NORMAL" in attrs
            if "material" in prim:
                mats.append(js["materials"][prim["material"]]["name"])
        nodes[node["name"]] = {
            "tris": tris, "bounds_min_yup": [round(v, 4) for v in bmin],
            "bounds_max_yup": [round(v, 4) for v in bmax],
            "size_xyz_yup": [round(bmax[i] - bmin[i], 4) for i in range(3)],
            "materials": sorted(set(mats)), "has_uv": has_uv, "has_color0": has_col,
            "has_normals": has_norm,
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
    allowed = set(MAT_SLOTS)
    for m in info["materials"]:
        if m not in allowed:
            errs.append(f"unexpected material slot {m}")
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
        if not nd["has_normals"]:
            errs.append(f"{name}: no NORMAL")
    return errs


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    mats = make_materials()
    builders = build_all_assets()

    root_coll = scene.collection
    report = {"units": "meters", "up": "glTF +Y up (Blender Z up)", "front": "+Y Blender = -Z glTF/game",
              "assets": {}}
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

    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH), compress=True)
    print(f"[save] {BLEND_PATH}")

    errors = []
    for key, objs in all_objs.items():
        path = export_glb(key, objs)
        info = parse_glb(path)
        errs = glb_node_bounds_check_pass(key, info, BUDGETS)
        for name, nd in info["nodes"].items():
            report["assets"][key]["lods"][name].update({
                "bounds_min_yup": nd["bounds_min_yup"], "bounds_max_yup": nd["bounds_max_yup"],
                "size_xyz_yup": nd["size_xyz_yup"], "double_sided_mats": nd["double_sided_mats"],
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
              f"lod1={info['nodes'].get(f'{key}_lod1', {}).get('tris')} tris, "
              f"size={info['nodes'][f'{key}_lod0']['size_xyz_yup']}"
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
                "ymin": round(min(zs), 4), "ymax": round(max(zs), 4),
                "materials": [m.name for m in me.materials if m],
                "uv_layers": len(me.uv_layers), "color_attrs": len(me.color_attributes),
            }
        reimport_report[key] = entry
    report["reimport_check"] = reimport_report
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
