/**
 * Configuration ranges for world creation.
 *
 * These are initial assumptions: dimensions and environmental bands are the
 * values recorded with a world configuration and will be validated again by the
 * generation engine in Phase 02.
 */

export const WORLD_NAME_MIN_LENGTH = 1;
export const WORLD_NAME_MAX_LENGTH = 40;

/** Seeds are unsigned 32-bit integers, matching the generator's input width. */
export const SEED_MIN = 0;
export const SEED_MAX = 4_294_967_295;

export type WorldSizeId = 'small' | 'medium' | 'large';

export interface WorldSizePreset {
  id: WorldSizeId;
  label: string;
  width: number;
  height: number;
  description: string;
}

export const WORLD_SIZES: Record<WorldSizeId, WorldSizePreset> = {
  small: {
    id: 'small',
    label: 'Small',
    width: 24,
    height: 24,
    description: '24 × 24 tiles · quick to explore',
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    width: 48,
    height: 48,
    description: '48 × 48 tiles · room for a few habitats',
  },
  large: {
    id: 'large',
    label: 'Large',
    width: 64,
    height: 64,
    description: '64 × 64 tiles · provisional, pending profiling',
  },
};

export const WORLD_SIZE_IDS: readonly WorldSizeId[] = ['small', 'medium', 'large'];

export const DEFAULT_WORLD_SIZE_ID: WorldSizeId = 'medium';

export type NumericRange = {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
};

export const INITIAL_TEMPERATURE: NumericRange = {
  min: -30,
  max: 45,
  step: 1,
  defaultValue: 16,
};

export const INITIAL_HUMIDITY: NumericRange = {
  min: 0,
  max: 100,
  step: 1,
  defaultValue: 62,
};

export const INITIAL_WATER_COVERAGE: NumericRange = {
  min: 0,
  max: 60,
  step: 1,
  defaultValue: 18,
};

export const INITIAL_VEGETATION_DENSITY: NumericRange = {
  min: 0,
  max: 100,
  step: 1,
  defaultValue: 34,
};

export function findSizePreset(width: number, height: number): WorldSizePreset | undefined {
  return WORLD_SIZE_IDS.map((id) => WORLD_SIZES[id]).find(
    (preset) => preset.width === width && preset.height === height,
  );
}

export function findSizePresetById(id: WorldSizeId): WorldSizePreset {
  return WORLD_SIZES[id];
}
