import { MOISTURE_THRESHOLDS, moistureStateOf } from '@/domain/simulation/constants';
import {
  MOISTURE_STATE_LABELS,
  type MoistureState,
  type WorldSimulation,
} from '@/domain/simulation/types';
import { MAX_ELEVATION } from '@/domain/terrain/constants';
import {
  elevationAt,
  indexOf,
  planeAt,
  substrateAt,
  surfaceTypeAt,
  waterAt,
} from '@/domain/terrain/grid';
import { TERRAIN_SWATCH } from '@/domain/terrain/palette';
import { TERRAIN_LABELS, TerrainType, type TerrainGrid } from '@/domain/terrain/types';
import { getOrganismSpecies } from '@/domain/organisms/species';
import {
  type OrganismBehavior,
  type OrganismState,
} from '@/domain/organisms/types';
import { isHabitatCompatible } from '@/engine/organisms/habitat';
import { isReproductiveStage, stageLabel, stressLabels } from '@/domain/vegetation/lifecycle';
import { getSpecies } from '@/domain/vegetation/species';
import {
  entityAtTile,
  type VegetationSpeciesId,
  type VegetationState,
  type VegetationStage,
  type VegetationStressReason,
} from '@/domain/vegetation/types';
import { evaluateSuitability } from '@/engine/vegetation/suitability';

export interface VegetationInspection {
  id: number;
  speciesId: VegetationSpeciesId;
  speciesName: string;
  category: string;
  stage: VegetationStage;
  stageLabel: string;
  ageDays: number;
  healthPercent: number;
  growthPercent: number;
  biomass: number;
  maxBiomass: number;
  reproductionEligible: boolean;
  stressReasonLabels: string;
  stressReasons: readonly VegetationStressReason[];
  suitability: {
    waterPercent: number;
    sunlightPercent: number;
    temperaturePercent: number;
    nutrientPercent: number;
    limitingPercent: number;
    shadePercent: number;
  };
  explanation: string;
}

/** Plain, render-ready snapshot of one tile at the current simulation tick. */
export interface OrganismInspection {
  id: number;
  speciesId: string;
  speciesName: string;
  role: string;
  ageHours: number;
  behavior: OrganismBehavior;
  behaviorLabel: string;
  healthPercent: number;
  hungerPercent: number;
  energyPercent: number;
  hydrationPercent: number | null;
  habitatCompatible: boolean;
  stressLabel: string;
  targetLabel: string | null;
  reproductionEligible: boolean;
  explanation: string;
}

export interface TileInspection {
  x: number;
  y: number;
  surfaceLabel: string;
  substrateLabel: string;
  swatch: string;
  elevation: number;
  maxElevation: number;
  waterPercent: number;
  moisturePercent: number;
  fertilityPercent: number;
  vegetationPercent: number;
  wet: boolean;
  moistureState: MoistureState;
  moistureStateLabel: string;
  /** Rule-based sentence explaining the tile's modeled condition. */
  explanation: string;
  vegetation: VegetationInspection | null;
  organisms: OrganismInspection[];
}

function percent(value: number): number {
  return Math.round((value / 255) * 100);
}

function explainTile(
  substrate: number,
  water: number,
  moisture: number,
  substrateLabel: string,
  simulation: WorldSimulation | undefined,
): string {
  if (water > 0) {
    if (substrate === TerrainType.Rock || substrate === TerrainType.Sand) {
      return `Surface water persists here because ${substrateLabel.toLowerCase()} has low infiltration capacity.`;
    }
    return 'Surface water remains because rainfall exceeds what this tile can absorb.';
  }
  if (simulation && simulation.weather === 'rain' && simulation.rainfallIntensity > 0) {
    return 'Rainfall is adding moisture to this tile faster than it drains.';
  }
  if (moisture >= MOISTURE_THRESHOLDS.moistMax) {
    return 'This soil is near saturation, so further rain will pool on the surface.';
  }
  if (
    simulation &&
    simulation.temperature >= 22 &&
    simulation.sunlight >= 0.4 &&
    moisture <= MOISTURE_THRESHOLDS.dryMax
  ) {
    return 'Warm, sunny conditions are drying this tile.';
  }
  if (moisture <= MOISTURE_THRESHOLDS.veryDryMax) {
    return 'This soil is very dry; moisture loss is limited by what little water remains.';
  }
  if (moisture >= MOISTURE_THRESHOLDS.moderateMax) {
    return 'Moisture is holding steady in this soil under current conditions.';
  }
  return 'This tile is dry and stable under current conditions.';
}

function explainVegetation(
  speciesName: string,
  dead: boolean,
  health: number,
  reasons: readonly VegetationStressReason[],
  reproductionEligible: boolean,
  moisture: number,
  minimumMoisture: number,
): string {
  if (dead) {
    return `${speciesName} has died. Its remaining biomass is decomposing and will slowly return nutrients to this tile.`;
  }
  if (reasons.length > 0) {
    const primary = reasons[0];
    switch (primary) {
      case 'water':
        return moisture < minimumMoisture
          ? `${speciesName} is drying out. Start rain or use the water brush nearby to moisten the soil.`
          : `${speciesName} is struggling with this tile's water level. Check its preferred habitat in the Catalog.`;
      case 'flooding':
        return `${speciesName} is flooded. Stop manual rain or drain the tile with the terrain tools.`;
      case 'heat':
        return `${speciesName} is under heat stress; the current temperature is above its tolerance.`;
      case 'cold':
        return `${speciesName} is under cold stress; the current temperature is below its tolerance.`;
      case 'sunlight':
        return `${speciesName} is receiving less light than it needs here, partly because of local shade.`;
      case 'nutrients':
        return `${speciesName} is experiencing nutrient deficiency after drawing on this tile's available nutrients.`;
      case 'terrain':
        return `${speciesName} is on terrain it cannot root in, so it can no longer grow normally.`;
      case 'aging':
        return `${speciesName} is aging; growth and reproduction are slowing as it nears the end of its lifespan.`;
      default:
        return `${speciesName} is under environmental stress.`;
    }
  }
  if (health > 0.75) {
    return `${speciesName} is thriving: water, light, temperature and nutrients are within its preferred conditions.`;
  }
  if (reproductionEligible) {
    return `${speciesName} is mature and healthy enough to disperse seed nearby when its cooldown allows.`;
  }
  return `${speciesName} is alive and holding steady under current conditions.`;
}

const ORGANISM_BEHAVIOR_LABELS: Record<OrganismBehavior, string> = {
  idle: 'Resting',
  exploring: 'Exploring',
  searching_food: 'Searching for food',
  moving_to_food: 'Moving toward food',
  searching_water: 'Searching for water',
  moving_to_water: 'Moving toward water',
  moving_to_habitat: 'Moving toward suitable habitat',
  resting: 'Resting',
  feeding: 'Feeding',
  avoiding_stress: 'Avoiding environmental stress',
  reproducing: 'Reproducing',
  dead: 'Dead',
};

function explainOrganism(
  speciesName: string,
  behavior: OrganismBehavior,
  hungerPercent: number,
  energyPercent: number,
  habitatCompatible: boolean,
): string {
  switch (behavior) {
    case 'feeding':
      return `${speciesName} is feeding on an available resource to reduce hunger.`;
    case 'searching_food':
      return hungerPercent >= 50
        ? `${speciesName} is hungry. Check its diet in the Catalog and add suitable food or prey nearby.`
        : `${speciesName} is searching for food to maintain its energy reserves.`;
    case 'moving_to_food':
      return `${speciesName} is moving toward a known nearby food source.`;
    case 'searching_water':
      return `${speciesName} needs water. Add a shallow water tile near compatible habitat.`;
    case 'moving_to_habitat':
      return habitatCompatible
        ? `${speciesName} is moving toward a more suitable part of its habitat.`
        : `${speciesName} is moving toward suitable habitat because this tile is unsuitable.`;
    case 'avoiding_stress':
      return `${speciesName} is avoiding environmental stress at this location.`;
    case 'reproducing':
      return `${speciesName} is reproducing; it has enough energy, food and habitat to support offspring.`;
    case 'exploring':
      return `${speciesName} is exploring nearby compatible habitat.`;
    case 'dead':
      return `${speciesName} has died. Its remaining biomass is returning to organic matter.`;
    default:
      return energyPercent < 25
        ? `${speciesName} is resting while its energy is low.`
        : `${speciesName} is resting under stable conditions.`;
  }
}

export function describeTile(
  grid: TerrainGrid,
  x: number,
  y: number,
  simulation?: WorldSimulation,
  vegetation?: VegetationState,
  organisms?: OrganismState,
): TileInspection {
  const index = indexOf(grid, x, y);
  const surface = surfaceTypeAt(grid, x, y);
  const water = waterAt(grid, x, y);
  const moisture = planeAt(grid.moisture, index);
  const substrate = substrateAt(grid, x, y);
  const substrateLabel =
    TERRAIN_LABELS[substrate as keyof typeof TERRAIN_LABELS] ?? 'Grass';
  const moistureState = moistureStateOf(moisture);

  let vegetationInspection: VegetationInspection | null = null;
  const entity = vegetation ? entityAtTile(vegetation, x, y) : null;
  if (entity && vegetation) {
    const species = getSpecies(entity.speciesId);
    const suitability = simulation
      ? evaluateSuitability(entity, vegetation, grid, simulation, species)
      : null;

    vegetationInspection = {
      id: entity.id,
      speciesId: entity.speciesId,
      speciesName: species.name,
      category: species.category,
      stage: entity.stage,
      stageLabel: stageLabel(entity.stage),
      ageDays: Math.floor(entity.ageTicks / 144),
      healthPercent: Math.round(entity.health * 100),
      growthPercent: Math.round(entity.growth * 100),
      biomass: Math.round(entity.biomass),
      maxBiomass: species.maxBiomass,
      reproductionEligible:
        !entity.dead &&
        isReproductiveStage(entity.stage) &&
        entity.health >= species.reproduction.minHealth &&
        entity.reproCooldownTicks === 0,
      stressReasonLabels: stressLabels(suitability?.reasons ?? []),
      stressReasons: suitability?.reasons ?? [],
      suitability: {
        waterPercent: Math.round((suitability?.water ?? 0) * 100),
        sunlightPercent: Math.round((suitability?.sunlight ?? 0) * 100),
        temperaturePercent: Math.round((suitability?.temperature ?? 0) * 100),
        nutrientPercent: Math.round((suitability?.nutrient ?? 0) * 100),
        limitingPercent: Math.round((suitability?.limiting ?? 0) * 100),
        shadePercent: Math.round(((vegetation.shade[index] ?? 0) / 255) * 100),
      },
      explanation: explainVegetation(
        species.name,
        entity.dead,
        entity.health,
        suitability?.reasons ?? [],
        isReproductiveStage(entity.stage),
        moisture,
        species.preferredMoisture.min,
      ),
    };
  }

  const organismInspections: OrganismInspection[] = organisms
    ? organisms.entities
        .filter((entity) => entity.x === x && entity.y === y)
        .map((entity) => {
          const species = getOrganismSpecies(entity.speciesId);
          const compatible = isHabitatCompatible(species, grid, x, y);
          const hungerPercent = Math.round(entity.hunger * 100);
          const energyPercent = Math.round(entity.energy * 100);
          const hydrationPercent = Math.round(entity.hydration * 100);
          const reproductionEligible =
            !entity.dead &&
            entity.ageTicks >= species.maturityTicks &&
            entity.health >= species.reproduction.minHealth &&
            entity.energy >= species.reproduction.minEnergy &&
            entity.hunger <= species.reproduction.maxHunger &&
            entity.reproCooldownTicks === 0;
          const stressLabel = !compatible
            ? 'Unsuitable habitat'
            : hungerPercent >= 85
              ? 'Starvation risk'
              : species.habitat !== 'aquatic' && hydrationPercent < 25
                ? 'Dehydration risk'
                : energyPercent < 15
                  ? 'Exhausted'
                  : entity.stressTicks > 36
                    ? 'Prolonged environmental stress'
                    : 'Stable';
          const targetKindLabel =
            entity.targetKind === 'vegetation'
              ? 'vegetation'
              : entity.targetKind === 'flower'
                ? 'flowers'
                : entity.targetKind === 'organic'
                  ? 'organic matter'
                  : entity.targetKind === 'aquatic_food'
                    ? 'aquatic food'
                    : entity.targetKind === 'prey'
                      ? 'prey'
                      : entity.targetKind === 'water'
                        ? 'water'
                        : null;
          return {
            id: entity.id,
            speciesId: entity.speciesId,
            speciesName: species.name,
            role: species.role,
            ageHours: Math.round(entity.ageTicks / 6),
            behavior: entity.behavior,
            behaviorLabel:
              entity.dead ? 'Dead' : ORGANISM_BEHAVIOR_LABELS[entity.behavior],
            healthPercent: Math.round(entity.health * 100),
            hungerPercent,
            energyPercent,
            hydrationPercent,
            habitatCompatible: compatible,
            stressLabel,
            targetLabel:
              targetKindLabel && entity.targetEntityId !== null
                ? `${targetKindLabel} #${entity.targetEntityId}`
                : null,
            reproductionEligible,
            explanation: explainOrganism(
              species.name,
              entity.behavior,
              hungerPercent,
              energyPercent,
              compatible,
            ),
          };
        })
    : [];

  return {
    x,
    y,
    surfaceLabel: TERRAIN_LABELS[surface],
    substrateLabel,
    swatch: TERRAIN_SWATCH[surface],
    elevation: elevationAt(grid, x, y),
    maxElevation: MAX_ELEVATION,
    waterPercent: percent(water),
    moisturePercent: percent(moisture),
    fertilityPercent: percent(planeAt(grid.fertility, index)),
    vegetationPercent: percent(planeAt(grid.vegetation, index)),
    wet: water > 0,
    moistureState,
    moistureStateLabel: MOISTURE_STATE_LABELS[moistureState],
    explanation: explainTile(substrate, water, moisture, substrateLabel, simulation),
    vegetation: vegetationInspection,
    organisms: organismInspections,
  };
}
