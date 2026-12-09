import { TerrainType } from '@/domain/terrain/types';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';

import type {
  ActivityPeriod,
  EcologicalRole,
  HabitatCategory,
  OrganismSpeciesId,
} from './types';

/**
 * Organism definitions.
 *
 * Every value is a Microverse sandbox assumption, not a scientific measurement.
 * The behavior engine is shared; these records describe capabilities and needs.
 */

export interface OrganismSpeciesDefinition {
  id: OrganismSpeciesId;
  name: string;
  description: string;
  role: EcologicalRole;
  habitat: HabitatCategory;
  compatibleSubstrates: readonly number[];
  /** Minimum water depth for aquatic placement. */
  minWaterDepth: number;
  /** Maximum water depth for terrestrial/amphibious placement. */
  maxWaterDepth: number;
  moistureRange: { min: number; max: number };
  preferredMoisture: { min: number; max: number };
  temperatureRange: { min: number; max: number };
  activity: ActivityPeriod;
  /** Tiles per biological update (1 is the normal walking pace). */
  speed: number;
  searchRadius: number;
  maxEnergy: number;
  /** Baseline energy cost per biological hour. */
  energyCost: number;
  /** Hunger gained per biological hour. */
  hungerRate: number;
  /** Hydration lost per biological hour (0 for aquatic species). */
  hydrationRate: number;
  maxHealth: number;
  feedRate: number;
  /** Body mass used for carcasses and manual removal accounting. */
  bodyBiomass: number;
  maxLifespanTicks: number;
  maturityTicks: number;
  reproduction: {
    probability: number;
    cooldownTicks: number;
    minHealth: number;
    minEnergy: number;
    maxHunger: number;
    energyCost: number;
    offspring: number;
  };
  foods: {
    vegetation: readonly VegetationSpeciesId[];
    nectar: boolean;
    organic: boolean;
    aquaticFood: boolean;
    prey: readonly OrganismSpeciesId[];
  };
  visual: {
    color: string;
    accent: string;
    size: number;
  };
}

const LAND = [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud];
const SOFT_LAND = [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud];

export const ORGANISM_SPECIES_LIST: readonly OrganismSpeciesDefinition[] = [
  {
    id: 'earthworm',
    name: 'Earthworm',
    description:
      'A slow soil decomposer that pulls organic matter underground and returns a small share as available nutrients.',
    role: 'decomposer',
    habitat: 'soil',
    compatibleSubstrates: SOFT_LAND,
    minWaterDepth: 0,
    maxWaterDepth: 30,
    moistureRange: { min: 80, max: 255 },
    preferredMoisture: { min: 135, max: 235 },
    temperatureRange: { min: 0, max: 30 },
    activity: 'any',
    speed: 1,
    searchRadius: 3,
    maxEnergy: 0.8,
    energyCost: 0.012,
    hungerRate: 0.018,
    hydrationRate: 0.02,
    maxHealth: 1,
    feedRate: 7,
    bodyBiomass: 2,
    maxLifespanTicks: 30 * 144,
    maturityTicks: 3 * 144,
    reproduction: {
      probability: 0.14,
      cooldownTicks: 72,
      minHealth: 0.6,
      minEnergy: 0.45,
      maxHunger: 0.55,
      energyCost: 0.2,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: false,
      organic: true,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#A97763', accent: '#D0A58C', size: 2.4 },
  },
  {
    id: 'butterfly',
    name: 'Butterfly',
    description:
      'A daylight pollinator that drifts between flowering plants, drinks nectar and carries pollination between visits.',
    role: 'pollinator',
    habitat: 'flying',
    compatibleSubstrates: LAND,
    minWaterDepth: 0,
    maxWaterDepth: 60,
    moistureRange: { min: 35, max: 255 },
    preferredMoisture: { min: 80, max: 220 },
    temperatureRange: { min: 10, max: 33 },
    activity: 'day',
    speed: 2,
    searchRadius: 6,
    maxEnergy: 0.85,
    energyCost: 0.026,
    hungerRate: 0.03,
    hydrationRate: 0.016,
    maxHealth: 1,
    feedRate: 6,
    bodyBiomass: 1.4,
    maxLifespanTicks: 20 * 144,
    maturityTicks: 2 * 144,
    reproduction: {
      probability: 0.12,
      cooldownTicks: 72,
      minHealth: 0.6,
      minEnergy: 0.5,
      maxHunger: 0.5,
      energyCost: 0.22,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: true,
      organic: false,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#C99A5B', accent: '#E7C27C', size: 3 },
  },
  {
    id: 'bee',
    name: 'Bee',
    description:
      'A fast daylight pollinator with high energy turnover. It repeatedly visits mature flowers and spreads pollination.',
    role: 'pollinator',
    habitat: 'flying',
    compatibleSubstrates: LAND,
    minWaterDepth: 0,
    maxWaterDepth: 60,
    moistureRange: { min: 30, max: 255 },
    preferredMoisture: { min: 75, max: 210 },
    temperatureRange: { min: 8, max: 35 },
    activity: 'day',
    speed: 2,
    searchRadius: 5,
    maxEnergy: 0.9,
    energyCost: 0.032,
    hungerRate: 0.038,
    hydrationRate: 0.02,
    maxHealth: 1,
    feedRate: 6,
    bodyBiomass: 0.8,
    maxLifespanTicks: 35 * 144,
    maturityTicks: 3 * 144,
    reproduction: {
      probability: 0.1,
      cooldownTicks: 96,
      minHealth: 0.62,
      minEnergy: 0.55,
      maxHunger: 0.45,
      energyCost: 0.25,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: true,
      organic: false,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#D7B457', accent: '#F0D98C', size: 2.2 },
  },
  {
    id: 'ant',
    name: 'Ant',
    description:
      'An opportunistic scavenger that explores terrestrial ground for organic matter and floral scraps.',
    role: 'scavenger',
    habitat: 'terrestrial',
    compatibleSubstrates: LAND,
    minWaterDepth: 0,
    maxWaterDepth: 40,
    moistureRange: { min: 40, max: 245 },
    preferredMoisture: { min: 90, max: 190 },
    temperatureRange: { min: 5, max: 38 },
    activity: 'any',
    speed: 1,
    searchRadius: 4,
    maxEnergy: 0.75,
    energyCost: 0.018,
    hungerRate: 0.024,
    hydrationRate: 0.018,
    maxHealth: 1,
    feedRate: 5,
    bodyBiomass: 0.7,
    maxLifespanTicks: 25 * 144,
    maturityTicks: 2 * 144,
    reproduction: {
      probability: 0.13,
      cooldownTicks: 72,
      minHealth: 0.6,
      minEnergy: 0.45,
      maxHunger: 0.55,
      energyCost: 0.18,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: true,
      organic: true,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#6B5142', accent: '#9B7B62', size: 2 },
  },
  {
    id: 'snail',
    name: 'Snail',
    description:
      'A moist-soil herbivore and detritivore that slowly grazes compatible vegetation and leaf litter.',
    role: 'herbivore',
    habitat: 'terrestrial',
    compatibleSubstrates: SOFT_LAND,
    minWaterDepth: 0,
    maxWaterDepth: 45,
    moistureRange: { min: 95, max: 255 },
    preferredMoisture: { min: 150, max: 245 },
    temperatureRange: { min: 4, max: 29 },
    activity: 'any',
    speed: 1,
    searchRadius: 3,
    maxEnergy: 0.8,
    energyCost: 0.014,
    hungerRate: 0.02,
    hydrationRate: 0.028,
    maxHealth: 1,
    feedRate: 5,
    bodyBiomass: 3,
    maxLifespanTicks: 18 * 144,
    maturityTicks: 2 * 144,
    reproduction: {
      probability: 0.1,
      cooldownTicks: 72,
      minHealth: 0.62,
      minEnergy: 0.5,
      maxHunger: 0.5,
      energyCost: 0.2,
      offspring: 1,
    },
    foods: {
      vegetation: ['grass', 'moss', 'fern', 'wildflower', 'shrub'],
      nectar: false,
      organic: true,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#B5A27C', accent: '#D8C9A2', size: 3 },
  },
  {
    id: 'fish',
    name: 'Freshwater fish',
    description:
      'An aquatic consumer restricted to connected water. It grazes simplified aquatic food produced by submerged vegetation.',
    role: 'aquatic_consumer',
    habitat: 'aquatic',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Sand, TerrainType.Soil],
    minWaterDepth: 60,
    maxWaterDepth: 255,
    moistureRange: { min: 120, max: 255 },
    preferredMoisture: { min: 165, max: 255 },
    temperatureRange: { min: 4, max: 29 },
    activity: 'any',
    speed: 1,
    searchRadius: 4,
    maxEnergy: 0.85,
    energyCost: 0.02,
    hungerRate: 0.028,
    hydrationRate: 0,
    maxHealth: 1,
    feedRate: 7,
    bodyBiomass: 5,
    maxLifespanTicks: 30 * 144,
    maturityTicks: 3 * 144,
    reproduction: {
      probability: 0.1,
      cooldownTicks: 96,
      minHealth: 0.62,
      minEnergy: 0.5,
      maxHunger: 0.5,
      energyCost: 0.24,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: false,
      organic: false,
      aquaticFood: true,
      prey: [],
    },
    visual: { color: '#6E9AA6', accent: '#9FC3C4', size: 4 },
  },
  {
    id: 'frog',
    name: 'Frog',
    description:
      'A small amphibious predator that hunts compatible insects near moist ground and shallow water.',
    role: 'predator',
    habitat: 'amphibious',
    compatibleSubstrates: SOFT_LAND,
    minWaterDepth: 25,
    maxWaterDepth: 120,
    moistureRange: { min: 110, max: 255 },
    preferredMoisture: { min: 160, max: 245 },
    temperatureRange: { min: 8, max: 33 },
    activity: 'any',
    speed: 1,
    searchRadius: 3,
    maxEnergy: 0.9,
    energyCost: 0.024,
    hungerRate: 0.03,
    hydrationRate: 0.018,
    maxHealth: 1,
    feedRate: 8,
    bodyBiomass: 6,
    maxLifespanTicks: 20 * 144,
    maturityTicks: 2 * 144,
    reproduction: {
      probability: 0.1,
      cooldownTicks: 96,
      minHealth: 0.65,
      minEnergy: 0.55,
      maxHunger: 0.45,
      energyCost: 0.26,
      offspring: 1,
    },
    foods: {
      vegetation: [],
      nectar: false,
      organic: false,
      aquaticFood: false,
      prey: ['ant', 'bee', 'butterfly', 'earthworm'],
    },
    visual: { color: '#6F8F5B', accent: '#A8BE7E', size: 4.5 },
  },
  {
    id: 'desert_beetle',
    name: 'Desert beetle',
    description: 'A hardy scavenger that finds scarce organic matter and floral scraps in dry ground.',
    role: 'scavenger',
    habitat: 'terrestrial',
    compatibleSubstrates: [TerrainType.Sand, TerrainType.Soil, TerrainType.Rock],
    minWaterDepth: 0,
    maxWaterDepth: 25,
    moistureRange: { min: 8, max: 190 },
    preferredMoisture: { min: 25, max: 120 },
    temperatureRange: { min: 4, max: 45 },
    activity: 'any',
    speed: 1,
    searchRadius: 4,
    maxEnergy: 0.8,
    energyCost: 0.014,
    hungerRate: 0.02,
    hydrationRate: 0.012,
    maxHealth: 1,
    feedRate: 5,
    bodyBiomass: 0.8,
    maxLifespanTicks: 28 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.14, cooldownTicks: 72, minHealth: 0.6, minEnergy: 0.45, maxHunger: 0.55, energyCost: 0.18, offspring: 1 },
    foods: {
      vegetation: ['desert_shrub', 'cactus', 'succulent', 'grass'],
      nectar: true,
      organic: true,
      aquaticFood: false,
      prey: [],
    },
    visual: { color: '#806B4E', accent: '#B39A6E', size: 2.2 },
  },
  {
    id: 'small_lizard',
    name: 'Small lizard',
    description: 'A sun-warmed insect hunter that needs open dry ground and small prey.',
    role: 'predator',
    habitat: 'terrestrial',
    compatibleSubstrates: [TerrainType.Sand, TerrainType.Soil, TerrainType.Rock, TerrainType.Grass],
    minWaterDepth: 0,
    maxWaterDepth: 20,
    moistureRange: { min: 20, max: 195 },
    preferredMoisture: { min: 45, max: 140 },
    temperatureRange: { min: 10, max: 42 },
    activity: 'day',
    speed: 2,
    searchRadius: 4,
    maxEnergy: 0.9,
    energyCost: 0.022,
    hungerRate: 0.03,
    hydrationRate: 0.014,
    maxHealth: 1,
    feedRate: 7,
    bodyBiomass: 4,
    maxLifespanTicks: 24 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.1, cooldownTicks: 120, minHealth: 0.65, minEnergy: 0.55, maxHunger: 0.45, energyCost: 0.25, offspring: 1 },
    foods: { vegetation: [], nectar: false, organic: false, aquaticFood: false, prey: ['desert_beetle', 'ant', 'tundra_beetle'] },
    visual: { color: '#A78C5D', accent: '#D1B77D', size: 3.6 },
  },
  {
    id: 'dragonfly',
    name: 'Dragonfly',
    description: 'A swift wetland hunter that patrols shallow water and wet ground for flying insects.',
    role: 'predator',
    habitat: 'flying',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Grass, TerrainType.Soil],
    minWaterDepth: 0,
    maxWaterDepth: 80,
    moistureRange: { min: 105, max: 255 },
    preferredMoisture: { min: 155, max: 245 },
    temperatureRange: { min: 12, max: 36 },
    activity: 'day',
    speed: 3,
    searchRadius: 6,
    maxEnergy: 0.95,
    energyCost: 0.03,
    hungerRate: 0.035,
    hydrationRate: 0.02,
    maxHealth: 1,
    feedRate: 7,
    bodyBiomass: 1.2,
    maxLifespanTicks: 16 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.12, cooldownTicks: 72, minHealth: 0.62, minEnergy: 0.5, maxHunger: 0.5, energyCost: 0.22, offspring: 1 },
    foods: { vegetation: [], nectar: false, organic: false, aquaticFood: false, prey: ['butterfly', 'bee', 'tropical_butterfly', 'ant'] },
    visual: { color: '#5A8E82', accent: '#A4C4B4', size: 3.2 },
  },
  {
    id: 'water_snail',
    name: 'Water snail',
    description: 'A slow aquatic grazer that feeds on submerged and floating freshwater vegetation.',
    role: 'herbivore',
    habitat: 'aquatic',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Sand, TerrainType.Soil],
    minWaterDepth: 35,
    maxWaterDepth: 255,
    moistureRange: { min: 140, max: 255 },
    preferredMoisture: { min: 185, max: 255 },
    temperatureRange: { min: 4, max: 32 },
    activity: 'any',
    speed: 1,
    searchRadius: 2,
    maxEnergy: 0.7,
    energyCost: 0.01,
    hungerRate: 0.016,
    hydrationRate: 0,
    maxHealth: 1,
    feedRate: 5,
    bodyBiomass: 2,
    maxLifespanTicks: 20 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.12, cooldownTicks: 84, minHealth: 0.6, minEnergy: 0.45, maxHunger: 0.55, energyCost: 0.16, offspring: 1 },
    foods: { vegetation: ['aquatic_plant', 'water_lily', 'reed', 'marsh_grass'], nectar: false, organic: true, aquaticFood: true, prey: [] },
    visual: { color: '#9A9C78', accent: '#C8C9A4', size: 2.8 },
  },
  {
    id: 'tropical_butterfly',
    name: 'Tropical butterfly',
    description: 'A warm-habitat pollinator that visits tropical flowers and carries pollen between them.',
    role: 'pollinator',
    habitat: 'flying',
    compatibleSubstrates: LAND,
    minWaterDepth: 0,
    maxWaterDepth: 60,
    moistureRange: { min: 55, max: 255 },
    preferredMoisture: { min: 105, max: 230 },
    temperatureRange: { min: 15, max: 38 },
    activity: 'day',
    speed: 2,
    searchRadius: 6,
    maxEnergy: 0.85,
    energyCost: 0.026,
    hungerRate: 0.03,
    hydrationRate: 0.016,
    maxHealth: 1,
    feedRate: 6,
    bodyBiomass: 1.2,
    maxLifespanTicks: 18 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.14, cooldownTicks: 72, minHealth: 0.6, minEnergy: 0.5, maxHunger: 0.5, energyCost: 0.22, offspring: 1 },
    foods: { vegetation: [], nectar: true, organic: false, aquaticFood: false, prey: [] },
    visual: { color: '#C98A58', accent: '#F0C47A', size: 3.2 },
  },
  {
    id: 'gecko',
    name: 'Gecko',
    description: 'A climbing tropical insectivore that hunts small invertebrates near warm vegetation.',
    role: 'predator',
    habitat: 'terrestrial',
    compatibleSubstrates: LAND,
    minWaterDepth: 0,
    maxWaterDepth: 25,
    moistureRange: { min: 55, max: 245 },
    preferredMoisture: { min: 100, max: 195 },
    temperatureRange: { min: 15, max: 38 },
    activity: 'any',
    speed: 2,
    searchRadius: 4,
    maxEnergy: 0.9,
    energyCost: 0.022,
    hungerRate: 0.03,
    hydrationRate: 0.014,
    maxHealth: 1,
    feedRate: 7,
    bodyBiomass: 3.5,
    maxLifespanTicks: 26 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.1, cooldownTicks: 120, minHealth: 0.63, minEnergy: 0.52, maxHunger: 0.48, energyCost: 0.24, offspring: 1 },
    foods: { vegetation: [], nectar: false, organic: false, aquaticFood: false, prey: ['tropical_butterfly', 'ant', 'desert_beetle'] },
    visual: { color: '#7A9B68', accent: '#BCC58A', size: 3.6 },
  },
  {
    id: 'tundra_beetle',
    name: 'Cold-tolerant beetle',
    description: 'A slow cold-adapted decomposer that recycles scarce organic matter in tundra soil.',
    role: 'decomposer',
    habitat: 'terrestrial',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil, TerrainType.Rock, TerrainType.Mud],
    minWaterDepth: 0,
    maxWaterDepth: 25,
    moistureRange: { min: 35, max: 220 },
    preferredMoisture: { min: 70, max: 165 },
    temperatureRange: { min: -24, max: 18 },
    activity: 'any',
    speed: 1,
    searchRadius: 3,
    maxEnergy: 0.65,
    energyCost: 0.01,
    hungerRate: 0.014,
    hydrationRate: 0.01,
    maxHealth: 1,
    feedRate: 4,
    bodyBiomass: 0.7,
    maxLifespanTicks: 32 * 144,
    maturityTicks: 3 * 144,
    reproduction: { probability: 0.1, cooldownTicks: 120, minHealth: 0.58, minEnergy: 0.4, maxHunger: 0.55, energyCost: 0.15, offspring: 1 },
    foods: { vegetation: [], nectar: false, organic: true, aquaticFood: false, prey: [] },
    visual: { color: '#6E7069', accent: '#A6A89B', size: 2.2 },
  },
  {
    id: 'small_tundra_rodent',
    name: 'Small tundra rodent',
    description: 'A small cold-adapted herbivore that browses lichen, moss and dwarf shrubs.',
    role: 'herbivore',
    habitat: 'terrestrial',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil, TerrainType.Rock],
    minWaterDepth: 0,
    maxWaterDepth: 25,
    moistureRange: { min: 40, max: 220 },
    preferredMoisture: { min: 80, max: 180 },
    temperatureRange: { min: -25, max: 20 },
    activity: 'any',
    speed: 2,
    searchRadius: 3,
    maxEnergy: 0.8,
    energyCost: 0.018,
    hungerRate: 0.026,
    hydrationRate: 0.018,
    maxHealth: 1,
    feedRate: 6,
    bodyBiomass: 3,
    maxLifespanTicks: 22 * 144,
    maturityTicks: 2 * 144,
    reproduction: { probability: 0.12, cooldownTicks: 96, minHealth: 0.6, minEnergy: 0.5, maxHunger: 0.5, energyCost: 0.2, offspring: 1 },
    foods: { vegetation: ['lichen', 'arctic_moss', 'dwarf_shrub', 'grass'], nectar: false, organic: false, aquaticFood: false, prey: [] },
    visual: { color: '#9B927D', accent: '#CAC1A8', size: 3.4 },
  },
];

const BY_ID = new Map<OrganismSpeciesId, OrganismSpeciesDefinition>(
  ORGANISM_SPECIES_LIST.map((species) => [species.id, species]),
);

export function isOrganismSpeciesId(value: unknown): value is OrganismSpeciesId {
  return typeof value === 'string' && BY_ID.has(value as OrganismSpeciesId);
}

export function getOrganismSpecies(id: OrganismSpeciesId): OrganismSpeciesDefinition {
  const species = BY_ID.get(id);
  if (!species) {
    throw new Error(`Unknown organism species: ${id}`);
  }
  return species;
}

export function getOrganismSpeciesOrNull(id: unknown): OrganismSpeciesDefinition | null {
  return isOrganismSpeciesId(id) ? (BY_ID.get(id) ?? null) : null;
}

export function validateOrganismSpeciesDefinitions(): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const species of ORGANISM_SPECIES_LIST) {
    if (ids.has(species.id)) {
      issues.push(`Duplicate organism species ${species.id}`);
    }
    ids.add(species.id);
    if (species.compatibleSubstrates.length === 0) {
      issues.push(`${species.id} has no compatible substrate`);
    }
    if (!(species.speed >= 1 && species.speed <= 3)) {
      issues.push(`${species.id} movement speed is invalid`);
    }
    if (!(species.searchRadius >= 1 && species.searchRadius <= 6)) {
      issues.push(`${species.id} search radius is invalid`);
    }
    if (!(species.maxEnergy > 0 && species.maxEnergy <= 1)) {
      issues.push(`${species.id} max energy is invalid`);
    }
    if (!(species.maxLifespanTicks >= 144)) {
      issues.push(`${species.id} lifespan is too short`);
    }
    if (!(species.maturityTicks > 0 && species.maturityTicks < species.maxLifespanTicks)) {
      issues.push(`${species.id} maturity age is invalid`);
    }
    if (!(species.reproduction.probability > 0 && species.reproduction.probability <= 1)) {
      issues.push(`${species.id} reproduction probability is invalid`);
    }
    if (species.foods.vegetation.some((food) => typeof food !== 'string')) {
      issues.push(`${species.id} has invalid vegetation food`);
    }
  }
  return issues;
}
