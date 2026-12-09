import { getOrganismSpecies, isOrganismSpeciesId } from './species';
import {
  MAX_DEAD_ORGANISMS,
  MAX_ECOLOGICAL_EVENTS,
  MAX_ORGANISMS_PER_TILE,
  ORGANISM_RULES_VERSION,
  ORGANISM_SCHEMA_VERSION,
  organismCapacityFor,
  type OrganismEntity,
  type OrganismState,
} from './types';

export type OrganismErrorCode =
  | 'invalid_state'
  | 'invalid_command'
  | 'unsupported'
  | 'corrupt'
  | 'failed_step';

export class OrganismError extends Error {
  readonly code: OrganismErrorCode;

  constructor(code: OrganismErrorCode, message = 'Organism state is not valid.') {
    super(message);
    this.name = 'OrganismError';
    this.code = code;
  }
}

const BEHAVIORS = new Set<string>([
  'idle',
  'exploring',
  'searching_food',
  'moving_to_food',
  'feeding',
  'searching_water',
  'moving_to_water',
  'moving_to_habitat',
  'resting',
  'avoiding_stress',
  'reproducing',
  'dead',
]);

const TARGETS = new Set<string>([
  'vegetation',
  'flower',
  'organic',
  'aquatic_food',
  'prey',
  'water',
]);

const DEATH_CAUSES = new Set<string>([
  'age',
  'starvation',
  'dehydration',
  'stress',
  'predation',
  'removed',
]);

const EVENT_TYPES = new Set<string>([
  'organism_introduced',
  'organism_born',
  'organism_died',
  'species_extinct',
  'pollination',
  'vegetation_damage',
  'predation',
  'population_limit',
]);

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function unit(value: number): boolean {
  return finite(value) && value >= 0 && value <= 1;
}

export function validateOrganismEntity(
  entity: OrganismEntity,
  state: OrganismState,
): string | null {
  if (!Number.isInteger(entity.id) || entity.id <= 0) {
    return 'Organism id is invalid.';
  }
  if (!isOrganismSpeciesId(entity.speciesId)) {
    return 'Organism species is unsupported.';
  }
  const species = getOrganismSpecies(entity.speciesId);
  for (const coordinate of [entity.x, entity.y, entity.prevX, entity.prevY]) {
    if (
      !Number.isInteger(coordinate) ||
      coordinate < 0 ||
      coordinate >= state.width ||
      coordinate >= state.height
    ) {
      return 'Organism coordinates are outside the world.';
    }
  }
  if (!Number.isInteger(entity.birthTick) || entity.birthTick < 0) {
    return 'Organism birth tick is invalid.';
  }
  if (!Number.isInteger(entity.ageTicks) || entity.ageTicks < 0) {
    return 'Organism age is invalid.';
  }
  if (!unit(entity.health) || !unit(entity.hunger) || !unit(entity.energy) || !unit(entity.hydration)) {
    return 'Organism biological values are outside 0–1.';
  }
  if (!BEHAVIORS.has(entity.behavior)) {
    return 'Organism behavior is invalid.';
  }
  if (entity.targetKind !== null && !TARGETS.has(entity.targetKind)) {
    return 'Organism target kind is invalid.';
  }
  if (entity.targetKind === null) {
    if (entity.targetX !== null || entity.targetY !== null || entity.targetEntityId !== null) {
      return 'Organism target fields contradict its target kind.';
    }
  } else if (entity.targetKind !== 'prey') {
    const targetX = entity.targetX;
    const targetY = entity.targetY;
    if (
      targetX === null ||
      targetY === null ||
      !Number.isInteger(targetX) ||
      !Number.isInteger(targetY) ||
      targetX < 0 ||
      targetY < 0 ||
      targetX >= state.width ||
      targetY >= state.height
    ) {
      return 'Organism target is outside the world.';
    }
  }
  if (entity.targetEntityId !== null && !Number.isInteger(entity.targetEntityId)) {
    return 'Organism target entity is invalid.';
  }
  if (!Number.isInteger(entity.reproCooldownTicks) || entity.reproCooldownTicks < 0) {
    return 'Organism reproduction cooldown is invalid.';
  }
  if (!Number.isInteger(entity.stressTicks) || entity.stressTicks < 0) {
    return 'Organism stress duration is invalid.';
  }
  for (const tick of [entity.lastMoveTick, entity.lastFeedTick, entity.lastBehaviorTick]) {
    if (!Number.isInteger(tick) || tick < 0) {
      return 'Organism activity tick is invalid.';
    }
  }
  if (typeof entity.dead !== 'boolean') {
    return 'Organism mortality flag is invalid.';
  }
  if (entity.dead && entity.behavior !== 'dead') {
    return 'Dead organism must use the dead behavior.';
  }
  if (!entity.dead && entity.behavior === 'dead') {
    return 'Living organism cannot use the dead behavior.';
  }
  if (entity.dead) {
    if (entity.carcass < 0 || entity.carcass > species.bodyBiomass || !finite(entity.carcass)) {
      return 'Organism carcass is outside the supported range.';
    }
    if (entity.deathCause !== null && !DEATH_CAUSES.has(entity.deathCause)) {
      return 'Organism death cause is invalid.';
    }
    if (entity.targetKind !== null || entity.targetEntityId !== null) {
      return 'Dead organism cannot retain a resource target.';
    }
  } else {
    if (entity.carcass !== 0) {
      return 'Living organism cannot retain carcass mass.';
    }
    if (entity.deathCause !== null) {
      return 'Living organism cannot have a death cause.';
    }
  }
  if (entity.targetKind === 'prey') {
    const target = state.entities.find(
      (candidate) => candidate.id === entity.targetEntityId,
    );
    if (!target || target.dead || target.id === entity.id) {
      return 'Organism prey target is missing or dead.';
    }
    if (!species.foods.prey.includes(target.speciesId)) {
      return 'Organism cannot target incompatible prey.';
    }
  }
  return null;
}

export function validateOrganisms(state: OrganismState): string | null {
  if (state.schemaVersion !== ORGANISM_SCHEMA_VERSION) {
    return 'Unsupported organism schema version.';
  }
  if (state.rulesVersion !== ORGANISM_RULES_VERSION) {
    return 'Unsupported organism rules version.';
  }
  if (
    !Number.isInteger(state.width) ||
    !Number.isInteger(state.height) ||
    state.width < 8 ||
    state.height < 8 ||
    state.width > 512 ||
    state.height > 512
  ) {
    return 'Organism world dimensions are invalid.';
  }
  const tiles = state.width * state.height;
  if (state.nectar.length !== tiles || state.aquaticFood.length !== tiles) {
    return 'Organism resource planes do not match the world size.';
  }
  if (!Number.isInteger(state.revision) || state.revision < 0) {
    return 'Organism revision is invalid.';
  }
  if (!Number.isInteger(state.rngState) || state.rngState < 0 || state.rngState > 4_294_967_295) {
    return 'Organism random state is invalid.';
  }
  if (!Number.isInteger(state.nextEntityId) || state.nextEntityId <= 0) {
    return 'Organism next id is invalid.';
  }
  if (state.entities.length > organismCapacityFor(state.width, state.height) + MAX_DEAD_ORGANISMS) {
    return 'Organism population exceeds the supported limit.';
  }
  if (state.events.length > MAX_ECOLOGICAL_EVENTS) {
    return 'Organism event history exceeds the supported limit.';
  }
  for (const event of state.events) {
    if (!EVENT_TYPES.has(event.type) || !Number.isInteger(event.tick) || event.tick < 0) {
      return 'Organism event is invalid.';
    }
    if (!isOrganismSpeciesId(event.speciesId)) {
      return 'Organism event species is invalid.';
    }
  }

  const ids = new Set<number>();
  const occupancy = new Map<number, number>();
  let dead = 0;
  for (const entity of state.entities) {
    if (ids.has(entity.id)) {
      return 'Duplicate organism id.';
    }
    ids.add(entity.id);
    if (entity.id >= state.nextEntityId) {
      return 'Organism id exceeds the next id counter.';
    }
    const issue = validateOrganismEntity(entity, state);
    if (issue) {
      return issue;
    }
    if (entity.dead) {
      dead += 1;
      continue;
    }
    const key = entity.y * state.width + entity.x;
    const count = (occupancy.get(key) ?? 0) + 1;
    if (count > MAX_ORGANISMS_PER_TILE) {
      return 'Too many organisms occupy one tile.';
    }
    occupancy.set(key, count);
  }
  if (dead > MAX_DEAD_ORGANISMS) {
    return 'Too many dead organism records.';
  }

  for (const [index, list] of state.byTile.entries()) {
    if (list.length > MAX_ORGANISMS_PER_TILE) {
      return 'Organism occupancy index exceeds the tile limit.';
    }
    for (const entity of list) {
      if (
        entity.dead ||
        !ids.has(entity.id) ||
        entity.y * state.width + entity.x !== index
      ) {
        return 'Organism occupancy index is inconsistent.';
      }
    }
  }
  return null;
}

export function assertValidOrganisms(state: OrganismState): void {
  const issue = validateOrganisms(state);
  if (issue !== null) {
    throw new OrganismError('invalid_state', issue);
  }
}
