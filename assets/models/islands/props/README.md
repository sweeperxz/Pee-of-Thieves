# Island prop library — GLB exports (`assets/models/islands/props/`)

Procedurally built by `assets/blender/scripts/build_island_props.py` (island flora/rocks/beach props, 23 GLBs)
and `assets/blender/scripts/build_outpost_props.py` (outpost/ship/tropical bush set, 14 GLBs, Blender 5.3.1 headless).
Source scenes: `assets/blender/island_props.blend` and `assets/blender/island_outpost_props.blend`
(one collection per asset, objects `<key>_lod0`, `<key>_lod1`). Measured stats:
`assets/blender/island_props_report.json` and `assets/blender/island_outpost_props_report.json`.
Preview renders: `assets/renders/props_preview*.png` (textured preview only — the GLBs contain **no textures/images**).

## Conventions

- glTF 2.0 Binary, **metres 1:1**, **+Y up** (Blender Z-up exported with `export_yup=True`),
  all transforms applied, modifiers applied, indexed geometry, UVs + normals + **COLOR_0** included.
  Tangents are not exported: call `geometry.computeTangents()` once after load if your normal-map
  material needs them (Three.js can also derive them in the shader).
- Origin at the **base**: `min Y = 0` in glTF for every node (checked via POSITION accessor min/max).
- Each GLB has one or two root mesh nodes: `<key>_lod0` and (for larger assets) `<key>_lod1`,
  both at the origin, same footprint, no parent hierarchy.
- Materials are **texture-less slots** named `mat_*` — bind real runtime textures per slot in Three.js
  (see table below). Base colors in the GLB are just placeholder factors.
- **COLOR_0** (`Col`, FLOAT_COLOR vertex color) holds neutral shading/variation multipliers:
  ~0.55–1.1 grayscale-ish (darker at trunk base / inner canopy / rock crevices / grass base,
  brighter at leaf tips / top). glTF/Three multiplies `COLOR_0` with base color; keep
  `vertexColors: true` on the replacement materials (or ignore it at your own taste — values are
  around 1.0, never tinted strongly, so they also work as a cheap fake AO).
- **UVs** (single `TEXCOORD_0`, `UVMap`) are laid out for tiling PBR textures:
  - bark/tubes: cylindrical unwrap, `u` around circumference (1–2 repeats), `v` along the tube
    (scaled per asset, roughly 0.3–1.0 tiles/m);
  - rocks: world-space box projection (~0.42 tiles/m for boulders, 0.32 for cliff slab, 0.85 for pebbles);
  - leaf geometry (palms, ferns, pines, grass): strips mapped into the tileable `leaf_albedo` sheet;
  - broadleaf cards: each quad is mapped into one 512×512 cell of the 2×2 `leaf_cluster_albedo` atlas.
- **Double-sided**: `mat_leaf`, `mat_leaf_alpha`, `mat_grass` are exported `doubleSided: true`
  (their geometry is single-sided cards/ribbons — render with `THREE.DoubleSide`).
  Solid materials (`mat_bark`, `mat_rock`, `mat_rock_moss`, `mat_shell`, `mat_coconut`) are
  single-sided; their meshes are closed (0 boundary edges, 0 non-manifold edges).
- Vertex counts/tris are within the Phase-1 budgets; total LOD0 = 33 614 tris, total LOD1 = 6 878 tris
  for all 23 assets.

## Materials → textures

| slot | suggested runtime textures (`assets/textures/terrain/runtime/`) | notes |
|---|---|---|
| `mat_bark` | `palm_bark_*` (1024) for `tree_palm_*`; `bark_*` (1024) for other trees & driftwood | bark textures are 1024² |
| `mat_leaf` | `leaf_albedo.webp` + `leaf_normal.webp` + `leaf_roughness.webp` (1024) | geometry fronds/needles/pinnae/grass; `DoubleSide`, RepeatWrapping |
| `mat_leaf_alpha` | `leaf_cluster_albedo.webp` (RGBA) + optional `leaf_cluster_normal.webp` | `alphaTest ≈ 0.45`, `transparent: false`, `DoubleSide`, `depthWrite: true` |
| `mat_grass` | `leaf_albedo.webp` (+ normal/roughness), tinted yellow-green | vertex colors give base→tip gradient |
| `mat_rock` | `rock_normal_ao.webp` / `rock_albedo_rough.webp` (2048) | or `moss`/`bark` layers where it looks better in context |
| `mat_rock_moss` | `moss_*` (2048) | top faces of `rock_cliff_slab_a_lod0/lod1` (faces with normal.z > 0.45 above 55% height) |
| `mat_shell` | none or a pale roughness ~0.35…0.45 material | conch/scallop; vertex colors almost neutral |
| `mat_coconut` | none (brown, roughness ~0.8) | palm clusters |

Because the GLB has no textures, a replacement material for `mat_leaf_alpha` must be created
once and shared (avoid creating materials per instance/frame):
```js
const loader = new GLTFLoader();
const gltf = await loader.loadAsync(new URL('../../assets/models/islands/props/tree_palm_a.glb', import.meta.url));
// gltf.scene children: 'tree_palm_a_lod0' (Mesh), 'tree_palm_a_lod1' (Mesh)
const lod0 = gltf.scene.getObjectByName('tree_palm_a_lod0');
const lod1 = gltf.scene.getObjectByName('tree_palm_a_lod1');
// swap or THREE.LOD: lod0 for < ~60 m, lod1 beyond; never render both at once.
```
For replacement materials: traverse meshes, map `mesh.material.name` → shared `MeshStandardMaterial`
(or `MeshLambertMaterial` for cheap foliage), keep `vertexColors = true`, `castShadow/receiveShadow`,
frustum culling on. For alpha foliage cards also consider `alphaToCoverage` (MSAA) or `alphaTest 0.45`.

## Asset list (23 GLBs)

Sizes are glTF `X × Y(up) × Z` in metres; tris are measured from the exported GLB (re-import verified).

| key | description | LOD0 tris | LOD1 tris | size X×Y×Z (m) | slots |
|---|---|---|---|---|---|
| `tree_palm_a` | tall lean palm (7.4 m trunk), 11 fronds, 4 coconuts | 3320 | 676 | 7.31 × 8.59 × 7.55 | `mat_bark`, `mat_leaf`, `mat_coconut` |
| `tree_palm_b` | shorter strongly leaning palm (5.8 m), 12 fronds, 5 coconuts | 3536 | 690 | 6.75 × 7.13 × 6.72 | `mat_bark`, `mat_leaf`, `mat_coconut` |
| `tree_palm_c` | tall slim palm (8.7 m), 10 long fronds, 3 coconuts | 3160 | 690 | 8.04 × 10.25 × 8.41 | `mat_bark`, `mat_leaf`, `mat_coconut` |
| `tree_broadleaf_a` | tropical broadleaf, upright trunk + 4 limbs, 64 leaf-sprig cards | 3144 | 678 | 5.54 × 6.78 × 4.78 | `mat_bark`, `mat_leaf_alpha` |
| `tree_broadleaf_b` | low-forked spreading broadleaf, 60 cards | 3410 | 662 | 6.30 × 6.15 × 5.80 | `mat_bark`, `mat_leaf_alpha` |
| `tree_pine_a` | conical conifer (9.4 m), 13 tiers × 9 feather boughs | 2036 | 398 | 4.58 × 9.47 × 5.03 | `mat_bark`, `mat_leaf` |
| `tree_pine_b` | windswept conifer (7.6 m), 11 tiers × 8 boughs | 1572 | 398 | 4.27 × 7.67 × 4.46 | `mat_bark`, `mat_leaf` |
| `tree_dead_a` | tall gnarled dead tree, 5 crooked arms + roots | 964 | 194 | 3.26 × 5.85 × 4.25 | `mat_bark` |
| `tree_dead_b` | short twisted swamp dead tree, arching roots | 868 | 194 | 3.15 × 4.02 × 3.45 | `mat_bark` |
| `plant_fern_a` | arching tropical fern, 7 feather fronds (1.96 m spread) | 674 | 166 | 1.96 × 0.44 × 1.88 | `mat_leaf` |
| `plant_fern_b` | leafy tropical shrub / low fern rosette | 332 | 76 | 0.93 × 0.83 × 0.90 | `mat_leaf` |
| `grass_clump_a` | grass clump, 34 curved blades | 272 | 48 | 0.67 × 0.55 × 0.68 | `mat_grass` |
| `grass_clump_b` | taller reed-like clump, 20 blades + 8 seed heads | 208 | 48 | 0.98 × 0.99 × 0.77 | `mat_grass` |
| `rock_boulder_a` | faceted boulder (1.9 m) + small companion stone | 1600 | 320 | 2.48 × 1.85 × 2.43 | `mat_rock` |
| `rock_boulder_b` | blocky boulder (1.8 m) + companion | 1600 | 320 | 1.58 × 1.81 × 1.78 | `mat_rock` |
| `rock_cluster_a` | group of 7 boulders/rocks (3.7 m footprint) | 2960 | 720 | 3.66 × 2.11 × 2.95 | `mat_rock` |
| `rock_cliff_slab_a` | jagged stratified cliff slab/outcrop (4.4 m wide), mossy top | 1728 | 432 | 5.16 × 3.54 × 2.77 | `mat_rock`, `mat_rock_moss` |
| `prop_driftwood_a` | bleached beach log (3.2 m) with root snag & broken stubs | 538 | 84 | 3.80 × 0.87 × 1.13 | `mat_bark` |
| `prop_driftwood_b` | weathered stump/root piece (1.75 m) | 528 | 84 | 2.14 × 0.95 × 0.75 | `mat_bark` |
| `prop_shell_a` | spiral conch shell (0.2 m) | 400 | — | 0.20 × 0.16 × 0.19 | `mat_shell` |
| `prop_shell_b` | ribbed scallop shell (0.23 m), closed 2-valve fan | 304 | — | 0.23 × 0.063 × 0.125 | `mat_shell` |
| `prop_pebbles_a` | cluster of 6 rounded pebbles (~0.5 m) | 240 | — | 0.52 × 0.16 × 0.41 | `mat_rock` |
| `prop_pebbles_b` | cluster of 5 flat rounded pebbles (~0.6 m) | 220 | — | 0.60 × 0.17 × 0.55 | `mat_rock` |

Single-LOD assets (`prop_shell_*`, `prop_pebbles_*`) only contain `<key>_lod0`.
`rock_cliff_slab_a` / `rock_boulder_*` / `rock_cluster_a` are intended to be partly sunk into
terrain (base is flat at Y=0; sink 10–30% for natural blending). Trees/plants: place origin at
ground height; driftwood/shells/pebbles can be sunk slightly or placed on sand.

## Rebuild

```bash
~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/build_island_props.py
# optional previews (Cycles CUDA, opens the blend read-only):
~/Documents/blender-5.3.1-linux-x64/blender -b --python assets/blender/scripts/render_props_preview.py -- \
    --layout all --out assets/renders/props_preview.png --width 1024 --height 576 --samples 32
```


## Outpost / ship / tropical bush set (14 GLBs, Sea-of-Thieves-style)

Built by `assets/blender/scripts/build_outpost_props.py` (same conventions as above: metres 1:1, glTF +Y up,
origin at base with `min Y = 0`, front = `-Z` in glTF/game (Blender `+Y`), UVs + normals + COLOR_0, **no images**,
materials = texture-less slots `mat_*`). Source scene `assets/blender/island_outpost_props.blend`.
All GLBs pass budget/min-Y/UV/COLOR_0/slot/re-import checks (`island_outpost_props_report.json`, 0 errors).
Total: 24 052 tris LOD0 + 4 764 tris LOD1, ~2.19 MB across 14 GLBs.

| key | description | LOD0 tris | LOD1 tris | size X×Y(up)×Z (m) | slots |
|---|---|---|---|---|---|
| `outpost_hut_a` | plank trading hut on stilts (deck 6.3×4.7 m, overhang footprint 6.5×5.9 m, 4.96 m): deck + braces, cabin w/ door, window & counter, shingled gable roof + porch awning, hanging sign, red flag, lantern, rope, barrel, crate, base rocks | 5374 | 1366 | 6.52 × 4.96 × 5.88 | `mat_plank`, `mat_plank_dark`, `mat_roof`, `mat_wood`, `mat_metal`, `mat_brass`, `mat_cloth_red`, `mat_cloth_cream`, `mat_glow`, `mat_rope`, `mat_rock` |
| `outpost_hut_b` | larger tavern/warehouse (deck 6.9×4.9 m, overhang footprint 7.2×5.9 m, 5.99 m): main cabin + lean-to annex w/ serving hatch, shingled roofs, chimney, big hanging sign, pennant string, flag, lanterns, barrels/crates, rope | 6296 | 1390 | 7.19 × 5.99 × 5.89 | same as `outpost_hut_a` |
| `outpost_stall_a` | market stall (~3.2×3.2 m, 3.06 m): counter, posts, striped ragged red/cream cloth tent + valance, shelves + goods, hanging sign, lantern, crates | 2294 | 802 | 3.24 × 3.06 × 3.24 | `mat_plank`, `mat_plank_dark`, `mat_wood`, `mat_rock`, `mat_metal`, `mat_brass`, `mat_rope`, `mat_cloth_red`, `mat_cloth_cream`, `mat_glow` |
| `prop_lantern_post_a` | 3.34 m wooden post with rope wraps, iron band, cross-arm + brace, hook and hanging iron lantern (glowing glass), stone base | 886 | 220 | 1.65 × 3.34 × 0.63 | `mat_wood`, `mat_metal`, `mat_rope`, `mat_glow`, `mat_rock` |
| `prop_signpost_a` | 2.6 m crooked signpost with 3 arrow boards (pointed tips), nails, brass medallion, red pennant, rope wrap, rocks | 410 | — | 1.17 × 2.61 × 0.84 | `mat_wood`, `mat_plank`, `mat_plank_dark`, `mat_metal`, `mat_brass`, `mat_rope`, `mat_cloth_red`, `mat_rock` |
| `prop_barrel_a` | bulged stave barrel 1.0 m tall (0.83 m dia) with 3 iron hoops + bung | 716 | — | 0.83 × 1.04 × 0.83 | `mat_plank`, `mat_plank_dark`, `mat_metal`, `mat_wood` |
| `prop_crate_a` | plank crate 0.82³ m with corner posts, rails, diagonal braces, iron nails | 544 | — | 0.87 × 0.83 × 0.84 | `mat_plank`, `mat_plank_dark`, `mat_metal` |
| `prop_crate_stack_a` | stack of 4 crates (two base, one medium, one lite, twisted) + draped rope | 804 | — | 1.91 × 1.41 × 1.19 | `mat_plank`, `mat_plank_dark`, `mat_rope` |
| `prop_rope_coil_a` | coiled rope stack (~0.65 m loop) + loose end | 480 | — | 0.85 × 0.33 × 0.64 | `mat_rope` |
| `prop_vanity_chest_a` | arched-lid treasure chest 1.1×0.70×0.82 m: plank body, 3 iron straps over lid, brass corner caps, lock plate + round boss emblem, side ring handles | 1108 | — | 1.32 × 0.82 × 0.83 | `mat_plank`, `mat_plank_dark`, `mat_metal`, `mat_brass` |
| `prop_cannon_a` | naval cannon on 4-wheel wooden carriage (~2.5 m): cast-iron barrel w/ brass rings, trunnions + brass cap squares, spoked wheels w/ iron tyres, quoin wedge, breech lashing + rope coil, iron ring bolts | 2892 | 656 | 1.07 × 1.31 × 2.54 | `mat_metal`, `mat_brass`, `mat_plank_dark`, `mat_plank`, `mat_wood`, `mat_rope` |
| `plant_bush_a` | tropical broadleaf shrub 1.63 m tall: woody stems, folded broad leaf geometry, alpha cards (2×2 leaf atlas cells), red flowers | 869 | 165 | 1.68 × 1.63 × 1.37 | `mat_bark`, `mat_leaf`, `mat_leaf_alpha`, `mat_flower`, `mat_brass` |
| `plant_bush_b` | larger broadleaf shrub 1.80 m tall, more leaves/cards/flowers | 1047 | 165 | 1.51 × 1.80 × 2.05 | same as `plant_bush_a` |
| `grass_tall_a` | tall grass/sedge tuft 0.91 m: 38 curved blades + 4 seed plumes | 332 | — | 0.89 × 0.91 × 0.90 | `mat_grass` |

### New material slots (runtime mapping in Three.js)

| slot | suggested runtime material | notes |
|---|---|---|
| `mat_plank` | wood/crate/deck texture (warm tan) | deck boards, crate faces, sign boards, counter tops |
| `mat_plank_dark` | dark wood / deckDark | wall boards, frames, roof underside, interior shells |
| `mat_roof` | roof wood (dark, rougher) | shingle planks / awning panels |
| `mat_wood` | bark/dark timber | stilts, posts, beams, poles, wheel axles |
| `mat_metal` | `world.mats.iron`-like | hoops, nails/bolts, lantern frames, cannon, straps, hinges |
| `mat_brass` | `world.mats.brass`-like (metallic gold) | cannon rings, chest caps/lock/emblem, sign medallions, flower centres |
| `mat_rope` | rope (tan, fibrous) | wraps, lashings, chains, coils, pennant string |
| `mat_cloth_red` | fabric red, **DoubleSide** | flag, sign cloth, tent panels, valance, pennants |
| `mat_cloth_cream` | fabric cream, **DoubleSide** | curtain, tent panels, flag base, valance, pennants |
| `mat_glow` | warm emissive material (unlit/emissive ~#ffb35a) | lantern glass, window glow |
| `mat_flower` | red/coral flower, **DoubleSide** | bush petals |
| `mat_leaf_alpha` | `leaf_cluster_albedo.webp` RGBA, `alphaTest≈0.45`, **DoubleSide** | bush alpha cards mapped into the 2×2 sprig atlas (same as broadleaf trees) |
| `mat_leaf` | `leaf_albedo.webp`, **DoubleSide** | bush folded leaf geometry (tileable leaf sheet) |
| `mat_bark` | `bark_*` 1024 | bush stems |
| `mat_grass` | `leaf_albedo.webp` tinted yellow-green, **DoubleSide** | tall grass blades + plumes |

`plant_bush_a/b` and `grass_tall_a` are also the scatter prototypes for the new `bush` and `grass_tall`
scatter categories (see `assets/models/islands/scatter/island_<id>_scatter.json`); `append_prop_prototypes` in
`island_pipeline.py` loads their `_lod0` objects from `island_outpost_props.blend`.
Double-sided slots are exported `doubleSided: true`; all solid slots are single-sided and their meshes are closed
(0 boundary edges on `prop_crate_*`, `prop_rope_coil_a`, `prop_cannon_a`, `prop_lantern_post_a`; open edges only on
thin plank/cloth/leaf cards as documented).

### Loading

```js
const gltf = await loader.loadAsync(new URL('../../assets/models/islands/props/outpost_hut_a.glb', import.meta.url));
const lod0 = gltf.scene.getObjectByName('outpost_hut_a_lod0');   // Mesh
const lod1 = gltf.scene.getObjectByName('outpost_hut_a_lod1');   // Mesh (LOD0/LOD1 for huta/hutb/stall/lantern/cannon/bushes)
// traverse → replace mesh.material by shared runtime material keyed by mesh.material.name; keep vertexColors = true
```
Placement: origin at base (`min Y = 0`); `outpost_hut_a/b` front (door/counter/sign) faces `-Z` in game space,
so rotate by `yaw` to aim the front at the pier/player. `prop_cannon_a` muzzle points along `-Z` (game forward).
