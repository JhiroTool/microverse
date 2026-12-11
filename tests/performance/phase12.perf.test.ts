import { describe, expect, it, vi } from 'vitest';

import { getBiome } from '@/domain/biomes';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { getSimulationRules } from '@/domain/simulation/rules';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createSimulationBuffers } from '@/engine/simulation/step';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { processCatchUp } from '@/engine/offline/catchUp';
import { buildWorldArchive, decodeWorldArchive } from '@/services/worldArchiveService';

vi.mock('@/database/client', () => ({
  getDatabase: async () => {
    throw new Error('No database in performance test.');
  },
}));

const SIZE = 64;
const TICKS = TICKS_PER_DAY * 30;

function buildWorld(seed: number) {
  const biomeId = 'temperate_forest' as const;
  const profile = getBiome(biomeId).environment;
  const { grid } = generateTerrain({
    seed,
    width: SIZE,
    height: SIZE,
    biomeId,
    waterCoveragePercent: profile.climate.defaultWaterCoveragePct,
    vegetationDensityPercent: profile.climate.defaultVegetationDensityPct,
    humidityPercent: profile.climate.defaultHumidityPct,
    temperatureCelsius: profile.climate.defaultTemperatureC,
  });
  const base = createInitialSimulation({
    seed,
    initialTemperature: profile.climate.defaultTemperatureC,
    initialHumidity: profile.climate.defaultHumidityPct,
    biomeId,
  });
  const simulation = {
    ...base,
    biomeId,
    environment: createInitialEnvironment({ biomeId, seed, tick: 0, grid }),
  };
  const vegetation = createInitialVegetation({
    grid,
    simulation,
    densityPercent: profile.climate.defaultVegetationDensityPct,
    seed,
  });
  const seeded = createInitialOrganisms({
    grid,
    vegetation,
    simulation,
    diversity: 'balanced',
    seed,
  });
  return { grid, simulation, vegetation: seeded.vegetation, organisms: seeded.organisms };
}

describe('phase 12 workload measurements', () => {
  it('measures 30 simulated days on the largest supported world', async () => {
    const state = buildWorld(424242);
    const start = performance.now();
    const result = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: getSimulationRules('temperate_forest'),
      requestedTicks: TICKS,
      batchSize: 16,
    });
    const catchUpMs = performance.now() - start;
    expect(result.status).toBe('complete');
    expect(result.completedTicks).toBe(TICKS);

    const archiveStart = performance.now();
    const archive = buildWorldArchive(
      {
        name: 'Phase 12 performance',
        biomeId: 'temperate_forest',
        seed: 424242,
        width: SIZE,
        height: SIZE,
        initialTemperature: 16,
        initialHumidity: 62,
        initialWaterCoverage: 18,
        initialVegetationDensity: 34,
        initialBiodiversity: 'balanced',
      },
      result.grid,
      result.simulation,
      result.vegetation,
      result.organisms,
      {
        generationVersion: 1,
        terrainRevision: 1,
        preview: null,
        previewRevision: 1,
        generatedAt: 1,
      },
    );
    const archiveJson = JSON.stringify(archive);
    const archiveMs = performance.now() - archiveStart;
    const importStart = performance.now();
    const imported = decodeWorldArchive(archiveJson);
    const importMs = performance.now() - importStart;
    expect(imported.simulation.tick).toBe(result.simulation.tick);

    expect(Number.isFinite(result.simulation.temperature)).toBe(true);
    expect(Number.isFinite(result.simulation.humidity)).toBe(true);
    expect(imported.vegetation.stats.living).toBe(result.vegetation.stats.living);
    expect(imported.organisms.stats.living).toBe(result.organisms.stats.living);

    console.info(
      JSON.stringify({
        world: `${SIZE}x${SIZE}`,
        simulatedDays: 30,
        ticks: TICKS,
        catchUpMs: Math.round(catchUpMs),
        msPerTick: Number((catchUpMs / TICKS).toFixed(2)),
        plantsBefore: state.vegetation.stats.living,
        plantsAfter: result.vegetation.stats.living,
        organismsBefore: state.organisms.stats.living,
        organismsAfter: result.organisms.stats.living,
        archiveBuildMs: Math.round(archiveMs),
        archiveImportMs: Math.round(importMs),
        archiveBytes: archiveJson.length,
        heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      }),
    );
  }, 180_000);

  it('keeps catch-up equivalent across batch sizes', async () => {
    const state = buildWorld(5150);
    const small = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: getSimulationRules('temperate_forest'),
      requestedTicks: 96,
      batchSize: 8,
    });
    const large = await processCatchUp({
      ...state,
      buffers: createSimulationBuffers(SIZE, SIZE),
      rules: getSimulationRules('temperate_forest'),
      requestedTicks: 96,
      batchSize: 48,
    });
    expect(large.simulation).toEqual(small.simulation);
    expect(JSON.stringify(large.vegetation.entities)).toBe(
      JSON.stringify(small.vegetation.entities),
    );
    expect(JSON.stringify(large.organisms.entities)).toBe(
      JSON.stringify(small.organisms.entities),
    );
  }, 60_000);
});
