import { getOrganismSpeciesOrNull } from '@/domain/organisms/species';
import {
  ORGANISM_RULES_VERSION,
  ORGANISM_SCHEMA_VERSION,
  createEmptyOrganisms,
  refreshOrganismDerived,
  type EcologicalEvent,
  type OrganismBehavior,
  type OrganismDeathCause,
  type OrganismEntity,
  type OrganismState,
  type OrganismTargetKind,
} from '@/domain/organisms/types';
import { OrganismError, validateOrganisms } from '@/domain/organisms/validation';

/**
 * Organism persistence codec.
 *
 * Organism state is one bounded JSON document: 160 organisms, two small planes
 * and at most 64 aggregated events. JSON keeps migration and diagnostics simple
 * without storing one row per organism; the population and event caps bound its
 * size. Rendering data is never stored.
 */

interface EncodedOrganisms {
  version: number;
  rules: number;
  revision: number;
  width: number;
  height: number;
  initialized: boolean;
  reproductionEnabled: boolean;
  rngState: number;
  nextEntityId: number;
  births: number;
  deaths: number;
  nectar: number[];
  aquaticFood: number[];
  entities: OrganismEntity[];
  events: EcologicalEvent[];
}

const BEHAVIORS = new Set<OrganismBehavior>([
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new OrganismError('corrupt', `Organism field ${field} is invalid.`);
  }
  return value;
}

function readInteger(value: unknown, field: string): number {
  const number = readNumber(value, field);
  if (!Number.isInteger(number)) {
    throw new OrganismError('corrupt', `Organism field ${field} must be an integer.`);
  }
  return number;
}

function readNullableInteger(value: unknown, field: string): number | null {
  if (value === null) {
    return null;
  }
  return readInteger(value, field);
}

function readUnit(value: unknown, field: string): number {
  const number = readNumber(value, field);
  if (number < 0 || number > 1) {
    throw new OrganismError('corrupt', `Organism field ${field} is outside 0–1.`);
  }
  return number;
}

function parseBehavior(value: unknown): OrganismBehavior {
  if (typeof value !== 'string' || !BEHAVIORS.has(value as OrganismBehavior)) {
    throw new OrganismError('corrupt', 'Organism behavior is invalid.');
  }
  return value as OrganismBehavior;
}

function parseTarget(value: unknown): OrganismTargetKind {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || !TARGETS.has(value)) {
    throw new OrganismError('corrupt', 'Organism target kind is invalid.');
  }
  return value as OrganismTargetKind;
}

function parseDeathCause(value: unknown): OrganismDeathCause {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string' || !DEATH_CAUSES.has(value)) {
    throw new OrganismError('corrupt', 'Organism death cause is invalid.');
  }
  return value as OrganismDeathCause;
}

function parseEntity(raw: unknown): OrganismEntity {
  if (!isRecord(raw)) {
    throw new OrganismError('corrupt', 'Organism entity is not an object.');
  }
  if (typeof raw.speciesId !== 'string' || !getOrganismSpeciesOrNull(raw.speciesId)) {
    throw new OrganismError('corrupt', 'Organism species is unsupported.');
  }
  return {
    id: readInteger(raw.id, 'id'),
    speciesId: raw.speciesId as OrganismEntity['speciesId'],
    x: readInteger(raw.x, 'x'),
    y: readInteger(raw.y, 'y'),
    prevX: readInteger(raw.prevX, 'prevX'),
    prevY: readInteger(raw.prevY, 'prevY'),
    birthTick: readInteger(raw.birthTick, 'birthTick'),
    ageTicks: readInteger(raw.ageTicks, 'ageTicks'),
    health: readUnit(raw.health, 'health'),
    hunger: readUnit(raw.hunger, 'hunger'),
    energy: readUnit(raw.energy, 'energy'),
    hydration: readUnit(raw.hydration, 'hydration'),
    behavior: parseBehavior(raw.behavior),
    targetKind: parseTarget(raw.targetKind),
    targetX: readNullableInteger(raw.targetX, 'targetX'),
    targetY: readNullableInteger(raw.targetY, 'targetY'),
    targetEntityId: readNullableInteger(raw.targetEntityId, 'targetEntityId'),
    reproCooldownTicks: readInteger(raw.reproCooldownTicks, 'reproCooldownTicks'),
    stressTicks: readInteger(raw.stressTicks, 'stressTicks'),
    lastMoveTick: readInteger(raw.lastMoveTick, 'lastMoveTick'),
    lastFeedTick: readInteger(raw.lastFeedTick, 'lastFeedTick'),
    lastBehaviorTick: readInteger(raw.lastBehaviorTick, 'lastBehaviorTick'),
    dead: raw.dead === true,
    deathCause: parseDeathCause(raw.deathCause),
    carcass: readNumber(raw.carcass, 'carcass'),
  };
}

function parseEvent(raw: unknown): EcologicalEvent {
  if (!isRecord(raw)) {
    throw new OrganismError('corrupt', 'Ecological event is not an object.');
  }
  if (typeof raw.type !== 'string' || typeof raw.speciesId !== 'string') {
    throw new OrganismError('corrupt', 'Ecological event has invalid identifiers.');
  }
  const event: EcologicalEvent = {
    type: raw.type as EcologicalEvent['type'],
    tick: readInteger(raw.tick, 'event.tick'),
    speciesId: raw.speciesId as EcologicalEvent['speciesId'],
  };
  if (raw.relatedSpeciesId !== undefined) {
    if (typeof raw.relatedSpeciesId !== 'string') {
      throw new OrganismError('corrupt', 'Ecological event relation is invalid.');
    }
    event.relatedSpeciesId = raw.relatedSpeciesId as EcologicalEvent['relatedSpeciesId'];
  }
  if (raw.organismId !== undefined) {
    event.organismId = readInteger(raw.organismId, 'event.organismId');
  }
  if (raw.x !== undefined) {
    event.x = readInteger(raw.x, 'event.x');
  }
  if (raw.y !== undefined) {
    event.y = readInteger(raw.y, 'event.y');
  }
  if (raw.cause !== undefined) {
    event.cause = parseDeathCause(raw.cause);
  }
  return event;
}

export function encodeOrganisms(state: OrganismState): string {
  const payload: EncodedOrganisms = {
    version: state.schemaVersion,
    rules: state.rulesVersion,
    revision: state.revision,
    width: state.width,
    height: state.height,
    initialized: state.initialized,
    reproductionEnabled: state.reproductionEnabled,
    rngState: state.rngState,
    nextEntityId: state.nextEntityId,
    births: state.stats.births,
    deaths: state.stats.deaths,
    nectar: Array.from(state.nectar),
    aquaticFood: Array.from(state.aquaticFood),
    entities: state.entities,
    events: state.events,
  };
  return JSON.stringify(payload);
}

export function decodeOrganisms(
  text: string | null,
  width: number,
  height: number,
): OrganismState | null {
  if (text === null || text.length === 0) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new OrganismError('corrupt', 'Organism state is not valid JSON.');
  }
  if (!isRecord(raw)) {
    throw new OrganismError('corrupt', 'Organism state is not an object.');
  }
  if (readInteger(raw.version, 'version') !== ORGANISM_SCHEMA_VERSION) {
    throw new OrganismError('unsupported', 'Unsupported organism schema version.');
  }
  if (readInteger(raw.rules, 'rules') !== ORGANISM_RULES_VERSION) {
    throw new OrganismError('unsupported', 'Unsupported organism rules version.');
  }
  if (readInteger(raw.width, 'width') !== width || readInteger(raw.height, 'height') !== height) {
    throw new OrganismError('corrupt', 'Organism state does not match the world size.');
  }
  if (!Array.isArray(raw.nectar) || !Array.isArray(raw.aquaticFood) || !Array.isArray(raw.entities)) {
    throw new OrganismError('corrupt', 'Organism state is missing required arrays.');
  }

  const state = createEmptyOrganisms(width, height, readInteger(raw.rngState, 'rngState'));
  state.initialized = raw.initialized === true;
  state.reproductionEnabled = raw.reproductionEnabled !== false;
  state.revision = readInteger(raw.revision, 'revision');
  state.nextEntityId = readInteger(raw.nextEntityId, 'nextEntityId');
  state.stats.births = readInteger(raw.births, 'births');
  state.stats.deaths = readInteger(raw.deaths, 'deaths');

  if (raw.nectar.length !== state.nectar.length || raw.aquaticFood.length !== state.nectar.length) {
    throw new OrganismError('corrupt', 'Organism resource planes do not match the world.');
  }
  raw.nectar.forEach((value, index) => {
    state.nectar[index] = Math.max(0, Math.min(255, readInteger(value, 'nectar')));
  });
  raw.aquaticFood.forEach((value, index) => {
    state.aquaticFood[index] = Math.max(0, Math.min(255, readInteger(value, 'aquaticFood')));
  });
  state.entities = raw.entities.map(parseEntity);

  if (raw.events !== undefined) {
    if (!Array.isArray(raw.events)) {
      throw new OrganismError('corrupt', 'Organism event history is invalid.');
    }
    state.events = raw.events.map(parseEvent);
  }

  refreshOrganismDerived(state);
  const issue = validateOrganisms(state);
  if (issue !== null) {
    throw new OrganismError(issue.includes('version') ? 'unsupported' : 'corrupt', issue);
  }
  return state;
}
