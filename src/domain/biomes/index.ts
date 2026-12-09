import {
  DESERT_ENVIRONMENT,
  FROZEN_TUNDRA_ENVIRONMENT,
  TEMPERATE_FOREST_ENVIRONMENT,
  TROPICAL_ISLAND_ENVIRONMENT,
  WETLAND_ENVIRONMENT,
  type BiomeEnvironmentProfile,
} from './profiles';

/**
 * Bundled biome definitions.
 *
 * Every biome is now operational and shares one simulation engine. The
 * structured `environment` profile is the authoritative source for generation,
 * climate, seasonal calendars, weather eligibility and compatible species.
 */

export type BiomeId =
  | 'temperate_forest'
  | 'desert'
  | 'wetland'
  | 'tropical_island'
  | 'frozen_tundra';

export type BiomeAvailability = 'available' | 'planned';

export interface BiomePalette {
  /** Dominant terrain colour. */
  base: string;
  /** Secondary vegetation/rock colour. */
  secondary: string;
  /** Water colour. */
  water: string;
  /** Light accent used sparingly (sun, blossom, ice highlight). */
  accent: string;
}

export interface BiomeDefinition {
  id: BiomeId;
  name: string;
  tagline: string;
  description: string;
  climate: string;
  terrainMix: readonly string[];
  palette: BiomePalette;
  availability: BiomeAvailability;
  environment: BiomeEnvironmentProfile;
}

export const BIOMES: Record<BiomeId, BiomeDefinition> = {
  temperate_forest: {
    id: 'temperate_forest',
    name: 'Temperate Forest',
    tagline: 'Mild and generous',
    description:
      'Grass, soil and sheltered ponds beneath a canopy of small trees. Rainfall is moderate and the seasons turn slowly, which makes it the most forgiving place for a first world.',
    climate: 'Mild · 4–24 °C · moderate rainfall',
    terrainMix: ['Grass', 'Soil', 'Freshwater pond'],
    palette: {
      base: '#3E5645',
      secondary: '#78966D',
      water: '#6DA9B8',
      accent: '#D6B676',
    },
    availability: 'available',
    environment: TEMPERATE_FOREST_ENVIRONMENT,
  },
  desert: {
    id: 'desert',
    name: 'Desert',
    tagline: 'Patient and austere',
    description:
      'Open sand, bare stone and plants that survive on very little. Water collects in rare depressions and evaporates quickly under a high sun.',
    climate: 'Hot · 8–42 °C · very low humidity',
    terrainMix: ['Sand', 'Rock', 'Dry wash'],
    palette: {
      base: '#A4865B',
      secondary: '#D2B984',
      water: '#6DA9B8',
      accent: '#B8735A',
    },
    availability: 'available',
    environment: DESERT_ENVIRONMENT,
  },
  wetland: {
    id: 'wetland',
    name: 'Wetland',
    tagline: 'Slow water, dense life',
    description:
      'Shallow water over soft mud, threaded with reeds and aquatic plants. Humidity stays high and the boundary between land and water is never fixed.',
    climate: 'Humid · 10–26 °C · constant moisture',
    terrainMix: ['Mud', 'Shallow water', 'Reeds'],
    palette: {
      base: '#3F5C4B',
      secondary: '#719E82',
      water: '#5B8F95',
      accent: '#9DAE82',
    },
    availability: 'available',
    environment: WETLAND_ENVIRONMENT,
  },
  tropical_island: {
    id: 'tropical_island',
    name: 'Tropical Island',
    tagline: 'Abundance, contained',
    description:
      'Warm rain over sand and dense vegetation, with the sea pressing at the edges. Growth is fast and competition for light is constant.',
    climate: 'Warm · 20–32 °C · high rainfall',
    terrainMix: ['Sand', 'Tropical vegetation'],
    palette: {
      base: '#3F6D57',
      secondary: '#82AE70',
      water: '#55AAB0',
      accent: '#E0BC78',
    },
    availability: 'available',
    environment: TROPICAL_ISLAND_ENVIRONMENT,
  },
  frozen_tundra: {
    id: 'frozen_tundra',
    name: 'Frozen Tundra',
    tagline: 'Stillness under snow',
    description:
      'Snow, ice and ground that stays frozen most of the year. Only the most tolerant vegetation survives, and biological activity slows to almost nothing.',
    climate: 'Cold · −24–4 °C · dry air',
    terrainMix: ['Snow', 'Ice', 'Frozen soil'],
    palette: {
      base: '#87979A',
      secondary: '#C5D0CF',
      water: '#95BAC5',
      accent: '#EDF2EE',
    },
    availability: 'available',
    environment: FROZEN_TUNDRA_ENVIRONMENT,
  },
};

export const BIOME_LIST: readonly BiomeDefinition[] = [
  BIOMES.temperate_forest,
  BIOMES.desert,
  BIOMES.wetland,
  BIOMES.tropical_island,
  BIOMES.frozen_tundra,
];

/** Default selection in the creator; all five biomes are available. */
export const DEFAULT_AVAILABLE_BIOME_ID: BiomeId = 'temperate_forest';
export type {
  BiomeEnvironmentProfile,
  BiomeGenerationProfile,
  BiomeClimateProfile,
} from './profiles';

export function isBiomeId(value: string): value is BiomeId {
  return Object.prototype.hasOwnProperty.call(BIOMES, value);
}

export function getBiome(id: BiomeId): BiomeDefinition {
  return BIOMES[id];
}

export function isBiomeAvailable(id: BiomeId): boolean {
  return BIOMES[id].availability === 'available';
}
