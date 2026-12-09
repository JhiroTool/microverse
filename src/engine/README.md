# engine/ — deterministic terrain engine

Pure TypeScript simulation-independent engine used by the studio. No React,
React Native, Expo, Skia or SQLite imports; `src/services/`, `src/database/` and
`src/rendering/` consume it.

## Contract

- Deterministic: identical `(seed, dimensions, conditions)` always produce
  identical terrain; no `Math.random`, clock, locale or iteration-order input.
- Integer state in typed arrays (`src/domain/terrain/grid.ts`), values clamped to
  documented ranges (`src/domain/terrain/constants.ts`).
- Output always passes `validateTerrainGrid`; generation throws otherwise.
- Rendering reads terrain; it never edits planes or calls commands.

## Files

```
core/rng.ts             hash32, mixSeed, normalizeSeed, randomAt, splitmix32
core/noise.ts           seeded value noise + fbm (no Math.random)
generation/generateTerrain.ts
                        stages: seed → elevation → classification → water →
                        shoreline → moisture → fertility → vegetation →
                        validation → persistence prep
generation/preview.ts   reduced-resolution preview mosaic (12 × 12 hex cells)
terrain/environment.ts  static moisture/fertility/vegetation formulas + refresh
terrain/commands.ts     applyToolToTile / applyBrush, brush footprints
terrain/codec.ts        16 × 16 chunk encoder/decoder with strict validation
```

## Representation

Terrain is six parallel `Uint8Array` planes: `substrate`, `elevation` (0–7),
`water` (0–255 depth), `moisture`, `fertility`, `vegetation` (0–255). Visible
surface classification (`ShallowWater`/`DeepWater`) is derived from the water
plane, so removing water always reveals the substrate underneath.

Water placement is floor-ranked by elevation with a small deterministic jitter;
coverage is within `WATER_COVERAGE_TOLERANCE` percentage points of the
configuration, isolated puddles are removed only while that tolerance holds.
