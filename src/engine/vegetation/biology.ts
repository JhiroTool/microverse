import { getSpecies } from '@/domain/vegetation/species';
import { biomassFor, isReproductiveStage, stageForGrowth } from '@/domain/vegetation/lifecycle';
import {
  BIOLOGICAL_HOURS_PER_UPDATE,
  BIOLOGICAL_INTERVAL_TICKS,
  MAX_DEAD_RECORDS,
  MAX_REPRODUCTION_ATTEMPTS_PER_UPDATE,
  cloneVegetation,
  maxPopulationFor,
  refreshVegetationDerived,
  type VegetationEntity,
  type VegetationState,
} from '@/domain/vegetation/types';
import { assertValidVegetation } from '@/domain/vegetation/validation';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';

import { placementBlockReason } from './placement';
import { randomInt, nextRandom } from './rng';
import { rebuildShade } from './shade';
import { evaluateSuitability } from './suitability';

/**
 * One biological update (one simulated hour).
 *
 * Order per living plant: age → suitability of post-environment conditions →
 * water uptake → nutrient uptake → growth → health/stress → stage transition →
 * reproduction. Dead plants decompose instead. All changes are made on a draft;
 * water is only removed from the terrain after the draft validates, so a failed
 * step cannot leave a half-updated world.
 *
 * Environmental evaporation and plant transpiration are separate losses:
 * Phase 03 already removed its evaporation share before this runs.
 */

export interface VegetationStepResult {
  state: VegetationState;
  changed: boolean;
  structureChanged: boolean;
  births: number;
  deaths: number;
}

const SEVERE_LIMIT = 0.22;
const HEALTHY_LIMIT = 0.6;
const NIGHT_ACTIVITY = 0.35;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function stageGrowthFactor(stage: VegetationEntity['stage']): number {
  switch (stage) {
    case 'seed':
      return 0.6;
    case 'sprout':
      return 0.9;
    case 'juvenile':
      return 1;
    case 'mature':
      return 0.2;
    default:
      return 0.08;
  }
}

function addOrganicMatter(state: VegetationState, index: number, amount: number): void {
  const current = state.organicMatter[index] ?? 0;
  state.organicMatter[index] = Math.min(255, Math.round(current + amount));
}

function addNutrients(state: VegetationState, index: number, amount: number): void {
  const current = state.nutrients[index] ?? 0;
  state.nutrients[index] = Math.min(255, Math.round(current + amount));
}

function killEntity(entity: VegetationEntity): void {
  entity.dead = true;
  entity.stage = 'dead';
  entity.reproCooldownTicks = 0;
}

function findSeedTarget(
  draft: VegetationState,
  parent: VegetationEntity,
  grid: TerrainGrid,
  simulation: WorldSimulation,
): { x: number; y: number } | null {
  const species = getSpecies(parent.speciesId);
  const radius = species.reproduction.radius;
  const candidates: { x: number; y: number }[] = [];

  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const x = parent.x + dx;
      const y = parent.y + dy;
      if (placementBlockReason(draft, grid, species, x, y) !== null) {
        continue;
      }
      const index = y * draft.width + x;
      if (species.aquatic) {
        if ((grid.water[index] ?? 0) < species.minWaterDepth) {
          continue;
        }
      } else if ((grid.moisture[index] ?? 0) < species.moistureRange.min) {
        continue;
      }
      candidates.push({ x, y });
    }
  }

  if (candidates.length === 0) {
    return null;
  }
  const pick = randomInt(draft, candidates.length);
  void simulation;
  return candidates[pick] ?? null;
}

export function stepVegetation(
  state: VegetationState,
  grid: TerrainGrid,
  simulation: WorldSimulation,
): VegetationStepResult {
  if (state.width !== grid.width || state.height !== grid.height) {
    throw new Error('Vegetation state does not match the terrain.');
  }

  const draft = cloneVegetation(state);
  draft.revision = state.revision + 1;
  const hours = BIOLOGICAL_HOURS_PER_UPDATE;
  const waterDraw = new Map<number, { amount: number; aquatic: boolean }>();
  const maxPopulation = maxPopulationFor(draft.width, draft.height);

  const survivors: VegetationEntity[] = [];
  // Seeds are appended after the living pass so a newborn is not aged and
  // grown within the same biological update.
  const newEntities: VegetationEntity[] = [];
  let livingCount = draft.byTile.size;
  const startingPopulation = livingCount;
  const bySpecies = new Map<VegetationEntity['speciesId'], number>();
  for (const plant of draft.byTile.values()) {
    bySpecies.set(plant.speciesId, (bySpecies.get(plant.speciesId) ?? 0) + 1);
  }
  let births = 0;
  let deaths = 0;
  let changed = false;
  let structureChanged = false;
  let attempts = 0;

  for (const entity of draft.entities) {
    const species = getSpecies(entity.speciesId);
    const index = entity.y * draft.width + entity.x;

    if (entity.dead) {
      changed = true;
      const temperatureFactor = clamp01((simulation.temperature + 5) / 35);
      const moisture = (grid.moisture[index] ?? 0) / 255;
      const decay =
        entity.biomass *
        species.decomposition.biomassPerHour *
        hours *
        (0.35 + 0.65 * temperatureFactor) *
        (0.4 + 0.6 * moisture);
      const removed = Math.min(entity.biomass, Math.max(1, decay));
      entity.biomass = Math.max(0, entity.biomass - removed);

      // 40% of decomposed matter becomes available nutrients; 30% remains
      // litter; 30% is lost to the simplified mineralization sink.
      addNutrients(
        draft,
        index,
        removed * species.decomposition.nutrientFraction * 0.15,
      );
      addOrganicMatter(
        draft,
        index,
        removed * species.decomposition.organicFraction * 0.2,
      );

      if (entity.biomass < 1) {
        structureChanged = true;
      } else {
        survivors.push(entity);
      }
      continue;
    }

    entity.ageTicks += BIOLOGICAL_INTERVAL_TICKS;
    changed = true;

    const suitability = evaluateSuitability(entity, draft, grid, simulation, species);
    const activity = suitability.daylight ? 1 : NIGHT_ACTIVITY;
    const biomassShare = clamp01(entity.biomass / species.maxBiomass);

    // Water uptake, limited by what is actually available.
    const requestedWater = species.waterUsePerHour * hours * biomassShare * (0.5 + 0.5 * activity);
    const plane = species.aquatic ? grid.water : grid.moisture;
    const draw = waterDraw.get(index) ?? { amount: 0, aquatic: species.aquatic };
    const available = Math.max(0, (plane[index] ?? 0) - draw.amount);
    const consumedWater = Math.min(available, requestedWater);
    if (consumedWater > 0) {
      waterDraw.set(index, {
        amount: draw.amount + consumedWater,
        aquatic: species.aquatic,
      });
    }
    const waterRatio = requestedWater <= 0 ? 1 : consumedWater / requestedWater;

    // Nutrient uptake from the available-nutrient plane.
    const nutrientDemand = species.nutrientUsePerHour * hours * biomassShare * activity;
    const requestedNutrients = nutrientDemand >= 1
      ? Math.max(0.5, nutrientDemand * (entity.stage === 'mature' || entity.stage === 'aging' ? 0.6 : 0.7))
      : nutrientDemand;
    const availableNutrients = draft.nutrients[index] ?? 0;
    const consumedNutrients = Math.min(availableNutrients, requestedNutrients);
    draft.nutrients[index] = Math.max(0, availableNutrients - Math.round(consumedNutrients));
    const nutrientRatio = requestedNutrients <= 0 ? 1 : consumedNutrients / requestedNutrients;

    // Growth: the minimum factor governs, daylight gates photosynthesis.
    const growthFactor = Math.min(
      suitability.limiting,
      waterRatio,
      nutrientRatio,
      suitability.daylight ? 1 : 0.15,
    );
    const stageFactor = stageGrowthFactor(entity.stage);
    if (growthFactor > 0.2 && entity.health > 0.1) {
      const increment =
        species.growthPerHour * hours * stageFactor * entity.health * growthFactor;
      entity.growth = clamp01(entity.growth + increment);
      entity.biomass = biomassFor(species, entity.growth);
    }

    // Health: severe limitation harms, good conditions allow recovery. A
    // drought-adapted species (low modeled moisture floor) survives dry soil
    // longer: it stops growing and slowly loses health instead of dying within
    // hours. Water is still required for growth and reproduction, so this is a
    // survival capability rather than immunity.
    const droughtAdapted = !species.aquatic && species.moistureRange.min <= 12;
    const dryOnly =
      suitability.water < SEVERE_LIMIT &&
      suitability.temperature >= 0.35 &&
      suitability.nutrient >= 0.35 &&
      suitability.terrain === 1 &&
      !suitability.flooded;
    // Low light limits growth. Reserve rapid mortality for roots without
    // water or nutrients, extreme temperatures, and incompatible terrain.
    const rootStress = suitability.temperature < SEVERE_LIMIT ||
      (suitability.water < SEVERE_LIMIT && (plane[index] ?? 0) < species.moistureRange.min * 0.65 &&
        !(droughtAdapted && dryOnly));
    const severe = rootStress ||
      suitability.flooded ||
      suitability.terrain === 0;
    if (severe) {
      entity.health = clamp01(entity.health - 0.05 * hours);
      entity.stressTicks += 1;
    } else if (
      suitability.limiting >= HEALTHY_LIMIT &&
      waterRatio > 0.7 &&
      nutrientRatio > 0.7
    ) {
      entity.health = clamp01(entity.health + 0.025 * hours);
      entity.stressTicks = 0;
    } else {
      const maintenanceLoss = suitability.water < SEVERE_LIMIT ? 0.004 : 0.0015;
      entity.health = clamp01(entity.health - maintenanceLoss * hours);
      entity.stressTicks += 1;
    }

    entity.reproCooldownTicks = Math.max(
      0,
      entity.reproCooldownTicks - BIOLOGICAL_INTERVAL_TICKS,
    );

    if (entity.stage === 'mature' && entity.health >= 0.45 &&
        (simulation.tick - entity.birthTick) % (BIOLOGICAL_INTERVAL_TICKS * 6) < BIOLOGICAL_INTERVAL_TICKS) {
      addOrganicMatter(draft, index, Math.min(12, Math.max(2, entity.biomass * 0.06)));
    }

    const nextStage = stageForGrowth(entity.growth, entity.ageTicks, species);
    if (nextStage !== entity.stage) {
      entity.stage = nextStage;
      structureChanged = true;
    }

    // Mortality: exhaustion or lifespan. Exactly once per entity.
    if (entity.health <= 0 || entity.ageTicks >= species.maxLifespanTicks) {
      killEntity(entity);
      deaths += 1;
      livingCount -= 1;
      structureChanged = true;
      survivors.push(entity);
      continue;
    }

    // Reproduction, bounded per update.
    if (
      draft.reproductionEnabled &&
      isReproductiveStage(entity.stage) &&
      entity.health >= species.reproduction.minHealth &&
      entity.reproCooldownTicks === 0 &&
      livingCount < maxPopulation &&
      attempts < MAX_REPRODUCTION_ATTEMPTS_PER_UPDATE
    ) {
      const probability =
        (entity.stage === 'aging'
          ? species.reproduction.probability * 0.4
          : species.reproduction.probability) * (entity.pollinated ? 1.6 : 1);
      const speciesShare = (bySpecies.get(entity.speciesId) ?? 0) / Math.max(1, startingPopulation);
      const competition =
        bySpecies.size > 1 && startingPopulation >= 24
          ? speciesShare < 0.12
            ? 1.35
            : Math.max(0.12, 1 - Math.max(0, speciesShare - 0.3) * 1.5)
          : 1;
      if (nextRandom(draft) < Math.min(1, probability * competition)) {
        attempts += 1;
        const target = findSeedTarget(draft, entity, grid, simulation);
        const parentIndex = index;
        const waterAvailable =
          (plane[parentIndex] ?? 0) - (waterDraw.get(parentIndex)?.amount ?? 0);
        if (
          target &&
          waterAvailable >= species.reproduction.waterCost &&
          (draft.nutrients[parentIndex] ?? 0) >= species.reproduction.nutrientCost
        ) {
          waterDraw.set(parentIndex, {
            amount: (waterDraw.get(parentIndex)?.amount ?? 0) + species.reproduction.waterCost,
            aquatic: species.aquatic,
          });
          draft.nutrients[parentIndex] = Math.max(
            0,
            (draft.nutrients[parentIndex] ?? 0) - species.reproduction.nutrientCost,
          );

          const child: VegetationEntity = {
            id: draft.nextEntityId,
            speciesId: entity.speciesId,
            x: target.x,
            y: target.y,
            birthTick: simulation.tick,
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
          draft.nextEntityId += 1;
          newEntities.push(child);
          draft.byTile.set(target.y * draft.width + target.x, child);
          entity.reproCooldownTicks = species.reproduction.cooldownTicks;
          entity.lastReproTick = simulation.tick;
          entity.pollinated = false;
          livingCount += 1;
          births += 1;
          structureChanged = true;
        }
      }
    }

    survivors.push(entity);
  }

  draft.entities = survivors.concat(newEntities);

  // Dead records are capped independently of living population so long-lived
  // debris cannot grow storage or codec size without bound.
  let deadCount = draft.entities.reduce((total, entity) => total + (entity.dead ? 1 : 0), 0);
  if (deadCount > MAX_DEAD_RECORDS) {
    const drop = deadCount - MAX_DEAD_RECORDS;
    const removed = new Set<number>();
    for (const entity of draft.entities) {
      if (removed.size >= drop) {
        break;
      }
      if (entity.dead) {
        removed.add(entity.id);
      }
    }
    draft.entities = draft.entities.filter((entity) => !removed.has(entity.id));
    deadCount -= removed.size;
    structureChanged = true;
  }

  // Leaf litter decays slowly, returning a bounded share as nutrients.
  for (let index = 0; index < draft.organicMatter.length; index += 1) {
    const matter = state.organicMatter[index] ?? 0;
    if (matter <= 0) {
      continue;
    }
    if (simulation.tick % (BIOLOGICAL_INTERVAL_TICKS * 3) === 0 && matter >= 3) {
      draft.organicMatter[index] = Math.max(0, (draft.organicMatter[index] ?? 0) - 3);
      addNutrients(draft, index, 1);
      changed = true;
    }
  }

  refreshVegetationDerived(draft);
  if (structureChanged) {
    rebuildShade(draft);
  }
  assertValidVegetation(draft);

  // Publish water removal only after the biological draft is valid.
  for (const [index, draw] of waterDraw.entries()) {
    const plane = draw.aquatic ? grid.water : grid.moisture;
    plane[index] = Math.max(0, Math.round((plane[index] ?? 0) - draw.amount));
  }

  return { state: draft, changed, structureChanged, births, deaths };
}
