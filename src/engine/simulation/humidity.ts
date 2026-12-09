import type { SimulationRules } from '@/domain/simulation/rules';
import type { SimulationControls } from '@/domain/simulation/types';

/**
 * Atmospheric humidity.
 *
 * Humidity is normalized 0–1. The target blends the user's humidity target,
 * active rain, average soil moisture and the evaporation actually observed
 * this tick; the current value moves toward it at a bounded rate, which keeps
 * the feedback loop stable.
 */

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function humidityTargetFor(
  controls: SimulationControls,
  rainfallIntensity: number,
  averageMoisture: number,
  averageEvaporation: number,
  rules: SimulationRules,
): number {
  const moistureNorm = clamp01(averageMoisture / 255);
  const evaporationNorm = clamp01(averageEvaporation / Math.max(1, rules.surfaceEvaporationDepth));

  const target =
    rules.humidityBase +
    rules.humidityTargetWeight * clamp01(controls.humidityTarget) +
    rules.humidityRainWeight * clamp01(rainfallIntensity) +
    rules.humidityEvaporationWeight * evaporationNorm +
    rules.humidityMoistureWeight * moistureNorm;

  return clamp01(target);
}

export function stepHumidity(
  current: number,
  target: number,
  rules: SimulationRules,
): number {
  const delta = Math.max(
    -rules.humidityFallPerTick,
    Math.min(rules.humidityRisePerTick, target - current),
  );
  return roundTo(clamp01(current + delta), 4);
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
