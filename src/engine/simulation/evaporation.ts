import type { SimulationRules } from '@/domain/simulation/rules';

/**
 * Evaporation.
 *
 * Potential rises with temperature and sunlight and falls as atmospheric
 * humidity rises. Actual loss is limited by the water/moisture available, so
 * values can never go negative.
 */

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function evaporationPotential(
  temperature: number,
  sunlight: number,
  humidity: number,
): number {
  const humidityGap = clamp01(1 - humidity);
  const temperatureFactor = clamp01((temperature + 5) / 35);
  const lightFactor = 0.25 + 0.75 * clamp01(sunlight);
  return clamp01(humidityGap * temperatureFactor * lightFactor);
}

export function surfaceEvaporation(
  potential: number,
  water: number,
  rules: SimulationRules,
): number {
  return Math.min(Math.max(0, water), clamp01(potential) * rules.surfaceEvaporationDepth);
}

export function soilEvaporation(
  potential: number,
  moisture: number,
  substrate: number,
  rules: SimulationRules,
): number {
  const exposure = rules.soilEvaporationFactor[substrate] ?? 0.5;
  return Math.min(
    Math.max(0, moisture),
    clamp01(potential) * rules.soilEvaporationDepth * exposure,
  );
}
