import { moistureStateOf } from '@/domain/simulation/constants';
import type { SimulationRules } from '@/domain/simulation/rules';
import { MOISTURE_STATE_LABELS, type MoistureState } from '@/domain/simulation/types';

/**
 * Soil moisture progression: absorption, drainage and saturation.
 *
 * Moisture is stored in the terrain moisture plane (0–255). These helpers
 * return bounded values; the step pipeline writes them back.
 */

export function absorbIntoMoisture(
  moisture: number,
  absorbedWater: number,
  rules: SimulationRules,
): number {
  const next = moisture + absorbedWater * rules.soilAbsorptionPerTick;
  return Math.max(0, Math.min(255, next));
}

export interface DrainResult {
  moisture: number;
  /** Moisture moved below the root zone; an explicit modeled sink. */
  drained: number;
}

export function drainMoisture(
  moisture: number,
  substrate: number,
  rules: SimulationRules,
): DrainResult {
  if (moisture <= rules.fieldCapacity) {
    return { moisture, drained: 0 };
  }
  const factor = rules.drainageFactor[substrate] ?? 1;
  const drained = Math.min(moisture - rules.fieldCapacity, rules.drainageRate * factor);
  return { moisture: moisture - drained, drained };
}

/** Submerged soil is saturated; water above a tile keeps its soil wet. */
export function saturateUnderWater(
  moisture: number,
  water: number,
  rules: SimulationRules,
): number {
  return water > 0 ? Math.max(moisture, rules.submergedMoisture) : moisture;
}

export function moistureStateOfValue(value: number): MoistureState {
  return moistureStateOf(value);
}

export function moistureLabel(value: number): string {
  return MOISTURE_STATE_LABELS[moistureStateOf(value)];
}
