import { getOrganismSpeciesOrNull } from '@/domain/organisms/species';
import { getSpeciesOrNull } from '@/domain/vegetation/species';
import type { OrganismSpeciesId } from '@/domain/organisms/types';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';

import {
  ANALYTICS_SCHEMA_VERSION,
  type AnalyticsEventKind,
  type SpeciesCategory,
  type SpeciesMetricValues,
  type WorldMetrics,
} from './types';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function percentage(value: unknown): number | null {
  const number = finite(value);
  if (number === null || number < 0 || number > 100) {
    return null;
  }
  return number;
}

function nullablePercentage(value: unknown): number | null | undefined {
  if (value === null) {
    return null;
  }
  const number = percentage(value);
  return number === null ? undefined : number;
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return record(value);
}

/** Validates a persisted metrics object. Returns null for corrupt records. */
export function parseWorldMetrics(value: unknown): WorldMetrics | null {
  const root = readRecord(value);
  if (!root) {
    return null;
  }
  const environmental = readRecord(root.environmental);
  const vegetation = readRecord(root.vegetation);
  const organisms = readRecord(root.organisms);
  const resources = readRecord(root.resources);
  if (!environmental || !vegetation || !organisms || !resources) {
    return null;
  }

  const tick = nonNegativeInteger(root.tick);
  const day = nonNegativeInteger(root.simulatedDay);
  const hour = nonNegativeInteger(root.simulatedHour);
  const revision = nonNegativeInteger(root.worldRevision);
  const rules = nonNegativeInteger(root.simulationRulesVersion);
  if (tick === null || day === null || hour === null || revision === null || rules === null) {
    return null;
  }
  if (hour > 23) {
    return null;
  }

  const envNumbers = {
    temperatureC: finite(environmental.temperatureC),
    humidityPct: percentage(environmental.humidityPct),
    sunlightPct: percentage(environmental.sunlightPct),
    rainfallPct: percentage(environmental.rainfallPct),
    waterCoveragePct: percentage(environmental.waterCoveragePct),
    meanWaterLevel: finite(environmental.meanWaterLevel),
    meanSoilMoisture: finite(environmental.meanSoilMoisture),
    meanSoilNutrients: finite(environmental.meanSoilNutrients),
    meanOrganicMatter: finite(environmental.meanOrganicMatter),
  };
  if (Object.values(envNumbers).some((entry) => entry === null)) {
    return null;
  }

  const plantLiving = nonNegativeInteger(vegetation.living);
  const plantDead = nonNegativeInteger(vegetation.deadRecords);
  const plantCoverage = percentage(vegetation.coveragePct);
  const plantSpecies = nonNegativeInteger(vegetation.speciesRichness);
  const plantHealth = nullablePercentage(vegetation.averageHealthPct);
  const plantBiomass = finite(vegetation.totalBiomass);
  const mature = nonNegativeInteger(vegetation.mature);
  const stressed = nonNegativeInteger(vegetation.stressed);
  const plantPopulationsRaw = readRecord(vegetation.populations);
  if (!plantPopulationsRaw) {
    return null;
  }
  const plantPopulations: WorldMetrics['vegetation']['populations'] = {};
  for (const [speciesId, count] of Object.entries(plantPopulationsRaw)) {
    if (!getSpeciesOrNull(speciesId)) {
      return null;
    }
    const parsed = nonNegativeInteger(count);
    if (parsed === null) {
      return null;
    }
    plantPopulations[speciesId as VegetationSpeciesId] = parsed;
  }
  if (
    plantLiving === null ||
    plantDead === null ||
    plantCoverage === null ||
    plantSpecies === null ||
    plantHealth === undefined ||
    plantBiomass === null ||
    mature === null ||
    stressed === null
  ) {
    return null;
  }

  const organismLiving = nonNegativeInteger(organisms.living);
  const organismSpecies = nonNegativeInteger(organisms.speciesRichness);
  const organismHealth = nullablePercentage(organisms.averageHealthPct);
  const organismEnergy = nullablePercentage(organisms.averageEnergyPct);
  const organismHunger = nullablePercentage(organisms.averageHungerPct);
  const hungry = nonNegativeInteger(organisms.criticallyHungry);
  const organismStressed = nonNegativeInteger(organisms.stressed);
  const immature = nonNegativeInteger(organisms.immature);
  if (
    organismLiving === null ||
    organismSpecies === null ||
    organismHealth === undefined ||
    organismEnergy === undefined ||
    organismHunger === undefined ||
    hungry === null ||
    organismStressed === null ||
    immature === null
  ) {
    return null;
  }
  const populationsRaw = readRecord(organisms.populations);
  if (!populationsRaw) {
    return null;
  }
  const populations: WorldMetrics['organisms']['populations'] = {};
  for (const [speciesId, count] of Object.entries(populationsRaw)) {
    if (!getOrganismSpeciesOrNull(speciesId)) {
      return null;
    }
    const parsed = nonNegativeInteger(count);
    if (parsed === null) {
      return null;
    }
    populations[speciesId as OrganismSpeciesId] = parsed;
  }

  const totalNectar = finite(resources.totalNectar);
  const totalAquaticFood = finite(resources.totalAquaticFood);
  const totalOrganic = finite(resources.totalOrganicMatter);
  const aquaticTiles = nonNegativeInteger(resources.aquaticTiles);
  const flowering = nonNegativeInteger(resources.floweringPlants);
  const plantRichness = nonNegativeInteger(root.vegetationSpeciesRichness);
  const organismRichness = nonNegativeInteger(root.organismSpeciesRichness);
  const combined = nonNegativeInteger(root.combinedSpeciesRichness);
  const shannonPlants = finite(root.shannonVegetation);
  const shannonOrganisms = finite(root.shannonOrganisms);
  if (
    totalNectar === null ||
    totalAquaticFood === null ||
    totalOrganic === null ||
    aquaticTiles === null ||
    flowering === null ||
    plantRichness === null ||
    organismRichness === null ||
    combined === null ||
    shannonPlants === null ||
    shannonOrganisms === null ||
    shannonPlants < 0 ||
    shannonOrganisms < 0
  ) {
    return null;
  }

  return {
    tick,
    simulatedDay: day,
    simulatedHour: hour,
    worldRevision: revision,
    simulationRulesVersion: rules,
    environmental: {
      temperatureC: envNumbers.temperatureC as number,
      humidityPct: envNumbers.humidityPct as number,
      sunlightPct: envNumbers.sunlightPct as number,
      rainfallPct: envNumbers.rainfallPct as number,
      waterCoveragePct: envNumbers.waterCoveragePct as number,
      meanWaterLevel: envNumbers.meanWaterLevel as number,
      meanSoilMoisture: envNumbers.meanSoilMoisture as number,
      meanSoilNutrients: envNumbers.meanSoilNutrients as number,
      meanOrganicMatter: envNumbers.meanOrganicMatter as number,
      ...(typeof environmental.snowCoveragePct === 'number'
        ? { snowCoveragePct: percentage(environmental.snowCoveragePct) ?? 0 }
        : {}),
      ...(typeof environmental.meanSnowLevel === 'number'
        ? { meanSnowLevel: finite(environmental.meanSnowLevel) ?? 0 }
        : {}),
      ...(typeof environmental.frozenWaterCoveragePct === 'number'
        ? { frozenWaterCoveragePct: percentage(environmental.frozenWaterCoveragePct) ?? 0 }
        : {}),
      ...(typeof environmental.availableLiquidHabitatPct === 'number'
        ? { availableLiquidHabitatPct: percentage(environmental.availableLiquidHabitatPct) ?? 0 }
        : {}),
      ...(typeof environmental.seasonId === 'string'
        ? { seasonId: environmental.seasonId }
        : {}),
      ...(typeof environmental.weather === 'string'
        ? { weather: environmental.weather }
        : {}),
      ...(typeof environmental.activeEvents === 'number'
        ? { activeEvents: nonNegativeInteger(environmental.activeEvents) ?? 0 }
        : {}),
    },
    vegetation: {
      living: plantLiving,
      deadRecords: plantDead,
      coveragePct: plantCoverage,
      speciesRichness: plantSpecies,
      averageHealthPct: plantHealth,
      totalBiomass: plantBiomass,
      mature,
      stressed,
      populations: plantPopulations,
    },
    organisms: {
      living: organismLiving,
      speciesRichness: organismSpecies,
      averageHealthPct: organismHealth,
      averageEnergyPct: organismEnergy,
      averageHungerPct: organismHunger,
      criticallyHungry: hungry,
      stressed: organismStressed,
      immature,
      populations,
    },
    resources: {
      totalNectar,
      totalAquaticFood,
      totalOrganicMatter: totalOrganic,
      aquaticTiles,
      floweringPlants: flowering,
    },
    vegetationSpeciesRichness: plantRichness,
    organismSpeciesRichness: organismRichness,
    combinedSpeciesRichness: combined,
    shannonVegetation: shannonPlants,
    shannonOrganisms,
  };
}

export function parseSpeciesMetric(
  value: unknown,
): SpeciesMetricValues | null {
  const raw = readRecord(value);
  if (!raw) {
    return null;
  }
  if (raw.category !== 'vegetation' && raw.category !== 'organism') {
    return null;
  }
  if (typeof raw.speciesId !== 'string') {
    return null;
  }
  if (
    raw.category === 'vegetation' &&
    !getSpeciesOrNull(raw.speciesId)
  ) {
    return null;
  }
  if (
    raw.category === 'organism' &&
    !getOrganismSpeciesOrNull(raw.speciesId)
  ) {
    return null;
  }
  const population = nonNegativeInteger(raw.population);
  const births = nonNegativeInteger(raw.births);
  const naturalDeaths = nonNegativeInteger(raw.naturalDeaths);
  const predationDeaths = nonNegativeInteger(raw.predationDeaths);
  const introductions = nonNegativeInteger(raw.introductions);
  const removals = nonNegativeInteger(raw.removals);
  const health = nullablePercentage(raw.averageHealthPct);
  const biomass = finite(raw.totalBiomass);
  const dead = nonNegativeInteger(raw.deadRecords);
  if (
    population === null ||
    births === null ||
    naturalDeaths === null ||
    predationDeaths === null ||
    introductions === null ||
    removals === null ||
    health === undefined ||
    biomass === null ||
    biomass < 0 ||
    dead === null
  ) {
    return null;
  }
  return {
    category: raw.category as SpeciesCategory,
    speciesId: raw.speciesId as SpeciesMetricValues['speciesId'],
    population,
    births,
    naturalDeaths,
    predationDeaths,
    introductions,
    removals,
    averageHealthPct: health,
    totalBiomass: biomass,
    deadRecords: dead,
  };
}

export function isAnalyticsEventKind(value: unknown): value is AnalyticsEventKind {
  return (
    typeof value === 'string' &&
    [
      'plant_birth',
      'plant_death',
      'plant_introduced',
      'plant_removed',
      'organism_birth',
      'organism_death',
      'organism_introduced',
      'organism_removed',
      'predation',
      'pollination',
      'vegetation_damage',
      'species_extinct',
      'rain_change',
      'weather_change',
      'season_change',
      'environmental_event_started',
      'environmental_event_ended',
      'temperature_change',
      'snapshot_created',
      'snapshot_restored',
      'offline_completed',
      'offline_interrupted',
      'offline_skipped',
      'history_purged',
    ].includes(value)
  );
}

export function isSupportedAnalyticsSchema(version: unknown): boolean {
  return version === ANALYTICS_SCHEMA_VERSION;
}

export function isVegetationSpecies(value: string): value is VegetationSpeciesId {
  return getSpeciesOrNull(value) !== null;
}
