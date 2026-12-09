import type { BiomeId } from '@/domain/biomes';
import type { EnvironmentalEventType, EventFrequency } from './types';

/**
 * Data-driven environmental events. Events only modify environmental targets
 * and coefficients; they never directly remove organisms, water or nutrients.
 */

export interface EnvironmentalEventDefinition {
  id: EnvironmentalEventType;
  name: string;
  description: string;
  compatibleBiomes: readonly BiomeId[];
  minDurationTicks: number;
  maxDurationTicks: number;
  minIntensity: number;
  maxIntensity: number;
  cooldownTicks: number;
  conflicts: readonly EnvironmentalEventType[];
  modifiers: {
    temperatureC: number;
    humidityOffset: number;
    rainMultiplier: number;
    evaporationMultiplier: number;
    snowfallMultiplier: number;
    sunlightMultiplier: number;
  };
}

export const ENVIRONMENTAL_EVENTS: Record<EnvironmentalEventType, EnvironmentalEventDefinition> = {
  drought: {
    id: 'drought',
    name: 'Drought',
    description:
      'Sustained dry air and reduced rainfall. Water and soil moisture decline through the normal evaporation and drainage rules.',
    compatibleBiomes: ['temperate_forest', 'desert', 'wetland', 'tropical_island'],
    minDurationTicks: 2 * 144,
    maxDurationTicks: 7 * 144,
    minIntensity: 0.35,
    maxIntensity: 1,
    cooldownTicks: 10 * 144,
    conflicts: ['prolonged_rain', 'flooding', 'heavy_snowfall'],
    modifiers: {
      temperatureC: 2,
      humidityOffset: -0.18,
      rainMultiplier: 0.15,
      evaporationMultiplier: 1.35,
      snowfallMultiplier: 0,
      sunlightMultiplier: 1,
    },
  },
  heatwave: {
    id: 'heatwave',
    name: 'Heatwave',
    description:
      'A bounded period of elevated temperature targets. Heat stress and evaporation emerge through existing rules.',
    compatibleBiomes: ['temperate_forest', 'desert', 'wetland', 'tropical_island'],
    minDurationTicks: 144,
    maxDurationTicks: 5 * 144,
    minIntensity: 0.3,
    maxIntensity: 1,
    cooldownTicks: 8 * 144,
    conflicts: ['cold_spell', 'heavy_snowfall'],
    modifiers: {
      temperatureC: 8,
      humidityOffset: -0.05,
      rainMultiplier: 0.7,
      evaporationMultiplier: 1.25,
      snowfallMultiplier: 0,
      sunlightMultiplier: 1,
    },
  },
  cold_spell: {
    id: 'cold_spell',
    name: 'Cold spell',
    description:
      'A bounded period of reduced temperature targets. Freezing and snow remain subject to actual temperature and water state.',
    compatibleBiomes: ['temperate_forest', 'desert', 'wetland', 'tropical_island', 'frozen_tundra'],
    minDurationTicks: 144,
    maxDurationTicks: 5 * 144,
    minIntensity: 0.3,
    maxIntensity: 1,
    cooldownTicks: 8 * 144,
    conflicts: ['heatwave', 'drought'],
    modifiers: {
      temperatureC: -10,
      humidityOffset: 0.03,
      rainMultiplier: 0.8,
      evaporationMultiplier: 0.65,
      snowfallMultiplier: 1.4,
      sunlightMultiplier: 0.85,
    },
  },
  prolonged_rain: {
    id: 'prolonged_rain',
    name: 'Prolonged rainfall',
    description:
      'Sustained rainfall raises surface water and soil saturation. Flooding emerges from the bounded water model, not a scripted flood.',
    compatibleBiomes: ['temperate_forest', 'wetland', 'tropical_island', 'frozen_tundra'],
    minDurationTicks: 144,
    maxDurationTicks: 4 * 144,
    minIntensity: 0.4,
    maxIntensity: 1,
    cooldownTicks: 8 * 144,
    conflicts: ['drought', 'heatwave'],
    modifiers: {
      temperatureC: -1,
      humidityOffset: 0.15,
      rainMultiplier: 2.2,
      evaporationMultiplier: 0.8,
      snowfallMultiplier: 0,
      sunlightMultiplier: 0.8,
    },
  },
  flooding: {
    id: 'flooding',
    name: 'Flooding conditions',
    description:
      'Very high rainfall input on already wet ground. Water spreads only through the existing low-ground water model.',
    compatibleBiomes: ['temperate_forest', 'wetland', 'tropical_island'],
    minDurationTicks: 72,
    maxDurationTicks: 2 * 144,
    minIntensity: 0.5,
    maxIntensity: 1,
    cooldownTicks: 10 * 144,
    conflicts: ['drought', 'heatwave'],
    modifiers: {
      temperatureC: -1,
      humidityOffset: 0.2,
      rainMultiplier: 3,
      evaporationMultiplier: 0.7,
      snowfallMultiplier: 0,
      sunlightMultiplier: 0.72,
    },
  },
  heavy_snowfall: {
    id: 'heavy_snowfall',
    name: 'Heavy snowfall',
    description:
      'Sustained snowfall where temperature permits it. Snow accumulates and later melts into the same bounded water system.',
    compatibleBiomes: ['temperate_forest', 'frozen_tundra'],
    minDurationTicks: 144,
    maxDurationTicks: 4 * 144,
    minIntensity: 0.35,
    maxIntensity: 1,
    cooldownTicks: 8 * 144,
    conflicts: ['heatwave', 'drought'],
    modifiers: {
      temperatureC: -4,
      humidityOffset: 0.1,
      rainMultiplier: 0.4,
      evaporationMultiplier: 0.7,
      snowfallMultiplier: 2.2,
      sunlightMultiplier: 0.7,
    },
  },
};

export const EVENT_FREQUENCIES: Record<
  EventFrequency,
  { label: string; chancePerDay: number; description: string }
> = {
  disabled: {
    label: 'Disabled',
    chancePerDay: 0,
    description: 'No autonomous environmental events.',
  },
  rare: {
    label: 'Rare',
    chancePerDay: 0.02,
    description: 'About a 2% chance per simulated day when no event is active.',
  },
  occasional: {
    label: 'Occasional',
    chancePerDay: 0.06,
    description: 'About a 6% chance per simulated day when no event is active.',
  },
  frequent: {
    label: 'Frequent',
    chancePerDay: 0.14,
    description: 'About a 14% chance per simulated day when no event is active.',
  },
};

export function eventDefinition(type: EnvironmentalEventType): EnvironmentalEventDefinition {
  return ENVIRONMENTAL_EVENTS[type];
}

export function isEnvironmentalEventType(value: unknown): value is EnvironmentalEventType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ENVIRONMENTAL_EVENTS, value);
}

export function eventCompatibleWithBiome(
  type: EnvironmentalEventType,
  biomeId: BiomeId,
): boolean {
  return ENVIRONMENTAL_EVENTS[type].compatibleBiomes.includes(biomeId);
}

export function eventsConflict(
  left: EnvironmentalEventType,
  right: EnvironmentalEventType,
): boolean {
  return (
    left === right ||
    ENVIRONMENTAL_EVENTS[left].conflicts.includes(right) ||
    ENVIRONMENTAL_EVENTS[right].conflicts.includes(left)
  );
}
