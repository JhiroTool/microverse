import type { SimulationRules } from '@/domain/simulation/rules';

/**
 * Surface-water accounting.
 *
 * Water accumulates on a tile only up to the surface capacity; anything above
 * it leaves through the modeled drainage boundary (a documented sink). Values
 * are never negative and never exceed the stored range.
 */

export interface SurfaceWaterResult {
  water: number;
  /** Water depth removed through the drainage boundary sink. */
  drained: number;
}

export function limitSurfaceWater(water: number, rules: SimulationRules): SurfaceWaterResult {
  const bounded = Math.max(0, water);
  if (bounded <= rules.surfaceWaterCapacity) {
    return { water: bounded, drained: 0 };
  }
  return {
    water: rules.surfaceWaterCapacity,
    drained: bounded - rules.surfaceWaterCapacity,
  };
}

export function evaporateSurfaceWater(
  water: number,
  potential: number,
  rules: SimulationRules,
): number {
  const available = Math.max(0, water);
  return Math.max(0, available - Math.min(available, potential * rules.surfaceEvaporationDepth));
}

export function addRainToSurfaceWater(water: number, rainDepth: number): number {
  return Math.max(0, water) + Math.max(0, rainDepth);
}
