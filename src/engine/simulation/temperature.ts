import type { SimulationRules } from '@/domain/simulation/rules';

/**
 * Ambient temperature.
 *
 * The baseline is a user target; sunlight adds warmth, night removes it and
 * rain cools the air. The current temperature approaches the target with
 * thermal inertia, capped per tick, so it never jumps when sunlight changes.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function targetTemperatureFor(
  baselineTemperature: number,
  sunlight: number,
  rainfallIntensity: number,
  rules: SimulationRules,
): number {
  const target =
    baselineTemperature +
    sunlight * rules.temperatureDayGain -
    (1 - sunlight) * rules.temperatureNightDrop -
    rainfallIntensity * rules.rainfallCooling;

  return clamp(target, rules.minTemperature, rules.maxTemperature);
}

export function advanceTemperature(
  current: number,
  target: number,
  rules: SimulationRules,
): number {
  const approach = (target - current) * rules.thermalInertia;
  const delta = clamp(approach, -rules.maxTemperatureStep, rules.maxTemperatureStep);
  return roundTo(clamp(current + delta, rules.minTemperature, rules.maxTemperature), 2);
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
