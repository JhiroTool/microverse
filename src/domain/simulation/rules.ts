import { getBiome, type BiomeId } from '@/domain/biomes';
import { TerrainType } from '@/domain/terrain/types';

import {
  AUTOSAVE_TICKS,
  MAX_STEPS_PER_CYCLE,
  REAL_MS_PER_TICK_AT_1X,
  SIMULATION_START_TICK,
  TICKS_PER_DAY,
  TICK_MINUTES,
} from './constants';
import { SIMULATION_RULES_VERSION } from './types';

/**
 * Environmental simulation rules.
 *
 * Every coefficient lives here, with units and intent, so behaviour can be
 * reviewed in one place. Changing a coefficient requires a rules version bump:
 * saved worlds record the version that produced their numbers.
 *
 * Units:
 * - temperature: °C
 * - humidity, sunlight, rainfall: normalized 0–1
 * - water plane: 0–255 depth units
 * - soil moisture: 0–255 moisture units
 */
export interface SimulationRules {
  version: number;
  tickMinutes: number;
  ticksPerDay: number;
  startTick: number;
  realMsPerTickAt1x: number;
  maxStepsPerCycle: number;
  autosaveTicks: number;

  /** Daylight window, in minutes from midnight. */
  sunriseMinute: number;
  sunsetMinute: number;

  /** Sunlight adds up to +10 °C around midday. */
  temperatureDayGain: number;
  /** Loss of sunlight adds up to −4 °C at night. */
  temperatureNightDrop: number;
  /** Heavy rain cools the air by up to −5 °C. */
  rainfallCooling: number;
  /** Fraction of the remaining gap to target closed per tick. */
  thermalInertia: number;
  /** Hard cap on temperature change per tick, in °C. */
  maxTemperatureStep: number;
  minTemperature: number;
  maxTemperature: number;

  /** Water depth added per tick by full-intensity rain. */
  rainDepthPerTick: number;
  /** Maximum water depth a tile can absorb per tick before surface pooling. */
  soilAbsorptionDepthPerTick: number;
  /** Moisture units per unit of absorbed water. */
  soilAbsorptionPerTick: number;
  /** Highest elevation that retains surface water; higher ground runs off. */
  surfaceWaterElevationMax: number;
  /** Water depth removed per tick at full evaporation potential. */
  surfaceEvaporationDepth: number;
  /** Moisture units removed per tick at full evaporation potential. */
  soilEvaporationDepth: number;
  /** Moisture units drained per tick above field capacity. */
  drainageRate: number;
  /** Soil moisture above this value drains toward it. */
  fieldCapacity: number;
  surfaceWaterCapacity: number;
  submergedMoisture: number;

  /** Maximum humidity increase/decrease per tick. */
  humidityRisePerTick: number;
  humidityFallPerTick: number;

  /** Humidity target weights; the sum plus the base stays within 0–1. */
  humidityBase: number;
  humidityTargetWeight: number;
  humidityRainWeight: number;
  humidityEvaporationWeight: number;
  humidityMoistureWeight: number;

  /** Fraction of rainfall absorbed, by substrate. */
  infiltration: Record<number, number>;
  /** Moisture retained after absorption (drainage/retention), by substrate. */
  retention: Record<number, number>;
  /** Drainage speed multiplier, by substrate. */
  drainageFactor: Record<number, number>;
  /** Soil evaporation exposure, by substrate. */
  soilEvaporationFactor: Record<number, number>;
}

/** Initial Temperate Forest rules. These are balance assumptions, not physics. */
export const TEMPERATE_FOREST_SIMULATION: SimulationRules = {
  version: SIMULATION_RULES_VERSION,
  tickMinutes: TICK_MINUTES,
  ticksPerDay: TICKS_PER_DAY,
  startTick: SIMULATION_START_TICK,
  realMsPerTickAt1x: REAL_MS_PER_TICK_AT_1X,
  maxStepsPerCycle: MAX_STEPS_PER_CYCLE,
  autosaveTicks: AUTOSAVE_TICKS,

  sunriseMinute: 5 * 60,
  sunsetMinute: 19 * 60,

  temperatureDayGain: 10,
  temperatureNightDrop: 4,
  rainfallCooling: 5,
  thermalInertia: 0.15,
  maxTemperatureStep: 1.5,
  minTemperature: -35,
  maxTemperature: 50,

  rainDepthPerTick: 6,
  soilAbsorptionDepthPerTick: 6,
  soilAbsorptionPerTick: 1.5,
  surfaceWaterElevationMax: 2,
  surfaceEvaporationDepth: 4,
  soilEvaporationDepth: 4,
  drainageRate: 2,
  fieldCapacity: 205,
  surfaceWaterCapacity: 255,
  submergedMoisture: 235,

  humidityRisePerTick: 0.02,
  humidityFallPerTick: 0.01,
  humidityBase: 0.12,
  humidityTargetWeight: 0.42,
  humidityRainWeight: 0.3,
  humidityEvaporationWeight: 0.18,
  humidityMoistureWeight: 0.18,

  infiltration: {
    [TerrainType.Grass]: 0.5,
    [TerrainType.Soil]: 0.7,
    [TerrainType.Sand]: 0.3,
    [TerrainType.Rock]: 0.1,
    [TerrainType.Mud]: 0.4,
    [TerrainType.Snow]: 0.25,
    [TerrainType.Ice]: 0.05,
  },
  retention: {
    [TerrainType.Grass]: 0.9,
    [TerrainType.Soil]: 1,
    [TerrainType.Sand]: 0.6,
    [TerrainType.Rock]: 0.35,
    [TerrainType.Mud]: 0.85,
    [TerrainType.Snow]: 0.6,
    [TerrainType.Ice]: 0.3,
  },
  drainageFactor: {
    [TerrainType.Grass]: 0.9,
    [TerrainType.Soil]: 1,
    [TerrainType.Sand]: 2,
    [TerrainType.Rock]: 1.2,
    [TerrainType.Mud]: 1.1,
    [TerrainType.Snow]: 0.8,
    [TerrainType.Ice]: 0.6,
  },
  soilEvaporationFactor: {
    [TerrainType.Grass]: 0.6,
    [TerrainType.Soil]: 0.8,
    [TerrainType.Sand]: 1.1,
    [TerrainType.Rock]: 0.35,
    [TerrainType.Mud]: 0.5,
    [TerrainType.Snow]: 0.4,
    [TerrainType.Ice]: 0.15,
  },
};

function deriveBiomeRules(biomeId: BiomeId): SimulationRules {
  if (biomeId === 'temperate_forest') {
    return TEMPERATE_FOREST_SIMULATION;
  }
  const profile = getBiome(biomeId).environment;
  const climate = profile.climate;
  const retention = climate.moistureRetention;
  return {
    ...TEMPERATE_FOREST_SIMULATION,
    minTemperature: -30,
    maxTemperature: 48,
    temperatureDayGain: Math.max(
      3,
      Math.min(16, climate.dailyTemperatureAmplitudeC),
    ),
    temperatureNightDrop: Math.max(
      1,
      Math.min(8, climate.dailyTemperatureAmplitudeC * 0.4),
    ),
    surfaceEvaporationDepth: Math.max(
      1,
      Math.min(8, TEMPERATE_FOREST_SIMULATION.surfaceEvaporationDepth * climate.evaporationMultiplier),
    ),
    soilEvaporationDepth: Math.max(
      1,
      Math.min(8, TEMPERATE_FOREST_SIMULATION.soilEvaporationDepth * climate.evaporationMultiplier),
    ),
    drainageRate: Math.max(0.5, Math.min(4, TEMPERATE_FOREST_SIMULATION.drainageRate / retention)),
    fieldCapacity: Math.max(
      120,
      Math.min(235, Math.round(TEMPERATE_FOREST_SIMULATION.fieldCapacity * retention)),
    ),
    humidityBase: Math.max(0.06, Math.min(0.3, 0.12 + (climate.defaultHumidityPct - 60) / 220)),
    rainDepthPerTick: Math.max(
      2,
      Math.min(10, TEMPERATE_FOREST_SIMULATION.rainDepthPerTick * (0.65 + climate.rainProbability)),
    ),
  };
}

/** One shared rule engine with data-driven biome coefficients. */
export function getSimulationRules(biomeId: BiomeId): SimulationRules {
  return deriveBiomeRules(biomeId);
}

export function isSupportedRulesVersion(version: unknown): boolean {
  return version === 1 || version === SIMULATION_RULES_VERSION;
}
