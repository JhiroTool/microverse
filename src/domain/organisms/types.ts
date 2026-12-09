/**
 * Organism domain.
 *
 * Organisms are independent agents with authoritative tile coordinates and
 * normalized biological needs. Several organisms may share a tile; vegetation
 * occupancy remains a separate one-plant-per-tile structure.
 *
 * Normalized values:
 * - health:   0 = dead/exhausted, 1 = fully healthy
 * - hunger:   0 = satisfied, 1 = maximum hunger
 * - energy:   0 = exhausted, 1 = full reserves
 * - hydration: 0 = severely dehydrated, 1 = fully hydrated
 */

export const ORGANISM_SCHEMA_VERSION = 1;
export const ORGANISM_RULES_VERSION = 1;

/** Organism behavior advances once per simulated hour, like vegetation. */
export const ORGANISM_INTERVAL_TICKS = 6;

export const MAX_ORGANISMS_PER_TILE = 3;
export const MAX_DEAD_ORGANISMS = 256;
export const MAX_ECOLOGICAL_EVENTS = 64;
export const MAX_SEARCH_RADIUS = 6;
export const MAX_GROUP_INTRODUCTION = 10;

export type OrganismSpeciesId =
  | 'earthworm'
  | 'butterfly'
  | 'bee'
  | 'ant'
  | 'snail'
  | 'fish'
  | 'frog'
  | 'desert_beetle'
  | 'small_lizard'
  | 'dragonfly'
  | 'water_snail'
  | 'tropical_butterfly'
  | 'gecko'
  | 'tundra_beetle'
  | 'small_tundra_rodent';

/**
 * Optional starting biodiversity for newly created worlds. Existing worlds are
 * never seeded automatically and default to `none`.
 */
export type InitialBiodiversity = 'none' | 'low' | 'balanced';

export type HabitatCategory =
  | 'terrestrial'
  | 'aquatic'
  | 'amphibious'
  | 'flying'
  | 'soil';

export type ActivityPeriod = 'day' | 'night' | 'any';

export type EcologicalRole =
  | 'decomposer'
  | 'pollinator'
  | 'scavenger'
  | 'herbivore'
  | 'aquatic_consumer'
  | 'predator';

export type OrganismBehavior =
  | 'idle'
  | 'exploring'
  | 'searching_food'
  | 'moving_to_food'
  | 'feeding'
  | 'searching_water'
  | 'moving_to_water'
  | 'moving_to_habitat'
  | 'resting'
  | 'avoiding_stress'
  | 'reproducing'
  | 'dead';

export type OrganismTargetKind =
  | 'vegetation'
  | 'flower'
  | 'organic'
  | 'aquatic_food'
  | 'prey'
  | 'water'
  | null;

export type OrganismDeathCause =
  | 'age'
  | 'starvation'
  | 'dehydration'
  | 'stress'
  | 'predation'
  | 'removed'
  | null;

export type EcologicalEventType =
  | 'organism_introduced'
  | 'organism_born'
  | 'organism_died'
  | 'species_extinct'
  | 'pollination'
  | 'vegetation_damage'
  | 'predation'
  | 'population_limit';

export interface EcologicalEvent {
  type: EcologicalEventType;
  tick: number;
  speciesId: OrganismSpeciesId;
  relatedSpeciesId?: OrganismSpeciesId;
  organismId?: number;
  x?: number;
  y?: number;
  /** Present on organism_died so analytics can separate mortality causes. */
  cause?: OrganismDeathCause;
}

export interface OrganismEntity {
  id: number;
  speciesId: OrganismSpeciesId;
  x: number;
  y: number;
  /** Last authoritative tile, used only for rendering interpolation. */
  prevX: number;
  prevY: number;
  birthTick: number;
  /** Simulated ticks lived. */
  ageTicks: number;
  health: number;
  hunger: number;
  energy: number;
  hydration: number;
  behavior: OrganismBehavior;
  targetKind: OrganismTargetKind;
  targetX: number | null;
  targetY: number | null;
  targetEntityId: number | null;
  reproCooldownTicks: number;
  stressTicks: number;
  lastMoveTick: number;
  lastFeedTick: number;
  lastBehaviorTick: number;
  dead: boolean;
  deathCause: OrganismDeathCause;
  /** Remaining unconsumed body mass available to decomposition. */
  carcass: number;
}

export interface OrganismStats {
  living: number;
  dead: number;
  speciesCount: number;
  averageHealth: number;
  births: number;
  deaths: number;
  populationBySpecies: Partial<Record<OrganismSpeciesId, number>>;
}

export interface OrganismState {
  schemaVersion: number;
  rulesVersion: number;
  revision: number;
  width: number;
  height: number;
  initialized: boolean;
  reproductionEnabled: boolean;
  rngState: number;
  nextEntityId: number;
  entities: OrganismEntity[];
  /** Living organisms by tile index; bounded by MAX_ORGANISMS_PER_TILE. */
  byTile: Map<number, OrganismEntity[]>;
  /** Bounded floral nectar per tile, 0–255. */
  nectar: Uint8Array;
  /** Simplified aquatic food per water tile, 0–255. */
  aquaticFood: Uint8Array;
  events: EcologicalEvent[];
  stats: OrganismStats;
}

export function emptyOrganismStats(): OrganismStats {
  return {
    living: 0,
    dead: 0,
    speciesCount: 0,
    averageHealth: 0,
    births: 0,
    deaths: 0,
    populationBySpecies: {},
  };
}

export function createEmptyOrganisms(
  width: number,
  height: number,
  rngState = 1,
): OrganismState {
  const tiles = width * height;
  return {
    schemaVersion: ORGANISM_SCHEMA_VERSION,
    rulesVersion: ORGANISM_RULES_VERSION,
    revision: 0,
    width,
    height,
    initialized: false,
    reproductionEnabled: true,
    rngState: rngState >>> 0,
    nextEntityId: 1,
    entities: [],
    byTile: new Map(),
    nectar: new Uint8Array(tiles),
    aquaticFood: new Uint8Array(tiles),
    events: [],
    stats: emptyOrganismStats(),
  };
}

export function cloneOrganisms(state: OrganismState): OrganismState {
  const clone: OrganismState = {
    ...state,
    entities: state.entities.map((entity) => ({ ...entity })),
    byTile: new Map(),
    nectar: state.nectar.slice(),
    aquaticFood: state.aquaticFood.slice(),
    events: state.events.map((event) => ({ ...event })),
    stats: { ...state.stats, populationBySpecies: { ...state.stats.populationBySpecies } },
  };
  refreshOrganismDerived(clone);
  return clone;
}

export function organismIndex(state: OrganismState, x: number, y: number): number {
  return y * state.width + x;
}

export function organismsAt(state: OrganismState, x: number, y: number): OrganismEntity[] {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
    return [];
  }
  return state.byTile.get(organismIndex(state, x, y)) ?? [];
}

export function organismById(state: OrganismState, id: number): OrganismEntity | null {
  return state.entities.find((entity) => entity.id === id) ?? null;
}

export function refreshOrganismDerived(state: OrganismState): void {
  const byTile = new Map<number, OrganismEntity[]>();
  const populationBySpecies: Partial<Record<OrganismSpeciesId, number>> = {};
  let living = 0;
  let dead = 0;
  let healthSum = 0;

  // Stable processing/display order: entity ids are deterministic creation ids.
  const sorted = [...state.entities].sort((left, right) => left.id - right.id);
  for (const entity of sorted) {
    if (entity.dead) {
      dead += 1;
      continue;
    }
    living += 1;
    healthSum += entity.health;
    populationBySpecies[entity.speciesId] =
      (populationBySpecies[entity.speciesId] ?? 0) + 1;
    const key = entity.y * state.width + entity.x;
    const list = byTile.get(key);
    if (list) {
      list.push(entity);
    } else {
      byTile.set(key, [entity]);
    }
  }

  state.byTile = byTile;
  state.stats = {
    living,
    dead,
    speciesCount: Object.keys(populationBySpecies).length,
    averageHealth: living === 0 ? 0 : healthSum / living,
    births: state.stats.births,
    deaths: state.stats.deaths,
    populationBySpecies,
  };
}

export function organismCapacityFor(width: number, height: number): number {
  const tiles = width * height;
  if (tiles <= 576) {
    return 48;
  }
  if (tiles <= 2304) {
    return 96;
  }
  return 160;
}

export function speciesCapacityFor(width: number, height: number): number {
  return Math.max(4, Math.floor(organismCapacityFor(width, height) * 0.35));
}

export function pushEvent(state: OrganismState, event: EcologicalEvent): void {
  state.events.push(event);
  if (state.events.length > MAX_ECOLOGICAL_EVENTS) {
    state.events.splice(0, state.events.length - MAX_ECOLOGICAL_EVENTS);
  }
}
