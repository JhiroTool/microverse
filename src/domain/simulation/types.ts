import type { BiomeId } from '@/domain/biomes';
import type { EnvironmentState, WeatherCondition } from '@/domain/environment/types';
import { cloneEnvironment } from '@/domain/environment/types';

/**
 * Simulation state.
 *
 * Integers are used for ticks; temperatures and humidity are floats whose
 * update order is fixed by the step pipeline. Presentation values (daylight
 * phase, moisture labels) are always derived, never stored twice.
 */

export const SIMULATION_SCHEMA_VERSION = 1;
export const SIMULATION_RULES_VERSION = 2;

/** One tick = 10 simulated minutes (see `domain/simulation/constants`). */
export type SimulationSpeed = 1 | 2 | 5 | 10 | 25;
export type SimulationStatus = 'running' | 'paused';
export type { WeatherCondition } from '@/domain/environment/types';
export type DaylightPhase = 'dawn' | 'daytime' | 'dusk' | 'nighttime';
export type MoistureState = 'very_dry' | 'dry' | 'moderate' | 'moist' | 'saturated';

/**
 * User-configured environmental targets.
 *
 * These are *targets* the simulation moves toward; they are never the same
 * value as the current simulated conditions.
 */
export interface SimulationControls {
  /** Baseline ambient temperature in °C, -10–40. */
  baselineTemperature: number;
  /** Target atmospheric humidity, 0–1. */
  humidityTarget: number;
  /** Requested rain intensity, 0–1. */
  rainIntensity: number;
  rainActive: boolean;
  /** Global sunlight multiplier, 0.5–1.5; 1 keeps the natural cycle. */
  sunlightModifier: number;
}

export interface WorldSimulation {
  schemaVersion: number;
  rulesVersion: number;
  /** Stable biome identity for rules, generation and persistence. */
  biomeId?: BiomeId;
  /** Ticks of 10 simulated minutes since Day 1 00:00. */
  tick: number;
  speed: SimulationSpeed;
  status: SimulationStatus;
  /** Current simulated ambient temperature in °C. */
  temperature: number;
  /** Current atmospheric humidity, 0–1. */
  humidity: number;
  /** Current rainfall intensity, 0–1. 0 means no rain. */
  rainfallIntensity: number;
  weather: WeatherCondition;
  /** Current normalized sunlight, 0–1; derived from the tick on each step. */
  sunlight: number;
  controls: SimulationControls;
  /** Seeded generator state, reserved for later stochastic systems. */
  rngState: number;
  /** Phase 09 weather, seasons, snow, ice and environmental events. */
  environment?: EnvironmentState;
  /** Monotonic simulation revision, incremented on every committed step. */
  revision: number;
  /** Remaining rain ticks, or null for manual rain without a limit. */
  rainTicksRemaining: number | null;
  /** Last successful save timestamp (device time, presentation only). */
  savedAt: number | null;
}

export interface SimulationQuery {
  biomeId: BiomeId;
}

export const MOISTURE_STATE_LABELS: Record<MoistureState, string> = {
  very_dry: 'Very dry',
  dry: 'Dry',
  moderate: 'Moderate',
  moist: 'Moist',
  saturated: 'Saturated',
};

/** Deep copy so a duplicated world never shares mutable state with its source. */
export function cloneSimulation(simulation: WorldSimulation): WorldSimulation {
  return {
    ...simulation,
    controls: { ...simulation.controls },
    environment: simulation.environment ? cloneEnvironment(simulation.environment) : undefined,
  };
}
