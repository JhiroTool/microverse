/** Central limits for terrain data. Every write path clamps against these. */
export const MAX_ELEVATION = 7;
export const MIN_ELEVATION = 0;

/** Water depth is stored 0–255; anything at or above this reads as deep water. */
export const DEEP_WATER_LEVEL = 160;
/** Smallest depth written when a water tool adds water. */
export const MIN_WATER_LEVEL = 96;
/** Depth used by the water tool, so one tap produces a visible body of water. */
export const WATER_TOOL_LEVEL = 208;

/** Normalized value ceiling for moisture/fertility/vegetation planes. */
export const NORMALIZED_MAX = 255;

/** Supported world presets (retained from Phase 01, provisional). */
export const SUPPORTED_WORLD_SIZES = [24, 48, 64] as const;

/** Terrain is persisted in 16 × 16 chunks. */
export const TERRAIN_CHUNK_SIZE = 16;

/** Bumped when persisted terrain bytes change shape. */
export const TERRAIN_SCHEMA_VERSION = 1;

export type BrushSizeId = 'single' | 'small' | 'medium' | 'large' | 'huge';

export interface BrushDefinition {
  id: BrushSizeId;
  label: string;
  /** Chebyshev radius of the circular footprint. */
  radius: number;
}

export const BRUSHES: Record<BrushSizeId, BrushDefinition> = {
  single: { id: 'single', label: '1', radius: 0 },
  small: { id: 'small', label: '3', radius: 1 },
  medium: { id: 'medium', label: '5', radius: 2 },
  large: { id: 'large', label: '7', radius: 3 },
  huge: { id: 'huge', label: '9', radius: 4 },
};

export const BRUSH_SIZE_IDS: readonly BrushSizeId[] = [
  'single',
  'small',
  'medium',
  'large',
  'huge',
];

/** Grid distance (in tiles) at which water stops influencing soil moisture. */
export const WATER_INFLUENCE_RADIUS = 2;

/** Documented tolerance for generated water coverage, in percentage points. */
export const WATER_COVERAGE_TOLERANCE = 1.5;
