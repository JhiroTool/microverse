import { describe, expect, it, vi } from 'vitest';

import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { createSimulationBuffers } from '@/engine/simulation/step';
import { processCatchUp } from '@/engine/offline/catchUp';
import { decodeVegetation, encodeVegetation } from '@/engine/vegetation/codec';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { buildWorldArchive, decodeWorldArchive } from '@/services/worldArchiveService';

vi.mock('@/database/client', () => ({
  getDatabase: async () => {
    throw new Error('No database in performance test.');
  },
}));

describe('phase 07 workload measurements', () => {
  it('measures catch-up and archive construction on a 64 x 64 world', async () => {
    const started = performance.now();
    const { grid } = generateTerrain({
      seed: 42,
      width: 64,
      height: 64,
      biomeId: 'temperate_forest',
      waterCoveragePercent: 22,
      vegetationDensityPercent: 55,
      humidityPercent: 62,
      temperatureCelsius: 18,
    });
    const simulation = createInitialSimulation({
      seed: 42,
      initialTemperature: 18,
      initialHumidity: 62,
      biomeId: 'temperate_forest',
    });
    let vegetation = createInitialVegetation({
      grid,
      simulation,
      densityPercent: 55,
      seed: 42,
    });
    const seeded = createInitialOrganisms({
      grid,
      vegetation,
      simulation,
      diversity: 'balanced',
      seed: 991,
    });
    vegetation = seeded.vegetation;

    const heapBefore = process.memoryUsage().heapUsed;
    const catchUpStart = performance.now();
    const result = await processCatchUp({
      grid,
      simulation,
      vegetation,
      organisms: seeded.organisms,
      buffers: createSimulationBuffers(64, 64),
      rules: TEMPERATE_FOREST_SIMULATION,
      requestedTicks: 1152,
      batchSize: 32,
    });
    const catchUpMs = performance.now() - catchUpStart;
    const heapAfter = process.memoryUsage().heapUsed;
    if (result.status !== 'complete') {
      console.info('catch-up failure:', result.error);
    }
    expect(result.status).toBe('complete');

    try {
      decodeVegetation(encodeVegetation(result.vegetation), 64, 64);
    } catch (error) {
      console.info('vegetation codec failure:', error instanceof Error ? error.message : error);
    }

    const archiveStart = performance.now();
    const archive = buildWorldArchive(
      {
        name: 'Performance world',
        biomeId: 'temperate_forest',
        seed: 42,
        width: 64,
        height: 64,
        initialTemperature: 18,
        initialHumidity: 62,
        initialWaterCoverage: 22,
        initialVegetationDensity: 55,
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
    const archiveMs = performance.now() - archiveStart;
    const archiveJson = JSON.stringify(archive);
    const archiveChars = archiveJson.length;
    const importStart = performance.now();
    let decoded;
    try {
      decoded = decodeWorldArchive(archiveJson);
    } catch (error) {
      console.info('archive decode failure:', error instanceof Error ? error.message : error);
      throw error;
    }
    const importMs = performance.now() - importStart;

    console.info(
      JSON.stringify({
        totalSetupMs: Math.round(performance.now() - started),
        catchUpTicks: result.completedTicks,
        catchUpMs: Math.round(catchUpMs),
        msPerTick: Number((catchUpMs / 1152).toFixed(2)),
        heapDeltaMb: Number(((heapAfter - heapBefore) / 1024 / 1024).toFixed(1)),
        plantsBefore: result.summary.plantsBefore,
        plantsAfter: result.summary.plantsAfter,
        organismsBefore: result.summary.organismsBefore,
        organismsAfter: result.summary.organismsAfter,
        archiveBuildMs: Math.round(archiveMs),
        archiveImportMs: Math.round(importMs),
        archiveBytes: archiveChars,
        importVerifiedTick: decoded.simulation.tick,
      }),
    );
    expect(archiveChars).toBeGreaterThan(0);
  }, 120_000);
});
