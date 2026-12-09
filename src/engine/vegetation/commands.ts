import { brushOffsets } from '@/engine/terrain/commands';
import { getSpecies, getSpeciesOrNull, type SpeciesDefinition } from '@/domain/vegetation/species';
import { biomassFor } from '@/domain/vegetation/lifecycle';
import {
  cloneVegetation,
  maxPopulationFor,
  refreshVegetationDerived,
  type VegetationEntity,
  type VegetationSpeciesId,
  type VegetationState,
} from '@/domain/vegetation/types';
import { assertValidVegetation, VegetationError } from '@/domain/vegetation/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { BrushSizeId } from '@/domain/terrain/constants';

import { placementBlockReason, type PlantBlockReason } from './placement';
import { rebuildShade } from './shade';

/**
 * Vegetation commands.
 *
 * Commands validate, mutate a draft, then replace the state in one assignment,
 * so a command can never leave a partially modified ecosystem.
 */

export type VegetationCommand =
  | { type: 'Plant'; speciesId: VegetationSpeciesId; x: number; y: number }
  | { type: 'Remove'; x: number; y: number }
  | { type: 'SetReproduction'; enabled: boolean };

export type VegetationCommandResult =
  | { ok: true; state: VegetationState; removed: boolean; planted: boolean }
  | { ok: false; state: VegetationState; reason: PlantBlockReason | 'no_plant' };

function deadEntityAt(state: VegetationState, index: number): VegetationEntity | null {
  for (const entity of state.entities) {
    if (entity.dead && entity.y * state.width + entity.x === index) {
      return entity;
    }
  }
  return null;
}

function createSeedEntity(
  state: VegetationState,
  species: SpeciesDefinition,
  x: number,
  y: number,
  tick: number,
): VegetationEntity {
  return {
    id: state.nextEntityId,
    speciesId: species.id,
    x,
    y,
    birthTick: tick,
    ageTicks: 0,
    stage: 'seed',
    growth: 0.02,
    health: 0.9,
    biomass: biomassFor(species, 0.02),
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastReproTick: null,
    pollinated: false,
    dead: false,
  };
}

/** Converts manually removed biomass to bounded leaf litter. */
function convertToLitter(state: VegetationState, entity: VegetationEntity): void {
  const index = entity.y * state.width + entity.x;
  state.organicMatter[index] = Math.min(
    255,
    Math.round((state.organicMatter[index] ?? 0) + entity.biomass * 0.2),
  );
}

/** Removes a dead record (used when planting over debris) without new nutrients. */
function removeDeadRecord(state: VegetationState, entity: VegetationEntity): void {
  const index = state.entities.indexOf(entity);
  if (index >= 0) {
    state.entities.splice(index, 1);
  }
  convertToLitter(state, entity);
}

export function applyVegetationCommand(
  state: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  command: VegetationCommand,
): VegetationCommandResult {
  const draft = cloneVegetation(state);

  switch (command.type) {
    case 'Plant': {
      const species = getSpeciesOrNull(command.speciesId);
      if (!species) {
        throw new VegetationError('invalid_command', 'That vegetation species is not supported.');
      }
      const reason = placementBlockReason(draft, grid, species, command.x, command.y);
      if (reason) {
        return { ok: false, state, reason };
      }
      const index = command.y * draft.width + command.x;
      const previous = deadEntityAt(draft, index);
      if (previous) {
        removeDeadRecord(draft, previous);
      }

      const entity = createSeedEntity(draft, species, command.x, command.y, simulation.tick);
      draft.nextEntityId += 1;
      draft.entities.push(entity);
      draft.byTile.set(index, entity);
      draft.revision = state.revision + 1;
      refreshVegetationDerived(draft);
      rebuildShade(draft);
      assertValidVegetation(draft);
      return { ok: true, state: draft, removed: false, planted: true };
    }

    case 'Remove': {
      const index = command.y * draft.width + command.x;
      const entity = draft.byTile.get(index);
      const target = entity ?? deadEntityAt(draft, index);
      if (!target) {
        return { ok: false, state, reason: 'no_plant' };
      }
      if (target.dead) {
        removeDeadRecord(draft, target);
      } else {
        convertToLitter(draft, target);
        draft.byTile.delete(index);
        const position = draft.entities.indexOf(target);
        if (position >= 0) {
          draft.entities.splice(position, 1);
        }
      }
      draft.revision = state.revision + 1;
      refreshVegetationDerived(draft);
      rebuildShade(draft);
      assertValidVegetation(draft);
      return { ok: true, state: draft, removed: true, planted: false };
    }

    case 'SetReproduction':
      draft.reproductionEnabled = command.enabled;
      draft.revision = state.revision + 1;
      refreshVegetationDerived(draft);
      assertValidVegetation(draft);
      return { ok: true, state: draft, removed: false, planted: false };

    default:
      throw new VegetationError('invalid_command');
  }
}

export interface VegetationBrushResult {
  state: VegetationState;
  changed: number;
  reason: PlantBlockReason | 'no_plant' | null;
}

export function applyVegetationBrush(
  state: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  speciesId: VegetationSpeciesId,
  centerX: number,
  centerY: number,
  brush: BrushSizeId,
): VegetationBrushResult {
  let current = state;
  let changed = 0;
  let lastReason: PlantBlockReason | 'no_plant' | null = null;

  for (const [dx, dy] of brushOffsets(brush)) {
    const result = applyVegetationCommand(current, grid, simulation, {
      type: 'Plant',
      speciesId,
      x: centerX + dx,
      y: centerY + dy,
    });
    if (result.ok) {
      current = result.state;
      changed += 1;
    } else {
      lastReason = result.reason;
    }
  }

  return { state: current, changed, reason: changed > 0 ? null : lastReason };
}

export function removeVegetationBrush(
  state: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  centerX: number,
  centerY: number,
  brush: BrushSizeId,
): VegetationBrushResult {
  let current = state;
  let changed = 0;

  for (const [dx, dy] of brushOffsets(brush)) {
    const result = applyVegetationCommand(current, grid, simulation, {
      type: 'Remove',
      x: centerX + dx,
      y: centerY + dy,
    });
    if (result.ok && result.removed) {
      current = result.state;
      changed += 1;
    }
  }

  return { state: current, changed, reason: null };
}

export { getSpecies, maxPopulationFor };
