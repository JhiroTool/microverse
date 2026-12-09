import { ORGANISM_SPECIES_LIST, getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismState } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import { TICKS_PER_DAY, TICKS_PER_HOUR } from '@/domain/simulation/constants';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getSpecies as getPlantSpecies, SPECIES_LIST } from '@/domain/vegetation/species';
import type { VegetationSpeciesId, VegetationState } from '@/domain/vegetation/types';

import type {
  EnvironmentalMetrics,
  MetricId,
  OrganismMetrics,
  ResourceMetrics,
  VegetationMetrics,
  WorldMetrics,
} from '@/domain/analytics/types';

/** Pure current-state measurement. Never mutates or consumes simulation RNG. */

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function ratioPct(numerator: number, denominator: number): number {
  if (!(denominator > 0)) {
    return 0;
  }
  return (numerator / denominator) * 100;
}

function meanPct(sum: number, count: number): number | null {
  if (count <= 0) {
    return null;
  }
  return (sum / count) * 100;
}

function planeTotal(plane: Uint8Array): number {
  let total = 0;
  for (let index = 0; index < plane.length; index += 1) {
    total += plane[index] ?? 0;
  }
  return total;
}

export function shannonDiversity(populations: readonly number[]): number {
  let total = 0;
  for (const population of populations) {
    if (Number.isFinite(population) && population > 0) {
      total += population;
    }
  }
  if (total <= 0) {
    return 0;
  }
  let index = 0;
  for (const population of populations) {
    if (!Number.isFinite(population) || population <= 0) {
      continue;
    }
    const proportion = population / total;
    index -= proportion * Math.log(proportion);
  }
  return Number.isFinite(index) ? index : 0;
}

export function computeEnvironmentalMetrics(
  grid: TerrainGrid,
  simulation: WorldSimulation,
): EnvironmentalMetrics {
  let wetTiles = 0;
  let waterDepth = 0;
  let moisture = 0;
  let nutrients = 0;
  let organic = 0;
  let snowTiles = 0;
  let snowDepth = 0;
  let iceTiles = 0;
  let liquidHabitatTiles = 0;
  const tiles = grid.width * grid.height;
  const environment = simulation.environment;

  for (let index = 0; index < tiles; index += 1) {
    const tileWater = grid.water[index] ?? 0;
    if (tileWater > 0) {
      wetTiles += 1;
    }
    if (tileWater >= 60) {
      liquidHabitatTiles += 1;
    }
    const tileSnow = environment?.snow[index] ?? 0;
    if (tileSnow > 0) {
      snowTiles += 1;
      snowDepth += tileSnow;
    }
    if ((environment?.ice[index] ?? 0) > 0) {
      iceTiles += 1;
    }
    waterDepth += tileWater;
    moisture += grid.moisture[index] ?? 0;
    nutrients += grid.fertility[index] ?? 0;
  }

  return {
    temperatureC: Number(finite(simulation.temperature).toFixed(3)),
    humidityPct: finite(simulation.humidity * 100),
    sunlightPct: finite(simulation.sunlight * 100),
    rainfallPct: finite(simulation.rainfallIntensity * 100),
    waterCoveragePct: ratioPct(wetTiles, tiles),
    meanWaterLevel: tiles === 0 ? 0 : waterDepth / tiles,
    meanSoilMoisture: tiles === 0 ? 0 : moisture / tiles,
    meanSoilNutrients: tiles === 0 ? 0 : nutrients / tiles,
    meanOrganicMatter: tiles === 0 ? 0 : organic / tiles,
    snowCoveragePct: ratioPct(snowTiles, tiles),
    meanSnowLevel: tiles === 0 ? 0 : snowDepth / tiles,
    frozenWaterCoveragePct: ratioPct(iceTiles, tiles),
    availableLiquidHabitatPct: ratioPct(liquidHabitatTiles, tiles),
    seasonId: environment?.seasonId ?? 'not_applicable',
    weather: simulation.weather,
    activeEvents: environment?.events.length ?? 0,
  };
}

export function computeVegetationMetrics(vegetation: VegetationState): VegetationMetrics {
  const tiles = vegetation.width * vegetation.height;
  let living = 0;
  let deadRecords = 0;
  let healthSum = 0;
  let biomass = 0;
  let mature = 0;
  let stressed = 0;
  const species = new Set<VegetationSpeciesId>();
  const populations: VegetationMetrics['populations'] = {};

  for (const entity of vegetation.entities) {
    if (entity.dead) {
      deadRecords += 1;
      continue;
    }
    living += 1;
    populations[entity.speciesId] = (populations[entity.speciesId] ?? 0) + 1;
    healthSum += Math.max(0, Math.min(1, entity.health));
    biomass += Math.max(0, entity.biomass);
    stressed += entity.stressTicks > 0 ? 1 : 0;
    species.add(entity.speciesId);
    if (entity.growth >= getPlantSpecies(entity.speciesId).matureGrowth) {
      mature += 1;
    }
  }

  return {
    living,
    deadRecords,
    coveragePct: ratioPct(living, tiles),
    speciesRichness: species.size,
    averageHealthPct: meanPct(healthSum, living),
    totalBiomass: biomass,
    mature,
    stressed,
    populations,
  };
}

export function computeOrganismMetrics(organisms: OrganismState): OrganismMetrics {
  let living = 0;
  let healthSum = 0;
  let energySum = 0;
  let hungerSum = 0;
  let hungry = 0;
  let stressed = 0;
  let immature = 0;
  const populations: OrganismMetrics['populations'] = {};
  const species = new Set<string>();

  for (const entity of organisms.entities) {
    if (entity.dead) {
      continue;
    }
    living += 1;
    healthSum += Math.max(0, Math.min(1, entity.health));
    energySum += Math.max(0, Math.min(1, entity.energy));
    hungerSum += Math.max(0, Math.min(1, entity.hunger));
    hungry += entity.hunger >= 0.75 ? 1 : 0;
    stressed += entity.stressTicks > 0 ? 1 : 0;
    const definition = getOrganismSpecies(entity.speciesId);
    immature += entity.ageTicks < definition.maturityTicks ? 1 : 0;
    populations[entity.speciesId] = (populations[entity.speciesId] ?? 0) + 1;
    species.add(entity.speciesId);
  }

  return {
    living,
    speciesRichness: species.size,
    averageHealthPct: meanPct(healthSum, living),
    averageEnergyPct: meanPct(energySum, living),
    averageHungerPct: meanPct(hungerSum, living),
    criticallyHungry: hungry,
    stressed,
    immature,
    populations,
  };
}

export function computeResourceMetrics(
  grid: TerrainGrid,
  vegetation: VegetationState,
  organisms: OrganismState,
): ResourceMetrics {
  let aquaticTiles = 0;
  for (let index = 0; index < grid.water.length; index += 1) {
    if ((grid.water[index] ?? 0) > 0) {
      aquaticTiles += 1;
    }
  }

  let floweringPlants = 0;
  for (const entity of vegetation.entities) {
    if (entity.dead) {
      continue;
    }
    const species = getPlantSpecies(entity.speciesId);
    if (species.category === 'flower' && entity.growth >= species.matureGrowth) {
      floweringPlants += 1;
    }
  }

  return {
    totalNectar: planeTotal(organisms.nectar),
    totalAquaticFood: planeTotal(organisms.aquaticFood),
    totalOrganicMatter: planeTotal(vegetation.organicMatter),
    aquaticTiles,
    floweringPlants,
  };
}

export function computeWorldMetrics(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
): WorldMetrics {
  const environmental = computeEnvironmentalMetrics(grid, simulation);
  const vegetationMetrics = computeVegetationMetrics(vegetation);
  const organismMetrics = computeOrganismMetrics(organisms);
  const resources = computeResourceMetrics(grid, vegetation, organisms);

  const plantCounts = SPECIES_LIST.map((species) => {
    let count = 0;
    for (const entity of vegetation.entities) {
      if (!entity.dead && entity.speciesId === species.id) {
        count += 1;
      }
    }
    return count;
  });
  const organismCounts = ORGANISM_SPECIES_LIST.map(
    (species) => organismMetrics.populations[species.id] ?? 0,
  );

  const tick = Math.max(0, simulation.tick);
  return {
    tick,
    simulatedDay: Math.floor(tick / TICKS_PER_DAY) + 1,
    simulatedHour: Math.floor((tick % TICKS_PER_DAY) / TICKS_PER_HOUR),
    worldRevision: simulation.revision,
    simulationRulesVersion: simulation.rulesVersion,
    environmental: {
      ...environmental,
      meanOrganicMatter: resources.totalOrganicMatter / Math.max(1, grid.width * grid.height),
    },
    vegetation: vegetationMetrics,
    organisms: organismMetrics,
    resources,
    vegetationSpeciesRichness: vegetationMetrics.speciesRichness,
    organismSpeciesRichness: organismMetrics.speciesRichness,
    combinedSpeciesRichness:
      vegetationMetrics.speciesRichness + organismMetrics.speciesRichness,
    shannonVegetation: shannonDiversity(plantCounts),
    shannonOrganisms: shannonDiversity(organismCounts),
  };
}

export function metricValue(metrics: WorldMetrics, metric: MetricId): number {
  switch (metric) {
    case 'temperature':
      return metrics.environmental.temperatureC;
    case 'humidity':
      return metrics.environmental.humidityPct;
    case 'sunlight':
      return metrics.environmental.sunlightPct;
    case 'rainfall':
      return metrics.environmental.rainfallPct;
    case 'waterCoverage':
      return metrics.environmental.waterCoveragePct;
    case 'waterLevel':
      return metrics.environmental.meanWaterLevel;
    case 'soilMoisture':
      return metrics.environmental.meanSoilMoisture;
    case 'soilNutrients':
      return metrics.environmental.meanSoilNutrients;
    case 'organicMatter':
      return metrics.resources.totalOrganicMatter;
    case 'plantPopulation':
      return metrics.vegetation.living;
    case 'organismPopulation':
      return metrics.organisms.living;
    case 'plantHealth':
      return metrics.vegetation.averageHealthPct ?? Number.NaN;
    case 'organismHealth':
      return metrics.organisms.averageHealthPct ?? Number.NaN;
    case 'plantBiomass':
      return metrics.vegetation.totalBiomass;
    case 'nectar':
      return metrics.resources.totalNectar;
    case 'aquaticFood':
      return metrics.resources.totalAquaticFood;
    case 'snowCoverage':
      return metrics.environmental.snowCoveragePct ?? 0;
    case 'frozenWater':
      return metrics.environmental.frozenWaterCoveragePct ?? 0;
    case 'liquidHabitat':
      return metrics.environmental.availableLiquidHabitatPct ?? 0;
    default:
      return Number.NaN;
  }
}
