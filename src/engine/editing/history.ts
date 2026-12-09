import type { OrganismEntity, OrganismState } from '@/domain/organisms/types';
import { cloneOrganisms, refreshOrganismDerived } from '@/domain/organisms/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { cloneTerrainGrid } from '@/domain/terrain/grid';
import type {
  VegetationEntity,
  VegetationState,
  VegetationStats,
} from '@/domain/vegetation/types';
import { cloneVegetation, refreshVegetationDerived } from '@/domain/vegetation/types';
import { rebuildShade } from '@/engine/vegetation/shade';

/**
 * Reversible editing history.
 *
 * Entries store sparse per-tile deltas, not cloned worlds. History is only
 * promised while simulation stays paused at the same tick. Any ecological
 * advancement invalidates it because reversing a terrain edit must not erase
 * later growth, feeding or mortality.
 */

export const MAX_HISTORY_ENTRIES = 30;
export const MAX_HISTORY_BYTES = 2 * 1024 * 1024;

interface GridTilePatch {
  index: number;
  substrate: number;
  elevation: number;
  water: number;
  moisture: number;
  fertility: number;
  vegetation: number;
  nutrient: number;
  organic: number;
  nectar: number;
  aquaticFood: number;
  plants: VegetationEntity[];
  organisms: OrganismEntity[];
}

export interface EditingPatch {
  tiles: GridTilePatch[];
  vegetation: {
    revision: number;
    rngState: number;
    nextEntityId: number;
    reproductionEnabled: boolean;
    stats: VegetationStats;
  };
  organisms: {
    revision: number;
    rngState: number;
    nextEntityId: number;
    reproductionEnabled: boolean;
    stats: OrganismState['stats'];
    events: OrganismState['events'];
  };
  estimatedBytes: number;
}

export interface EditingPatchInput {
  grid: TerrainGrid;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export interface EditingHistoryEntry {
  id: number;
  label: string;
  tick: number;
  before: EditingPatch;
  after: EditingPatch;
  estimatedBytes: number;
}

export interface EditingHistoryResult {
  grid: TerrainGrid;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export interface EditingHistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  entries: number;
  estimatedBytes: number;
}

const ESTIMATED_ENTITY_BYTES = 160;

export function captureEditingPatch(
  tiles: readonly number[],
  input: EditingPatchInput,
): EditingPatch {
  const { grid, vegetation, organisms } = input;
  const unique = [...new Set(tiles)].filter(
    (index) => Number.isInteger(index) && index >= 0 && index < grid.width * grid.height,
  );

  const plantsByTile = new Map<number, VegetationEntity[]>();
  for (const entity of vegetation.entities) {
    const index = entity.y * vegetation.width + entity.x;
    const list = plantsByTile.get(index);
    if (list) {
      list.push({ ...entity });
    } else {
      plantsByTile.set(index, [{ ...entity }]);
    }
  }
  const organismsByTile = new Map<number, OrganismEntity[]>();
  for (const entity of organisms.entities) {
    const index = entity.y * organisms.width + entity.x;
    const list = organismsByTile.get(index);
    if (list) {
      list.push({ ...entity });
    } else {
      organismsByTile.set(index, [{ ...entity }]);
    }
  }

  const patchTiles: GridTilePatch[] = unique.map((index) => ({
    index,
    substrate: grid.substrate[index] ?? 0,
    elevation: grid.elevation[index] ?? 0,
    water: grid.water[index] ?? 0,
    moisture: grid.moisture[index] ?? 0,
    fertility: grid.fertility[index] ?? 0,
    vegetation: grid.vegetation[index] ?? 0,
    nutrient: vegetation.nutrients[index] ?? 0,
    organic: vegetation.organicMatter[index] ?? 0,
    nectar: organisms.nectar[index] ?? 0,
    aquaticFood: organisms.aquaticFood[index] ?? 0,
    plants: plantsByTile.get(index) ?? [],
    organisms: organismsByTile.get(index) ?? [],
  }));

  let entityBytes = 0;
  for (const tile of patchTiles) {
    entityBytes += tile.plants.length * ESTIMATED_ENTITY_BYTES;
    entityBytes += tile.organisms.length * ESTIMATED_ENTITY_BYTES;
  }

  return {
    tiles: patchTiles,
    vegetation: {
      revision: vegetation.revision,
      rngState: vegetation.rngState,
      nextEntityId: vegetation.nextEntityId,
      reproductionEnabled: vegetation.reproductionEnabled,
      stats: { ...vegetation.stats },
    },
    organisms: {
      revision: organisms.revision,
      rngState: organisms.rngState,
      nextEntityId: organisms.nextEntityId,
      reproductionEnabled: organisms.reproductionEnabled,
      stats: {
        ...organisms.stats,
        populationBySpecies: { ...organisms.stats.populationBySpecies },
      },
      events: organisms.events.map((event) => ({ ...event })),
    },
    estimatedBytes: patchTiles.length * 32 + entityBytes + 512,
  };
}

export function applyEditingPatch(
  input: EditingPatchInput,
  patch: EditingPatch,
): EditingHistoryResult {
  const grid = cloneTerrainGrid(input.grid);
  const vegetation = cloneVegetation(input.vegetation);
  const organisms = cloneOrganisms(input.organisms);
  const affected = new Set(patch.tiles.map((tile) => tile.index));

  for (const tile of patch.tiles) {
    grid.substrate[tile.index] = tile.substrate;
    grid.elevation[tile.index] = tile.elevation;
    grid.water[tile.index] = tile.water;
    grid.moisture[tile.index] = tile.moisture;
    grid.fertility[tile.index] = tile.fertility;
    grid.vegetation[tile.index] = tile.vegetation;
    vegetation.nutrients[tile.index] = tile.nutrient;
    vegetation.organicMatter[tile.index] = tile.organic;
    organisms.nectar[tile.index] = tile.nectar;
    organisms.aquaticFood[tile.index] = tile.aquaticFood;
  }

  vegetation.entities = vegetation.entities.filter(
    (entity) => !affected.has(entity.y * vegetation.width + entity.x),
  );
  for (const tile of patch.tiles) {
    for (const plant of tile.plants) {
      vegetation.entities.push({ ...plant });
    }
  }
  organisms.entities = organisms.entities.filter(
    (entity) => !affected.has(entity.y * organisms.width + entity.x),
  );
  for (const tile of patch.tiles) {
    for (const organism of tile.organisms) {
      organisms.entities.push({ ...organism });
    }
  }

  vegetation.revision = Math.max(input.vegetation.revision + 1, patch.vegetation.revision);
  vegetation.rngState = patch.vegetation.rngState;
  vegetation.nextEntityId = Math.max(vegetation.nextEntityId, patch.vegetation.nextEntityId);
  vegetation.reproductionEnabled = patch.vegetation.reproductionEnabled;
  vegetation.stats = { ...patch.vegetation.stats };
  refreshVegetationDerived(vegetation);
  rebuildShade(vegetation);

  organisms.revision = Math.max(input.organisms.revision + 1, patch.organisms.revision);
  organisms.rngState = patch.organisms.rngState;
  organisms.nextEntityId = Math.max(organisms.nextEntityId, patch.organisms.nextEntityId);
  organisms.reproductionEnabled = patch.organisms.reproductionEnabled;
  organisms.events = patch.organisms.events.map((event) => ({ ...event }));
  refreshOrganismDerived(organisms);

  return { grid, vegetation, organisms };
}

export class EditingHistory {
  private readonly worldId: string;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private undoStack: EditingHistoryEntry[] = [];
  private redoStack: EditingHistoryEntry[] = [];
  private nextId = 1;
  private baselineTick: number | null = null;
  private memoryBytes = 0;
  private lastRejection: string | null = null;

  constructor(worldId: string, maxEntries = MAX_HISTORY_ENTRIES, maxBytes = MAX_HISTORY_BYTES) {
    this.worldId = worldId;
    this.maxEntries = Math.max(1, maxEntries);
    this.maxBytes = Math.max(0, maxBytes);
  }

  record(
    label: string,
    tick: number,
    before: EditingPatch,
    after: EditingPatch,
  ): boolean {
    if (this.baselineTick === null) {
      this.baselineTick = tick;
    }
    if (this.baselineTick !== tick) {
      this.clear();
      this.baselineTick = tick;
    }
    const estimatedBytes = before.estimatedBytes + after.estimatedBytes;
    if (estimatedBytes > this.maxBytes) {
      this.lastRejection =
        'This edit is too large for reversible history. Create a snapshot before making extensive changes.';
      this.redoStack = [];
      return false;
    }

    const entry: EditingHistoryEntry = {
      id: this.nextId,
      label,
      tick,
      before,
      after,
      estimatedBytes,
    };
    this.nextId += 1;
    this.undoStack.push(entry);
    this.memoryBytes += estimatedBytes;
    this.redoStack = [];
    this.lastRejection = null;
    while (
      this.undoStack.length > this.maxEntries ||
      this.memoryBytes > this.maxBytes
    ) {
      const removed = this.undoStack.shift();
      if (!removed) {
        break;
      }
      this.memoryBytes = Math.max(0, this.memoryBytes - removed.estimatedBytes);
    }
    return true;
  }

  undo(currentTick: number, input: EditingPatchInput): EditingHistoryResult | null {
    if (!this.isTickSafe(currentTick)) {
      return null;
    }
    const entry = this.undoStack.pop();
    if (!entry) {
      return null;
    }
    this.memoryBytes = Math.max(0, this.memoryBytes - entry.estimatedBytes);
    this.redoStack.push(entry);
    return applyEditingPatch(input, entry.before);
  }

  redo(currentTick: number, input: EditingPatchInput): EditingHistoryResult | null {
    if (!this.isTickSafe(currentTick)) {
      return null;
    }
    const entry = this.redoStack.pop();
    if (!entry) {
      return null;
    }
    this.memoryBytes += entry.estimatedBytes;
    this.undoStack.push(entry);
    return applyEditingPatch(input, entry.after);
  }

  invalidateForTick(currentTick: number): boolean {
    if (this.baselineTick !== null && this.baselineTick !== currentTick) {
      this.clear();
      return true;
    }
    return false;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.memoryBytes = 0;
    this.baselineTick = null;
    this.lastRejection = null;
  }

  get lastRejectedMessage(): string | null {
    return this.lastRejection;
  }

  get world(): string {
    return this.worldId;
  }

  snapshotState(): EditingHistoryState {
    const undo = this.undoStack[this.undoStack.length - 1];
    const redo = this.redoStack[this.redoStack.length - 1];
    return {
      canUndo: undo !== undefined,
      canRedo: redo !== undefined,
      undoLabel: undo?.label ?? null,
      redoLabel: redo?.label ?? null,
      entries: this.undoStack.length,
      estimatedBytes: this.memoryBytes,
    };
  }

  private isTickSafe(currentTick: number): boolean {
    if (this.baselineTick === null) {
      return false;
    }
    if (this.baselineTick !== currentTick) {
      this.clear();
      return false;
    }
    return true;
  }
}
