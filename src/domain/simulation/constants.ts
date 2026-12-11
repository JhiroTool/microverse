import type { DaylightPhase, MoistureState, SimulationSpeed } from './types';

/**
 * Central timing configuration.
 *
 * One simulation tick is 10 simulated minutes and one simulated day is 144
 * ticks. At 1× speed a tick runs about once per real second, so one simulated
 * day takes about 144 real seconds.
 */

export const TICK_MINUTES = 10;
export const TICKS_PER_HOUR = 6;
export const TICKS_PER_DAY = 144;
export const MINUTES_PER_DAY = 1440;

/** Phase 02 worlds migrate to Day 1, 06:00. */
export const SIMULATION_START_TICK = 36;

export const SIMULATION_SPEEDS: readonly SimulationSpeed[] = [1, 2, 5, 10, 25];
export const DEFAULT_SIMULATION_SPEED: SimulationSpeed = 1;

/** Real milliseconds for one tick at 1× speed. */
export const REAL_MS_PER_TICK_AT_1X = 1000;

/** Upper bound on fixed steps executed in one scheduler cycle. */
export const MAX_STEPS_PER_CYCLE = 12;

/** Autosave after this many simulation ticks (two simulated hours). */
export const AUTOSAVE_TICKS = 12;

/** Real-time autosave debounce for user commands and terrain edits. */
export const AUTOSAVE_DEBOUNCE_MS = 800;

/** Daylight phase boundaries, in simulated hours. */
export const DAWN_START_HOUR = 5;
export const DAY_START_HOUR = 7;
export const DUSK_START_HOUR = 17;
export const NIGHT_START_HOUR = 19;

/**
 * Moisture categories, in soil-moisture units 0–255.
 * Every boundary is inclusive on its upper end except saturation.
 */
export const MOISTURE_THRESHOLDS = {
  veryDryMax: 60,
  dryMax: 105,
  moderateMax: 150,
  moistMax: 200,
} as const;

/** Submerged soil is treated as saturated. */
export const SUBMERGED_MOISTURE = 235;

/** Water plane capacity; excess drains through the modeled boundary sink. */
export const SURFACE_WATER_MAX = 255;

/** Supported user-control ranges. */
export const BASELINE_TEMPERATURE_RANGE = { min: -30, max: 45, step: 1 } as const;
export const HUMIDITY_TARGET_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const RAIN_INTENSITY_RANGE = { min: 0, max: 1, step: 0.05 } as const;
export const SUNLIGHT_MODIFIER_RANGE = { min: 0.5, max: 1.5, step: 0.05 } as const;

/**
 * Floating-point tolerance for deterministic comparisons in tests.
 * Exact bit-for-bit equality across platforms is not claimed.
 */
export const DETERMINISM_EPSILON = 1e-6;

export function moistureStateOf(value: number): MoistureState {
  if (value <= MOISTURE_THRESHOLDS.veryDryMax) {
    return 'very_dry';
  }
  if (value <= MOISTURE_THRESHOLDS.dryMax) {
    return 'dry';
  }
  if (value <= MOISTURE_THRESHOLDS.moderateMax) {
    return 'moderate';
  }
  if (value <= MOISTURE_THRESHOLDS.moistMax) {
    return 'moist';
  }
  return 'saturated';
}

export function daylightPhaseOfHour(hour: number): DaylightPhase {
  if (hour >= DAWN_START_HOUR && hour < DAY_START_HOUR) {
    return 'dawn';
  }
  if (hour >= DAY_START_HOUR && hour < DUSK_START_HOUR) {
    return 'daytime';
  }
  if (hour >= DUSK_START_HOUR && hour < NIGHT_START_HOUR) {
    return 'dusk';
  }
  return 'nighttime';
}
