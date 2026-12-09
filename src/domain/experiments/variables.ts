import {
  BASELINE_TEMPERATURE_RANGE,
  HUMIDITY_TARGET_RANGE,
  SUNLIGHT_MODIFIER_RANGE,
} from '@/domain/simulation/constants';
import type { EventFrequency } from '@/domain/environment/types';
import type {
  ExperimentVariableDefinition,
  ExperimentVariableId,
  ExperimentVariableValue,
} from './types';

/** Only treatments backed by real production commands are exposed. */
export const EXPERIMENT_VARIABLES: readonly ExperimentVariableDefinition[] = [
  {
    id: 'baseline_temperature',
    label: 'Baseline temperature',
    description: 'Moves the environmental temperature target in °C.',
    unit: '°C',
    type: 'number',
    min: BASELINE_TEMPERATURE_RANGE.min,
    max: BASELINE_TEMPERATURE_RANGE.max,
    step: 1,
    toCommand: (value) => ({ type: 'SetBaselineTemperature', celsius: Number(value) }),
  },
  {
    id: 'humidity_target',
    label: 'Humidity target',
    description: 'Sets the atmospheric humidity target, 0–1.',
    unit: 'fraction',
    type: 'number',
    min: HUMIDITY_TARGET_RANGE.min,
    max: HUMIDITY_TARGET_RANGE.max,
    step: 0.05,
    toCommand: (value) => ({ type: 'SetHumidityTarget', value: Number(value) }),
  },
  {
    id: 'rain_intensity',
    label: 'Rain treatment',
    description: 'Starts manual rain at the selected intensity. Used as a controlled water input.',
    unit: 'intensity',
    type: 'number',
    min: 0.1,
    max: 1,
    step: 0.05,
    toCommand: (value) => ({
      type: 'StartRain',
      intensity: Number(value),
      durationTicks: null,
    }),
  },
  {
    id: 'sunlight_modifier',
    label: 'Sunlight modifier',
    description: 'Scales effective daylight without moving the simulated clock.',
    unit: '×',
    type: 'number',
    min: SUNLIGHT_MODIFIER_RANGE.min,
    max: SUNLIGHT_MODIFIER_RANGE.max,
    step: 0.05,
    toCommand: (value) => ({ type: 'SetSunlightModifier', value: Number(value) }),
  },
  {
    id: 'autonomous_weather',
    label: 'Autonomous weather',
    description: 'Enables or disables deterministic autonomous weather.',
    unit: 'on/off',
    type: 'boolean',
    toCommand: (value) => ({ type: 'SetAutonomousWeather', enabled: Boolean(value) }),
  },
  {
    id: 'seasons_enabled',
    label: 'Seasonal progression',
    description: 'Enables or disables the biome seasonal calendar.',
    unit: 'on/off',
    type: 'boolean',
    toCommand: (value) => ({ type: 'SetSeasonsEnabled', enabled: Boolean(value) }),
  },
  {
    id: 'event_frequency',
    label: 'Autonomous event frequency',
    description: 'Changes the autonomous major-event policy.',
    unit: 'preset',
    type: 'enum',
    options: ['disabled', 'rare', 'occasional', 'frequent'],
    toCommand: (value) => ({
      type: 'SetEventFrequency',
      frequency: String(value) as EventFrequency,
    }),
  },
] as const;

const BY_ID = new Map<ExperimentVariableId, ExperimentVariableDefinition>(
  EXPERIMENT_VARIABLES.map((definition) => [definition.id, definition]),
);

export function getExperimentVariable(
  id: ExperimentVariableId,
): ExperimentVariableDefinition {
  const definition = BY_ID.get(id);
  if (!definition) {
    throw new Error(`Unknown experiment variable: ${id}`);
  }
  return definition;
}

export function isExperimentVariableId(value: unknown): value is ExperimentVariableId {
  return typeof value === 'string' && BY_ID.has(value as ExperimentVariableId);
}

export function validateVariableValue(
  variable: ExperimentVariableValue,
): string | null {
  const definition = BY_ID.get(variable.variableId);
  if (!definition) {
    return `Unknown experiment variable: ${variable.variableId}`;
  }
  if (definition.type === 'number') {
    if (typeof variable.value !== 'number' || !Number.isFinite(variable.value)) {
      return `${definition.label} must be a number.`;
    }
    if (
      (definition.min !== undefined && variable.value < definition.min) ||
      (definition.max !== undefined && variable.value > definition.max)
    ) {
      return `${definition.label} is outside its supported range.`;
    }
  } else if (definition.type === 'boolean') {
    if (typeof variable.value !== 'boolean') {
      return `${definition.label} must be on or off.`;
    }
  } else if (
    typeof variable.value !== 'string' ||
    !definition.options?.includes(variable.value)
  ) {
    return `${definition.label} has an unsupported value.`;
  }
  return null;
}
