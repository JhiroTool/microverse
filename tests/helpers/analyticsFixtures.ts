import type {
  EnvironmentalMetrics,
  OrganismMetrics,
  ResourceMetrics,
  VegetationMetrics,
  WorldMetrics,
} from '@/domain/analytics/types';
import type { OrganismEntity, OrganismState } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createTerrainGrid } from '@/domain/terrain/grid';
import type { TerrainGrid } from '@/domain/terrain/types';
import {
  createEmptyOrganisms,
} from '@/domain/organisms/types';
import {
  createEmptyVegetation,
  type VegetationEntity,
  type VegetationState,
} from '@/domain/vegetation/types';

export interface MetricsOverrides {
  tick?: number;
  simulatedDay?: number;
  simulatedHour?: number;
  worldRevision?: number;
  environmental?: Partial<EnvironmentalMetrics>;
  vegetation?: Partial<VegetationMetrics>;
  organisms?: Partial<OrganismMetrics>;
  resources?: Partial<ResourceMetrics>;
}

export function makeMetrics(overrides: MetricsOverrides = {}): WorldMetrics {
  const environmental: EnvironmentalMetrics = {
    temperatureC: 18,
    humidityPct: 60,
    sunlightPct: 50,
    rainfallPct: 0,
    waterCoveragePct: 10,
    meanWaterLevel: 12,
    meanSoilMoisture: 140,
    meanSoilNutrients: 120,
    meanOrganicMatter: 30,
    ...overrides.environmental,
  };
  const vegetation: VegetationMetrics = {
    living: 10,
    deadRecords: 0,
    coveragePct: 20,
    speciesRichness: 2,
    averageHealthPct: 80,
    totalBiomass: 40,
    mature: 4,
    stressed: 1,
    populations: { grass: 6, wildflower: 4 },
    ...overrides.vegetation,
  };
  const organisms: OrganismMetrics = {
    living: 6,
    speciesRichness: 2,
    averageHealthPct: 75,
    averageEnergyPct: 70,
    averageHungerPct: 30,
    criticallyHungry: 1,
    stressed: 1,
    immature: 2,
    populations: { earthworm: 4, bee: 2 },
    ...overrides.organisms,
  };
  const resources: ResourceMetrics = {
    totalNectar: 200,
    totalAquaticFood: 80,
    totalOrganicMatter: 300,
    aquaticTiles: 8,
    floweringPlants: 2,
    ...overrides.resources,
  };

  return {
    tick: overrides.tick ?? 36,
    simulatedDay: overrides.simulatedDay ?? 1,
    simulatedHour: overrides.simulatedHour ?? 6,
    worldRevision: overrides.worldRevision ?? 1,
    simulationRulesVersion: 1,
    environmental,
    vegetation,
    organisms,
    resources,
    vegetationSpeciesRichness: vegetation.speciesRichness,
    organismSpeciesRichness: organisms.speciesRichness,
    combinedSpeciesRichness: vegetation.speciesRichness + organisms.speciesRichness,
    shannonVegetation: 0.67,
    shannonOrganisms: 0.64,
  };
}

export function makeSimulation(tick = 0): WorldSimulation {
  const simulation = createInitialSimulation({
    seed: 42,
    initialTemperature: 18,
    initialHumidity: 60,
    biomeId: 'temperate_forest',
  });
  return {
    ...simulation,
    tick,
    revision: Math.max(1, simulation.revision),
    status: 'paused',
    temperature: 18,
    humidity: 0.6,
    sunlight: 0.5,
    rainfallIntensity: 0,
  };
}

export function plant(
  speciesId: VegetationEntity['speciesId'],
  overrides: Partial<VegetationEntity> = {},
): VegetationEntity {
  return {
    id: 1,
    speciesId,
    x: 1,
    y: 1,
    birthTick: 0,
    ageTicks: 12,
    stage: 'mature',
    growth: 0.8,
    health: 0.8,
    biomass: 0.4,
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastReproTick: null,
    pollinated: false,
    dead: false,
    ...overrides,
  };
}

export function organism(
  speciesId: OrganismEntity['speciesId'],
  overrides: Partial<OrganismEntity> = {},
): OrganismEntity {
  return {
    id: 1,
    speciesId,
    x: 2,
    y: 2,
    prevX: 2,
    prevY: 2,
    birthTick: 0,
    ageTicks: 12,
    health: 0.8,
    hunger: 0.2,
    energy: 0.7,
    hydration: 0.8,
    behavior: 'idle',
    targetKind: null,
    targetX: null,
    targetY: null,
    targetEntityId: null,
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastMoveTick: 0,
    lastFeedTick: 0,
    lastBehaviorTick: 0,
    dead: false,
    deathCause: null,
    carcass: 1,
    ...overrides,
  };
}

export interface FixtureWorld {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export function makeWorld(tick = 36): FixtureWorld {
  const grid = createTerrainGrid(8, 8);
  grid.moisture.fill(140);
  grid.fertility.fill(120);
  grid.water.fill(0);
  const vegetation = createEmptyVegetation(8, 8);
  vegetation.initialized = true;
  const organisms = createEmptyOrganisms(8, 8);
  organisms.initialized = true;
  return {
    grid,
    simulation: makeSimulation(tick),
    vegetation,
    organisms,
  };
}
