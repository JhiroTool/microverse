import { getBiome, type BiomeId } from '@/domain/biomes';
import { mixSeed } from '@/engine/core/rng';
import { positionalSeason } from '@/domain/environment/seasons';
import {
  ENVIRONMENT_RULES_VERSION,
  ENVIRONMENT_SCHEMA_VERSION,
  type EnvironmentState,
  type WeatherCondition,
} from '@/domain/environment/types';
import type { TerrainGrid } from '@/domain/terrain/types';

/**
 * Deterministic initial environmental state.
 *
 * Existing worlds enter Phase 09 here: the current simulated tick, terrain and
 * user targets are preserved; only the new weather, seasonal and frozen-ground
 * state is initialized. No terrain is regenerated.
 */
export function createInitialEnvironment(input: {
  biomeId: BiomeId;
  seed: number;
  tick: number;
  grid?: TerrainGrid;
  autonomousWeather?: boolean;
}): EnvironmentState {
  const biome = getBiome(input.biomeId);
  const profile = biome.environment;
  const tick = Math.max(0, Math.floor(input.tick));
  const season = positionalSeason({ yearDays: profile.yearDays, seasons: profile.seasons }, tick);
  const tiles = input.grid ? input.grid.width * input.grid.height : 0;
  const snow = new Array<number>(tiles).fill(0);
  const ice = new Array<number>(tiles).fill(0);

  if (input.grid && profile.generation.initialSnow > 0) {
    for (let index = 0; index < tiles; index += 1) {
      const water = input.grid.water[index] ?? 0;
      if (water > 0) {
        ice[index] = Math.round(water * profile.generation.initialIce);
        input.grid.water[index] = Math.max(0, water - (ice[index] ?? 0));
      } else {
        snow[index] = Math.round(profile.generation.initialSnow * 255);
      }
    }
  } else if (input.grid && profile.generation.initialIce > 0) {
    for (let index = 0; index < tiles; index += 1) {
      const water = input.grid.water[index] ?? 0;
      if (water > 0) {
        ice[index] = Math.round(water * profile.generation.initialIce);
        input.grid.water[index] = Math.max(0, water - (ice[index] ?? 0));
      }
    }
  }

  const initialWeather: WeatherCondition =
    input.biomeId === 'frozen_tundra' ? 'cloudy' : 'clear';

  return {
    schemaVersion: ENVIRONMENT_SCHEMA_VERSION,
    biomeDefinitionVersion: profile.definitionVersion,
    seasonsEnabled: true,
    seasonId: season.season.id,
    simulatedYear: season.year,
    seasonProgress: season.progress,
    autonomousWeather: input.autonomousWeather ?? false,
    weather: {
      condition: initialWeather,
      intensity: initialWeather === 'cloudy' ? 0.45 : 0,
      targetIntensity: initialWeather === 'cloudy' ? 0.45 : 0,
      startedTick: tick,
      remainingTicks: 18,
      manualOverride: null,
    },
    events: [],
    eventCooldowns: {},
    eventFrequency: 'disabled',
    weatherRngState: mixSeed((input.seed ^ 0x57ea7e12) >>> 0, 0x91),
    eventRngState: mixSeed((input.seed ^ 0x1f3d5b79) >>> 0, 0x92),
    snow,
    ice,
    revision: ENVIRONMENT_RULES_VERSION,
  };
}

/** Length-safe fallback for an environment loaded from an older save. */
export function ensureEnvironmentArrays(
  environment: EnvironmentState,
  tiles: number,
): EnvironmentState {
  if (environment.snow.length === tiles && environment.ice.length === tiles) {
    return environment;
  }
  return {
    ...environment,
    snow: Array.from({ length: tiles }, (_, index) => environment.snow[index] ?? 0),
    ice: Array.from({ length: tiles }, (_, index) => environment.ice[index] ?? 0),
  };
}
