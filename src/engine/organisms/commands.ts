import { getOrganismSpecies, getOrganismSpeciesOrNull } from '@/domain/organisms/species';
import {
  MAX_GROUP_INTRODUCTION,
  MAX_ORGANISMS_PER_TILE,
  cloneOrganisms,
  organismIndex,
  pushEvent,
  refreshOrganismDerived,
  type OrganismEntity,
  type OrganismSpeciesId,
  type OrganismState,
} from '@/domain/organisms/types';
import { assertValidOrganisms, OrganismError } from '@/domain/organisms/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationState } from '@/domain/vegetation/types';
import { refreshVegetationDerived } from '@/domain/vegetation/types';

import {
  HABITAT_BLOCK_MESSAGES,
  isHabitatCompatible,
  placementBlockReason,
  type HabitatBlockReason,
} from './habitat';

/**
 * Organism commands.
 *
 * Commands validate, mutate a cloned state and publish it in one assignment.
 * Group introduction reports how many organisms were actually placed; it never
 * silently drops the remainder without a reason.
 */

export type OrganismCommand =
  | { type: 'Introduce'; speciesId: OrganismSpeciesId; x: number; y: number }
  | {
      type: 'IntroduceGroup';
      speciesId: OrganismSpeciesId;
      x: number;
      y: number;
      count: number;
    }
  | { type: 'Remove'; organismId: number }
  | { type: 'RemoveAt'; x: number; y: number }
  | { type: 'Relocate'; organismId: number; x: number; y: number }
  | { type: 'ClearSpecies'; speciesId: OrganismSpeciesId }
  | { type: 'SetReproduction'; enabled: boolean };

export type OrganismCommandResult =
  | {
      ok: true;
      state: OrganismState;
      vegetation: VegetationState;
      placed: number;
      removed: number;
    }
  | {
      ok: false;
      state: OrganismState;
      vegetation: VegetationState;
      placed: 0;
      removed: 0;
      reason: HabitatBlockReason | 'not_found' | 'invalid';
    };

function makeEntity(
  state: OrganismState,
  speciesId: OrganismSpeciesId,
  x: number,
  y: number,
  tick: number,
): OrganismEntity {
  const species = getOrganismSpecies(speciesId);
  return {
    id: state.nextEntityId,
    speciesId,
    x,
    y,
    prevX: x,
    prevY: y,
    birthTick: tick,
    ageTicks: 0,
    health: 0.9,
    hunger: 0.2,
    energy: 0.75,
    hydration: species.hydrationRate === 0 ? 1 : 0.8,
    behavior: 'idle',
    targetKind: null,
    targetX: null,
    targetY: null,
    targetEntityId: null,
    reproCooldownTicks: 0,
    stressTicks: 0,
    lastMoveTick: tick,
    lastFeedTick: tick,
    lastBehaviorTick: tick,
    dead: false,
    deathCause: null,
    carcass: 0,
  };
}

function addToOccupancy(state: OrganismState, entity: OrganismEntity): void {
  const key = organismIndex(state, entity.x, entity.y);
  const list = state.byTile.get(key);
  if (list) {
    list.push(entity);
  } else {
    state.byTile.set(key, [entity]);
  }
}

function placeOne(
  state: OrganismState,
  grid: TerrainGrid,
  speciesId: OrganismSpeciesId,
  x: number,
  y: number,
  tick: number,
): boolean {
  const species = getOrganismSpeciesOrNull(speciesId);
  if (!species || placementBlockReason(state, grid, species, x, y) !== null) {
    return false;
  }
  const entity = makeEntity(state, speciesId, x, y, tick);
  state.nextEntityId += 1;
  state.entities.push(entity);
  addToOccupancy(state, entity);
  // Refresh statistics before the next tile is considered so group placement
  // sees the updated per-species and per-tile limits.
  refreshOrganismDerived(state);
  return true;
}

function manualRemoval(
  state: OrganismState,
  vegetation: VegetationState,
  entity: OrganismEntity,
): void {
  if (entity.dead) {
    state.entities = state.entities.filter((candidate) => candidate.id !== entity.id);
    return;
  }
  const species = getOrganismSpecies(entity.speciesId);
  const index = organismIndex(state, entity.x, entity.y);
  vegetation.organicMatter[index] = Math.min(
    255,
    Math.round((vegetation.organicMatter[index] ?? 0) + species.bodyBiomass * 0.2),
  );
  state.entities = state.entities.filter((candidate) => candidate.id !== entity.id);
}

function groupCandidates(
  state: OrganismState,
  grid: TerrainGrid,
  speciesId: OrganismSpeciesId,
  centerX: number,
  centerY: number,
): { x: number; y: number }[] {
  const species = getOrganismSpecies(speciesId);
  const candidates: { x: number; y: number }[] = [];
  const radius = 6;
  for (let distance = 0; distance <= radius; distance += 1) {
    for (let dy = -distance; dy <= distance; dy += 1) {
      for (let dx = -distance; dx <= distance; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== distance) {
          continue;
        }
        const x = centerX + dx;
        const y = centerY + dy;
        if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
          continue;
        }
        if (!isHabitatCompatible(species, grid, x, y)) {
          continue;
        }
        if ((state.byTile.get(organismIndex(state, x, y))?.length ?? 0) >= MAX_ORGANISMS_PER_TILE) {
          continue;
        }
        candidates.push({ x, y });
      }
    }
  }
  return candidates;
}

export function applyOrganismCommand(
  state: OrganismState,
  vegetation: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
  command: OrganismCommand,
): OrganismCommandResult {
  if (state.width !== grid.width || state.height !== grid.height) {
    throw new OrganismError('invalid_state', 'Organism state does not match the terrain.');
  }
  const draft = cloneOrganisms(state);
  const vegetationDraft = {
    ...vegetation,
    organicMatter: vegetation.organicMatter.slice(),
  };

  switch (command.type) {
    case 'Introduce': {
      if (!getOrganismSpeciesOrNull(command.speciesId)) {
        throw new OrganismError('invalid_command', 'That organism species is not supported.');
      }
      const species = getOrganismSpecies(command.speciesId);
      const reason = placementBlockReason(draft, grid, species, command.x, command.y);
      if (reason) {
        return { ok: false, state, vegetation, placed: 0, removed: 0, reason };
      }
      const placed = placeOne(draft, grid, command.speciesId, command.x, command.y, simulation.tick);
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      assertValidOrganisms(draft);
      pushEvent(draft, {
        type: 'organism_introduced',
        tick: simulation.tick,
        speciesId: command.speciesId,
        x: command.x,
        y: command.y,
      });
      return {
        ok: true,
        state: draft,
        vegetation,
        placed: placed ? 1 : 0,
        removed: 0,
      };
    }

    case 'IntroduceGroup': {
      if (!getOrganismSpeciesOrNull(command.speciesId)) {
        throw new OrganismError('invalid_command', 'That organism species is not supported.');
      }
      const count = Math.max(1, Math.min(MAX_GROUP_INTRODUCTION, Math.trunc(command.count)));
      const candidates = groupCandidates(
        draft,
        grid,
        command.speciesId,
        command.x,
        command.y,
      );
      if (candidates.length === 0) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: placementBlockReason(
            draft,
            grid,
            getOrganismSpecies(command.speciesId),
            command.x,
            command.y,
          ) ?? 'incompatible',
        };
      }
      let placed = 0;
      for (const candidate of candidates) {
        if (placed >= count) {
          break;
        }
        if (placeOne(draft, grid, command.speciesId, candidate.x, candidate.y, simulation.tick)) {
          placed += 1;
        }
      }
      if (placed === 0) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: placementBlockReason(
            draft,
            grid,
            getOrganismSpecies(command.speciesId),
            command.x,
            command.y,
          ) ?? 'occupied',
        };
      }
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      assertValidOrganisms(draft);
      pushEvent(draft, {
        type: 'organism_introduced',
        tick: simulation.tick,
        speciesId: command.speciesId,
        x: command.x,
        y: command.y,
      });
      return { ok: true, state: draft, vegetation, placed, removed: 0 };
    }

    case 'Remove': {
      const entity = draft.entities.find((candidate) => candidate.id === command.organismId);
      if (!entity) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: 'not_found',
        };
      }
      const wasLiving = !entity.dead;
      manualRemoval(draft, vegetationDraft, entity);
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      refreshVegetationDerived(vegetationDraft);
      assertValidOrganisms(draft);
      if (wasLiving) {
        pushEvent(draft, {
          type: 'organism_died',
          tick: simulation.tick,
          speciesId: entity.speciesId,
          organismId: entity.id,
          x: entity.x,
          y: entity.y,
          cause: 'removed',
        });
      }
      return {
        ok: true,
        state: draft,
        vegetation: vegetationDraft,
        placed: 0,
        removed: wasLiving ? 1 : 0,
      };
    }

    case 'RemoveAt': {
      const targets = draft.entities.filter(
        (entity) => entity.x === command.x && entity.y === command.y,
      );
      if (targets.length === 0) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: 'not_found',
        };
      }
      let removed = 0;
      for (const target of targets) {
        if (!target.dead) {
          removed += 1;
        }
        manualRemoval(draft, vegetationDraft, target);
      }
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      refreshVegetationDerived(vegetationDraft);
      assertValidOrganisms(draft);
      return {
        ok: true,
        state: draft,
        vegetation: vegetationDraft,
        placed: 0,
        removed,
      };
    }

    case 'Relocate': {
      const entity = draft.entities.find(
        (candidate) => candidate.id === command.organismId && !candidate.dead,
      );
      if (!entity) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: 'not_found',
        };
      }
      const species = getOrganismSpecies(entity.speciesId);
      if (!isHabitatCompatible(species, grid, command.x, command.y)) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: 'incompatible',
        };
      }
      const list = draft.byTile.get(organismIndex(draft, command.x, command.y)) ?? [];
      if (list.length >= MAX_ORGANISMS_PER_TILE) {
        return {
          ok: false,
          state,
          vegetation,
          placed: 0,
          removed: 0,
          reason: 'occupied',
        };
      }
      entity.prevX = entity.x;
      entity.prevY = entity.y;
      entity.x = command.x;
      entity.y = command.y;
      entity.targetKind = null;
      entity.targetX = null;
      entity.targetY = null;
      entity.targetEntityId = null;
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      assertValidOrganisms(draft);
      return { ok: true, state: draft, vegetation, placed: 1, removed: 0 };
    }

    case 'ClearSpecies': {
      const entities = draft.entities.filter(
        (entity) => entity.speciesId === command.speciesId,
      );
      for (const entity of entities) {
        manualRemoval(draft, vegetationDraft, entity);
      }
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      refreshVegetationDerived(vegetationDraft);
      assertValidOrganisms(draft);
      pushEvent(draft, {
        type: 'species_extinct',
        tick: simulation.tick,
        speciesId: command.speciesId,
      });
      return {
        ok: true,
        state: draft,
        vegetation: vegetationDraft,
        placed: 0,
        removed: entities.length,
      };
    }

    case 'SetReproduction':
      draft.reproductionEnabled = command.enabled;
      draft.revision = state.revision + 1;
      refreshOrganismDerived(draft);
      assertValidOrganisms(draft);
      return { ok: true, state: draft, vegetation, placed: 0, removed: 0 };

    default:
      throw new OrganismError('invalid_command');
  }
}

export function placementMessage(reason: HabitatBlockReason | 'not_found' | 'invalid'): string {
  return reason in HABITAT_BLOCK_MESSAGES
    ? HABITAT_BLOCK_MESSAGES[reason as HabitatBlockReason]
    : reason === 'not_found'
      ? 'That organism is no longer here.'
      : 'That organism action is not valid.';
}
