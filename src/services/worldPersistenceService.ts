import { saveWorldSnapshot } from '@/database/repositories/simulationRepository';
import { AUTOSAVE_DEBOUNCE_MS } from '@/domain/simulation/constants';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { OrganismState } from '@/domain/organisms/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { cloneTerrainGrid } from '@/domain/terrain/grid';
import type { World } from '@/domain/world/types';
import type { WorldProgressionState } from '@/domain/progression/types';
import type { WorldGoalState } from '@/domain/challenges/types';
import { buildPreviewCells, serializePreview } from '@/engine/generation/preview';

/**
 * Autosave for a living world.
 *
 * - terrain edits and simulation progress are written together in one
 *   transactional snapshot, so terrain and environment state always share a
 *   revision history
 * - requests are coalesced into one write per debounce window, never per tile
 *   or per tick
 * - writes are single-flight, and the repository rejects stale revisions
 * - `flush` is exposed for leaving the studio or backgrounding the app
 */

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

export interface AutosaveCallbacks {
  onStatus: (status: SaveStatus) => void;
  onError?: (error: unknown) => void;
  /** `simulationTick` is the tick that was actually committed. */
  onSaved?: (savedAt: number, simulationTick: number, goal?: WorldGoalState) => void;
}

export interface WorldAutosave {
  /** Marks terrain dirty and schedules a combined save. */
  requestSave: () => void;
  /** Schedules a save for simulation progress without bumping terrain revision. */
  requestSimulationSave: () => void;
  /** Writes pending work immediately; resolves true when saved. */
  flush: () => Promise<boolean>;
  /** Stops timers and flushes pending work. */
  dispose: () => Promise<void>;
  getStatus: () => SaveStatus;
  getTerrainRevision: () => number;
  getPreviewRevision: () => number;
}

export interface WorldAutosaveOptions {
  world: World;
  grid: TerrainGrid;
  getSimulation: () => WorldSimulation;
  getVegetation: () => VegetationState;
  getOrganisms: () => OrganismState;
  getProgression?: () => WorldProgressionState;
  getGoal?: () => WorldGoalState;
  callbacks: AutosaveCallbacks;
  debounceMs?: number;
}

export function createWorldAutosave(options: WorldAutosaveOptions): WorldAutosave {
  const { world, grid, getSimulation, getVegetation, getOrganisms, getProgression, callbacks } =
    options;
  const debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;

  let terrainRevision = world.terrainRevision;
  let previewRevision = world.previewRevision;
  let status: SaveStatus = 'saved';
  let pending = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;

  function setStatus(next: SaveStatus): void {
    if (status !== next) {
      status = next;
      callbacks.onStatus(next);
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  async function writeOnce(): Promise<void> {
    const writeTerrainRevision = terrainRevision;
    const writePreviewRevision = previewRevision;
    const savedAt = Date.now();
    pending = false;
    setStatus('saving');

    try {
      // Read live state inside the try: on teardown a getter may briefly be
      // unavailable, which must fail this attempt rather than throw past the
      // save queue.
      const simulation = getSimulation();
      const vegetation = getVegetation();
      const organisms = getOrganisms();
      const goal = options.getGoal?.();
      const savedGrid = cloneTerrainGrid(grid);
      const progression = getProgression?.() ?? {
        ...world.progression,
        accountedThrough: world.progression.accountedThrough ?? savedAt,
      };
      const applied = await saveWorldSnapshot({
        worldId: world.id,
        grid: savedGrid,
        terrainRevision: writeTerrainRevision,
        simulation,
        vegetation,
        organisms,
        updatedAt: savedAt,
        preview: serializePreview(buildPreviewCells(savedGrid)),
        previewRevision: writePreviewRevision,
        progression: {
          ...progression,
          accountedThrough: savedAt,
        },
        goal,
      });
      if (!applied) {
        throw new Error('A newer save exists for this world. Reopen the world to load it.');
      }
      callbacks.onSaved?.(savedAt, simulation.tick, goal);
      setStatus(pending ? 'unsaved' : 'saved');
    } catch (error) {
      // Keep the change pending so the next request or flush retries it.
      pending = true;
      setStatus('error');
      callbacks.onError?.(error);
    }
  }

  async function flush(): Promise<boolean> {
    clearTimer();
    if (disposed) {
      return !pending;
    }
    while (inflight) {
      await inflight;
    }
    // One pass per pending batch. A failed write keeps `pending` for a later
    // retry, but must never spin here (for example while the app is tearing
    // down and live state is no longer available).
    if (pending && !disposed) {
      inflight = writeOnce();
      await inflight;
      inflight = null;
    }
    return status === 'saved';
  }

  function scheduleWrite(): void {
    pending = true;
    setStatus('unsaved');
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, debounceMs);
  }

  function requestSave(): void {
    if (disposed) {
      return;
    }
    terrainRevision += 1;
    previewRevision += 1;
    scheduleWrite();
  }

  function requestSimulationSave(): void {
    if (disposed) {
      return;
    }
    scheduleWrite();
  }

  async function dispose(): Promise<void> {
    clearTimer();
    await flush();
    disposed = true;
  }

  return {
    requestSave,
    requestSimulationSave,
    flush,
    dispose,
    getStatus: () => status,
    getTerrainRevision: () => terrainRevision,
    getPreviewRevision: () => previewRevision,
  };
}
