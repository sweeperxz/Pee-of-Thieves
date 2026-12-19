# Blender sources & scripts (`assets/blender/`)

## Files

| file | what |
|---|---|
| `island_props.blend` | source scene for the island prop library: one collection per asset (`tree_palm_a`, …), each with `<key>_lod0` and (if present) `<key>_lod1` objects, texture-less material slots `mat_*` |
| `island_props_report.json` | measured build report: tris, verts, bounds, materials, boundary/non-manifold edges per LOD, GLB size, re-import check, budget check |
| `scripts/download_terrain_textures.py` | stdlib Python: fetch Poly Haven 2K JPG PBR maps (CC0) + `MANIFEST.json` |
| `scripts/pack_terrain_textures.py` | numpy + ffmpeg: pack runtime RGBA WebP (`*_albedo_rough.webp`, `*_normal_ao.webp`), verifies 4 channels/alpha/tile stats |
| `scripts/build_standard_textures.py` | numpy + ffmpeg: 1024² standard per-map prop textures in `runtime/standard/` (`*_albedo.webp`, `*_normal.webp`, `*_rough.webp`, `leaf_*`, `leaf_cluster_*` RGBA) |
| `scripts/generate_leaf_textures.py` | numpy + ffmpeg: procedural tileable leaf sheet + 2×2 broadleaf sprig atlas (albedo/normal/roughness) |
| `scripts/build_island_props.py` | headless builder: creates all 23 island prop GLBs (LOD0/LOD1) + `.blend` + report + verification |
| `scripts/build_outpost_props.py` | headless builder: creates the 14 outpost/ship/plant GLBs (`outpost_hut_a/b`, `outpost_stall_a`, `prop_lantern_post_a`, `prop_signpost_a`, `prop_barrel_a`, `prop_crate_a`, `prop_crate_stack_a`, `prop_rope_coil_a`, `prop_vanity_chest_a`, `prop_cannon_a`, `plant_bush_a/b`, `grass_tall_a`) + `.blend` + report + GLB re-import checks (budgets, slots, min Y, UV/COLOR_0, no embedded textures) |
| `island_outpost_props.blend` | source scene for the outpost/ship/plant set: one collection per asset, `<key>_lod0` / `<key>_lod1`, texture-less `mat_*` slots (also the prototype source for scatter keys `plant_bush_a/b`, `grass_tall_a`) |
| `island_outpost_props_report.json` | measured stats of the 14 new GLBs: tris, verts, bounds, slots, boundary/non-manifold edges, GLB size, re-import check, budget checks |
| `scripts/render_props_preview.py` | Cycles preview renders of the prop library with runtime textures (does not modify the `.blend`) |
| `scripts/island_pipeline.py` | Phase 2 library: splat computation, low/high-poly terrain meshes, CYCLES bake (normal/AO), Geometry Nodes scatter, PBR preview materials, blend/camera/sky helpers |
| `scripts/build_island_terrain.py` | Phase 2 CLI: all 10 islands → terrain GLB, splat WebP, height PNG, baked normal+AO WebP, scatter JSON, hero `.blend`, verification report |
| `scripts/render_island_previews.py` | Cycles CUDA 1280×720 previews of hero island shots + black_sand aerial + reports (`island_previews_report.json`) |
| `island_terrain_source.blend` | hero scene `quiet_cove`: low-poly `terrain_quiet_cove` with real GN scatter modifier, hidden high-poly 513² source, splat PBR preview material, prop prototypes with PBR materials, ocean, sun/sky, 4 cameras |
| `island_terrain_report.json` | per-island Phase 2 measurements: tris, GLB/splat/normal_ao/height/scatter stats, bake metrics, checks |
| `island_previews_report.json` | rendered preview shots metadata |

## How to run

```bash
BL=~/Documents/blender-5.3.1-linux-x64/blender
PY=~/Documents/blender-5.3.1-linux-x64/5.3/python/bin/python3.13

python3 assets/blender/scripts/download_terrain_textures.py
$PY assets/blender/scripts/pack_terrain_textures.py
$PY assets/blender/scripts/generate_leaf_textures.py
$PY assets/blender/scripts/build_standard_textures.py
$BL -b --python assets/blender/scripts/build_island_props.py
$BL -b --python assets/blender/scripts/build_outpost_props.py    # 14 outpost/ship/plant GLBs
$BL -b --python assets/blender/scripts/render_props_preview.py -- --layout all --out /tmp/opencode/props_preview.png
$BL -b --python assets/blender/scripts/build_island_terrain.py            # all 10 islands + hero blend (~3 min, CUDA)
$BL -b --python assets/blender/scripts/build_island_terrain.py -- --scatter-only   # fast (~10 s): recompute only scatter JSONs + report
$BL -b --python assets/blender/scripts/render_island_previews.py          # 5 Cycles previews -> assets/renders/*.webp
```

## Notes

- Everything here is headless-safe (`blender -b --python`), deterministic (seeded RNGs) and
  re-runnable; the prop builder re-exports all GLBs and re-checks budgets, origin (`min Y ≈ 0` in
  glTF +Y-up space), UV/COLOR_0 presence and embedded textures (`0 images`).
- Phase 2 terrain: inputs are `assets/source/islands/islands.json` + `island_<id>_height.bin`
  (513² float32, read-only; source of truth is `src/world/islands.js` `heightAt`, untouched).
  Outputs: `assets/models/islands/island_<id>_terrain.glb`, `assets/models/islands/scatter/island_<id>_scatter.json`,
  `assets/textures/terrain/islands/*` — see `assets/textures/terrain/islands/README.md`.
- Scatter (`island_pipeline.py`): categories `bush` (`plant_bush_a/b`) and `grass_tall` (`grass_tall_a`) were added
  (`SCATTER_CATEGORIES` / `SCATTER_SCALE` / `SCATTER_TARGETS` / `PLANT_CATEGORIES`); scatter density is ~2.5× the
  Phase-2 baseline (total 5 195 instances across 10 islands vs 2 031 before). `append_prop_prototypes` loads LOD0
  prototypes from both `island_props.blend` and `island_outpost_props.blend`. New plants follow the same rules as
  other plants (land only, outside `avoidSpots` / `dockCorridor`). Scatter was rebuilt with
  `--scatter-only`, so terrain GLBs / splat / height / normal_ao maps were not re-exported or re-baked;
  `island_terrain_source.blend` and `assets/renders/island_*.webp` still use the previous hero scatter graph.
- Scripts write only inside `assets/**` (plus `/tmp/opencode` for temporary preview PNGs). Game code is
  never touched by these scripts; integration (materials, LOD switching, placement) happens in
  `src/**` by `world-specialist` / `game-architect`.
