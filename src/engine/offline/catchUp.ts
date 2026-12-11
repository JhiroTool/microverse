import type { OrganismState } from '@/domain/organisms/types';
import { cloneOrganisms, refreshOrganismDerived } from '@/domain/organisms/types';
import { cloneSimulation, type WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { cloneTerrainGrid } from '@/domain/terrain/grid';
import {
  BIOLOGICAL_INTERVAL_TICKS,
  cloneVegetation,
  refreshVegetationDerived,
  type VegetationState,
} from '@/domain/vegetation/types';
import type { SimulationRules } from '@/domain/simulation/rules';
import { validateSimulation } from '@/domain/simulation/validation';
import { validateVegetation } from '@/domain/vegetation/validation';
import { validateOrganisms } from '@/domain/organisms/validation';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import { stepSimulation, type SimulationBuffers } from '@/engine/simulation/step';
import { stepVegetation } from '@/engine/vegetation/biology';
import { stepOrganisms } from '@/engine/organisms/step';
import { rebuildShade } from '@/engine/vegetation/shade';
import { CATCH_UP_BATCH_TICKS } from '@/domain/progression/types';
import { ANALYTICS_SAMPLE_INTERVAL_TICKS } from '@/domain/analytics/types';

export interface CatchUpInput {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  buffers: SimulationBuffers;
  rules: SimulationRules;
  requestedTicks: number;
  batchSize?: number;
  shouldCancel?: () => boolean;
  onProgress?: (progress: CatchUpProgress) => void;
  onCheckpoint?: (state: CatchUpResult) => Promise<void> | void;
  onTick?: (simulation: WorldSimulation, vegetation: VegetationState, organisms: OrganismState) => void;
  /** Called at each six-hour analytics boundary, after biology for that tick. */
  onSampleBoundary?: (state: {
    grid: TerrainGrid;
    simulation: WorldSimulation;
    vegetation: VegetationState;
    organisms: OrganismState;
  }) => void;
}

export interface CatchUpProgress {
  completedTicks: number;
  requestedTicks: number;
  remainingTicks: number;
  percent: number;
}

export interface EvolutionSummary {
  ticks: number;
  simulatedDays: number;
  plantsBefore: number;
  plantsAfter: number;
  maturePlantsBefore: number;
  maturePlantsAfter: number;
  organismsBefore: number;
  organismsAfter: number;
  organismBirths: number;
  organismDeaths: number;
  plantBirths: number;
  plantDeaths: number;
  pollinationEvents: number;
  newSpecies: string[];
  locallyExtinctSpecies: string[];
  waterTilesBefore: number;
  waterTilesAfter: number;
  averageMoistureBefore: number;
  averageMoistureAfter: number;
  averageNutrientsBefore: number;
  averageNutrientsAfter: number;
}

export interface CatchUpResult {
  grid: TerrainGrid;
  simulation: WorldSimulation;
  vegetation: VegetationState;
  organisms: OrganismState;
  completedTicks: number;
  remainingTicks: number;
  status: 'complete' | 'cancelled' | 'failed';
  summary: EvolutionSummary;
  error: string | null;
}

function worldMetrics(
  grid: TerrainGrid,
  vegetation: VegetationState,
  organisms: OrganismState,
): {
  mature: number;
  pollinated: number;
  waterTiles: number;
  moisture: number;
  nutrients: number;
  species: Set<string>;
} {
  let mature = 0;
  let pollinated = 0;
  let waterTiles = 0;
  let moisture = 0;
  let nutrients = 0;
  const species = new Set<string>();
  const total = grid.width * grid.height;
  for (let index = 0; index < total; index += 1) {
    if ((grid.water[index] ?? 0) > 0) {
      waterTiles += 1;
    }
    moisture += grid.moisture[index] ?? 0;
    nutrients += vegetation.nutrients[index] ?? 0;
  }
  for (const plant of vegetation.entities) {
    if (plant.dead) {
      continue;
    }
    species.add(`plant:${plant.speciesId}`);
    if (plant.stage === 'mature') {
      mature += 1;
    }
    if (plant.pollinated) {
      pollinated += 1;
    }
  }
  for (const organism of organisms.entities) {
    if (!organism.dead) {
      species.add(`organism:${organism.speciesId}`);
    }
  }
  return {
    mature,
    pollinated,
    waterTiles,
    moisture: total === 0 ? 0 : moisture / total,
    nutrients: total === 0 ? 0 : nutrients / total,
    species,
  };
}

function buildSummary(
  beforeGrid: TerrainGrid,
  beforeVegetation: VegetationState,
  beforeOrganisms: OrganismState,
  afterGrid: TerrainGrid,
  afterVegetation: VegetationState,
  afterOrganisms: OrganismState,
  ticks: number,
): EvolutionSummary {
  const before = worldMetrics(beforeGrid, beforeVegetation, beforeOrganisms);
  const after = worldMetrics(afterGrid, afterVegetation, afterOrganisms);
  const locallyExtinct = [...before.species].filter((species) => !after.species.has(species));
  const newSpecies = [...after.species].filter((species) => !before.species.has(species));
  return {
    ticks,
    simulatedDays: ticks / 144,
    plantsBefore: beforeVegetation.stats.living,
    plantsAfter: afterVegetation.stats.living,
    maturePlantsBefore: before.mature,
    maturePlantsAfter: after.mature,
    organismsBefore: beforeOrganisms.stats.living,
    organismsAfter: afterOrganisms.stats.living,
    organismBirths: Math.max(
      0,
      afterOrganisms.stats.births - beforeOrganisms.stats.births,
    ),
    organismDeaths: Math.max(
      0,
      afterOrganisms.stats.deaths - beforeOrganisms.stats.deaths,
    ),
    plantBirths: Math.max(0, afterVegetation.stats.living - beforeVegetation.stats.living),
    plantDeaths: Math.max(0, afterVegetation.stats.dead - beforeVegetation.stats.dead),
    pollinationEvents: Math.max(
      0,
      after.pollinated - before.pollinated,
    ),
    newSpecies,
    locallyExtinctSpecies: locallyExtinct,
    waterTilesBefore: before.waterTiles,
    waterTilesAfter: after.waterTiles,
    averageMoistureBefore: before.moisture,
    averageMoistureAfter: after.moisture,
    averageNutrientsBefore: before.nutrients,
    averageNutrientsAfter: after.nutrients,
  };
}

function snapshot(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  vegetation: VegetationState,
  organisms: OrganismState,
  completedTicks: number,
  requestedTicks: number,
  status: CatchUpResult['status'],
  summary: EvolutionSummary,
  error: string | null,
): CatchUpResult {
  return {
    grid,
    simulation,
    vegetation,
    organisms,
    completedTicks,
    remainingTicks: Math.max(0, requestedTicks - completedTicks),
    status,
    summary,
    error,
  };
}

/**
 * Runs the real fixed-step engine in bounded batches. It clones its inputs so
 * a failure never exposes a half-advanced ecosystem; the caller commits the
 * returned state in one transaction.
 */
export async function processCatchUp(input: CatchUpInput): Promise<CatchUpResult> {
  const requestedTicks = Math.max(0, Math.floor(input.requestedTicks));
  const grid = cloneTerrainGrid(input.grid);
  const simulation = cloneSimulation(input.simulation);
  let vegetation = cloneVegetation(input.vegetation);
  let organisms = cloneOrganisms(input.organisms);
  const beforeGrid = cloneTerrainGrid(input.grid);
  const beforeVegetation = cloneVegetation(input.vegetation);
  const beforeOrganisms = cloneOrganisms(input.organisms);
  const batchSize = Math.max(1, Math.floor(input.batchSize ?? CATCH_UP_BATCH_TICKS));
  let completed = 0;
  const emptySummary = (): EvolutionSummary =>
    buildSummary(
      beforeGrid,
      beforeVegetation,
      beforeOrganisms,
      grid,
      vegetation,
      organisms,
      0,
    );

  if (requestedTicks === 0) {
    return snapshot(grid, simulation, vegetation, organisms, 0, 0, 'complete', emptySummary(), null);
  }

  let next = simulation;
  try {
    while (completed < requestedTicks) {
      if (input.shouldCancel?.()) {
        input.onProgress?.({
          completedTicks: completed,
          requestedTicks,
          remainingTicks: requestedTicks - completed,
          percent: requestedTicks === 0 ? 100 : (completed / requestedTicks) * 100,
        });
        return snapshot(
          grid,
          next,
          vegetation,
          organisms,
          completed,
          requestedTicks,
          'cancelled',
          buildSummary(
            beforeGrid,
            beforeVegetation,
            beforeOrganisms,
            grid,
            vegetation,
            organisms,
            completed,
          ),
          null,
        );
      }

      const batchEnd = Math.min(requestedTicks, completed + batchSize);
      for (; completed < batchEnd; completed += 1) {
        const outcome = stepSimulation({
          simulation: next,
          grid,
          buffers: input.buffers,
          rules: input.rules,
        });
        next = outcome.simulation;

        if (next.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
          const biological = stepVegetation(vegetation, grid, next);
          vegetation = biological.state;
          if (organisms.entities.length > 0) {
            const ecological = stepOrganisms(organisms, vegetation, grid, next);
            organisms = ecological.organisms;
            vegetation = ecological.vegetation;
          }
        }
        input.onTick?.(next, vegetation, organisms);
        if (next.tick % ANALYTICS_SAMPLE_INTERVAL_TICKS === 0) {
          input.onSampleBoundary?.({ grid, simulation: next, vegetation, organisms });
        }
      }

      refreshVegetationDerived(vegetation);
      rebuildShade(vegetation);
      refreshOrganismDerived(organisms);

      const terrainValidation = validateTerrainGrid(grid);
      const validationError =
        validateSimulation(next, input.rules) ??
        (terrainValidation.ok ? null : terrainValidation.reason) ??
        validateVegetation(vegetation) ??
        validateOrganisms(organisms);
      if (validationError) {
        throw new Error(validationError);
      }

      input.onProgress?.({
        completedTicks: completed,
        requestedTicks,
        remainingTicks: requestedTicks - completed,
        percent: (completed / requestedTicks) * 100,
      });

      if (input.onCheckpoint) {
        await input.onCheckpoint(
          snapshot(
            grid,
            next,
            vegetation,
            organisms,
            completed,
            requestedTicks,
            'cancelled',
            buildSummary(
              beforeGrid,
              beforeVegetation,
              beforeOrganisms,
              grid,
              vegetation,
              organisms,
              completed,
            ),
            null,
          ),
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return snapshot(
      grid,
      next,
      vegetation,
      organisms,
      completed,
      requestedTicks,
      'complete',
      buildSummary(
        beforeGrid,
        beforeVegetation,
        beforeOrganisms,
        grid,
        vegetation,
        organisms,
        completed,
      ),
      null,
    );
  } catch (error) {
    return snapshot(
      grid,
      next,
      vegetation,
      organisms,
      completed,
      requestedTicks,
      'failed',
      buildSummary(
        beforeGrid,
        beforeVegetation,
        beforeOrganisms,
        grid,
        vegetation,
        organisms,
        completed,
      ),
      error instanceof Error ? error.message : 'Offline evolution failed.',
    );
  }
}
