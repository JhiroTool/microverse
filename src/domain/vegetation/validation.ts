import { isVegetationSpeciesId, getSpecies } from './species';
import {
  MAX_DEAD_RECORDS,
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
  VEGETATION_STAGES,
  type VegetationEntity,
  type VegetationState,
} from './types';

export type VegetationErrorCode =
  | 'invalid_state'
  | 'invalid_command'
  | 'failed_step'
  | 'unsupported'
  | 'corrupt';

export class VegetationError extends Error {
  readonly code: VegetationErrorCode;

  constructor(code: VegetationErrorCode, message = 'Vegetation state is not valid.') {
    super(message);
    this.name = 'VegetationError';
    this.code = code;
  }
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function inUnit(value: number): boolean {
  return finite(value) && value >= 0 && value <= 1;
}

function validStage(value: string): boolean {
  return (VEGETATION_STAGES as readonly string[]).includes(value);
}

export function validateVegetationEntity(
  entity: VegetationEntity,
  state: VegetationState,
): string | null {
  if (!Number.isInteger(entity.id) || entity.id <= 0) {
    return 'Entity id is invalid.';
  }
  if (!isVegetationSpeciesId(entity.speciesId)) {
    return 'Entity species is not supported.';
  }
  if (
    !Number.isInteger(entity.x) ||
    !Number.isInteger(entity.y) ||
    entity.x < 0 ||
    entity.y < 0 ||
    entity.x >= state.width ||
    entity.y >= state.height
  ) {
    return 'Entity coordinates are outside the world.';
  }
  if (!Number.isInteger(entity.ageTicks) || entity.ageTicks < 0) {
    return 'Entity age is invalid.';
  }
  if (!Number.isInteger(entity.birthTick) || entity.birthTick < 0) {
    return 'Entity birth tick is invalid.';
  }
  if (!validStage(entity.stage)) {
    return 'Entity lifecycle stage is invalid.';
  }
  if (!inUnit(entity.growth)) {
    return 'Growth progression is outside 0–1.';
  }
  if (!inUnit(entity.health)) {
    return 'Health is outside 0–1.';
  }
  const species = getSpecies(entity.speciesId);
  if (!finite(entity.biomass) || entity.biomass < 0 || entity.biomass > species.maxBiomass) {
    return 'Biomass is outside the species range.';
  }
  if (!Number.isInteger(entity.reproCooldownTicks) || entity.reproCooldownTicks < 0) {
    return 'Reproduction cooldown is invalid.';
  }
  if (!Number.isInteger(entity.stressTicks) || entity.stressTicks < 0) {
    return 'Stress duration is invalid.';
  }
  if (
    entity.lastReproTick !== null &&
    (!Number.isInteger(entity.lastReproTick) || entity.lastReproTick < 0)
  ) {
    return 'Last reproduction tick is invalid.';
  }
  if (typeof entity.dead !== 'boolean' || (entity.dead && entity.stage !== 'dead')) {
    return 'Entity mortality state is inconsistent.';
  }
  if (!entity.dead && entity.stage === 'dead') {
    return 'Living entity cannot use the dead stage.';
  }
  if (entity.dead && entity.reproCooldownTicks !== 0) {
    return 'Dead entity cannot keep a reproduction cooldown.';
  }
  return null;
}

export function validateVegetation(state: VegetationState): string | null {
  if (state.schemaVersion !== VEGETATION_SCHEMA_VERSION) {
    return 'Unsupported vegetation schema version.';
  }
  if (state.rulesVersion !== VEGETATION_RULES_VERSION) {
    return 'Unsupported vegetation rules version.';
  }
  if (
    !Number.isInteger(state.width) ||
    !Number.isInteger(state.height) ||
    state.width < 8 ||
    state.height < 8 ||
    state.width > 512 ||
    state.height > 512
  ) {
    return 'Vegetation dimensions are invalid.';
  }
  const tiles = state.width * state.height;
  if (
    state.nutrients.length !== tiles ||
    state.organicMatter.length !== tiles ||
    state.shade.length !== tiles
  ) {
    return 'Vegetation planes do not match the world size.';
  }
  if (!Number.isInteger(state.revision) || state.revision < 0) {
    return 'Vegetation revision is invalid.';
  }
  if (
    !Number.isInteger(state.rngState) ||
    state.rngState < 0 ||
    state.rngState > 4_294_967_295
  ) {
    return 'Vegetation random state is invalid.';
  }
  if (!Number.isInteger(state.nextEntityId) || state.nextEntityId <= 0) {
    return 'Next entity id is invalid.';
  }
  if (state.entities.length > tiles + MAX_DEAD_RECORDS) {
    return 'Vegetation entity count exceeds the supported limit.';
  }

  const ids = new Set<number>();
  const occupied = new Set<number>();
  let dead = 0;
  for (const entity of state.entities) {
    if (ids.has(entity.id)) {
      return 'Duplicate vegetation entity id.';
    }
    ids.add(entity.id);
    if (entity.id >= state.nextEntityId) {
      return 'Entity id exceeds the next id counter.';
    }
    const issue = validateVegetationEntity(entity, state);
    if (issue) {
      return issue;
    }
    if (entity.dead) {
      dead += 1;
      continue;
    }
    const key = entity.y * state.width + entity.x;
    if (occupied.has(key)) {
      return 'More than one living plant occupies a tile.';
    }
    occupied.add(key);
  }
  if (dead > MAX_DEAD_RECORDS) {
    return 'Too many dead vegetation records.';
  }

  for (const entity of state.byTile.values()) {
    const key = entity.y * state.width + entity.x;
    if (entity.dead || !ids.has(entity.id) || !occupied.has(key)) {
      return 'Occupancy index is inconsistent.';
    }
  }
  return null;
}

export function assertValidVegetation(state: VegetationState): void {
  const issue = validateVegetation(state);
  if (issue !== null) {
    throw new VegetationError('invalid_state', issue);
  }
}
