import { beforeEach, describe, expect, it, vi } from 'vitest';

import { encodeVegetation } from '@/engine/vegetation/codec';
import { encodeOrganisms } from '@/engine/organisms/codec';
import { applyOrganismCommand } from '@/engine/organisms/commands';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createEmptyVegetation } from '@/domain/vegetation/types';
import { createEmptyOrganisms } from '@/domain/organisms/types';
import { applyVegetationCommand } from '@/engine/vegetation/commands';
import { generateTerrain } from '@/engine/generation/generateTerrain';

import { saveWorldSnapshot } from '@/database/repositories/simulationRepository';

const captured: { sql: string; params: unknown[] }[] = [];

interface FakeDatabase {
  withExclusiveTransactionAsync(work: (transaction: FakeDatabase) => Promise<void>): Promise<void>;
  getFirstAsync(): Promise<{
    lifecycle_status: string;
    terrain_revision: number;
    simulation_revision: number;
    vegetation_revision: number;
    organism_revision: number;
  }>;
  runAsync(sql: string, params: unknown[]): Promise<{ changes: number; lastInsertRowId: number }>;
}

const fakeDatabase: FakeDatabase = {
  withExclusiveTransactionAsync: async (work) => {
    await work(fakeDatabase);
  },
  getFirstAsync: async () => ({
    lifecycle_status: 'ready',
    terrain_revision: 0,
    simulation_revision: 0,
    vegetation_revision: 0,
    organism_revision: 0,
  }),
  runAsync: async (sql: string, params: unknown[]) => {
    captured.push({ sql, params });
    return { changes: 1, lastInsertRowId: 0 };
  },
};

vi.mock('@/database/client', () => ({
  getDatabase: async () => fakeDatabase,
}));

describe('combined world snapshot', () => {
  beforeEach(() => {
    captured.length = 0;
  });

  it('writes terrain, environment, vegetation and organisms in one statement', async () => {
    const { grid } = generateTerrain({
      seed: 71,
      width: 24,
      height: 24,
      biomeId: 'temperate_forest',
      waterCoveragePercent: 8,
      vegetationDensityPercent: 30,
      humidityPercent: 60,
      temperatureCelsius: 20,
    });
    let simulation = createInitialSimulation({
      seed: 71,
      initialTemperature: 20,
      initialHumidity: 60,
      biomeId: 'temperate_forest',
    });
    simulation = { ...simulation, status: 'paused', revision: 4 };

    let vegetation = createEmptyVegetation(24, 24, 71);
    vegetation.initialized = true;
    vegetation.revision = 2;
    const planted = applyVegetationCommand(vegetation, grid, simulation, {
      type: 'Plant',
      speciesId: 'grass',
      x: 6,
      y: 6,
    });
    expect(planted.ok).toBe(true);
    if (!planted.ok) {
      return;
    }
    vegetation = planted.state;
    let organisms = createEmptyOrganisms(24, 24, 71);
    organisms.initialized = true;
    organisms.revision = 1;
    const introduced = applyOrganismCommand(organisms, vegetation, grid, simulation, {
      type: 'Introduce',
      speciesId: 'earthworm',
      x: 6,
      y: 6,
    });
    expect(introduced.ok).toBe(true);
    if (!introduced.ok) {
      return;
    }
    organisms = introduced.state;
    vegetation = introduced.vegetation;

    await saveWorldSnapshot({
      worldId: 'world-a',
      grid,
      terrainRevision: 3,
      simulation,
      vegetation,
      organisms,
      updatedAt: 1234,
      preview: null,
      previewRevision: 0,
      progression: {
        enabled: true,
        rate: 'natural',
        maxHours: 8,
        allowWhilePaused: false,
        accountedThrough: 1234,
        remainder: 0.25,
        lastSummary: null,
        manuallyPaused: false,
      },
    });

    const update = captured.find((entry) => entry.sql.includes('vegetation_state'));
    expect(update).toBeDefined();
    if (!update) {
      return;
    }
    expect(update.sql).toContain('vegetation_revision');
    expect(update.sql).toContain('progression_accounted_through');
    // Policy changes have their own writer; a stale autosave must not revert them.
    expect(update.sql).not.toContain('offline_enabled');
    expect(update.params).toContain(1234);
    expect(update.params).toContain(0.25);
    expect(update.params).toContain(organisms.stats.living);
    const encodedOrganisms = encodeOrganisms(organisms);
    const organismDocument = update.params.find(
      (param) => param === JSON.stringify(organisms) ||
        (typeof param === 'string' && param.includes('"entities"')),
    );
    expect(typeof organismDocument).toBe('string');
    expect(organismDocument).toContain('"speciesId":"earthworm"');
    expect(organismDocument).not.toContain('Map');
    expect(encodedOrganisms.length).toBeGreaterThan(0);
    const encoded = encodeVegetation(vegetation);
    const bytes = update.params.find(
      (param) => param instanceof Uint8Array && param.length === encoded.length,
    );
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(JSON.stringify(Array.from(bytes as Uint8Array))).toBe(
      JSON.stringify(Array.from(encoded)),
    );
  });
});
