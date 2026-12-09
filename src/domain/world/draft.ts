import { DEFAULT_AVAILABLE_BIOME_ID } from '@/domain/biomes';

import {
  DEFAULT_WORLD_SIZE_ID,
  INITIAL_HUMIDITY,
  INITIAL_TEMPERATURE,
  INITIAL_VEGETATION_DENSITY,
  INITIAL_WATER_COVERAGE,
  findSizePresetById,
} from './constants';
import { suggestWorldName } from './naming';
import type { WorldDraft } from './types';

/**
 * Starting state of the World Creator form. Every value here is a generation
 * parameter — not a live measurement of any running world.
 */
export function createInitialDraft(seed: number): WorldDraft {
  const preset = findSizePresetById(DEFAULT_WORLD_SIZE_ID);
  return {
    name: suggestWorldName(),
    biomeId: DEFAULT_AVAILABLE_BIOME_ID,
    seed,
    width: preset.width,
    height: preset.height,
    initialTemperature: INITIAL_TEMPERATURE.defaultValue,
    initialHumidity: INITIAL_HUMIDITY.defaultValue,
    initialWaterCoverage: INITIAL_WATER_COVERAGE.defaultValue,
    initialVegetationDensity: INITIAL_VEGETATION_DENSITY.defaultValue,
    initialBiodiversity: 'none',
  };
}
