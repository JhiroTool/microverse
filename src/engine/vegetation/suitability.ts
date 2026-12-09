import type { SpeciesDefinition, SpeciesRange } from '@/domain/vegetation/species';
import type {
  VegetationEntity,
  VegetationState,
  VegetationStressReason,
} from '@/domain/vegetation/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { TerrainType } from '@/domain/terrain/types';

/**
 * Environmental suitability.
 *
 * Each factor is normalized 0–1. Growth uses the *minimum* of the factors, so
 * excellent sunlight can never compensate for a fatal lack of water. Health
 * uses the same limiting factor plus explicit stress reasons.
 *
 * The plant reads the environment produced by the tick's environmental step
 * (post-evaporation moisture, current sunlight and temperature).
 */

export interface VegetationSuitability {
  water: number;
  sunlight: number;
  temperature: number;
  nutrient: number;
  terrain: number;
  /** Lowest of the factors; the effective growth ceiling. */
  limiting: number;
  daylight: boolean;
  effectiveSunlight: number;
  flooded: boolean;
  reasons: VegetationStressReason[];
}

const NIGHT_SUNLIGHT = 0.02;
const TERRESTRIAL_FLOOD_DEPTH = 40;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function rangeSuitability(value: number, range: SpeciesRange, preferred: SpeciesRange): number {
  if (value < range.min || value > range.max) {
    return 0;
  }
  if (value >= preferred.min && value <= preferred.max) {
    return 1;
  }
  if (value < preferred.min) {
    const span = preferred.min - range.min;
    return span <= 0 ? 1 : clamp01((value - range.min) / span);
  }
  const span = range.max - preferred.max;
  return span <= 0 ? 1 : clamp01((range.max - value) / span);
}

export function effectiveSunlightAt(
  state: VegetationState,
  index: number,
  simulation: WorldSimulation,
): number {
  const shade = state.shade[index] ?? 0;
  const snow = simulation.environment?.snow[index] ?? 0;
  // Snow cover reduces the light reaching leaves without changing the global
  // day/night cycle. Ice is handled through the water-availability terms.
  return clamp01(simulation.sunlight * (1 - shade / 255) * (1 - (snow / 255) * 0.65));
}

export function evaluateSuitability(
  entity: VegetationEntity,
  state: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  species: SpeciesDefinition,
): VegetationSuitability {
  const index = entity.y * state.width + entity.x;
  const substrate = grid.substrate[index] ?? TerrainType.Grass;
  const moisture = grid.moisture[index] ?? 0;
  const water = grid.water[index] ?? 0;

  const terrainCompatible = species.compatibleSubstrates.includes(substrate);
  const aquaticOk = !species.aquatic || water >= species.minWaterDepth;
  const flooded = !species.aquatic && water > TERRESTRIAL_FLOOD_DEPTH;
  const terrain = terrainCompatible && aquaticOk ? 1 : 0;

  let waterFactor: number;
  if (species.aquatic) {
    waterFactor = rangeSuitability(
      water,
      { min: species.minWaterDepth, max: 255 },
      { min: Math.max(species.minWaterDepth, 90), max: 255 },
    );
  } else {
    waterFactor = rangeSuitability(moisture, species.moistureRange, species.preferredMoisture);
  }
  if (flooded) {
    waterFactor = Math.min(waterFactor, 0.05);
  }

  const effectiveSunlight = effectiveSunlightAt(state, index, simulation);
  const daylight = simulation.sunlight > NIGHT_SUNLIGHT;
  const sunlight = daylight
    ? rangeSuitability(
        effectiveSunlight,
        species.sunlightRange,
        species.preferredSunlight,
      )
    : 0.6;

  const temperature = rangeSuitability(
    simulation.temperature,
    species.temperatureRange,
    {
      min: species.temperatureRange.min + 3,
      max: species.temperatureRange.max - 3,
    },
  );

  const nutrientNeed = Math.max(18, species.nutrientRequirement * 190);
  const nutrient = clamp01((state.nutrients[index] ?? 0) / nutrientNeed);

  const reasons: VegetationStressReason[] = [];
  if (waterFactor < 0.35) {
    reasons.push('water');
  }
  if (flooded) {
    reasons.push('flooding');
  }
  if (temperature < 0.35) {
    reasons.push(simulation.temperature < 0 ? 'cold' : 'heat');
  }
  if (daylight && sunlight < 0.35) {
    reasons.push('sunlight');
  }
  if (nutrient < 0.35) {
    reasons.push('nutrients');
  }
  if (terrain === 0) {
    reasons.push('terrain');
  }
  if (
    entity.ageTicks >= species.maxLifespanTicks * species.agingAgeFraction &&
    entity.stage !== 'dead'
  ) {
    reasons.push('aging');
  }

  const limiting = Math.min(waterFactor, temperature, nutrient, terrain, daylight ? sunlight : 1);

  return {
    water: waterFactor,
    sunlight,
    temperature,
    nutrient,
    terrain,
    limiting,
    daylight,
    effectiveSunlight,
    flooded,
    reasons,
  };
}
