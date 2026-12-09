import { SPECIES_LIST, getSpeciesOrNull } from '@/domain/vegetation/species';
import {
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
  VEGETATION_STAGES,
  createEmptyVegetation,
  refreshVegetationDerived,
  type VegetationEntity,
  type VegetationStage,
  type VegetationState,
} from '@/domain/vegetation/types';
import { VegetationError, validateVegetation } from '@/domain/vegetation/validation';

import { rebuildShade } from './shade';

/**
 * Compact vegetation persistence codec.
 *
 * A world with thousands of plants is a single BLOB: a small header, the
 * nutrient and organic-matter planes, then fixed-size entity records. No JSON
 * per entity, no species definitions repeated, and no unbounded history.
 */

const MAGIC = 0x4d565647; // "MVVG"
const HEADER_SIZE = 32;
const ENTITY_SIZE = 34;
const NULL_TICK = 0xffffffff;

const STAGE_INDEX = new Map<VegetationStage, number>(
  VEGETATION_STAGES.map((stage, index) => [stage, index]),
);

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  const clamped = Math.max(0, Math.min(0xffff, Math.round(value)));
  bytes[offset] = clamped & 0xff;
  bytes[offset + 1] = (clamped >> 8) & 0xff;
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  const clamped = value >>> 0;
  bytes[offset] = clamped & 0xff;
  bytes[offset + 1] = (clamped >>> 8) & 0xff;
  bytes[offset + 2] = (clamped >>> 16) & 0xff;
  bytes[offset + 3] = (clamped >>> 24) & 0xff;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

export function encodeVegetation(state: VegetationState): Uint8Array {
  const tiles = state.width * state.height;
  const entities = [...state.entities].sort((left, right) => left.id - right.id);
  const bytes = new Uint8Array(
    HEADER_SIZE + tiles * 2 + entities.length * ENTITY_SIZE,
  );

  writeU32(bytes, 0, MAGIC);
  bytes[4] = state.schemaVersion;
  bytes[5] = state.rulesVersion;
  bytes[6] = (state.initialized ? 1 : 0) | (state.reproductionEnabled ? 2 : 0);
  bytes[7] = 0;
  writeU32(bytes, 8, state.nextEntityId);
  writeU32(bytes, 12, state.rngState);
  writeU32(bytes, 16, state.revision);
  writeU32(bytes, 20, tiles);
  writeU32(bytes, 24, tiles);
  writeU32(bytes, 28, entities.length);

  let offset = HEADER_SIZE;
  for (let index = 0; index < tiles; index += 1) {
    bytes[offset + index] = state.nutrients[index] ?? 0;
  }
  offset += tiles;
  for (let index = 0; index < tiles; index += 1) {
    bytes[offset + index] = state.organicMatter[index] ?? 0;
  }
  offset += tiles;

  for (const entity of entities) {
    writeU32(bytes, offset, entity.id);
    bytes[offset + 4] = getSpeciesOrNull(entity.speciesId)
      ? speciesIndex(entity.speciesId)
      : 0;
    bytes[offset + 5] = STAGE_INDEX.get(entity.stage) ?? 0;
    bytes[offset + 6] = (entity.dead ? 1 : 0) | (entity.pollinated ? 2 : 0);
    bytes[offset + 7] = 0;
    writeU16(bytes, offset + 8, entity.x);
    writeU16(bytes, offset + 10, entity.y);
    writeU32(bytes, offset + 12, entity.birthTick);
    writeU32(bytes, offset + 16, entity.ageTicks);
    writeU16(bytes, offset + 20, entity.growth * 0xffff);
    writeU16(bytes, offset + 22, entity.health * 0xffff);
    writeU16(bytes, offset + 24, entity.biomass);
    writeU16(bytes, offset + 26, entity.reproCooldownTicks);
    writeU16(bytes, offset + 28, entity.stressTicks);
    writeU32(bytes, offset + 30, entity.lastReproTick === null ? NULL_TICK : entity.lastReproTick);
    offset += ENTITY_SIZE;
  }

  return bytes;
}

/**
 * Species are stored as a one-byte index into the append-only species list.
 * The first seven entries are the original temperate set; every later biome
 * species follows in definition order. New species must be appended, never
 * reordered, or existing saved worlds would decode into the wrong plants.
 */
const SPECIES_INDEX = new Map<string, number>(
  SPECIES_LIST.map((species, index) => [species.id, index + 1]),
);

function speciesIndex(speciesId: string): number {
  return SPECIES_INDEX.get(speciesId) ?? 0;
}

function speciesFromIndex(index: number): VegetationEntity['speciesId'] | null {
  if (!Number.isInteger(index) || index < 1 || index > SPECIES_LIST.length) {
    return null;
  }
  return SPECIES_LIST[index - 1]?.id ?? null;
}

export function decodeVegetation(
  bytes: Uint8Array,
  width: number,
  height: number,
): VegetationState {
  if (bytes.length < HEADER_SIZE) {
    throw new VegetationError('corrupt', 'Vegetation state is too short.');
  }
  if (readU32(bytes, 0) !== MAGIC) {
    throw new VegetationError('corrupt', 'Vegetation state header is invalid.');
  }
  const schemaVersion = bytes[4] ?? 0;
  const rulesVersion = bytes[5] ?? 0;
  if (schemaVersion !== VEGETATION_SCHEMA_VERSION || rulesVersion !== VEGETATION_RULES_VERSION) {
    throw new VegetationError('unsupported', 'Unsupported vegetation state version.');
  }

  const tiles = width * height;
  const flags = bytes[6] ?? 0;
  const nextEntityId = readU32(bytes, 8);
  const rngState = readU32(bytes, 12);
  const revision = readU32(bytes, 16);
  const nutrientLength = readU32(bytes, 20);
  const organicLength = readU32(bytes, 24);
  const count = readU32(bytes, 28);

  if (nutrientLength !== tiles || organicLength !== tiles) {
    throw new VegetationError('corrupt', 'Vegetation planes do not match the world size.');
  }
  if (count > tiles + 1024) {
    throw new VegetationError('corrupt', 'Vegetation entity count is not supported.');
  }
  const expected = HEADER_SIZE + tiles * 2 + count * ENTITY_SIZE;
  if (bytes.length !== expected) {
    throw new VegetationError('corrupt', 'Vegetation state length does not match its header.');
  }

  const state = createEmptyVegetation(width, height, rngState);
  state.schemaVersion = schemaVersion;
  state.rulesVersion = rulesVersion;
  state.revision = revision;
  state.initialized = (flags & 1) !== 0;
  state.reproductionEnabled = (flags & 2) !== 0;
  state.nextEntityId = nextEntityId;

  let offset = HEADER_SIZE;
  for (let index = 0; index < tiles; index += 1) {
    state.nutrients[index] = bytes[offset + index] ?? 0;
  }
  offset += tiles;
  for (let index = 0; index < tiles; index += 1) {
    state.organicMatter[index] = bytes[offset + index] ?? 0;
  }
  offset += tiles;

  for (let index = 0; index < count; index += 1) {
    const id = readU32(bytes, offset);
    const speciesId = speciesFromIndex(bytes[offset + 4] ?? 0);
    const stageIndex = bytes[offset + 5] ?? 0;
    const stage = VEGETATION_STAGES[stageIndex];
    if (!speciesId || !stage) {
      throw new VegetationError('corrupt', 'Vegetation entity has an unsupported species or stage.');
    }
    const flagsByte = bytes[offset + 6] ?? 0;
    const dead = (flagsByte & 1) !== 0;
    const pollinated = (flagsByte & 2) !== 0;
    const entity: VegetationEntity = {
      id,
      speciesId,
      x: readU16(bytes, offset + 8),
      y: readU16(bytes, offset + 10),
      birthTick: readU32(bytes, offset + 12),
      ageTicks: readU32(bytes, offset + 16),
      stage: dead ? 'dead' : stage,
      growth: readU16(bytes, offset + 20) / 0xffff,
      health: readU16(bytes, offset + 22) / 0xffff,
      biomass: readU16(bytes, offset + 24),
      reproCooldownTicks: readU16(bytes, offset + 26),
      stressTicks: readU16(bytes, offset + 28),
      lastReproTick: readU32(bytes, offset + 30) === NULL_TICK ? null : readU32(bytes, offset + 30),
      pollinated,
      dead,
    };
    state.entities.push(entity);
    offset += ENTITY_SIZE;
  }

  refreshVegetationDerived(state);
  rebuildShade(state);

  const issue = validateVegetation(state);
  if (issue !== null) {
    throw new VegetationError('corrupt', issue);
  }
  return state;
}
