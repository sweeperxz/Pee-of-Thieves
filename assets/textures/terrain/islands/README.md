# Island terrain assets (`assets/textures/terrain/islands/`, `assets/models/islands/`)

Phase 2 pipeline: **10 islands** built from `assets/source/islands/islands.json` +
`island_<id>_height.bin` (513×513 float32 LE metres, generated from `src/world/islands.js` `heightAt`
— untouched). Generator: `assets/blender/scripts/build_island_terrain.py` +
`island_pipeline.py`; full measurements: `assets/blender/island_terrain_report.json`;
hero scene: `assets/blender/island_terrain_source.blend`; previews: `assets/renders/island_*.webp`.

## Outputs per island `<id>`

| file | what |
|---|---|
| `assets/models/islands/island_<id>_terrain.glb` | low-poly game mesh, single node/mesh `terrain_<id>`, material slot `mat_terrain_<id>` (texture-less), attributes POSITION, NORMAL, TEXCOORD_0, TEXCOORD_1, COLOR_0; no textures/images/animations/cameras |
| `assets/models/islands/scatter/island_<id>_scatter.json` | `{ "<prop_key>": [{ "x", "y", "z", "ry", "s" }, ...] }` — island-local game coords (x east, y up, z south), ry = yaw around Y (rad), s = uniform scale |
| `assets/textures/terrain/islands/island_<id>_splat.webp` | 2048×2048 RGBA lossless WebP splat mask (NoColorSpace): **R=grass, G=rock, B=dirt, A=moss**, sand = `max(0, 1 − sum)` |
| `assets/textures/terrain/islands/island_<id>_normal_ao.webp` | 2048×2048 RGBA WebP (q90): **RGB = tangent-space normal, OpenGL +Y up**, **A = baked AO** |
| `assets/textures/terrain/islands/height/island_<id>_height.png` | 1024×1024 **16-bit grayscale** PNG, normalized to `[-25 m, peakMax]` (peakMax = ceil(max(peak, hmax)/5)·5, per-island range in `MANIFEST.json` / README table) |
| `assets/textures/terrain/islands/source/island_<quiet_cove,black_sand>_{splat,normal,ao,height}.png` | hero split sources (splat RGBA PNG, normal RGB, AO gray, height 16-bit) |

### Coordinate & UV conventions

- Blender build coords `(lx, -lz, h)` → glTF/game local `(lx, h, lz)` (+Y up, island centre at origin,
  no transforms on the node). Matches old `World.buildTerrain` local space.
- **UV0 (`UVMap`, export TEXCOORD_0):** tiling UV in metres, `u = lx`, `v = lz`.
- **UV1 (`UV1`, export TEXCOORD_1):** unique 0..1, `u = (lx + half)/span`, `v = (lz + half)/span`.
  glTF exporter flips V (`texcoord_1.y = 1 − v_blender`) and the runtime maps are loaded with
  `flipY = false` (see `src/world/IslandAssets.js`), so **image top row = lz = +half (south +Z)** and
  bottom row = lz = −half (north −Z). Both `UVMap` and `UV1` use U ~ +X, V ~ +Z without rotation.
- Splat channel encoding: **lossless WebP**, bit-exact. Because libwebp lossless zeroes RGB under
  fully transparent texels, moss is stored as `A = round(moss*254) + 1` (never 0, bias ≤ 1/255);
  R,G,B are trimmed so `R+G+B+A ≤ 255` for every pixel → decoded weights satisfy `sum ≤ 1` exactly
  (sand = `1 − sum`), verified numerically. Lossy WebP was rejected for the splat because YUV 4:2:0
  overshoots the sum above 1.0 at sharp transitions.
- Baked maps orientation: both normal_ao and splat are stored with image top row = lz=+half (matches
  Blender bake on UV1 + glTF V flip + flipY=false consumer). Normal maps are **OpenGL (+Y up)**.
- `COLOR_0`: linear macro shading/tint values ~0.74..1.0 computed from high-res height curvature +
  slope + large-scale noise (not white, low contrast). The game material multiplies vertex colors.

### Low-poly mesh

- Regular grid sampled **bilinearly from the 513² heightmap** (`heightAt` source of truth stays
  untouched); cells dropped where the max corner height ≤ **−11 m** (deep water only, shoreline /
  shallows / beach never cut). Per-island cell counts: 168 (R < 85), 176 (R < 125), 184 (R ≥ 125) →
  ~38.6k–45.4k triangles per island (budget 35–75k; QA range 25–110k).
- Smooth normals from geometry; single material placeholder `mat_terrain_<id>`.
- Checks: triangle count, XZ bounds inside ±span/2 and covering shore radius ×1.08, Y max within
  1.5 m of heightmap peak, no embedded images/textures, all 5 attributes present, no extra attributes.

### Baked normal + AO (real Cycles bake, CUDA)

- **High-poly source**: 513×513 grid with the same heightmap **plus visual micro-relief**
  (`highpoly_detail`: stratified rock ledges + erosion noise on slopes, amplitude 0.045–0.67 m,
  zero on water/beach; gameplay/collision heights and low-poly mesh are *not* changed). The hero
  `.blend` stores this high-poly as hidden `terrain_quiet_cove_high`.
- **Normal**: Cycles `bake(type='NORMAL', normal_space='TANGENT')`, selected-to-active high→low,
  UV1 active render, cage = max(|high−low|)+0.8 m, 2048². Steep land slopes (gradient > 0.5) get
  mean tangent XY ≈ 0.21–0.30 (≈ 12–17° tilt), flat land ≈ 0.03–0.07, XY/slope correlation
  0.24–0.68 across islands → detail is real and localised on cliffs/steep rock.
- **AO**: Cycles `bake(type='AO')`, selected-to-active high→low, 32 samples, distance 22 m, then a
  contrast curve `AO' = clamp(1 − 3.8·(1 − AO_raw))` (smooth terrain has raw AO ≈ 0.97–0.99; curve
  brings cliff bases/crevices down to ~0.5–0.9 so the map is useful). AO is 0 outside the UV island
  (never sampled by the mesh). Settings in `island_terrain_report.json` (`normal_ao.bake`).

### Splat design (numpy from heightmap + metadata, 2048²)

Biome-tuned smooth weights from height, slope, curvature/ridge, fbm noise and metadata:
- **sand** = residual (1 − sum): low elevations around shoreline `h ≈ 1.8–2.6 m + noise`, slopes,
  and everything below the waterline (wet band is darkened by the game shader).
- **grass**: interior gentle slopes (`h > beach`, slope < ~0.46–0.62), biome multiplier
  (lush/black_sand high; swamp/cursed moderate; rocky/frost sparse; volcanic/skull ~none), patchy noise.
- **rock**: steep slopes (thresholds 0.44–0.56 start depending on biome), ridges/peaks + highland
  noise patches, biome multiplier (volcanic/skull/rocky/frost higher).
- **dirt**: discs at `plaza` (r×0.70→1.12), `campSpots` (r×0.55→1.05), `arena` (if present),
  trail from plaza to shore along `dockCorridor`, organic patches + shoreline band
  (bias swamp/cursed/volcanic/skull).
- **moss**: damp shaded outcrops at mid-low heights on gentle/medium slopes with noise
  (cursed/swamp/lush strongest; volcanic/skull faint).
Weights are normalised so `grass+rock+dirt+moss = 1 − sand ≤ 1`.

### Scatter (real Geometry Nodes graph)

- Density attributes `sc_<category>` (FLOAT POINT, points/m²) are computed per low-poly vertex from
  splat weights, slope, elevation, noise patches and exclusion masks; a **Geometry Nodes modifier**
  (`GN_island_scatter_<id>`) runs `Distribute Points on Faces` (density = attribute, RANDOM) →
  `Collection Info` (variant children, Pick Instance) → `Instance on Points` with random yaw
  (`0..2π`) and random uniform scale per category; 12 branches joined into the output.
- Instances are extracted from the evaluated depsgraph (`object_instances`), filtered against
  `avoidSpots` (margin) / `dockCorridor` (margin) / water for plants, rounded and sorted:
  `x, y, z, ry, s`. Keys are only valid prop GLB stems (`tree_palm_a/b/c`, `tree_broadleaf_a/b`,
  `tree_pine_a/b`, `tree_dead_a/b`, `plant_fern_a/b`, `grass_clump_a/b`, `rock_boulder_a/b`,
  `rock_cluster_a`, `rock_cliff_slab_a`, `prop_driftwood_a/b`, `prop_shell_a/b`, `prop_pebbles_a/b`).
- Rules: avoidSpots + dockCorridor excluded with margins (1.6 m trees/rocks/cliff/driftwood, 0.8 m
  small beach props/grass/fern); plants require `h > 1.05–2.2 m` (category) and slope limits
  (trees < 0.46–0.56, fern/grass < 0.60–0.62); boulders/clusters/cliff slabs prefer rock mask and
  steep slopes; driftwood/shells/pebbles sit on gentle beach bands `h ≈ 0.12–1.85 m` above water.
- Biome target counts (before suitability filtering; actual per-key counts in
  `island_terrain_report.json`): lush/black_sand have 18–20 palms, 6–8 broadleaf, 18–28 fern,
  125–165 grass; swamp dead 10 / broadleaf 6 / fern 22 / grass 95 / driftwood 12; volcanic & skull
  no palms/grass, mostly rocks/cliff slabs/pebbles/dead trees; rocky pine 10 / palm 8 / rocks 32+;
  frost pine 20, sparse grass/fern, rocks/driftwood/pebbles. Totals ~150–285 instances per island
  (~2000 across all 10).
- Hero `.blend`: GN modifier stays live on `terrain_quiet_cove`; prototype prop LOD0 objects live in
  hidden `scatter_<cat>` collections with PBR preview materials → renders show the actual scatter.

## Per-island table

(see `assets/blender/island_terrain_report.json` for full details; range `[-25, peakMax]` m)

| island | biome | tris | GLB KB | splat KB | normal_ao KB (res) | AO mean | height range (m) | scatter | scatter keys |
|---|---|---|---|---|---|---|---|---|---|
| `black_sand` | black_sand | 43082 | 1279 | 529 | 330 (2048) | 0.984 | [-25, 15] | 242 | grass_clump_a×64, grass_clump_b×63, fern_a×13, boulder_a×13, broadleaf_a×9 |
| `quiet_cove` | lush | 41396 | 1229 | 580 | 369 (2048) | 0.975 | [-25, 20] | 283 | grass_clump_b×93, grass_clump_a×84, fern_a×12, pebbles_a×11, fern_b×10 |
| `rotten_fort` | swamp | 42658 | 1266 | 748 | 382 (2048) | 0.965 | [-25, 25] | 166 | grass_clump_b×47, grass_clump_a×44, fern_a×13, boulder_b×11, fern_b×8 |
| `ashen_peak` | volcanic | 45364 | 1346 | 1006 | 729 (2048) | 0.858 | [-25, 60] | 161 | pebbles_b×31, pebbles_a×27, boulder_a×26, boulder_b×25, cliff_slab_a×17 |
| `sunken_temple` | cursed | 41634 | 1236 | 815 | 500 (2048) | 0.939 | [-25, 35] | 170 | grass_clump_a×40, grass_clump_b×35, boulder_a×18, fern_b×14, boulder_b×11 |
| `skull_island` | skull | 45308 | 1344 | 1054 | 673 (2048) | 0.878 | [-25, 40] | 168 | pebbles_b×35, pebbles_a×28, boulder_a×24, cluster_a×18, boulder_b×17 |
| `blood_reef` | rocky | 38598 | 1147 | 1042 | 811 (2048) | 0.850 | [-25, 20] | 218 | grass_clump_a×44, grass_clump_b×31, boulder_a×21, boulder_b×15, cluster_a×15 |
| `emerald_atoll` | lush | 42374 | 1258 | 653 | 403 (2048) | 0.972 | [-25, 15] | 277 | grass_clump_b×97, grass_clump_a×73, fern_a×20, fern_b×19, shell_a×8 |
| `outcast_lighthouse` | rocky | 42336 | 1257 | 1041 | 851 (2048) | 0.834 | [-25, 30] | 185 | grass_clump_b×34, grass_clump_a×33, boulder_b×16, boulder_a×15, pebbles_a×12 |
| `frost_fang` | frost | 42186 | 1252 | 1058 | 807 (2048) | 0.831 | [-25, 40] | 161 | grass_clump_b×33, boulder_b×21, grass_clump_a×13, boulder_a×13, pebbles_b×12 |

Notes on the table: height range is the 16-bit PNG normalization range `[-25, peakMax]` metres
(`peakMax = ceil(max(peak, hmax)/5)*5`); scatter counts are actual exported instances after
validation; `y` in the scatter JSON is snapped to the bilinear heightmap at `(x, z)` so it matches
gameplay `heightAt` closely (GN points otherwise sit on low-poly triangles, which can deviate >1 m
from the heightfield on steep cliffs). Scatter keys are prop GLB stems; see `assets/models/islands/props/README.md`.

Validation (`assets/blender/scripts/validate_island_assets.py`, PASS 0 errors): GLB re-import in
Blender (node `terrain_<id>`, 2 UV layers, color attribute, bounds, single `mat_terrain_<id>`, no
images), splat decoded sum ≤ 255 everywhere, normal/AO stats (steep XY tilt vs flat, slope
correlation, AO range), height PNG 1024² 16-bit gray, scatter rules (valid keys/GLB files, no
avoidSpots/dockCorridor/underwater plants, y consistency), 20 standard textures, hero blend
(GN instances live, 29 images resolved), 6 renders 1280×720.

Renders (`assets/renders/`): `island_quiet_cove_{aerial,beach,cliff,grass}.webp`,
`island_black_sand_aerial.webp`, `props_library.webp` (Cycles CUDA, 1280×720, 32–40 samples +
OIDN denoise, AgX Medium High Contrast, sky split camera/light path, ocean plane at y=0).
