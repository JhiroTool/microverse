/**
 * Vegetation domain.
 *
 * One living plant per tile. Entities carry biological state; species carry
 * shared configuration. Derived values (biomass, occupancy, statistics,
 * suitability) are recomputed rather than stored twice.
 */

export const VEGETATION_SCHEMA_VERSION = 1;
export const VEGETATION_RULES_VERSION = 1;

/** Biological updates run once per simulated hour (six 10-minute ticks). */
export const BIOLOGICAL_INTERVAL_TICKS = 6;
export const BIOLOGICAL_HOURS_PER_UPDATE = 1;

/** Bounded workloads for reproduction and dead records. */
export const MAX_REPRODUCTION_ATTEMPTS_PER_UPDATE = 32;
export const MAX_DEAD_RECORDS = 1024;

export type VegetationSpeciesId =
  | 'grass'
  | 'moss'
  | 'fern'
  | 'shrub'
  | 'wildflower'
  | 'deciduous_tree'
  | 'aquatic_plant'
  | 'cactus'
  | 'succulent'
  | 'desert_shrub'
  | 'reed'
  | 'water_lily'
  | 'marsh_grass'
  | 'palm_tree'
  | 'tropical_fern'
  | 'tropical_flower'
  | 'lichen'
  | 'arctic_moss'
  | 'dwarf_shrub';

export type VegetationCategory =
  | 'groundcover'
  | 'moss'
  | 'fern'
  | 'shrub'
  | 'flower'
  | 'tree'
  | 'aquatic'
  | 'succulent';

export const VEGETATION_STAGES = [
  'seed',
  'sprout',
  'juvenile',
  'mature',
  'aging',
  'dead',
] as const;
export type VegetationStage = (typeof VEGETATION_STAGES)[number];

export type VegetationStressReason =
  | 'water'
  | 'flooding'
  | 'cold'
  | 'heat'
  | 'sunlight'
  | 'nutrients'
  | 'terrain'
  | 'aging';

export const VEGETATION_STAGE_LABELS: Record<VegetationStage, string> = {
  seed: 'Seed',
  sprout: 'Sprout',
  juvenile: 'Juvenile',
  mature: 'Mature',
  aging: 'Aging',
  dead: 'Dead',
};

export const VEGETATION_STRESS_LABELS: Record<VegetationStressReason, string> = {
  water: 'Insufficient water',
  flooding: 'Excess water',
  cold: 'Low temperature',
  heat: 'High temperature',
  sunlight: 'Insufficient sunlight',
  nutrients: 'Nutrient deficiency',
  terrain: 'Unsuitable terrain',
  aging: 'Biological aging',
};

export interface VegetationEntity {
  id: number;
  speciesId: VegetationSpeciesId;
  x: number;
  y: number;
  birthTick: number;
  /** Simulated ticks lived. */
  ageTicks: number;
  stage: VegetationStage;
  /** 0–1 growth progression. */
  growth: number;
  /** 0–1 health. */
  health: number;
  /** Cached from growth × species maximum, for accounting and display. */
  biomass: number;
  reproCooldownTicks: number;
  /** Consecutive stressed biological updates, used for explanations. */
  stressTicks: number;
  lastReproTick: number | null;
  /** Set by a pollinator visit; consumed by the next successful reproduction. */
  pollinated: boolean;
  dead: boolean;
}

export interface VegetationStats {
  living: number;
  dead: number;
  coverage: number;
  speciesCount: number;
  averageHealth: number;
}

export interface VegetationState {
  schemaVersion: number;
  rulesVersion: number;
  revision: number;
  width: number;
  height: number;
  initialized: boolean;
  reproductionEnabled: boolean;
  rngState: number;
  nextEntityId: number;
  entities: VegetationEntity[];
  /** Living entities only: planting respects one living plant per tile. */
  byTile: Map<number, VegetationEntity>;
  /** Available soil nutrients, per tile, 0–255. */
  nutrients: Uint8Array;
  /** Leaf litter and unrecycled organic matter, per tile, 0–255. */
  organicMatter: Uint8Array;
  /** Local shade, per tile, 0–255 (0 = full sun). */
  shade: Uint8Array;
  stats: VegetationStats;
}

export function emptyVegetationStats(): VegetationStats {
  return { living: 0, dead: 0, coverage: 0, speciesCount: 0, averageHealth: 0 };
}

export function createEmptyVegetation(
  width: number,
  height: number,
  rngState = 1,
): VegetationState {
  const tiles = width * height;
  return {
    schemaVersion: VEGETATION_SCHEMA_VERSION,
    rulesVersion: VEGETATION_RULES_VERSION,
    revision: 0,
    width,
    height,
    initialized: false,
    reproductionEnabled: true,
    rngState: rngState >>> 0,
    nextEntityId: 1,
    entities: [],
    byTile: new Map(),
    nutrients: new Uint8Array(tiles),
    organicMatter: new Uint8Array(tiles),
    shade: new Uint8Array(tiles),
    stats: emptyVegetationStats(),
  };
}

/** Deep copy so simulation updates are atomic and duplicates never share state. */
export function cloneVegetation(state: VegetationState): VegetationState {
  const entities = state.entities.map((entity) => ({ ...entity }));
  const clone: VegetationState = {
    ...state,
    entities,
    byTile: new Map(),
    nutrients: state.nutrients.slice(),
    organicMatter: state.organicMatter.slice(),
    shade: state.shade.slice(),
    stats: { ...state.stats },
  };
  // Rebuild occupancy from the copied entities so a draft starts consistent.
  refreshVegetationDerived(clone);
  return clone;
}

export function vegetationIndex(state: VegetationState, x: number, y: number): number {
  return y * state.width + x;
}

export function vegetationAt(state: VegetationState, index: number): VegetationEntity | null {
  return state.byTile.get(index) ?? null;
}

export function entityAtTile(
  state: VegetationState,
  x: number,
  y: number,
): VegetationEntity | null {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
    return null;
  }
  return state.byTile.get(vegetationIndex(state, x, y)) ?? null;
}

/** Rebuilds occupancy and statistics from the entity list. */
export function refreshVegetationDerived(state: VegetationState): void {
  const byTile = new Map<number, VegetationEntity>();
  let living = 0;
  let dead = 0;
  let healthSum = 0;
  const species = new Set<VegetationSpeciesId>();

  for (const entity of state.entities) {
    if (entity.dead) {
      dead += 1;
      continue;
    }
    living += 1;
    healthSum += entity.health;
    species.add(entity.speciesId);
    byTile.set(entity.y * state.width + entity.x, entity);
  }

  state.byTile = byTile;
  state.stats = {
    living,
    dead,
    coverage: state.width * state.height === 0 ? 0 : living / (state.width * state.height),
    speciesCount: species.size,
    averageHealth: living === 0 ? 0 : healthSum / living,
  };
}

export function maxPopulationFor(width: number, height: number): number {
  return width * height;
}
