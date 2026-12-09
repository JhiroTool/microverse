import {
  BASELINE_TEMPERATURE_RANGE,
  DEFAULT_SIMULATION_SPEED,
  SIMULATION_START_TICK,
} from '@/domain/simulation/constants';
import { isBiomeId } from '@/domain/biomes';
import { getSimulationRules, type SimulationRules } from '@/domain/simulation/rules';
import {
  SIMULATION_SCHEMA_VERSION,
  type WorldSimulation,
} from '@/domain/simulation/types';

import { sunlightForTick } from './sunlight';
import { targetTemperatureFor } from './temperature';

/**
 * Initial simulation state for a world.
 *
 * Phase 02 worlds migrate to Day 1, 06:00 with their saved tile moisture and
 * water untouched; the current temperature starts at the equilibrium value for
 * that time so it does not snap on the first tick. Worlds start paused.
 */
export interface SimulationSeed {
  seed: number;
  initialTemperature: number;
  initialHumidity: number;
  biomeId: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createInitialSimulation(
  world: SimulationSeed,
  rules: SimulationRules = getSimulationRules(
    isBiomeId(world.biomeId) ? world.biomeId : 'temperate_forest',
  ),
): WorldSimulation {
  const startTick = rules.startTick > 0 ? rules.startTick : SIMULATION_START_TICK;
  const baselineTemperature = clamp(
    Math.round(world.initialTemperature),
    BASELINE_TEMPERATURE_RANGE.min,
    BASELINE_TEMPERATURE_RANGE.max,
  );
  const humidity = clamp(world.initialHumidity / 100, 0, 1);
  const sunlight = sunlightForTick(startTick, 1, rules);

  return {
    schemaVersion: SIMULATION_SCHEMA_VERSION,
    rulesVersion: rules.version,
    biomeId: isBiomeId(world.biomeId) ? world.biomeId : 'temperate_forest',
    tick: startTick,
    speed: DEFAULT_SIMULATION_SPEED,
    status: 'paused',
    temperature: targetTemperatureFor(baselineTemperature, sunlight, 0, rules),
    humidity,
    rainfallIntensity: 0,
    weather: 'clear',
    sunlight,
    controls: {
      baselineTemperature,
      humidityTarget: humidity,
      rainIntensity: 0,
      rainActive: false,
      sunlightModifier: 1,
    },
    rngState: world.seed >>> 0,
    // Revision 1 is the first persisted simulation revision; the database
    // guard requires a strictly newer revision for each write.
    revision: 1,
    rainTicksRemaining: null,
    savedAt: null,
  };
}
