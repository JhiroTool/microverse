import {
  ORGANISM_SPECIES_LIST,
  getOrganismSpecies,
} from '@/domain/organisms/species';
import {
  MAX_ORGANISMS_PER_TILE,
  ORGANISM_INTERVAL_TICKS,
  cloneOrganisms,
  organismCapacityFor,
  organismIndex,
  organismsAt,
  pushEvent,
  refreshOrganismDerived,
  speciesCapacityFor,
  type OrganismEntity,
  type OrganismState,
  type OrganismTargetKind,
} from '@/domain/organisms/types';
import { assertValidOrganisms } from '@/domain/organisms/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import type { VegetationEntity, VegetationState } from '@/domain/vegetation/types';
import { stageForGrowth } from '@/domain/vegetation/lifecycle';
import { getSpecies as getPlantSpecies, producesNectar } from '@/domain/vegetation/species';
import { cloneVegetation, refreshVegetationDerived } from '@/domain/vegetation/types';
import { assertValidVegetation } from '@/domain/vegetation/validation';
import { rebuildShade } from '@/engine/vegetation/shade';
import { nextRandom } from '@/engine/vegetation/rng';

import {
  canMoveThrough,
  evaluateOrganismHabitat,
  isHabitatCompatible,
  type OrganismSuitability,
} from './habitat';

/**
 * One organism biological update (one simulated hour).
 *
 * Order: age/needs → habitat suitability → behaviour choice → movement →
 * feeding/pollination/predation → reproduction → mortality → carcass decay.
 * All changes happen on drafts of both state trees, so a failed interaction
 * cannot leave organisms and vegetation half-updated.
 *
 * Resources are processed in stable entity-id order. This is the documented
 * competition rule: the lower stable id resolves a contested resource first.
 * The organism RNG is persisted, so repeated worlds remain deterministic.
 */

export interface OrganismStepResult {
  organisms: OrganismState;
  vegetation: VegetationState;
  changed: boolean;
  births: number;
  deaths: number;
}

const NEIGHBOURS: readonly [number, number][] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

const NECTAR_MAX = 140;
const AQUATIC_FOOD_MAX = 120;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function indexOf(state: OrganismState, x: number, y: number): number {
  return y * state.width + x;
}

function isFlowering(plant: VegetationEntity): boolean {
  if (plant.dead) {
    return false;
  }
  const species = getPlantSpecies(plant.speciesId);
  return producesNectar(species) && plant.growth >= species.matureGrowth * 0.8;
}

function plantAt(vegetation: VegetationState, x: number, y: number): VegetationEntity | null {
  return vegetation.byTile.get(y * vegetation.width + x) ?? null;
}

function addOrganic(vegetation: VegetationState, index: number, amount: number): void {
  vegetation.organicMatter[index] = Math.min(
    255,
    Math.round((vegetation.organicMatter[index] ?? 0) + amount),
  );
}

function addNutrients(vegetation: VegetationState, index: number, amount: number): void {
  vegetation.nutrients[index] = Math.min(
    255,
    Math.round((vegetation.nutrients[index] ?? 0) + amount),
  );
}

function eventAt(
  state: OrganismState,
  entity: OrganismEntity,
  type: Parameters<typeof pushEvent>[1]['type'],
  tick: number,
  relatedSpeciesId?: OrganismEntity['speciesId'],
  cause?: OrganismEntity['deathCause'],
): void {
  pushEvent(state, {
    type,
    tick,
    speciesId: entity.speciesId,
    relatedSpeciesId,
    organismId: entity.id,
    x: entity.x,
    y: entity.y,
    cause: cause ?? undefined,
  });
}

function killOrganism(
  state: OrganismState,
  entity: OrganismEntity,
  cause: NonNullable<OrganismEntity['deathCause']>,
  tick: number,
  carcassShare: number,
): void {
  if (entity.dead) {
    return;
  }
  const species = getOrganismSpecies(entity.speciesId);
  entity.dead = true;
  entity.behavior = 'dead';
  entity.deathCause = cause;
  entity.carcass = species.bodyBiomass * carcassShare;
  entity.targetKind = null;
  entity.targetX = null;
  entity.targetY = null;
  entity.targetEntityId = null;
  state.stats.deaths += 1;
  eventAt(state, entity, 'organism_died', tick, undefined, cause);
}

function refreshNectarAndFood(
  organisms: OrganismState,
  vegetation: VegetationState,
  simulation: WorldSimulation,
): void {
  const daylight = simulation.sunlight > 0.15;
  for (const plant of vegetation.entities) {
    if (plant.dead) {
      continue;
    }
    const index = plant.y * vegetation.width + plant.x;
    if (isFlowering(plant) && daylight) {
      organisms.nectar[index] = Math.min(
        NECTAR_MAX,
        (organisms.nectar[index] ?? 0) + 8,
      );
    }
    if (getPlantSpecies(plant.speciesId).aquatic) {
      organisms.aquaticFood[index] = Math.min(
        AQUATIC_FOOD_MAX,
        (organisms.aquaticFood[index] ?? 0) + 6,
      );
    }
  }
}

function foodAt(
  organisms: OrganismState,
  vegetation: VegetationState,
  entity: OrganismEntity,
  x: number,
  y: number,
): boolean {
  const species = getOrganismSpecies(entity.speciesId);
  const index = indexOf(organisms, x, y);
  if (species.foods.nectar && (organisms.nectar[index] ?? 0) > 0) {
    const plant = plantAt(vegetation, x, y);
    if (plant && isFlowering(plant)) {
      return true;
    }
  }
  if (species.foods.organic && (vegetation.organicMatter[index] ?? 0) > 0) {
    return true;
  }
  if (species.foods.aquaticFood && (organisms.aquaticFood[index] ?? 0) > 0) {
    return true;
  }
  if (species.foods.vegetation.length > 0) {
    const plant = plantAt(vegetation, x, y);
    if (plant && species.foods.vegetation.includes(plant.speciesId) && plant.biomass > 1) {
      return true;
    }
  }
  if (species.foods.prey.length > 0) {
    const prey = findPreyAt(organisms, entity, species.foods.prey, x, y);
    if (prey) {
      return true;
    }
  }
  return false;
}

function findPreyAt(
  organisms: OrganismState,
  predator: OrganismEntity,
  preySpecies: readonly string[],
  x: number,
  y: number,
): OrganismEntity | null {
  for (const candidate of organismsAt(organisms, x, y)) {
    if (
      !candidate.dead &&
      candidate.id !== predator.id &&
      preySpecies.includes(candidate.speciesId)
    ) {
      return candidate;
    }
  }
  return null;
}

interface FoodTarget {
  kind: OrganismTargetKind;
  x: number;
  y: number;
  entityId: number | null;
}

function findFoodTarget(
  organisms: OrganismState,
  vegetation: VegetationState,
  entity: OrganismEntity,
): FoodTarget | null {
  const species = getOrganismSpecies(entity.speciesId);
  const radius =
    species.role === 'predator'
      ? Math.min(8, Math.max(4, species.searchRadius + 2))
      : Math.min(6, Math.max(1, species.searchRadius));
  let best: FoodTarget | null = null;
  let bestDistance = Infinity;

  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = entity.x + dx;
      const y = entity.y + dy;
      if (x < 0 || y < 0 || x >= organisms.width || y >= organisms.height) {
        continue;
      }
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (distance > radius || distance === 0) {
        continue;
      }
      let target: FoodTarget | null = null;
      if (species.foods.prey.length > 0) {
        const prey = findPreyAt(organisms, entity, species.foods.prey, x, y);
        if (prey) {
          target = { kind: 'prey', x: prey.x, y: prey.y, entityId: prey.id };
        }
      }
      if (!target && foodAt(organisms, vegetation, entity, x, y)) {
        const index = indexOf(organisms, x, y);
        if (species.foods.nectar && (organisms.nectar[index] ?? 0) > 0) {
          target = { kind: 'flower', x, y, entityId: null };
        } else if (
          species.foods.aquaticFood &&
          (organisms.aquaticFood[index] ?? 0) > 0
        ) {
          target = { kind: 'aquatic_food', x, y, entityId: null };
        } else if (
          species.foods.organic &&
          (vegetation.organicMatter[index] ?? 0) > 0
        ) {
          target = { kind: 'organic', x, y, entityId: null };
        } else if (species.foods.vegetation.length > 0) {
          const plant = plantAt(vegetation, x, y);
          if (plant) {
            target = { kind: 'vegetation', x, y, entityId: plant.id };
          }
        }
      }
      if (target && distance < bestDistance) {
        best = target;
        bestDistance = distance;
      }
    }
  }
  return best;
}

function findWaterTarget(
  organisms: OrganismState,
  grid: TerrainGrid,
  entity: OrganismEntity,
): FoodTarget | null {
  const species = getOrganismSpecies(entity.speciesId);
  const radius =
    species.role === 'predator'
      ? Math.min(8, Math.max(4, species.searchRadius + 2))
      : Math.min(6, Math.max(1, species.searchRadius));
  let best: FoodTarget | null = null;
  let bestDistance = Infinity;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = entity.x + dx;
      const y = entity.y + dy;
      if (x < 0 || y < 0 || x >= organisms.width || y >= organisms.height) {
        continue;
      }
      if (!isHabitatCompatible(species, grid, x, y)) {
        continue;
      }
      const index = indexOf(organisms, x, y);
      const water = grid.water[index] ?? 0;
      const moisture = grid.moisture[index] ?? 0;
      const usable = water > 0 || moisture >= species.preferredMoisture.min;
      if (!usable) {
        continue;
      }
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (distance < bestDistance) {
        best = { kind: 'water', x, y, entityId: null };
        bestDistance = distance;
      }
    }
  }
  return best;
}

function findHabitatTarget(
  grid: TerrainGrid,
  entity: OrganismEntity,
): FoodTarget | null {
  const species = getOrganismSpecies(entity.speciesId);
  const radius =
    species.role === 'predator'
      ? Math.min(8, Math.max(4, species.searchRadius + 2))
      : Math.min(6, Math.max(1, species.searchRadius));
  let best: FoodTarget | null = null;
  let bestDistance = Infinity;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const x = entity.x + dx;
      const y = entity.y + dy;
      if (dx === 0 && dy === 0) {
        continue;
      }
      if (!isHabitatCompatible(species, grid, x, y)) {
        continue;
      }
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (distance < bestDistance) {
        best = { kind: 'water', x, y, entityId: null };
        bestDistance = distance;
      }
    }
  }
  return best;
}

function setTarget(entity: OrganismEntity, target: FoodTarget | null): void {
  if (!target) {
    entity.targetKind = null;
    entity.targetX = null;
    entity.targetY = null;
    entity.targetEntityId = null;
    return;
  }
  entity.targetKind = target.kind;
  entity.targetX = target.x;
  entity.targetY = target.y;
  entity.targetEntityId = target.entityId;
}

function moveIndex(organisms: OrganismState, entity: OrganismEntity, x: number, y: number): void {
  const oldKey = organismIndex(organisms, entity.x, entity.y);
  const oldList = organisms.byTile.get(oldKey);
  if (oldList) {
    const position = oldList.indexOf(entity);
    if (position >= 0) {
      oldList.splice(position, 1);
    }
    if (oldList.length === 0) {
      organisms.byTile.delete(oldKey);
    }
  }
  entity.prevX = entity.x;
  entity.prevY = entity.y;
  entity.x = x;
  entity.y = y;
  const newKey = organismIndex(organisms, x, y);
  const newList = organisms.byTile.get(newKey);
  if (newList) {
    newList.push(entity);
  } else {
    organisms.byTile.set(newKey, [entity]);
  }
}

function tryMove(
  organisms: OrganismState,
  grid: TerrainGrid,
  entity: OrganismEntity,
  targetX: number,
  targetY: number,
  tick: number,
): boolean {
  const species = getOrganismSpecies(entity.speciesId);
  const candidates = [...NEIGHBOURS].sort((left, right) => {
    const leftDistance = Math.max(
      Math.abs(entity.x + left[0] - targetX),
      Math.abs(entity.y + left[1] - targetY),
    );
    const rightDistance = Math.max(
      Math.abs(entity.x + right[0] - targetX),
      Math.abs(entity.y + right[1] - targetY),
    );
    return leftDistance - rightDistance;
  });

  for (const [dx, dy] of candidates) {
    const x = entity.x + dx;
    const y = entity.y + dy;
    if (!canMoveThrough(species, grid, entity.x, entity.y, x, y)) {
      continue;
    }
    const list = organisms.byTile.get(organismIndex(organisms, x, y));
    if ((list?.length ?? 0) >= MAX_ORGANISMS_PER_TILE) {
      continue;
    }
    moveIndex(organisms, entity, x, y);
    entity.lastMoveTick = tick;
    return true;
  }
  return false;
}

function explore(
  organisms: OrganismState,
  grid: TerrainGrid,
  entity: OrganismEntity,
  tick: number,
): boolean {
  const species = getOrganismSpecies(entity.speciesId);
  const candidates: [number, number][] = [];
  for (const [dx, dy] of NEIGHBOURS) {
    const x = entity.x + dx;
    const y = entity.y + dy;
    if (!canMoveThrough(species, grid, entity.x, entity.y, x, y)) {
      continue;
    }
    if (
      (x === entity.prevX && y === entity.prevY) &&
      NEIGHBOURS.length > 1
    ) {
      continue;
    }
    const list = organisms.byTile.get(organismIndex(organisms, x, y));
    if ((list?.length ?? 0) >= MAX_ORGANISMS_PER_TILE) {
      continue;
    }
    candidates.push([x, y]);
  }
  if (candidates.length === 0) {
    return false;
  }
  const pick = candidates[Math.floor(nextRandom(organisms) * candidates.length)];
  if (!pick) {
    return false;
  }
  moveIndex(organisms, entity, pick[0], pick[1]);
  entity.lastMoveTick = tick;
  return true;
}

function damageVegetation(
  vegetation: VegetationState,
  plant: VegetationEntity,
  amount: number,
): boolean {
  if (plant.dead) {
    return false;
  }
  const species = getPlantSpecies(plant.speciesId);
  const consumed = Math.min(amount, Math.max(0, plant.biomass - 1));
  if (consumed <= 0) {
    return false;
  }
  plant.biomass = Math.max(1, plant.biomass - consumed);
  plant.growth = clamp01(plant.biomass / species.maxBiomass);
  const nextStage = stageForGrowth(plant.growth, plant.ageTicks, species);
  if (nextStage !== 'dead' && nextStage !== plant.stage) {
    plant.stage = nextStage;
  }
  plant.health = clamp01(plant.health - Math.min(0.12, consumed / species.maxBiomass));
  if (plant.health <= 0) {
    plant.dead = true;
    plant.stage = 'dead';
  }
  refreshVegetationDerived(vegetation);
  rebuildShade(vegetation);
  return true;
}

function feedAt(
  organisms: OrganismState,
  vegetation: VegetationState,
  entity: OrganismEntity,
  simulation: WorldSimulation,
): boolean {
  const species = getOrganismSpecies(entity.speciesId);
  const index = indexOf(organisms, entity.x, entity.y);

  if (species.foods.prey.length > 0) {
    let prey: OrganismEntity | null = null;
    if (entity.targetEntityId !== null) {
      prey = organisms.entities.find(
        (candidate) =>
          candidate.id === entity.targetEntityId &&
          !candidate.dead &&
          species.foods.prey.includes(candidate.speciesId),
      ) ?? null;
    }
    prey ??= findPreyAt(organisms, entity, species.foods.prey, entity.x, entity.y);
    if (!prey) {
      return false;
    }
    const distance = Math.max(
      Math.abs(prey.x - entity.x),
      Math.abs(prey.y - entity.y),
    );
    if (distance > 1) {
      setTarget(entity, {
        kind: 'prey',
        x: prey.x,
        y: prey.y,
        entityId: prey.id,
      });
      return false;
    }
    const captureChance = 0.65;
    if (nextRandom(organisms) > captureChance) {
      entity.lastFeedTick = simulation.tick;
      return false;
    }
    killOrganism(organisms, prey, 'predation', simulation.tick, 0.2);
    const preySpecies = getOrganismSpecies(prey.speciesId);
    addOrganic(vegetation, index, preySpecies.bodyBiomass * 0.2);
    entity.hunger = clamp01(entity.hunger - 0.55);
    entity.energy = clamp01(entity.energy + 0.28);
    entity.lastFeedTick = simulation.tick;
    entity.behavior = 'feeding';
    setTarget(entity, null);
    pushEvent(organisms, {
      type: 'predation',
      tick: simulation.tick,
      speciesId: entity.speciesId,
      relatedSpeciesId: prey.speciesId,
      organismId: entity.id,
      x: entity.x,
      y: entity.y,
    });
    return true;
  }

  if (species.foods.nectar) {
    const plant = plantAt(vegetation, entity.x, entity.y);
    const available = organisms.nectar[index] ?? 0;
    if (plant && isFlowering(plant) && available > 0) {
      const consumed = Math.min(species.feedRate, available);
      organisms.nectar[index] = Math.max(0, available - consumed);
      plant.pollinated = true;
      entity.hunger = clamp01(entity.hunger - consumed / 32);
      entity.energy = clamp01(entity.energy + consumed / 50);
      entity.lastFeedTick = simulation.tick;
      entity.behavior = 'feeding';
      pushEvent(organisms, {
        type: 'pollination',
        tick: simulation.tick,
        speciesId: entity.speciesId,
        organismId: entity.id,
        x: entity.x,
        y: entity.y,
      });
      return true;
    }
  }

  if (species.foods.aquaticFood) {
    const available = organisms.aquaticFood[index] ?? 0;
    if (available > 0) {
      const consumed = Math.min(species.feedRate, available);
      organisms.aquaticFood[index] = Math.max(0, available - consumed);
      entity.hunger = clamp01(entity.hunger - consumed / 24);
      entity.energy = clamp01(entity.energy + consumed / 50);
      entity.lastFeedTick = simulation.tick;
      entity.behavior = 'feeding';
      return true;
    }
  }

  if (species.foods.organic) {
    const available = vegetation.organicMatter[index] ?? 0;
    if (available > 0) {
      const consumed = Math.min(species.feedRate, available);
      vegetation.organicMatter[index] = Math.max(0, available - consumed);
      // Organism-assisted mineralisation: the consumed litter is removed from
      // the passive decay queue, so it cannot be counted twice. 25% returns as
      // available nutrients; the rest is respired/lost in this simplification.
      addNutrients(vegetation, index, consumed * 0.25);
      entity.hunger = clamp01(entity.hunger - consumed / 28);
      entity.energy = clamp01(entity.energy + consumed / 60);
      entity.lastFeedTick = simulation.tick;
      entity.behavior = 'feeding';
      return true;
    }
  }

  if (species.foods.vegetation.length > 0) {
    const plant = plantAt(vegetation, entity.x, entity.y);
    if (plant && species.foods.vegetation.includes(plant.speciesId)) {
      if (damageVegetation(vegetation, plant, species.feedRate)) {
        entity.hunger = clamp01(entity.hunger - 0.22);
        entity.energy = clamp01(entity.energy + 0.08);
        entity.lastFeedTick = simulation.tick;
        entity.behavior = 'feeding';
        pushEvent(organisms, {
          type: 'vegetation_damage',
          tick: simulation.tick,
          speciesId: entity.speciesId,
          organismId: entity.id,
          x: entity.x,
          y: entity.y,
        });
        return true;
      }
    }
  }

  return false;
}

function reproduce(
  organisms: OrganismState,
  grid: TerrainGrid,
  entity: OrganismEntity,
  simulation: WorldSimulation,
): boolean {
  const species = getOrganismSpecies(entity.speciesId);
  if (
    !organisms.reproductionEnabled ||
    entity.ageTicks < species.maturityTicks ||
    entity.reproCooldownTicks > 0 ||
    entity.health < species.reproduction.minHealth ||
    entity.energy < species.reproduction.minEnergy ||
    entity.hunger > species.reproduction.maxHunger ||
    entity.hydration < 0.3
  ) {
    return false;
  }
  if (organisms.stats.living >= organismCapacityFor(organisms.width, organisms.height)) {
    return false;
  }
  if (
    (organisms.stats.populationBySpecies[entity.speciesId] ?? 0) >=
    speciesCapacityFor(organisms.width, organisms.height)
  ) {
    return false;
  }
  if (species.role === 'predator') {
    const predatorCount = organisms.stats.populationBySpecies[entity.speciesId] ?? 0;
    let compatiblePrey = 0;
    for (const preyId of species.foods.prey) {
      compatiblePrey += organisms.stats.populationBySpecies[preyId] ?? 0;
    }
    if (compatiblePrey < (predatorCount + 1) * 3) {
      return false;
    }
  }
  if (nextRandom(organisms) > species.reproduction.probability) {
    return false;
  }

  const offspringTile = findOffspringTile(organisms, grid, entity);
  if (!offspringTile) {
    return false;
  }
  entity.energy = clamp01(entity.energy - species.reproduction.energyCost);
  entity.hunger = clamp01(entity.hunger + 0.08);
  entity.reproCooldownTicks = species.reproduction.cooldownTicks;
  entity.behavior = 'reproducing';

  for (let count = 0; count < species.reproduction.offspring; count += 1) {
    const child: OrganismEntity = {
      id: organisms.nextEntityId,
      speciesId: entity.speciesId,
      x: offspringTile.x,
      y: offspringTile.y,
      prevX: offspringTile.x,
      prevY: offspringTile.y,
      birthTick: simulation.tick,
      ageTicks: 0,
      health: 0.9,
      hunger: 0.2,
      energy: 0.65,
      hydration: species.hydrationRate === 0 ? 1 : 0.75,
      behavior: 'idle',
      targetKind: null,
      targetX: null,
      targetY: null,
      targetEntityId: null,
      reproCooldownTicks: 0,
      stressTicks: 0,
      lastMoveTick: simulation.tick,
      lastFeedTick: simulation.tick,
      lastBehaviorTick: simulation.tick,
      dead: false,
      deathCause: null,
      carcass: 0,
    };
    organisms.nextEntityId += 1;
    organisms.entities.push(child);
    const key = organismIndex(organisms, child.x, child.y);
    const list = organisms.byTile.get(key);
    if (list) {
      list.push(child);
    } else {
      organisms.byTile.set(key, [child]);
    }
    organisms.stats.births += 1;
    pushEvent(organisms, {
      type: 'organism_born',
      tick: simulation.tick,
      speciesId: entity.speciesId,
      organismId: child.id,
      x: child.x,
      y: child.y,
    });
  }
  return true;
}

function findOffspringTile(
  organisms: OrganismState,
  grid: TerrainGrid,
  parent: OrganismEntity,
): { x: number; y: number } | null {
  const species = getOrganismSpecies(parent.speciesId);
  const candidates: { x: number; y: number }[] = [];
  for (const [dx, dy] of NEIGHBOURS) {
    const x = parent.x + dx;
    const y = parent.y + dy;
    if (!isHabitatCompatible(species, grid, x, y)) {
      continue;
    }
    const list = organisms.byTile.get(organismIndex(organisms, x, y));
    if ((list?.length ?? 0) >= MAX_ORGANISMS_PER_TILE) {
      continue;
    }
    candidates.push({ x, y });
  }
  if (candidates.length === 0) {
    return null;
  }
  const pick = candidates[Math.floor(nextRandom(organisms) * candidates.length)];
  return pick ?? null;
}

function decomposeCarcasses(organisms: OrganismState, vegetation: VegetationState): boolean {
  let changed = false;
  for (const entity of organisms.entities) {
    if (!entity.dead || entity.carcass <= 0.05) {
      continue;
    }
    const removed = Math.min(entity.carcass, Math.max(0.02, entity.carcass * 0.18));
    entity.carcass = Math.max(0, entity.carcass - removed);
    addOrganic(vegetation, organismIndex(organisms, entity.x, entity.y), removed * 0.6);
    changed = true;
  }
  return changed;
}

function updateNeeds(
  entity: OrganismEntity,
  suitability: OrganismSuitability,
  species: ReturnType<typeof getOrganismSpecies>,
  moved: boolean,
  rested: boolean,
): void {
  entity.ageTicks += ORGANISM_INTERVAL_TICKS;
  const activity = moved ? 1.25 : rested ? 0.6 : 1;
  entity.hunger = clamp01(
    entity.hunger + species.hungerRate * activity * (suitability.temperature < 0.5 ? 1 : 0.8),
  );
  entity.energy = clamp01(
    entity.energy -
      species.energyCost * (moved ? 1.7 : 1) +
      (rested ? 0.075 : 0),
  );
  if (species.hydrationRate > 0) {
    entity.hydration = clamp01(entity.hydration - species.hydrationRate * activity);
  } else {
    entity.hydration = 1;
  }
  if (suitability.limiting < 0.3 || suitability.flooded) {
    entity.health = clamp01(entity.health - (suitability.flooded ? 0.035 : 0.018));
    entity.stressTicks += 1;
    entity.behavior = 'avoiding_stress';
  } else {
    entity.health = clamp01(entity.health + 0.012);
    entity.stressTicks = Math.max(0, entity.stressTicks - 1);
  }
  if (entity.hunger > 0.92) {
    entity.health = clamp01(entity.health - 0.02);
    entity.stressTicks += 1;
  }
  if (entity.hydration < 0.15) {
    entity.health = clamp01(entity.health - 0.03);
    entity.stressTicks += 1;
  }
  entity.reproCooldownTicks = Math.max(0, entity.reproCooldownTicks - ORGANISM_INTERVAL_TICKS);
}

function detectExtinctions(organisms: OrganismState, before: OrganismState['stats'], tick: number): void {
  for (const definition of ORGANISM_SPECIES_LIST) {
    const species = definition.id;
    const previous = before.populationBySpecies[species] ?? 0;
    const current = organisms.stats.populationBySpecies[species] ?? 0;
    if (previous > 0 && current === 0) {
      pushEvent(organisms, {
        type: 'species_extinct',
        tick,
        speciesId: species,
      });
    }
  }
}

export function stepOrganisms(
  state: OrganismState,
  vegetationState: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
): OrganismStepResult {
  if (state.width !== grid.width || state.height !== grid.height) {
    throw new Error('Organism state does not match the terrain.');
  }
  const organisms = cloneOrganisms(state);
  const vegetation = cloneVegetation(vegetationState);
  const previousStats = {
    ...organisms.stats,
    populationBySpecies: { ...organisms.stats.populationBySpecies },
  };
  let changed = false;
  let births = 0;

  refreshNectarAndFood(organisms, vegetation, simulation);

  const working = [...organisms.entities]
    .filter((entity) => !entity.dead)
    .sort((left, right) => left.id - right.id);

  for (const entity of working) {
    if (entity.dead) {
      continue;
    }
    const species = getOrganismSpecies(entity.speciesId);
    const suitability = evaluateOrganismHabitat(
      species,
      grid,
      entity.x,
      entity.y,
      simulation.temperature,
    );
    let moved = false;
    let rested = false;
    changed = true;

    const hydrationLow =
      species.hydrationRate > 0 && entity.hydration < 0.35;
    const predator = species.role === 'predator';
    let compatiblePreyCount = 0;
    if (predator) {
      for (const preyId of species.foods.prey) {
        compatiblePreyCount += organisms.stats.populationBySpecies[preyId] ?? 0;
      }
    }
    const canHunt = !predator || compatiblePreyCount > 2 || entity.hunger > 0.78;
    const targetIsCurrentFood =
      entity.targetKind !== null &&
      entity.targetKind !== 'water' &&
      entity.targetX === entity.x &&
      entity.targetY === entity.y;

    if (hydrationLow) {
      entity.behavior = 'searching_water';
      const currentIndex = indexOf(organisms, entity.x, entity.y);
      const water = grid.water[currentIndex] ?? 0;
      const moisture = grid.moisture[currentIndex] ?? 0;
      if (water > 0 || moisture >= species.preferredMoisture.min) {
        entity.hydration = 1;
        entity.behavior = 'idle';
        entity.lastBehaviorTick = simulation.tick;
      } else {
        let target: FoodTarget | null = null;
        target = findWaterTarget(organisms, grid, entity);
        if (target) {
          setTarget(entity, target);
          entity.behavior = 'moving_to_water';
          moved = tryMove(organisms, grid, entity, target.x, target.y, simulation.tick);
        }
        if (!moved) {
          setTarget(entity, null);
          moved = explore(organisms, grid, entity, simulation.tick);
        }
      }
      if (!moved && !rested) {
        rested = true;
      }
    } else if (
      canHunt &&
      (targetIsCurrentFood ||
        foodAt(organisms, vegetation, entity, entity.x, entity.y)) &&
      (predator ? entity.hunger > 0.45 : entity.hunger > 0.25 || entity.energy < 0.6)
    ) {
      const fed = feedAt(organisms, vegetation, entity, simulation);
      if (!fed && !predator) {
        setTarget(entity, null);
      }
      rested = true;
    } else if (
      canHunt &&
      (entity.hunger > (predator ? 0.45 : 0.5) ||
        (entity.energy < 0.55 && entity.hunger > 0.3))
    ) {
      let target: FoodTarget | null = null;
      if (entity.targetKind && entity.targetKind !== 'water' && entity.targetX !== null && entity.targetY !== null) {
        target = {
          kind: entity.targetKind,
          x: entity.targetX,
          y: entity.targetY,
          entityId: entity.targetEntityId,
        };
      }
      if (target) {
        if (entity.targetKind === 'prey') {
          const prey = organisms.entities.find(
            (candidate) => candidate.id === entity.targetEntityId,
          );
          if (!prey || prey.dead || !species.foods.prey.includes(prey.speciesId)) {
            target = null;
          } else {
            target = { ...target, x: prey.x, y: prey.y };
          }
        } else if (!foodAt(organisms, vegetation, entity, target.x, target.y)) {
          target = null;
        }
      }
      target ??= findFoodTarget(organisms, vegetation, entity);
      if (target) {
        setTarget(entity, target);
        const distance = Math.max(Math.abs(target.x - entity.x), Math.abs(target.y - entity.y));
        if (distance === 0 || (target.kind === 'prey' && distance === 1)) {
          const fed = feedAt(organisms, vegetation, entity, simulation);
          rested = fed;
          if (!fed && target.kind !== 'prey') {
            setTarget(entity, null);
          }
        } else {
          entity.behavior = 'moving_to_food';
          const steps = Math.min(2, Math.max(1, Math.round(species.speed)));
          for (let step = 0; step < steps; step += 1) {
            const remaining = Math.max(Math.abs(target.x - entity.x), Math.abs(target.y - entity.y));
            if (remaining <= (target.kind === 'prey' ? 1 : 0)) {
              break;
            }
            if (!tryMove(organisms, grid, entity, target.x, target.y, simulation.tick)) {
              break;
            }
            moved = true;
          }
          if (!moved) {
            setTarget(entity, null);
            moved = explore(organisms, grid, entity, simulation.tick);
          }
        }
      } else {
        entity.behavior = 'searching_food';
        setTarget(entity, null);
        moved = explore(organisms, grid, entity, simulation.tick);
      }
    } else if (entity.energy < 0.25) {
      entity.behavior = 'resting';
      rested = true;
    } else if (suitability.limiting < 0.35) {
      const target = findHabitatTarget(grid, entity);
      if (target) {
        setTarget(entity, target);
        entity.behavior = 'moving_to_habitat';
        moved = tryMove(organisms, grid, entity, target.x, target.y, simulation.tick);
      } else {
        entity.behavior = 'avoiding_stress';
      }
    } else if (reproduce(organisms, grid, entity, simulation)) {
      births += 1;
    } else if (entity.energy < 0.45) {
      entity.behavior = 'resting';
      rested = true;
    } else if (nextRandom(organisms) < 0.35) {
      entity.behavior = 'idle';
      rested = true;
    } else {
      entity.behavior = 'exploring';
      moved = explore(organisms, grid, entity, simulation.tick);
    }

    updateNeeds(entity, suitability, species, moved, rested);

    if (entity.health <= 0 || entity.ageTicks >= species.maxLifespanTicks) {
      const cause =
        entity.ageTicks >= species.maxLifespanTicks
          ? 'age'
          : entity.hydration < 0.15
            ? 'dehydration'
            : entity.hunger > 0.85
              ? 'starvation'
              : 'stress';
      killOrganism(organisms, entity, cause, simulation.tick, 0.6);
    }
    if (entity.dead) {
      entity.carcass = Math.max(entity.carcass, getOrganismSpecies(entity.speciesId).bodyBiomass * 0.6);
    }
  }

  if (decomposeCarcasses(organisms, vegetation)) {
    changed = true;
  }

  // A predator may have selected prey earlier in the tick and that prey can
  // die later in the same tick. Clear the now-invalid reference before the
  // state is validated or committed; it must not persist across ticks.
  for (const entity of organisms.entities) {
    if (entity.dead || entity.targetKind !== 'prey') {
      continue;
    }
    const prey = organisms.entities.find(
      (candidate) => candidate.id === entity.targetEntityId,
    );
    if (!prey || prey.dead) {
      setTarget(entity, null);
    }
  }

  refreshOrganismDerived(organisms);
  organisms.stats.births = previousStats.births + births;
  // remove exhausted dead records
  const beforeCount = organisms.entities.length;
  organisms.entities = organisms.entities.filter((entity) => !entity.dead || entity.carcass > 0.05);
  if (organisms.entities.length !== beforeCount) {
    refreshOrganismDerived(organisms);
    organisms.stats.births = previousStats.births + births;
  }
  organisms.revision = state.revision + 1;

  detectExtinctions(organisms, previousStats, simulation.tick);
  refreshVegetationDerived(vegetation);
  assertValidVegetation(vegetation);
  assertValidOrganisms(organisms);
  vegetation.revision = vegetationState.revision + (changed ? 1 : 0);

  return {
    organisms,
    vegetation,
    changed,
    births,
    deaths: organisms.stats.deaths - previousStats.deaths,
  };
}
