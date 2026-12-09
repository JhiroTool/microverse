import {
  BASELINE_TEMPERATURE_RANGE,
  HUMIDITY_TARGET_RANGE,
  RAIN_INTENSITY_RANGE,
  SIMULATION_SPEEDS,
  SUNLIGHT_MODIFIER_RANGE,
} from './constants';
import type { SimulationRules } from './rules';
import type { WorldSimulation } from './types';
import { isBiomeId } from '@/domain/biomes';
import {
  ENVIRONMENT_EVENT_LIMIT,
  isWeatherCondition,
  type EnvironmentState,
} from '@/domain/environment/types';
import { isEnvironmentalEventType } from '@/domain/environment/events';

export type SimulationErrorCode =
  | 'invalid_state'
  | 'invalid_command'
  | 'unsupported_schema'
  | 'unsupported_rules'
  | 'failed_step';

export const SIMULATION_ERROR_MESSAGES: Record<SimulationErrorCode, string> = {
  invalid_state:
    'The environment state is not valid, so simulation has been suspended. Your terrain is unchanged.',
  invalid_command: 'That environment change is not valid.',
  unsupported_schema:
    'This world’s environment state was saved by an unsupported version. Its terrain is unchanged.',
  unsupported_rules:
    'This world uses environment rules that this version cannot run. Its terrain is unchanged.',
  failed_step:
    'The simulation produced an invalid environment state and was suspended. The last valid state is preserved.',
};

export class SimulationError extends Error {
  readonly code: SimulationErrorCode;

  constructor(code: SimulationErrorCode, message = SIMULATION_ERROR_MESSAGES[code]) {
    super(message);
    this.name = 'SimulationError';
    this.code = code;
  }
}

function inRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function isSupportedSpeed(value: unknown): value is WorldSimulation['speed'] {
  return typeof value === 'number' && (SIMULATION_SPEEDS as readonly number[]).includes(value);
}

/**
 * Returns a human-readable reason when the state is invalid, or null when it is
 * valid. Callers throw `SimulationError('failed_step')` and keep the previous
 * state instead of publishing an invalid one.
 */
export function validateSimulation(simulation: WorldSimulation, rules: SimulationRules): string | null {
  if (simulation.schemaVersion !== 1) {
    return 'Unsupported environment schema version.';
  }
  if (simulation.rulesVersion !== rules.version) {
    return 'Unsupported environment rules version.';
  }
  if (!Number.isInteger(simulation.tick) || simulation.tick < 0) {
    return 'Simulation tick must be a non-negative integer.';
  }
  if (!isSupportedSpeed(simulation.speed)) {
    return 'Simulation speed is not supported.';
  }
  if (simulation.status !== 'running' && simulation.status !== 'paused') {
    return 'Simulation status is not supported.';
  }
  if (!inRange(simulation.temperature, rules.minTemperature, rules.maxTemperature)) {
    return 'Simulated temperature is outside its supported range.';
  }
  if (!inRange(simulation.humidity, 0, 1)) {
    return 'Atmospheric humidity is outside 0–1.';
  }
  if (!inRange(simulation.sunlight, 0, 1)) {
    return 'Sunlight intensity is outside 0–1.';
  }
  if (!inRange(simulation.rainfallIntensity, 0, 1)) {
    return 'Rainfall intensity is outside 0–1.';
  }
  if (!isWeatherCondition(simulation.weather)) {
    return 'Weather condition is not supported.';
  }
  if (simulation.biomeId !== undefined && !isBiomeId(simulation.biomeId)) {
    return 'Biome identifier is not supported.';
  }
  if (simulation.environment) {
    const environmentIssue = validateEnvironment(simulation.environment);
    if (environmentIssue) {
      return environmentIssue;
    }
  }
  if (
    !Number.isInteger(simulation.rngState) ||
    simulation.rngState < 0 ||
    simulation.rngState > 4_294_967_295
  ) {
    return 'Random generator state is not valid.';
  }
  if (!Number.isInteger(simulation.revision) || simulation.revision < 0) {
    return 'Simulation revision must be a non-negative integer.';
  }
  if (
    simulation.rainTicksRemaining !== null &&
    (!Number.isInteger(simulation.rainTicksRemaining) || simulation.rainTicksRemaining < 0)
  ) {
    return 'Remaining rain duration is not valid.';
  }

  const controls = simulation.controls;
  if (
    !inRange(
      controls.baselineTemperature,
      BASELINE_TEMPERATURE_RANGE.min,
      BASELINE_TEMPERATURE_RANGE.max,
    )
  ) {
    return 'Baseline temperature is outside its supported range.';
  }
  if (!inRange(controls.humidityTarget, HUMIDITY_TARGET_RANGE.min, HUMIDITY_TARGET_RANGE.max)) {
    return 'Humidity target is outside 0–1.';
  }
  if (!inRange(controls.rainIntensity, RAIN_INTENSITY_RANGE.min, RAIN_INTENSITY_RANGE.max)) {
    return 'Rain intensity is outside 0–1.';
  }
  if (typeof controls.rainActive !== 'boolean') {
    return 'Rain state is not valid.';
  }
  if (
    !inRange(
      controls.sunlightModifier,
      SUNLIGHT_MODIFIER_RANGE.min,
      SUNLIGHT_MODIFIER_RANGE.max,
    )
  ) {
    return 'Sunlight modifier is outside its supported range.';
  }

  return null;
}

export function assertValidSimulation(simulation: WorldSimulation, rules: SimulationRules): void {
  const reason = validateSimulation(simulation, rules);
  if (reason !== null) {
    throw new SimulationError('invalid_state', reason);
  }
}

function validateEnvironment(environment: EnvironmentState): string | null {
  if (environment.schemaVersion !== 1) {
    return 'Environmental schema version is not supported.';
  }
  if (!isWeatherCondition(environment.weather.condition)) {
    return 'Stored weather condition is not supported.';
  }
  if (!inRange(environment.weather.intensity, 0, 1) || !inRange(environment.weather.targetIntensity, 0, 1)) {
    return 'Weather intensity is outside 0–1.';
  }
  if (
    !Number.isInteger(environment.weather.remainingTicks) ||
    environment.weather.remainingTicks < 0 ||
    environment.weather.remainingTicks > 144 * 40
  ) {
    return 'Weather duration is outside its supported range.';
  }
  if (environment.weather.manualOverride) {
    const override = environment.weather.manualOverride;
    if (!isWeatherCondition(override.condition) || !inRange(override.intensity, 0, 1)) {
      return 'Manual weather override is invalid.';
    }
    if (!Number.isInteger(override.remainingTicks) || override.remainingTicks < 0) {
      return 'Manual weather override duration is invalid.';
    }
  }
  if (typeof environment.autonomousWeather !== 'boolean' || typeof environment.seasonsEnabled !== 'boolean') {
    return 'Environmental policy flags are invalid.';
  }
  if (!Number.isFinite(environment.seasonProgress) || environment.seasonProgress < 0 || environment.seasonProgress > 1) {
    return 'Season progress is outside 0–1.';
  }
  if (!Number.isInteger(environment.simulatedYear) || environment.simulatedYear < 1) {
    return 'Simulated year is invalid.';
  }
  if (!Array.isArray(environment.events) || environment.events.length > ENVIRONMENT_EVENT_LIMIT) {
    return 'Active environmental event count is invalid.';
  }
  for (const event of environment.events) {
    if (!isEnvironmentalEventType(event.type) || event.status !== 'active') {
      return 'An active environmental event is invalid.';
    }
    if (!inRange(event.intensity, 0, 1) || event.endTick <= event.startTick) {
      return 'An environmental event has invalid duration or intensity.';
    }
  }
  if (!Array.isArray(environment.snow) || !Array.isArray(environment.ice)) {
    return 'Snow and ice state is missing.';
  }
  if (environment.snow.length !== environment.ice.length) {
    return 'Snow and ice planes do not match.';
  }
  for (const value of [...environment.snow, ...environment.ice]) {
    if (!inRange(value, 0, 255)) {
      return 'Snow or ice quantity is outside its supported range.';
    }
  }
  if (
    !Number.isInteger(environment.weatherRngState) ||
    !Number.isInteger(environment.eventRngState) ||
    environment.weatherRngState < 0 ||
    environment.eventRngState < 0 ||
    environment.weatherRngState > 4_294_967_295 ||
    environment.eventRngState > 4_294_967_295
  ) {
    return 'Environmental random generator state is invalid.';
  }
  if (!Number.isInteger(environment.revision) || environment.revision < 0) {
    return 'Environmental revision is invalid.';
  }
  return null;
}

/** JSON shape used by the `simulation_state` SQLite column. */
export interface StoredSimulationControls {
  controls: WorldSimulation['controls'];
  rngState: number;
  rainTicksRemaining: number | null;
  environment?: EnvironmentState;
}

export function isStoredSimulationControls(value: unknown): value is StoredSimulationControls {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const controls = record.controls;
  if (typeof controls !== 'object' || controls === null) {
    return false;
  }
  const settings = controls as Record<string, unknown>;
  return (
    inRange(settings.baselineTemperature, BASELINE_TEMPERATURE_RANGE.min, BASELINE_TEMPERATURE_RANGE.max) &&
    inRange(settings.humidityTarget, HUMIDITY_TARGET_RANGE.min, HUMIDITY_TARGET_RANGE.max) &&
    inRange(settings.rainIntensity, RAIN_INTENSITY_RANGE.min, RAIN_INTENSITY_RANGE.max) &&
    typeof settings.rainActive === 'boolean' &&
    inRange(settings.sunlightModifier, SUNLIGHT_MODIFIER_RANGE.min, SUNLIGHT_MODIFIER_RANGE.max) &&
    Number.isInteger(record.rngState) &&
    (record.rngState as number) >= 0 &&
    (record.rngState as number) <= 4_294_967_295 &&
    (record.rainTicksRemaining === null ||
      (Number.isInteger(record.rainTicksRemaining) && (record.rainTicksRemaining as number) >= 0)) &&
    (record.environment === undefined || record.environment === null || typeof record.environment === 'object')
  );
}
