import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runMigrations } from '@/database/migrations';
import { saveWorldSnapshot } from '@/database/repositories/simulationRepository';
import { createSnapshot, restoreSnapshot } from '@/database/repositories/snapshotRepository';
import { getWorld } from '@/database/repositories/worldsRepository';
import { goalElapsedTicks, startGoalState } from '@/domain/challenges/types';
import { createEmptyOrganisms } from '@/domain/organisms/types';
import { realMsForTicks } from '@/domain/progression/types';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { TEMPERATE_FOREST_SIMULATION as rules } from '@/domain/simulation/rules';
import { createTerrainGrid } from '@/domain/terrain/grid';
import { createEmptyVegetation } from '@/domain/vegetation/types';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { evaluatePendingProgression, runOfflineProgression } from '@/services/progressionService';
import { createWorldAutosave } from '@/services/worldPersistenceService';

import { requireValue } from '../helpers/requireValue';
import { createTestDatabase, WORLD_INSERT, type TestDatabase } from '../helpers/sqlite';

let database: TestDatabase;
vi.mock('@/database/client', () => ({ getDatabase: async () => database }));
vi.mock('@/services/worldSnapshotService', () => ({
  createRecoveryCheckpoint: async () => undefined,
  createSafetySnapshot: async () => undefined,
}));

async function fixture() {
  const grid = createTerrainGrid(24, 24);
  const simulation = createInitialSimulation({ seed: 42, initialTemperature: 18, initialHumidity: 60, biomeId: 'temperate_forest' });
  const vegetation = createEmptyVegetation(24, 24, 42);
  const organisms = createEmptyOrganisms(24, 24, 42);
  const goal = startGoalState('rich_ground');
  simulation.tick = goal.startedTick + 3 * TICKS_PER_DAY - 4;
  await database.runAsync(
    'UPDATE worlds SET generation_version = 1, goal_id = ?, goal_started_tick = ? WHERE id = ?;',
    [goal.goalId, goal.startedTick, 'world'],
  );
  const world = requireValue(await getWorld('world'));
  const progression = { ...world.progression, enabled: true, accountedThrough: 1000 };
  const now = 1000 + realMsForTicks(64, progression);
  return { grid, simulation, vegetation, organisms, world: { ...world, progression }, now, rules, safetySnapshots: false };
}

beforeEach(async () => {
  database = createTestDatabase();
  await runMigrations(database as unknown as Parameters<typeof runMigrations>[0]);
  await database.runAsync(WORLD_INSERT, ['world', 'Test world']);
});

afterEach(() => database.raw.close());

describe('Studio world persistence', () => {
  it('persists a skipped absence even when no ticks ran', async () => {
    const options = await fixture();
    const result = await runOfflineProgression({ ...options, shouldCancel: () => true, getCancelBehavior: () => 'skip' });

    expect(result).toMatchObject({ saved: true, completedTicks: 0, remainingTicks: 0 });
    expect((await getWorld('world'))?.progression).toMatchObject({ accountedThrough: options.now, remainder: 0 });
  });

  it.each(['keep', 'skip'] as const)('honors a %s choice made after a batch starts', async (chosenBehavior) => {
    const options = await fixture();
    let behavior: 'keep' | 'skip' = 'keep';
    let cancelled = false;
    const result = await runOfflineProgression({
      ...options,
      shouldCancel: () => cancelled,
      getCancelBehavior: () => behavior,
      onProgress: () => {
        behavior = chosenBehavior;
        cancelled = true;
      },
    });

    expect(result).toMatchObject({ saved: true, completedTicks: 32 });
    const queued = chosenBehavior === 'keep' ? 32 : 0;
    expect(result.remainingTicks).toBe(queued);
    expect(evaluatePendingProgression(result.world, options.now).elapsed.simulatedTicks).toBe(queued);
    const persisted = requireValue(await getWorld('world'));
    expect(persisted.progression.remainder).toBe(queued);
    expect(persisted.goal).toMatchObject({ status: 'lost', completedTick: options.simulation.tick + 4 });
  });

  it('surfaces a rejected stale save without replacing the committed world', async () => {
    const options = await fixture();
    await saveWorldSnapshot({
      ...options,
      worldId: options.world.id,
      terrainRevision: 1,
      simulation: { ...options.simulation, revision: 8 },
      previewRevision: 1,
      preview: null,
      updatedAt: 2000,
    });
    const onSaved = vi.fn();
    const onError = vi.fn();
    const autosave = createWorldAutosave({
      world: options.world,
      grid: options.grid,
      getSimulation: () => options.simulation,
      getVegetation: () => options.vegetation,
      getOrganisms: () => options.organisms,
      callbacks: { onStatus: vi.fn(), onSaved, onError },
    });
    autosave.requestSimulationSave();

    expect(await autosave.flush()).toBe(false);
    expect(autosave.getStatus()).toBe('error');
    expect(onSaved).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect((await getWorld('world'))?.simulation?.revision).toBe(8);
  });

  it('preserves the active goal clock when an older snapshot is restored', async () => {
    const options = await fixture();
    const save = {
      ...options,
      worldId: options.world.id,
      terrainRevision: 1,
      previewRevision: 1,
      preview: null,
      updatedAt: 2000,
    };
    await saveWorldSnapshot({ ...save, simulation: { ...options.simulation, tick: 36, revision: 2 } });
    const world = requireValue(await getWorld('world'));
    await createSnapshot({ world, snapshotId: 'early', name: 'Early', description: '', type: 'manual', createdAt: 2100 });
    await saveWorldSnapshot({ ...save, updatedAt: 2200, simulation: { ...options.simulation, revision: 3 } });
    const elapsed = goalElapsedTicks(world.goal, options.simulation.tick);

    await restoreSnapshot('early', 2300);

    const restored = requireValue(await getWorld('world'));
    expect(restored.simulation?.tick).toBe(36);
    expect(goalElapsedTicks(restored.goal, 36)).toBe(elapsed);
    expect(restored.goal.status).toBe('active');
  });
});
