import type {
  SeasonDefinition,
  WeatherCondition,
} from '@/domain/environment/types';
import { TerrainType } from '@/domain/terrain/types';
import { SIMULATED_YEAR_DAYS } from '@/domain/environment/types';

/**
 * Structured biome configuration consumed by the one shared engine.
 *
 * Values are Microverse sandbox balance assumptions. Climate presets describe
 * the default creation targets; users can still move the manual controls inside
 * the engineering limits.
 */

export interface BiomeClimateProfile {
  defaultTemperatureC: number;
  defaultHumidityPct: number;
  defaultWaterCoveragePct: number;
  defaultVegetationDensityPct: number;
  dailyTemperatureAmplitudeC: number;
  evaporationMultiplier: number;
  moistureRetention: number;
  nutrientFactor: number;
  rainProbability: number;
  snowEligible: boolean;
}

export interface BiomeGenerationProfile {
  reliefGain: number;
  basinWeight: number;
  detailWeight: number;
  islandMask: number;
  duneWeight: number;
  sandBias: number;
  rockBias: number;
  soilBias: number;
  grassBias: number;
  mudBias: number;
  /** Substrate created on the ring beside surface water. */
  shorelineSubstrate: number;
  moistureFactor: number;
  fertilityFactor: number;
  vegetationFactor: number;
  initialSnow: number;
  initialIce: number;
}

export interface BiomeWeatherEntry {
  condition: WeatherCondition;
  weight: number;
  minIntensity: number;
  maxIntensity: number;
}

export interface BiomeEnvironmentProfile {
  definitionVersion: number;
  climate: BiomeClimateProfile;
  generation: BiomeGenerationProfile;
  yearDays: number;
  seasons: readonly SeasonDefinition[];
  weatherBySeason: Readonly<Record<string, readonly BiomeWeatherEntry[]>>;
  compatibleVegetation: readonly string[];
  compatibleOrganisms: readonly string[];
}

function entry(
  condition: WeatherCondition,
  weight: number,
  minIntensity = 0.2,
  maxIntensity = 1,
): BiomeWeatherEntry {
  return { condition, weight, minIntensity, maxIntensity };
}

const TEMPERATE_SEASONS: SeasonDefinition[] = [
  {
    id: 'spring',
    label: 'Spring',
    startDay: 0,
    durationDays: 30,
    temperatureOffsetC: 1,
    humidityOffset: 0.04,
    rainMultiplier: 1.1,
    daylightFactor: 1,
    evaporationMultiplier: 0.9,
  },
  {
    id: 'summer',
    label: 'Summer',
    startDay: 30,
    durationDays: 30,
    temperatureOffsetC: 5,
    humidityOffset: -0.03,
    rainMultiplier: 0.8,
    daylightFactor: 1.08,
    evaporationMultiplier: 1.18,
  },
  {
    id: 'autumn',
    label: 'Autumn',
    startDay: 60,
    durationDays: 30,
    temperatureOffsetC: 0,
    humidityOffset: 0.03,
    rainMultiplier: 1.15,
    daylightFactor: 0.96,
    evaporationMultiplier: 0.9,
  },
  {
    id: 'winter',
    label: 'Winter',
    startDay: 90,
    durationDays: 30,
    temperatureOffsetC: -8,
    humidityOffset: 0.01,
    rainMultiplier: 0.75,
    daylightFactor: 0.78,
    evaporationMultiplier: 0.55,
  },
];

const DESERT_SEASONS: SeasonDefinition[] = [
  {
    id: 'cool_season',
    label: 'Cool season',
    startDay: 0,
    durationDays: 55,
    temperatureOffsetC: -4,
    humidityOffset: 0.02,
    rainMultiplier: 1.4,
    daylightFactor: 0.9,
    evaporationMultiplier: 0.72,
  },
  {
    id: 'hot_season',
    label: 'Hot season',
    startDay: 55,
    durationDays: 50,
    temperatureOffsetC: 8,
    humidityOffset: -0.08,
    rainMultiplier: 0.25,
    daylightFactor: 1.08,
    evaporationMultiplier: 1.35,
  },
  {
    id: 'rain_season',
    label: 'Short rain season',
    startDay: 105,
    durationDays: 15,
    temperatureOffsetC: -1,
    humidityOffset: 0.12,
    rainMultiplier: 2.2,
    daylightFactor: 0.94,
    evaporationMultiplier: 0.8,
  },
];

const WETLAND_SEASONS: SeasonDefinition[] = [
  {
    id: 'wet_season',
    label: 'Wet season',
    startDay: 0,
    durationDays: 60,
    temperatureOffsetC: 2,
    humidityOffset: 0.1,
    rainMultiplier: 1.65,
    daylightFactor: 0.92,
    evaporationMultiplier: 0.8,
  },
  {
    id: 'dry_season',
    label: 'Dry season',
    startDay: 60,
    durationDays: 60,
    temperatureOffsetC: 0,
    humidityOffset: -0.08,
    rainMultiplier: 0.4,
    daylightFactor: 1.04,
    evaporationMultiplier: 1.25,
  },
];

const TROPICAL_SEASONS: SeasonDefinition[] = [
  {
    id: 'wet_season',
    label: 'Wet season',
    startDay: 0,
    durationDays: 60,
    temperatureOffsetC: 1,
    humidityOffset: 0.1,
    rainMultiplier: 1.8,
    daylightFactor: 0.95,
    evaporationMultiplier: 0.85,
  },
  {
    id: 'dry_season',
    label: 'Dry season',
    startDay: 60,
    durationDays: 60,
    temperatureOffsetC: 2,
    humidityOffset: -0.06,
    rainMultiplier: 0.45,
    daylightFactor: 1.04,
    evaporationMultiplier: 1.2,
  },
];

const TUNDRA_SEASONS: SeasonDefinition[] = [
  {
    id: 'cold_season',
    label: 'Cold season',
    startDay: 0,
    durationDays: 95,
    temperatureOffsetC: -5,
    humidityOffset: -0.02,
    rainMultiplier: 0.35,
    daylightFactor: 0.78,
    evaporationMultiplier: 0.42,
  },
  {
    id: 'thaw_season',
    label: 'Short thaw',
    startDay: 95,
    durationDays: 25,
    temperatureOffsetC: 7,
    humidityOffset: 0.08,
    rainMultiplier: 1.2,
    daylightFactor: 1.06,
    evaporationMultiplier: 1.12,
  },
];

const TEMPERATE_WEATHER = {
  spring: [entry('clear', 4), entry('cloudy', 4), entry('light_rain', 3), entry('moderate_rain', 2), entry('fog', 1)],
  summer: [entry('clear', 7), entry('cloudy', 3), entry('light_rain', 2), entry('moderate_rain', 1), entry('fog', 0.5)],
  autumn: [entry('clear', 4), entry('cloudy', 5), entry('light_rain', 3), entry('moderate_rain', 2), entry('fog', 1.5)],
  winter: [entry('clear', 4), entry('cloudy', 4), entry('light_snow', 2.5), entry('heavy_snow', 1), entry('light_rain', 0.8)],
} as const;

const DESERT_WEATHER = {
  cool_season: [entry('clear', 8), entry('cloudy', 2), entry('light_rain', 1), entry('fog', 0.2)],
  hot_season: [entry('clear', 12), entry('cloudy', 1), entry('light_rain', 0.2)],
  rain_season: [entry('clear', 3), entry('cloudy', 3), entry('light_rain', 3), entry('moderate_rain', 2), entry('heavy_rain', 0.6)],
} as const;

const WETLAND_WEATHER = {
  wet_season: [entry('clear', 2), entry('cloudy', 3), entry('light_rain', 3), entry('moderate_rain', 3), entry('heavy_rain', 1.5), entry('fog', 2)],
  dry_season: [entry('clear', 6), entry('cloudy', 3), entry('light_rain', 1.5), entry('moderate_rain', 0.5), entry('fog', 1.2)],
} as const;

const TROPICAL_WEATHER = {
  wet_season: [entry('clear', 2), entry('cloudy', 3), entry('light_rain', 3), entry('moderate_rain', 3), entry('heavy_rain', 2)],
  dry_season: [entry('clear', 7), entry('cloudy', 3), entry('light_rain', 1.2), entry('fog', 0.2)],
} as const;

const TUNDRA_WEATHER = {
  cold_season: [entry('clear', 3), entry('cloudy', 4), entry('light_snow', 3), entry('heavy_snow', 1.5), entry('fog', 0.5)],
  thaw_season: [entry('clear', 4), entry('cloudy', 3), entry('light_rain', 2), entry('fog', 1), entry('light_snow', 0.4)],
} as const;

export const TEMPERATE_FOREST_ENVIRONMENT: BiomeEnvironmentProfile = {
  definitionVersion: 1,
  climate: {
    defaultTemperatureC: 16,
    defaultHumidityPct: 62,
    defaultWaterCoveragePct: 18,
    defaultVegetationDensityPct: 46,
    dailyTemperatureAmplitudeC: 10,
    evaporationMultiplier: 1,
    moistureRetention: 1,
    nutrientFactor: 1,
    rainProbability: 0.38,
    snowEligible: true,
  },
  generation: {
    reliefGain: 1,
    basinWeight: 0.22,
    detailWeight: 0.06,
    islandMask: 0,
    duneWeight: 0,
    sandBias: 0.06,
    rockBias: 0.12,
    soilBias: 0.2,
    grassBias: 0.62,
    mudBias: 0,
    shorelineSubstrate: TerrainType.Mud,
    moistureFactor: 1,
    fertilityFactor: 1,
    vegetationFactor: 1,
    initialSnow: 0,
    initialIce: 0,
  },
  yearDays: SIMULATED_YEAR_DAYS,
  seasons: TEMPERATE_SEASONS,
  weatherBySeason: TEMPERATE_WEATHER,
  compatibleVegetation: [
    'grass',
    'moss',
    'fern',
    'shrub',
    'wildflower',
    'deciduous_tree',
    'aquatic_plant',
  ],
  compatibleOrganisms: ['earthworm', 'butterfly', 'bee', 'ant', 'snail', 'fish', 'frog'],
};

export const DESERT_ENVIRONMENT: BiomeEnvironmentProfile = {
  definitionVersion: 1,
  climate: {
    defaultTemperatureC: 27,
    defaultHumidityPct: 24,
    defaultWaterCoveragePct: 4,
    defaultVegetationDensityPct: 16,
    dailyTemperatureAmplitudeC: 14,
    evaporationMultiplier: 1.45,
    moistureRetention: 0.55,
    nutrientFactor: 0.62,
    rainProbability: 0.08,
    snowEligible: false,
  },
  generation: {
    reliefGain: 0.72,
    basinWeight: 0.18,
    detailWeight: 0.04,
    islandMask: 0,
    duneWeight: 0.35,
    sandBias: 0.55,
    rockBias: 0.18,
    soilBias: 0.08,
    grassBias: 0.19,
    mudBias: 0,
    shorelineSubstrate: TerrainType.Sand,
    moistureFactor: 0.5,
    fertilityFactor: 0.55,
    vegetationFactor: 0.62,
    initialSnow: 0,
    initialIce: 0,
  },
  yearDays: SIMULATED_YEAR_DAYS,
  seasons: DESERT_SEASONS,
  weatherBySeason: DESERT_WEATHER,
  compatibleVegetation: ['cactus', 'succulent', 'desert_shrub', 'grass'],
  compatibleOrganisms: ['desert_beetle', 'small_lizard', 'ant'],
};

export const WETLAND_ENVIRONMENT: BiomeEnvironmentProfile = {
  definitionVersion: 1,
  climate: {
    defaultTemperatureC: 21,
    defaultHumidityPct: 78,
    defaultWaterCoveragePct: 38,
    defaultVegetationDensityPct: 54,
    dailyTemperatureAmplitudeC: 6,
    evaporationMultiplier: 0.72,
    moistureRetention: 1.3,
    nutrientFactor: 1.15,
    rainProbability: 0.52,
    snowEligible: false,
  },
  generation: {
    reliefGain: 0.48,
    basinWeight: 0.42,
    detailWeight: 0.035,
    islandMask: 0,
    duneWeight: 0,
    sandBias: 0.03,
    rockBias: 0.04,
    soilBias: 0.18,
    grassBias: 0.3,
    mudBias: 0.45,
    shorelineSubstrate: TerrainType.Mud,
    moistureFactor: 1.22,
    fertilityFactor: 1.22,
    vegetationFactor: 1.12,
    initialSnow: 0,
    initialIce: 0,
  },
  yearDays: SIMULATED_YEAR_DAYS,
  seasons: WETLAND_SEASONS,
  weatherBySeason: WETLAND_WEATHER,
  compatibleVegetation: ['reed', 'water_lily', 'marsh_grass', 'moss', 'aquatic_plant'],
  compatibleOrganisms: ['dragonfly', 'water_snail', 'frog', 'fish', 'earthworm'],
};

export const TROPICAL_ISLAND_ENVIRONMENT: BiomeEnvironmentProfile = {
  definitionVersion: 1,
  climate: {
    defaultTemperatureC: 27,
    defaultHumidityPct: 82,
    defaultWaterCoveragePct: 32,
    defaultVegetationDensityPct: 62,
    dailyTemperatureAmplitudeC: 7,
    evaporationMultiplier: 0.85,
    moistureRetention: 1.15,
    nutrientFactor: 1.1,
    rainProbability: 0.6,
    snowEligible: false,
  },
  generation: {
    reliefGain: 0.72,
    basinWeight: 0.02,
    detailWeight: 0.055,
    islandMask: 1,
    duneWeight: 0,
    sandBias: 0.26,
    rockBias: 0.1,
    soilBias: 0.18,
    grassBias: 0.42,
    mudBias: 0.04,
    shorelineSubstrate: TerrainType.Sand,
    moistureFactor: 1.12,
    fertilityFactor: 1.12,
    vegetationFactor: 1.2,
    initialSnow: 0,
    initialIce: 0,
  },
  yearDays: SIMULATED_YEAR_DAYS,
  seasons: TROPICAL_SEASONS,
  weatherBySeason: TROPICAL_WEATHER,
  compatibleVegetation: [
    'palm_tree',
    'tropical_fern',
    'tropical_flower',
    'fern',
    'deciduous_tree',
    'aquatic_plant',
  ],
  compatibleOrganisms: ['tropical_butterfly', 'gecko', 'bee', 'frog', 'fish'],
};

export const FROZEN_TUNDRA_ENVIRONMENT: BiomeEnvironmentProfile = {
  definitionVersion: 1,
  climate: {
    defaultTemperatureC: -6,
    defaultHumidityPct: 48,
    defaultWaterCoveragePct: 14,
    defaultVegetationDensityPct: 18,
    dailyTemperatureAmplitudeC: 8,
    evaporationMultiplier: 0.48,
    moistureRetention: 0.85,
    nutrientFactor: 0.7,
    rainProbability: 0.25,
    snowEligible: true,
  },
  generation: {
    reliefGain: 0.7,
    basinWeight: 0.25,
    detailWeight: 0.04,
    islandMask: 0,
    duneWeight: 0.1,
    sandBias: 0.04,
    rockBias: 0.22,
    soilBias: 0.16,
    grassBias: 0.46,
    mudBias: 0.12,
    shorelineSubstrate: TerrainType.Rock,
    moistureFactor: 0.82,
    fertilityFactor: 0.72,
    vegetationFactor: 0.55,
    initialSnow: 0.72,
    initialIce: 0.95,
  },
  yearDays: SIMULATED_YEAR_DAYS,
  seasons: TUNDRA_SEASONS,
  weatherBySeason: TUNDRA_WEATHER,
  compatibleVegetation: ['lichen', 'arctic_moss', 'dwarf_shrub'],
  compatibleOrganisms: ['tundra_beetle', 'small_tundra_rodent', 'ant'],
};
