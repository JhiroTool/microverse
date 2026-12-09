import { clampElevation, cloneTerrainGrid } from '@/domain/terrain/grid';
import {
  TerrainType,
  type SubstrateId,
  type TerrainGrid,
} from '@/domain/terrain/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type {
  VegetationSpeciesId,
  VegetationState,
} from '@/domain/vegetation/types';
import {
  cloneVegetation,
  refreshVegetationDerived,
} from '@/domain/vegetation/types';
import { getSpecies } from '@/domain/vegetation/species';
import { biomassFor } from '@/domain/vegetation/lifecycle';
import type { OrganismSpeciesId, OrganismState } from '@/domain/organisms/types';
import { cloneOrganisms, refreshOrganismDerived } from '@/domain/organisms/types';
import { applyToolToTile } from '@/engine/terrain/commands';
import { refreshArea, type EnvironmentContext } from '@/engine/terrain/environment';
import { applyVegetationCommand } from '@/engine/vegetation/commands';
import { rebuildShade } from '@/engine/vegetation/shade';
import { assertValidVegetation } from '@/domain/vegetation/validation';
import {
  applyOrganismCommand,
  type OrganismCommandResult,
} from '@/engine/organisms/commands';
import { placementBlockReason as plantPlacementBlock } from '@/engine/vegetation/placement';
import { PLANT_DENSITIES, type PlantDensity } from '@/domain/editing/types';
import { nextRandom } from '@/engine/vegetation/rng';

export interface BulkResult {
  grid: TerrainGrid;
  vegetation: VegetationState;
  organisms: OrganismState;
  changed: number;
  skipped: number;
  message: string;
}

export interface BulkInput {
  grid: TerrainGrid;
  vegetation: VegetationState;
  organisms: OrganismState;
}

export interface RegionTile {
  x: number;
  y: number;
  index: number;
}

function result(
  input: BulkInput,
  changed: number,
  skipped: number,
  message: string,
): BulkResult {
  return { ...input, changed, skipped, message };
}

function refreshBounds(grid: TerrainGrid, tiles: readonly RegionTile[], context: EnvironmentContext): void {
  if (tiles.length === 0) {
    return;
  }
  let minX = grid.width;
  let minY = grid.height;
  let maxX = 0;
  let maxY = 0;
  for (const tile of tiles) {
    minX = Math.min(minX, tile.x);
    minY = Math.min(minY, tile.y);
    maxX = Math.max(maxX, tile.x);
    maxY = Math.max(maxY, tile.y);
  }
  refreshArea(grid, minX - 2, minY - 2, maxX + 2, maxY + 2, context);
}

export function replaceTerrainRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  substrate: SubstrateId,
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    if ((grid.water[tile.index] ?? 0) > 0) {
      skipped += 1;
      continue;
    }
    if ((grid.substrate[tile.index] ?? 0) === substrate) {
      skipped += 1;
      continue;
    }
    grid.substrate[tile.index] = substrate;
    changed += 1;
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `Replaced ${changed} tiles with ${substrate === TerrainType.Grass ? 'grass' : substrate === TerrainType.Soil ? 'soil' : substrate === TerrainType.Sand ? 'sand' : 'rock'}.${skipped > 0 ? ` ${skipped} tiles were skipped.` : ''}`,
  );
}

export function adjustElevationRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  delta: number,
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    const before = grid.elevation[tile.index] ?? 0;
    const next = clampElevation(before + delta);
    if (next === before) {
      skipped += 1;
      continue;
    }
    grid.elevation[tile.index] = next;
    changed += 1;
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `${delta > 0 ? 'Raised' : 'Lowered'} ${changed} tiles.${skipped > 0 ? ` ${skipped} were already at the limit.` : ''}`,
  );
}

export function setElevationRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  target: number,
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  const nextElevation = clampElevation(target);
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    if ((grid.elevation[tile.index] ?? 0) === nextElevation) {
      skipped += 1;
      continue;
    }
    grid.elevation[tile.index] = nextElevation;
    changed += 1;
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `Set ${changed} tiles to elevation ${nextElevation}.`,
  );
}

export function flattenRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  context: EnvironmentContext,
): BulkResult {
  if (tiles.length === 0) {
    return result(input, 0, 0, 'Select a region first.');
  }
  let total = 0;
  for (const tile of tiles) {
    total += input.grid.elevation[tile.index] ?? 0;
  }
  return setElevationRegion(input, tiles, Math.round(total / tiles.length), context);
}

export function smoothRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  const source = input.grid.elevation.slice();
  const width = grid.width;
  const height = grid.height;
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    let total = 0;
    let count = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = tile.x + dx;
        const y = tile.y + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) {
          continue;
        }
        total += source[y * width + x] ?? 0;
        count += 1;
      }
    }
    const next = clampElevation(total / count);
    if (next === (grid.elevation[tile.index] ?? 0)) {
      skipped += 1;
      continue;
    }
    grid.elevation[tile.index] = next;
    changed += 1;
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `Smoothed ${changed} tiles from a consistent source snapshot.`,
  );
}

export function setWaterRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  level: number,
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  const target = Math.max(0, Math.min(255, Math.round(level)));
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    if ((grid.water[tile.index] ?? 0) === target) {
      skipped += 1;
      continue;
    }
    grid.water[tile.index] = target;
    changed += 1;
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `Set surface water to ${target} on ${changed} tiles.`,
  );
}

export function waterRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  add: boolean,
  intensity: number,
  context: EnvironmentContext,
): BulkResult {
  const grid = cloneTerrainGrid(input.grid);
  let changed = 0;
  let skipped = 0;
  for (const tile of tiles) {
    if (applyToolToTile(grid, add ? 'water' : 'removeWater', tile.x, tile.y, context, intensity)) {
      changed += 1;
    } else {
      skipped += 1;
    }
  }
  refreshBounds(grid, tiles, context);
  return result(
    { ...input, grid },
    changed,
    skipped,
    `${add ? 'Added water to' : 'Drained'} ${changed} tiles.${skipped > 0 ? ` ${skipped} were unchanged.` : ''}`,
  );
}

export interface BulkPlantOptions {
  speciesId: VegetationSpeciesId;
  density: PlantDensity;
  stage: 'seed' | 'sprout' | 'juvenile' | 'mature';
  seed: number;
}

const STAGE_GROWTH = {
  seed: 0.02,
  sprout: 0.24,
  juvenile: 0.48,
  mature: 0.82,
} as const;

export function plantRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  simulation: WorldSimulation,
  options: BulkPlantOptions,
): BulkResult {
  const vegetation = cloneVegetation(input.vegetation);
  const species = getSpecies(options.speciesId);
  const density = PLANT_DENSITIES[options.density];
  const holder = { rngState: vegetation.rngState };
  let changed = 0;
  let skipped = 0;
  const ordered = [...tiles].sort((left, right) => left.index - right.index);

  for (const tile of ordered) {
    const roll = nextRandom(holder);
    if (roll > density) {
      skipped += 1;
      continue;
    }
    if (plantPlacementBlock(vegetation, input.grid, species, tile.x, tile.y) !== null) {
      skipped += 1;
      continue;
    }
    const placed = applyVegetationCommand(vegetation, input.grid, simulation, {
      type: 'Plant',
      speciesId: options.speciesId,
      x: tile.x,
      y: tile.y,
    });
    if (!placed.ok) {
      skipped += 1;
      continue;
    }
    const entity = placed.state.byTile.get(tile.index);
    if (!entity) {
      skipped += 1;
      continue;
    }
    const growth =
      options.stage === 'mature'
        ? Math.max(STAGE_GROWTH.mature, species.matureGrowth)
        : STAGE_GROWTH[options.stage];
    entity.stage = options.stage;
    entity.growth = growth;
    entity.biomass = biomassFor(species, growth);
    entity.health = 0.92;
    entity.ageTicks =
      options.stage === 'mature'
        ? Math.round(species.maxLifespanTicks * 0.18)
        : options.stage === 'juvenile'
          ? 48
          : 12;
    entity.reproCooldownTicks = 0;
    entity.pollinated = false;
    changed += 1;
    Object.assign(vegetation, placed.state);
  }
  vegetation.rngState = holder.rngState;
  vegetation.revision = input.vegetation.revision + Math.max(1, changed);
  refreshVegetationDerived(vegetation);
  rebuildShade(vegetation);
  assertValidVegetation(vegetation);
  return result(
    { ...input, vegetation },
    changed,
    skipped,
    `Planted ${changed} ${species.name} at ${options.stage} stage.${skipped > 0 ? ` ${skipped} tiles were skipped.` : ''}`,
  );
}

export function removeVegetationRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  speciesId: VegetationSpeciesId | null,
  simulation: WorldSimulation,
): BulkResult {
  let vegetation = input.vegetation;
  let changed = 0;
  for (const tile of tiles) {
    const plant = vegetation.byTile.get(tile.index);
    if (!plant || (speciesId && plant.speciesId !== speciesId)) {
      continue;
    }
    const removed = applyVegetationCommand(vegetation, input.grid, simulation, {
      type: 'Remove',
      x: tile.x,
      y: tile.y,
    });
    if (removed.ok) {
      vegetation = removed.state;
      changed += 1;
    }
  }
  return result(
    { ...input, vegetation },
    changed,
    tiles.length - changed,
    `Removed ${changed} plants.${tiles.length - changed > 0 ? ` ${tiles.length - changed} tiles had no matching plant.` : ''}`,
  );
}

export function removeOrganismsRegion(
  input: BulkInput,
  tiles: readonly RegionTile[],
  speciesId: OrganismSpeciesId | null,
  simulation: WorldSimulation,
): BulkResult {
  let organisms = input.organisms;
  let vegetation = input.vegetation;
  let removed = 0;
  for (const tile of tiles) {
    const targets = (organisms.byTile.get(tile.index) ?? []).filter(
      (entity) => !speciesId || entity.speciesId === speciesId,
    );
    for (const target of targets) {
      const outcome = applyOrganismCommand(organisms, vegetation, input.grid, simulation, {
        type: 'Remove',
        organismId: target.id,
      });
      if (outcome.ok) {
        organisms = outcome.state;
        vegetation = outcome.vegetation;
        removed += outcome.removed;
      }
    }
  }
  return result(
    { ...input, organisms, vegetation },
    removed,
    0,
    `Removed ${removed} organisms from the selected region.`,
  );
}

/**
 * Distributes a requested group across the first compatible nearby tiles in
 * deterministic order instead of stacking the whole group on one tile.
 */
export function introduceOrganismGroup(
  input: BulkInput,
  center: { x: number; y: number },
  speciesId: OrganismSpeciesId,
  count: number,
  simulation: WorldSimulation,
): BulkResult {
  let organisms = input.organisms;
  let vegetation = input.vegetation;
  let placed = 0;
  let skipped = 0;
  const candidates: { x: number; y: number }[] = [];
  for (let radius = 0; radius <= 3; radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) {
          continue;
        }
        const x = center.x + dx;
        const y = center.y + dy;
        if (x < 0 || y < 0 || x >= input.grid.width || y >= input.grid.height) {
          continue;
        }
        if (!candidates.some((tile) => tile.x === x && tile.y === y)) {
          candidates.push({ x, y });
        }
      }
    }
  }

  for (const tile of candidates) {
    if (placed >= count) {
      break;
    }
    const outcome = applyOrganismCommand(organisms, vegetation, input.grid, simulation, {
      type: 'Introduce',
      speciesId,
      x: tile.x,
      y: tile.y,
    });
    if (outcome.ok) {
      organisms = outcome.state;
      vegetation = outcome.vegetation;
      placed += outcome.placed;
    } else {
      skipped += 1;
    }
  }

  return result(
    { ...input, organisms, vegetation },
    placed,
    skipped,
    `Introduced ${placed} of ${count} organisms across compatible tiles.${placed < count ? ' Population or habitat limits stopped the rest.' : ''}`,
  );
}

export function relocateOrganism(
  input: BulkInput,
  organismId: number,
  x: number,
  y: number,
  simulation: WorldSimulation,
): BulkResult {
  const outcome = applyOrganismCommand(
    input.organisms,
    input.vegetation,
    input.grid,
    simulation,
    { type: 'Relocate', organismId, x, y },
  );
  if (!outcome.ok) {
    return result(input, 0, 1, `Organism could not be relocated: ${outcome.reason}.`);
  }
  return {
    grid: input.grid,
    vegetation: outcome.vegetation,
    organisms: outcome.state,
    changed: 1,
    skipped: 0,
    message: `Relocated organism #${organismId} to ${x}, ${y}.`,
  };
}

export function refreshBulkDerived(input: BulkInput): BulkInput {
  const vegetation = cloneVegetation(input.vegetation);
  const organisms = cloneOrganisms(input.organisms);
  refreshVegetationDerived(vegetation);
  rebuildShade(vegetation);
  refreshOrganismDerived(organisms);
  return { ...input, vegetation, organisms };
}

export type OrganismCommandOutcome = OrganismCommandResult;
