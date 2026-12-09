import { setWorldLifecycleStatus } from '@/database/repositories/worldsRepository';
import { writeGeneratedTerrain } from '@/database/repositories/terrainRepository';
import { findSizePreset } from '@/domain/world/constants';
import { hasTerrain, type World } from '@/domain/world/types';
import { SIMULATION_SCHEMA_VERSION } from '@/domain/simulation/types';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { buildPreviewCells, serializePreview } from '@/engine/generation/preview';

/**
 * World generation service.
 *
 * Generation itself is a pure engine call; this service owns the *lifecycle*:
 * it persists metadata first (the caller stores the world), marks the world
 * `generating`, writes validated terrain transactionally, and marks it `ready`.
 * A failure preserves the configuration and marks the world
 * `generation_failed` so it can be retried.
 */

export class WorldGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorldGenerationError';
  }
}

export interface GenerationProgress {
  stage: 'preparing' | 'generating' | 'saving';
}

export interface GenerateOptions {
  onProgress?: (progress: GenerationProgress) => void;
}

export async function generateTerrainForWorld(
  world: World,
  options: GenerateOptions = {},
): Promise<World> {
  if (hasTerrain(world)) {
    return world;
  }

  const preset = findSizePreset(world.width, world.height);
  if (!preset) {
    throw new WorldGenerationError(
      'This world’s dimensions are not supported by the current generator.',
    );
  }

  options.onProgress?.({ stage: 'preparing' });
  await setWorldLifecycleStatus(world.id, 'generating', Date.now());

  try {
    options.onProgress?.({ stage: 'generating' });
    const result = generateTerrain({
      seed: world.seed,
      width: world.width,
      height: world.height,
      biomeId: world.biomeId,
      waterCoveragePercent: world.initialWaterCoverage,
      vegetationDensityPercent: world.initialVegetationDensity,
      humidityPercent: world.initialHumidity,
      temperatureCelsius: world.initialTemperature,
    });

    options.onProgress?.({ stage: 'saving' });
    const generatedAt = Date.now();
    const baseSimulation = createInitialSimulation(world);
    const simulation = {
      ...baseSimulation,
      biomeId: world.biomeId,
      environment: createInitialEnvironment({
        biomeId: world.biomeId,
        seed: world.seed,
        tick: baseSimulation.tick,
        grid: result.grid,
      }),
      savedAt: generatedAt,
    };
    const preview = serializePreview(buildPreviewCells(result.grid));

    await writeGeneratedTerrain({
      world,
      grid: result.grid,
      generationVersion: result.generationVersion,
      generatedAt,
      preview,
      simulation,
    });

    return {
      ...world,
      lifecycleStatus: 'ready',
      generationVersion: result.generationVersion,
      terrainRevision: world.terrainRevision + 1,
      generatedAt,
      preview,
      previewRevision: world.previewRevision + 1,
      updatedAt: generatedAt,
      simulationSchemaVersion: SIMULATION_SCHEMA_VERSION,
      simulation,
      simulationLoadState: 'ok',
    };
  } catch (error) {
    await setWorldLifecycleStatus(world.id, 'generation_failed', Date.now()).catch(() => undefined);
    if (error instanceof WorldGenerationError) {
      throw error;
    }
    throw new WorldGenerationError(
      'This world could not be generated. Its configuration is unchanged, so you can try again.',
    );
  }
}

/**
 * Returns a world with terrain, generating it if the world is still configured
 * (Phase 01 world) or previously failed.
 */
export async function ensureWorldTerrain(
  world: World,
  options: GenerateOptions = {},
): Promise<World> {
  if (hasTerrain(world)) {
    return world;
  }
  if (world.lifecycleStatus === 'generating') {
    throw new WorldGenerationError('This world is still generating.');
  }
  return generateTerrainForWorld(world, options);
}
