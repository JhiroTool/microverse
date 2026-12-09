import { create } from 'zustand';

import { copyTerrainChunks } from '@/database/repositories/terrainRepository';
import { copyVegetationState } from '@/database/repositories/vegetationRepository';
import { copyOrganismState } from '@/database/repositories/organismRepository';
import {
  deleteAllWorlds,
  deleteWorld,
  getWorld,
  insertWorld,
  listWorlds,
  renameWorld,
  touchWorldOpened,
} from '@/database/repositories/worldsRepository';
import {
  defaultGoalState,
  startGoalState,
  type GoalId,
} from '@/domain/challenges/types';
import { cloneSimulation } from '@/domain/simulation/types';
import { defaultProgressionState } from '@/domain/progression/types';
import { WORLD_NAME_MAX_LENGTH } from '@/domain/world/constants';
import { buildCopyName } from '@/domain/world/naming';
import {
  WORLD_SCHEMA_VERSION,
  defaultGenerationState,
  defaultSimulationState,
  hasTerrain,
  type World,
  type WorldConfig,
} from '@/domain/world/types';
import { validateWorldConfig, validateWorldName } from '@/domain/world/validation';
import { generateTerrainForWorld } from '@/services/worldGenerationService';
import { createLocalId } from '@/utils/random';
import { useAppStore } from '@/store/appStore';

export type WorldsStatus = 'idle' | 'loading' | 'ready' | 'error';

interface WorldsState {
  worlds: World[];
  status: WorldsStatus;
  error: string | null;
  load: (options?: { force?: boolean }) => Promise<void>;
  create: (config: WorldConfig, goalId?: GoalId | null) => Promise<World>;
  generate: (id: string) => Promise<World>;
  applyWorld: (world: World) => void;
  rename: (id: string, name: string) => Promise<World>;
  duplicate: (id: string) => Promise<World>;
  remove: (id: string) => Promise<void>;
  removeAll: () => Promise<number>;
  markOpened: (id: string) => Promise<void>;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

function sortByActivity(worlds: readonly World[]): World[] {
  return [...worlds].sort((left, right) => right.updatedAt - left.updatedAt);
}

async function resolveWorld(id: string): Promise<World> {
  const cached = useWorldsStore.getState().worlds.find((world) => world.id === id);
  if (cached) {
    return cached;
  }
  const stored = await getWorld(id);
  if (!stored) {
    throw new Error('That world no longer exists.');
  }
  return stored;
}

export const useWorldsStore = create<WorldsState>((set, get) => ({
  worlds: [],
  status: 'idle',
  error: null,

  load: async (options) => {
    const { status } = get();
    if (status === 'loading') {
      return;
    }
    if (status === 'ready' && options?.force !== true) {
      return;
    }

    set({ status: 'loading', error: null });
    try {
      const worlds = await listWorlds();
      set({ worlds, status: 'ready', error: null });
    } catch (error) {
      set({ status: 'error', error: messageOf(error, 'Your worlds could not be read.') });
    }
  },

  create: async (config, goalId) => {
    const validation = validateWorldConfig(config);
    if (!validation.ok) {
      throw new Error(validation.issues[0]?.message ?? 'This world configuration is not valid.');
    }

    const now = Date.now();
    const settings = useAppStore.getState().settings;
    const world: World = {
      ...validation.value,
      ...defaultGenerationState(),
      ...defaultSimulationState(),
      id: createLocalId(),
      lifecycleStatus: 'configured',
      schemaVersion: WORLD_SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
      progression: {
        ...defaultProgressionState(now),
        enabled: settings.offlineDefaultEnabled,
        rate: settings.offlineDefaultRate,
        maxHours: settings.offlineDefaultMaxHours,
        allowWhilePaused: settings.offlineAllowPaused,
      },
      goal: goalId ? startGoalState(goalId) : defaultGoalState(),
    };

    await insertWorld(world);
    set((state) => ({ worlds: sortByActivity([world, ...state.worlds]), error: null }));
    return world;
  },

  generate: async (id) => {
    const world = await resolveWorld(id);
    if (hasTerrain(world)) {
      return world;
    }

    const generated = await generateTerrainForWorld(world);
    set((state) => ({
      worlds: sortByActivity(
        state.worlds.some((entry) => entry.id === generated.id)
          ? state.worlds.map((entry) => (entry.id === generated.id ? generated : entry))
          : [generated, ...state.worlds],
      ),
      error: null,
    }));
    return generated;
  },

  applyWorld: (world) => {
    set((state) => ({
      worlds: sortByActivity(
        state.worlds.some((entry) => entry.id === world.id)
          ? state.worlds.map((entry) => (entry.id === world.id ? world : entry))
          : [world, ...state.worlds],
      ),
    }));
  },

  rename: async (id, name) => {
    const validation = validateWorldName(name);
    if (!validation.ok) {
      throw new Error(validation.issues[0]?.message ?? 'That name cannot be used.');
    }

    const now = Date.now();
    const changes = await renameWorld(id, validation.value, now);
    if (changes === 0) {
      throw new Error('That world no longer exists.');
    }

    const current = get().worlds.find((world) => world.id === id);
    if (!current) {
      throw new Error('That world no longer exists.');
    }
    const renamed: World = { ...current, name: validation.value, updatedAt: now };
    set((state) => ({
      worlds: sortByActivity(state.worlds.map((world) => (world.id === id ? renamed : world))),
    }));
    return renamed;
  },

  duplicate: async (id) => {
    const source = await resolveWorld(id);

    const now = Date.now();
    const copy: World = {
      ...source,
      id: createLocalId(),
      name: buildCopyName(source.name, WORLD_NAME_MAX_LENGTH),
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
      // Deep copy: the duplicate must never share mutable state with its source.
      simulation: source.simulation ? cloneSimulation(source.simulation) : null,
      simulationLoadState: source.simulationLoadState,
      progression: { ...source.progression, accountedThrough: now },
      // A copy of a challenge world starts as a free sandbox.
      goal: defaultGoalState(),
    };

    await insertWorld(copy);

    // Terrain is copied, never regenerated: the duplicate must preserve edits
    // and stay independent of the original's chunks.
    if (hasTerrain(source)) {
      try {
        const copied = await copyTerrainChunks(copy.id, source.id, copy.terrainRevision, now);
        if (copied === 0) {
          throw new Error('Terrain could not be copied.');
        }
        await copyVegetationState(copy.id, source.id);
        await copyOrganismState(copy.id, source.id);
      } catch (error) {
        await deleteWorld(copy.id).catch(() => undefined);
        throw error;
      }
    }

    set((state) => ({ worlds: sortByActivity([copy, ...state.worlds]) }));
    return copy;
  },

  remove: async (id) => {
    const changes = await deleteWorld(id);
    if (changes === 0) {
      throw new Error('That world no longer exists.');
    }
    set((state) => ({ worlds: state.worlds.filter((world) => world.id !== id) }));
  },

  removeAll: async () => {
    const changes = await deleteAllWorlds();
    set({ worlds: [], status: 'ready' });
    return changes;
  },

  markOpened: async (id) => {
    const openedAt = Date.now();
    await touchWorldOpened(id, openedAt);
    set((state) => ({
      worlds: state.worlds.map((world) =>
        world.id === id ? { ...world, lastOpenedAt: openedAt } : world,
      ),
    }));
  },
}));
