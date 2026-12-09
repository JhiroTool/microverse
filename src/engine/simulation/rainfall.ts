import type { SimulationRules } from '@/domain/simulation/rules';

/**
 * Rainfall input, infiltration and runoff.
 *
 * A tile absorbs at most `soilAbsorptionDepthPerTick`, scaled by substrate
 * infiltration, retention and remaining soil capacity. Anything beyond that
 * becomes surface water only on low ground (elevation ≤
 * `surfaceWaterElevationMax`, deeper at lower elevations); on higher ground
 * the excess leaves through the simplified runoff boundary sink. This keeps
 * ponds in basins instead of flooding the whole world evenly.
 */

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function rainDepthFor(intensity: number, rules: SimulationRules): number {
  return clamp01(intensity) * rules.rainDepthPerTick;
}

export function infiltrationFor(substrate: number, rules: SimulationRules): number {
  return clamp01(rules.infiltration[substrate] ?? 0.2);
}

export interface RainfallAbsorption {
  /** Water depth absorbed into the soil this tick. */
  absorbedWater: number;
  /** Excess that stays on the surface. */
  surfaceWater: number;
  /** Excess that leaves through the modeled runoff sink. */
  runoffWater: number;
}

export function absorbRainfall(
  moisture: number,
  rainDepth: number,
  substrate: number,
  elevation: number,
  rules: SimulationRules,
): RainfallAbsorption {
  const capacityLeft = clamp01(1 - moisture / 255);
  const retention = clamp01(rules.retention[substrate] ?? 0.5);
  const capacity =
    rules.soilAbsorptionDepthPerTick *
    infiltrationFor(substrate, rules) *
    retention *
    (0.35 + 0.65 * capacityLeft);
  const absorbedWater = Math.min(Math.max(0, rainDepth), Math.max(0, capacity));
  const excess = Math.max(0, rainDepth - absorbedWater);

  const basinRetention =
    elevation > rules.surfaceWaterElevationMax
      ? 0
      : (rules.surfaceWaterElevationMax - elevation + 1) /
        (rules.surfaceWaterElevationMax + 1);
  const surfaceWater = excess * basinRetention;

  return {
    absorbedWater,
    surfaceWater,
    runoffWater: excess - surfaceWater,
  };
}
