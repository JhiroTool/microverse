import { getSimulationRules } from '@/domain/simulation/rules';
import {
  SIMULATION_SCHEMA_VERSION,
  type WorldSimulation,
} from '@/domain/simulation/types';
import { isStoredSimulationControls, validateSimulation } from '@/domain/simulation/validation';
import type { SimulationLoadState } from '@/domain/world/types';
import { isWeatherCondition, type EnvironmentState } from '@/domain/environment/types';

/**
 * Simulation row mapping.
 *
 * The mapper is deliberately strict: a row whose values are not readable is
 * reported as corrupt (or unsupported) instead of being reset, so a damaged
 * save is surfaced rather than lost.
 */

export interface SimulationRow {
  simulation_schema_version: number | null;
  simulation_rules_version: number | null;
  simulation_tick: number | null;
  simulation_speed: number | null;
  simulation_status: string | null;
  simulation_temperature: number | null;
  simulation_humidity: number | null;
  simulation_rainfall: number | null;
  simulation_weather: string | null;
  simulation_state: string | null;
  simulation_revision: number | null;
  simulation_saved_at: number | null;
}

export interface MappedSimulation {
  schemaVersion: number;
  simulation: WorldSimulation | null;
  loadState: SimulationLoadState;
}

interface SimulationStateDocument {
  controls: unknown;
  rngState: unknown;
  rainTicksRemaining: unknown;
  sunlight: unknown;
  environment?: unknown;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function parseStateDocument(text: string | null): SimulationStateDocument | null {
  if (typeof text !== 'string' || text.length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const document = parsed as Partial<SimulationStateDocument>;
    return {
      controls: document.controls,
      rngState: document.rngState,
      rainTicksRemaining: document.rainTicksRemaining,
      sunlight: document.sunlight,
      environment: document.environment,
    };
  } catch {
    return null;
  }
}

export function mapSimulationRow(row: SimulationRow): MappedSimulation {
  const schemaVersion = isNonNegativeInteger(row.simulation_schema_version)
    ? row.simulation_schema_version
    : 0;

  if (schemaVersion === 0) {
    return { schemaVersion: 0, simulation: null, loadState: 'none' };
  }
  if (schemaVersion !== SIMULATION_SCHEMA_VERSION) {
    return { schemaVersion, simulation: null, loadState: 'unsupported' };
  }
  if (!isNonNegativeInteger(row.simulation_rules_version)) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }

  let rules;
  try {
    rules = getSimulationRules('temperate_forest');
  } catch {
    return { schemaVersion, simulation: null, loadState: 'unsupported' };
  }
  if (row.simulation_rules_version !== rules.version) {
    return { schemaVersion, simulation: null, loadState: 'unsupported' };
  }

  const state = parseStateDocument(row.simulation_state);
  if (!state) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }
  if (!isStoredSimulationControls(state)) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }
  if (
    !isFiniteNumber(state.sunlight) ||
    state.sunlight < 0 ||
    state.sunlight > 1
  ) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }
  if (
    !isNonNegativeInteger(row.simulation_tick) ||
    !(row.simulation_speed === 1 || row.simulation_speed === 2 || row.simulation_speed === 5 || row.simulation_speed === 10) ||
    !(row.simulation_status === 'running' || row.simulation_status === 'paused') ||
    !isFiniteNumber(row.simulation_temperature) ||
    !isFiniteNumber(row.simulation_humidity) ||
    row.simulation_humidity < 0 ||
    row.simulation_humidity > 1 ||
    !isFiniteNumber(row.simulation_rainfall) ||
    row.simulation_rainfall < 0 ||
    row.simulation_rainfall > 1 ||
    !isWeatherCondition(row.simulation_weather) ||
    !isNonNegativeInteger(row.simulation_revision) ||
    !(row.simulation_saved_at === null || isNonNegativeInteger(row.simulation_saved_at))
  ) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }

  const simulation: WorldSimulation = {
    schemaVersion,
    rulesVersion: row.simulation_rules_version,
    biomeId: undefined,
    tick: row.simulation_tick,
    speed: row.simulation_speed,
    // A stored world always reopens paused, whatever was saved.
    status: 'paused',
    temperature: row.simulation_temperature,
    humidity: row.simulation_humidity,
    rainfallIntensity: row.simulation_rainfall,
    weather: row.simulation_weather,
    sunlight: state.sunlight,
    controls: state.controls,
    rngState: state.rngState,
    rainTicksRemaining: state.rainTicksRemaining,
    environment: (state.environment as EnvironmentState | undefined) ?? undefined,
    revision: row.simulation_revision,
    savedAt: row.simulation_saved_at,
  };

  if (validateSimulation(simulation, rules) !== null) {
    return { schemaVersion, simulation: null, loadState: 'corrupt' };
  }

  return { schemaVersion, simulation, loadState: 'ok' };
}

export interface SimulationColumns {
  simulation_schema_version: number;
  simulation_rules_version: number;
  simulation_tick: number;
  simulation_speed: number;
  simulation_status: string;
  simulation_temperature: number;
  simulation_humidity: number;
  simulation_rainfall: number;
  simulation_weather: string;
  simulation_state: string | null;
  simulation_revision: number;
  simulation_saved_at: number | null;
}

/** Flattens a simulation into column values; `null` writes an uninitialized row. */
export function toSimulationColumns(simulation: WorldSimulation | null): SimulationColumns {
  if (!simulation) {
    return {
      simulation_schema_version: 0,
      simulation_rules_version: 0,
      simulation_tick: 0,
      simulation_speed: 1,
      simulation_status: 'paused',
      simulation_temperature: 0,
      simulation_humidity: 0,
      simulation_rainfall: 0,
      simulation_weather: 'clear',
      simulation_state: null,
      simulation_revision: 0,
      simulation_saved_at: null,
    };
  }

  return {
    simulation_schema_version: simulation.schemaVersion,
    simulation_rules_version: simulation.rulesVersion,
    simulation_tick: simulation.tick,
    simulation_speed: simulation.speed,
    simulation_status: 'paused',
    simulation_temperature: simulation.temperature,
    simulation_humidity: simulation.humidity,
    simulation_rainfall: simulation.rainfallIntensity,
    simulation_weather: simulation.weather,
    simulation_state: JSON.stringify({
      controls: simulation.controls,
      rngState: simulation.rngState,
      rainTicksRemaining: simulation.rainTicksRemaining,
      sunlight: simulation.sunlight,
      environment: simulation.environment,
    }),
    simulation_revision: simulation.revision,
    simulation_saved_at: simulation.savedAt,
  };
}

