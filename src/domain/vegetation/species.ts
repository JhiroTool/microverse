import { TerrainType } from '@/domain/terrain/types';

import type { VegetationCategory, VegetationSpeciesId } from './types';

/**
 * Species definitions.
 *
 * Data-driven and locally bundled. Values are Microverse sandbox balance
 * assumptions, not botanical measurements. Adding a species means adding a
 * validated definition here (and, optionally, a richer sprite), not changing
 * the biological algorithms.
 */

export interface SpeciesRange {
  min: number;
  max: number;
}

export interface SpeciesDefinition {
  id: VegetationSpeciesId;
  name: string;
  category: VegetationCategory;
  description: string;
  compatibleSubstrates: readonly number[];
  aquatic: boolean;
  /** Minimum water depth for aquatic placement and survival. */
  minWaterDepth: number;
  moistureRange: SpeciesRange;
  preferredMoisture: SpeciesRange;
  sunlightRange: SpeciesRange;
  preferredSunlight: SpeciesRange;
  temperatureRange: SpeciesRange;
  /** Normalized nutrient demand, 0–1. */
  nutrientRequirement: number;
  /** Growth units per biological hour under ideal conditions. */
  growthPerHour: number;
  maxBiomass: number;
  maxLifespanTicks: number;
  /** Growth at which the plant reaches maturity. */
  matureGrowth: number;
  /** Age fraction after which the plant enters aging. */
  agingAgeFraction: number;
  /** Soil-moisture units consumed per biological hour at full biomass. */
  waterUsePerHour: number;
  /** Nutrient-plane units consumed per biological hour at full biomass. */
  nutrientUsePerHour: number;
  reproduction: {
    minHealth: number;
    probability: number;
    cooldownTicks: number;
    radius: number;
    waterCost: number;
    nutrientCost: number;
  };
  shade: {
    radius: number;
    /** 0–1 shade strength at the centre. */
    strength: number;
  };
  decomposition: {
    /** Fraction of remaining biomass removed per biological hour. */
    biomassPerHour: number;
    /** Share of decomposed matter returned as available nutrients. */
    nutrientFraction: number;
    /** Share retained as organic matter. */
    organicFraction: number;
  };
  visual: {
    color: string;
    accent: string;
  };
}

export function producesNectar(species: SpeciesDefinition): boolean {
  return species.category === 'flower' || species.category === 'shrub' || species.id === 'water_lily';
}

const GRASS_SUBSTRATES = [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud];
const MOIST_SUBSTRATES = [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud];
const TREE_SUBSTRATES = [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud];
const AQUATIC_SUBSTRATES = [TerrainType.Mud, TerrainType.Sand, TerrainType.Soil];

export const SPECIES_LIST: readonly SpeciesDefinition[] = [
  {
    id: 'grass',
    name: 'Grass',
    category: 'groundcover',
    description:
      'Fast low groundcover that spreads locally and tolerates a wide range of temperate conditions.',
    compatibleSubstrates: GRASS_SUBSTRATES,
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 45, max: 245 },
    preferredMoisture: { min: 95, max: 195 },
    sunlightRange: { min: 0.18, max: 1 },
    preferredSunlight: { min: 0.35, max: 1 },
    temperatureRange: { min: 1, max: 38 },
    nutrientRequirement: 0.25,
    growthPerHour: 0.05,
    maxBiomass: 120,
    maxLifespanTicks: 8 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.8,
    waterUsePerHour: 0.8,
    nutrientUsePerHour: 0.3,
    reproduction: {
      minHealth: 0.55,
      probability: 0.35,
      cooldownTicks: 48,
      radius: 2,
      waterCost: 8,
      nutrientCost: 4,
    },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.035, nutrientFraction: 0.4, organicFraction: 0.3 },
    visual: { color: '#7FA268', accent: '#A8C08A' },
  },
  {
    id: 'moss',
    name: 'Moss',
    category: 'moss',
    description:
      'Low, shade-tolerant cover that needs consistently moist ground and fades quickly in drought.',
    compatibleSubstrates: MOIST_SUBSTRATES,
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 110, max: 255 },
    preferredMoisture: { min: 165, max: 235 },
    sunlightRange: { min: 0, max: 0.7 },
    preferredSunlight: { min: 0.05, max: 0.5 },
    temperatureRange: { min: 0, max: 28 },
    nutrientRequirement: 0.15,
    growthPerHour: 0.03,
    maxBiomass: 60,
    maxLifespanTicks: 20 * 144,
    matureGrowth: 0.75,
    agingAgeFraction: 0.8,
    waterUsePerHour: 0.55,
    nutrientUsePerHour: 0.15,
    reproduction: {
      minHealth: 0.55,
      probability: 0.3,
      cooldownTicks: 72,
      radius: 2,
      waterCost: 5,
      nutrientCost: 2,
    },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.04, nutrientFraction: 0.35, organicFraction: 0.35 },
    visual: { color: '#5F8A5B', accent: '#87A876' },
  },
  {
    id: 'fern',
    name: 'Fern',
    category: 'fern',
    description:
      'Arching fronds in damp, partly shaded ground; sensitive to heat and long dry spells.',
    compatibleSubstrates: MOIST_SUBSTRATES,
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 95, max: 250 },
    preferredMoisture: { min: 145, max: 230 },
    sunlightRange: { min: 0.08, max: 0.8 },
    preferredSunlight: { min: 0.15, max: 0.62 },
    temperatureRange: { min: 3, max: 31 },
    nutrientRequirement: 0.3,
    growthPerHour: 0.045,
    maxBiomass: 260,
    maxLifespanTicks: 15 * 144,
    matureGrowth: 0.72,
    agingAgeFraction: 0.8,
    waterUsePerHour: 1.5,
    nutrientUsePerHour: 0.6,
    reproduction: {
      minHealth: 0.55,
      probability: 0.28,
      cooldownTicks: 96,
      radius: 3,
      waterCost: 10,
      nutrientCost: 6,
    },
    shade: { radius: 1, strength: 0.25 },
    decomposition: { biomassPerHour: 0.03, nutrientFraction: 0.4, organicFraction: 0.3 },
    visual: { color: '#4F7F57', accent: '#76A772' },
  },
  {
    id: 'shrub',
    name: 'Shrub',
    category: 'shrub',
    description:
      'A woody mid-story plant that needs moderate water and nutrients and casts light shade.',
    compatibleSubstrates: TREE_SUBSTRATES,
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 75, max: 230 },
    preferredMoisture: { min: 110, max: 190 },
    sunlightRange: { min: 0.22, max: 1 },
    preferredSunlight: { min: 0.4, max: 1 },
    temperatureRange: { min: -2, max: 36 },
    nutrientRequirement: 0.45,
    growthPerHour: 0.028,
    maxBiomass: 520,
    maxLifespanTicks: 25 * 144,
    matureGrowth: 0.72,
    agingAgeFraction: 0.82,
    waterUsePerHour: 3,
    nutrientUsePerHour: 1.2,
    reproduction: {
      minHealth: 0.6,
      probability: 0.3,
      cooldownTicks: 120,
      radius: 3,
      waterCost: 16,
      nutrientCost: 10,
    },
    shade: { radius: 1, strength: 0.4 },
    decomposition: { biomassPerHour: 0.022, nutrientFraction: 0.4, organicFraction: 0.35 },
    visual: { color: '#5D7A4E', accent: '#86A06C' },
  },
  {
    id: 'wildflower',
    name: 'Wildflower',
    category: 'flower',
    description:
      'A quick, sun-loving colonist that flowers when mature and disperses seed nearby.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 70, max: 230 },
    preferredMoisture: { min: 100, max: 185 },
    sunlightRange: { min: 0.28, max: 1 },
    preferredSunlight: { min: 0.5, max: 1 },
    temperatureRange: { min: 2, max: 34 },
    nutrientRequirement: 0.35,
    growthPerHour: 0.06,
    maxBiomass: 90,
    maxLifespanTicks: 6 * 144,
    matureGrowth: 0.68,
    agingAgeFraction: 0.75,
    waterUsePerHour: 1,
    nutrientUsePerHour: 0.5,
    reproduction: {
      minHealth: 0.55,
      probability: 0.4,
      cooldownTicks: 48,
      radius: 3,
      waterCost: 7,
      nutrientCost: 4,
    },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.05, nutrientFraction: 0.38, organicFraction: 0.3 },
    visual: { color: '#7C8B4E', accent: '#D8C07A' },
  },
  {
    id: 'deciduous_tree',
    name: 'Deciduous tree',
    category: 'tree',
    description:
      'Slow-growing canopy tree with high nutrient demand, long life and strong local shade.',
    compatibleSubstrates: TREE_SUBSTRATES,
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 85, max: 240 },
    preferredMoisture: { min: 120, max: 215 },
    sunlightRange: { min: 0.2, max: 1 },
    preferredSunlight: { min: 0.35, max: 1 },
    temperatureRange: { min: -6, max: 35 },
    nutrientRequirement: 0.7,
    growthPerHour: 0.012,
    maxBiomass: 1000,
    maxLifespanTicks: 120 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.85,
    waterUsePerHour: 6,
    nutrientUsePerHour: 2.5,
    reproduction: {
      minHealth: 0.65,
      probability: 0.22,
      cooldownTicks: 288,
      radius: 3,
      waterCost: 24,
      nutrientCost: 18,
    },
    shade: { radius: 2, strength: 0.7 },
    decomposition: { biomassPerHour: 0.012, nutrientFraction: 0.42, organicFraction: 0.38 },
    visual: { color: '#4F6B45', accent: '#7D9463' },
  },
  {
    id: 'aquatic_plant',
    name: 'Aquatic plant',
    category: 'aquatic',
    description:
      'A shallow-water plant that grows from available water and sunlight and suffers when water recedes.',
    compatibleSubstrates: AQUATIC_SUBSTRATES,
    aquatic: true,
    minWaterDepth: 55,
    moistureRange: { min: 120, max: 255 },
    preferredMoisture: { min: 160, max: 255 },
    sunlightRange: { min: 0.22, max: 1 },
    preferredSunlight: { min: 0.4, max: 1 },
    temperatureRange: { min: 3, max: 32 },
    nutrientRequirement: 0.35,
    growthPerHour: 0.04,
    maxBiomass: 160,
    maxLifespanTicks: 20 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.8,
    waterUsePerHour: 2,
    nutrientUsePerHour: 0.5,
    reproduction: {
      minHealth: 0.6,
      probability: 0.35,
      cooldownTicks: 72,
      radius: 2,
      waterCost: 6,
      nutrientCost: 4,
    },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.03, nutrientFraction: 0.36, organicFraction: 0.34 },
    visual: { color: '#4C7F6A', accent: '#86B58F' },
  },
  {
    id: 'cactus',
    name: 'Cactus',
    category: 'succulent',
    description: 'A water-storing desert plant with low demand and poor tolerance for flooding.',
    compatibleSubstrates: [TerrainType.Sand, TerrainType.Soil, TerrainType.Rock],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 8, max: 150 },
    preferredMoisture: { min: 25, max: 95 },
    sunlightRange: { min: 0.3, max: 1 },
    preferredSunlight: { min: 0.55, max: 1 },
    temperatureRange: { min: 6, max: 45 },
    nutrientRequirement: 0.12,
    growthPerHour: 0.012,
    maxBiomass: 620,
    maxLifespanTicks: 90 * 144,
    matureGrowth: 0.72,
    agingAgeFraction: 0.85,
    waterUsePerHour: 0.16,
    nutrientUsePerHour: 0.1,
    reproduction: { minHealth: 0.55, probability: 0.16, cooldownTicks: 192, radius: 2, waterCost: 4, nutrientCost: 3 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.01, nutrientFraction: 0.4, organicFraction: 0.35 },
    visual: { color: '#6F8A55', accent: '#B7C07A' },
  },
  {
    id: 'succulent',
    name: 'Succulent',
    category: 'succulent',
    description: 'A small rosette that survives long dry spells but suffers in saturated soil.',
    compatibleSubstrates: [TerrainType.Sand, TerrainType.Soil, TerrainType.Rock],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 12, max: 155 },
    preferredMoisture: { min: 30, max: 105 },
    sunlightRange: { min: 0.22, max: 1 },
    preferredSunlight: { min: 0.45, max: 1 },
    temperatureRange: { min: 3, max: 42 },
    nutrientRequirement: 0.14,
    growthPerHour: 0.022,
    maxBiomass: 95,
    maxLifespanTicks: 45 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.8,
    waterUsePerHour: 0.22,
    nutrientUsePerHour: 0.12,
    reproduction: { minHealth: 0.55, probability: 0.22, cooldownTicks: 120, radius: 2, waterCost: 4, nutrientCost: 2 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.045, nutrientFraction: 0.38, organicFraction: 0.3 },
    visual: { color: '#7E9A63', accent: '#C6B68B' },
  },
  {
    id: 'desert_shrub',
    name: 'Desert shrub',
    category: 'shrub',
    description: 'A sparse woody shrub that stabilizes dry ground and tolerates strong sun.',
    compatibleSubstrates: [TerrainType.Sand, TerrainType.Soil, TerrainType.Rock],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 18, max: 175 },
    preferredMoisture: { min: 40, max: 125 },
    sunlightRange: { min: 0.24, max: 1 },
    preferredSunlight: { min: 0.45, max: 1 },
    temperatureRange: { min: 0, max: 42 },
    nutrientRequirement: 0.24,
    growthPerHour: 0.014,
    maxBiomass: 360,
    maxLifespanTicks: 35 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.82,
    waterUsePerHour: 0.8,
    nutrientUsePerHour: 0.3,
    reproduction: { minHealth: 0.58, probability: 0.2, cooldownTicks: 144, radius: 3, waterCost: 8, nutrientCost: 5 },
    shade: { radius: 1, strength: 0.2 },
    decomposition: { biomassPerHour: 0.018, nutrientFraction: 0.4, organicFraction: 0.35 },
    visual: { color: '#697B52', accent: '#A5A77A' },
  },
  {
    id: 'reed',
    name: 'Reed',
    category: 'groundcover',
    description: 'A tall rooted wetland grass that grows at the edge of shallow water.',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Soil, TerrainType.Sand],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 130, max: 255 },
    preferredMoisture: { min: 175, max: 255 },
    sunlightRange: { min: 0.25, max: 1 },
    preferredSunlight: { min: 0.4, max: 1 },
    temperatureRange: { min: -2, max: 34 },
    nutrientRequirement: 0.22,
    growthPerHour: 0.06,
    maxBiomass: 240,
    maxLifespanTicks: 18 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.8,
    waterUsePerHour: 2.4,
    nutrientUsePerHour: 0.35,
    reproduction: { minHealth: 0.58, probability: 0.34, cooldownTicks: 60, radius: 3, waterCost: 9, nutrientCost: 4 },
    shade: { radius: 1, strength: 0.2 },
    decomposition: { biomassPerHour: 0.035, nutrientFraction: 0.38, organicFraction: 0.34 },
    visual: { color: '#5C7D56', accent: '#A4B87C' },
  },
  {
    id: 'water_lily',
    name: 'Water lily',
    category: 'aquatic',
    description: 'A floating freshwater plant that needs standing shallow water and warm light.',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Sand, TerrainType.Soil],
    aquatic: true,
    minWaterDepth: 45,
    moistureRange: { min: 160, max: 255 },
    preferredMoisture: { min: 190, max: 255 },
    sunlightRange: { min: 0.25, max: 1 },
    preferredSunlight: { min: 0.45, max: 1 },
    temperatureRange: { min: 11, max: 36 },
    nutrientRequirement: 0.3,
    growthPerHour: 0.045,
    maxBiomass: 170,
    maxLifespanTicks: 16 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.8,
    waterUsePerHour: 1.2,
    nutrientUsePerHour: 0.4,
    reproduction: { minHealth: 0.6, probability: 0.36, cooldownTicks: 72, radius: 2, waterCost: 5, nutrientCost: 3 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.032, nutrientFraction: 0.36, organicFraction: 0.34 },
    visual: { color: '#4E8465', accent: '#D9C7B2' },
  },
  {
    id: 'marsh_grass',
    name: 'Marsh grass',
    category: 'groundcover',
    description: 'Dense saturated-soil cover that spreads quickly through connected wetland.',
    compatibleSubstrates: [TerrainType.Mud, TerrainType.Soil, TerrainType.Grass],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 145, max: 255 },
    preferredMoisture: { min: 185, max: 250 },
    sunlightRange: { min: 0.18, max: 1 },
    preferredSunlight: { min: 0.35, max: 1 },
    temperatureRange: { min: 0, max: 32 },
    nutrientRequirement: 0.25,
    growthPerHour: 0.07,
    maxBiomass: 140,
    maxLifespanTicks: 9 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.78,
    waterUsePerHour: 1.6,
    nutrientUsePerHour: 0.4,
    reproduction: { minHealth: 0.58, probability: 0.42, cooldownTicks: 48, radius: 2, waterCost: 7, nutrientCost: 4 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.04, nutrientFraction: 0.38, organicFraction: 0.32 },
    visual: { color: '#618A5E', accent: '#A8C183' },
  },
  {
    id: 'palm_tree',
    name: 'Palm tree',
    category: 'tree',
    description: 'A tropical canopy tree with warm-temperature and high-humidity requirements.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Sand, TerrainType.Soil],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 95, max: 250 },
    preferredMoisture: { min: 135, max: 225 },
    sunlightRange: { min: 0.25, max: 1 },
    preferredSunlight: { min: 0.45, max: 1 },
    temperatureRange: { min: 14, max: 40 },
    nutrientRequirement: 0.55,
    growthPerHour: 0.014,
    maxBiomass: 900,
    maxLifespanTicks: 90 * 144,
    matureGrowth: 0.7,
    agingAgeFraction: 0.85,
    waterUsePerHour: 4.5,
    nutrientUsePerHour: 1.8,
    reproduction: { minHealth: 0.64, probability: 0.2, cooldownTicks: 240, radius: 3, waterCost: 20, nutrientCost: 14 },
    shade: { radius: 2, strength: 0.55 },
    decomposition: { biomassPerHour: 0.012, nutrientFraction: 0.42, organicFraction: 0.36 },
    visual: { color: '#4F7350', accent: '#94AE77' },
  },
  {
    id: 'tropical_fern',
    name: 'Tropical fern',
    category: 'fern',
    description: 'A lush understory fern needing constant humidity and warm, shaded ground.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 125, max: 255 },
    preferredMoisture: { min: 175 , max: 245 },
    sunlightRange: { min: 0.08, max: 0.75 },
    preferredSunlight: { min: 0.12, max: 0.55 },
    temperatureRange: { min: 13, max: 37 },
    nutrientRequirement: 0.38,
    growthPerHour: 0.04,
    maxBiomass: 300,
    maxLifespanTicks: 20 * 144,
    matureGrowth: 0.72,
    agingAgeFraction: 0.8,
    waterUsePerHour: 2.2,
    nutrientUsePerHour: 0.7,
    reproduction: { minHealth: 0.58, probability: 0.3, cooldownTicks: 84, radius: 3, waterCost: 11, nutrientCost: 6 },
    shade: { radius: 1, strength: 0.3 },
    decomposition: { biomassPerHour: 0.03, nutrientFraction: 0.4, organicFraction: 0.32 },
    visual: { color: '#3F7A59', accent: '#79B07A' },
  },
  {
    id: 'tropical_flower',
    name: 'Tropical flower',
    category: 'flower',
    description: 'A bright tropical flowering plant that supplies nectar for pollinators.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 110, max: 250 },
    preferredMoisture: { min: 155, max: 225 },
    sunlightRange: { min: 0.25, max: 1 },
    preferredSunlight: { min: 0.42, max: 1 },
    temperatureRange: { min: 15, max: 38 },
    nutrientRequirement: 0.34,
    growthPerHour: 0.055,
    maxBiomass: 110,
    maxLifespanTicks: 8 * 144,
    matureGrowth: 0.68,
    agingAgeFraction: 0.76,
    waterUsePerHour: 1.4,
    nutrientUsePerHour: 0.5,
    reproduction: { minHealth: 0.56, probability: 0.4, cooldownTicks: 48, radius: 3, waterCost: 7, nutrientCost: 4 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.05, nutrientFraction: 0.38, organicFraction: 0.3 },
    visual: { color: '#658A56', accent: '#E3A65C' },
  },
  {
    id: 'lichen',
    name: 'Lichen',
    category: 'groundcover',
    description: 'A slow crust-like organism that survives cold rock and needs very little nutrient.',
    compatibleSubstrates: [TerrainType.Rock, TerrainType.Sand, TerrainType.Soil],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 18, max: 205 },
    preferredMoisture: { min: 45, max: 145 },
    sunlightRange: { min: 0.1, max: 1 },
    preferredSunlight: { min: 0.3, max: 0.9 },
    temperatureRange: { min: -28, max: 16 },
    nutrientRequirement: 0.06,
    growthPerHour: 0.006,
    maxBiomass: 45,
    maxLifespanTicks: 160 * 144,
    matureGrowth: 0.78,
    agingAgeFraction: 0.9,
    waterUsePerHour: 0.08,
    nutrientUsePerHour: 0.03,
    reproduction: { minHealth: 0.5, probability: 0.18, cooldownTicks: 240, radius: 2, waterCost: 2, nutrientCost: 1 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.008, nutrientFraction: 0.3, organicFraction: 0.4 },
    visual: { color: '#8C9782', accent: '#C7CDB9' },
  },
  {
    id: 'arctic_moss',
    name: 'Arctic moss',
    category: 'moss',
    description: 'Low cold-adapted moss that grows slowly during the short thaw season.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil, TerrainType.Mud, TerrainType.Rock],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 55, max: 255 },
    preferredMoisture: { min: 120, max: 220 },
    sunlightRange: { min: 0.08, max: 0.9 },
    preferredSunlight: { min: 0.2, max: 0.7 },
    temperatureRange: { min: -28, max: 14 },
    nutrientRequirement: 0.1,
    growthPerHour: 0.009,
    maxBiomass: 55,
    maxLifespanTicks: 100 * 144,
    matureGrowth: 0.76,
    agingAgeFraction: 0.86,
    waterUsePerHour: 0.18,
    nutrientUsePerHour: 0.05,
    reproduction: { minHealth: 0.5, probability: 0.2, cooldownTicks: 168, radius: 2, waterCost: 3, nutrientCost: 2 },
    shade: { radius: 0, strength: 0 },
    decomposition: { biomassPerHour: 0.012, nutrientFraction: 0.32, organicFraction: 0.4 },
    visual: { color: '#71836A', accent: '#A9B59B' },
  },
  {
    id: 'dwarf_shrub',
    name: 'Dwarf shrub',
    category: 'shrub',
    description: 'A compact cold-tolerant shrub with low resource demand and slow woody growth.',
    compatibleSubstrates: [TerrainType.Grass, TerrainType.Soil, TerrainType.Rock],
    aquatic: false,
    minWaterDepth: 0,
    moistureRange: { min: 40, max: 210 },
    preferredMoisture: { min: 85, max: 170 },
    sunlightRange: { min: 0.15, max: 1 },
    preferredSunlight: { min: 0.3, max: 0.85 },
    temperatureRange: { min: -25, max: 18 },
    nutrientRequirement: 0.18,
    growthPerHour: 0.01,
    maxBiomass: 260,
    maxLifespanTicks: 70 * 144,
    matureGrowth: 0.72,
    agingAgeFraction: 0.84,
    waterUsePerHour: 0.55,
    nutrientUsePerHour: 0.2,
    reproduction: { minHealth: 0.56, probability: 0.18, cooldownTicks: 192, radius: 2, waterCost: 5, nutrientCost: 3 },
    shade: { radius: 1, strength: 0.22 },
    decomposition: { biomassPerHour: 0.012, nutrientFraction: 0.38, organicFraction: 0.38 },
    visual: { color: '#68765C', accent: '#9DA07C' },
  },
];

const SPECIES_BY_ID = new Map<VegetationSpeciesId, SpeciesDefinition>(
  SPECIES_LIST.map((species) => [species.id, species]),
);

export function isVegetationSpeciesId(value: unknown): value is VegetationSpeciesId {
  return typeof value === 'string' && SPECIES_BY_ID.has(value as VegetationSpeciesId);
}

export function getSpecies(id: VegetationSpeciesId): SpeciesDefinition {
  const species = SPECIES_BY_ID.get(id);
  if (!species) {
    throw new Error(`Unknown vegetation species: ${id}`);
  }
  return species;
}

export function getSpeciesOrNull(id: unknown): SpeciesDefinition | null {
  return isVegetationSpeciesId(id) ? (SPECIES_BY_ID.get(id) ?? null) : null;
}

/** Structural validation used by tests and by the species registry. */
export function validateSpeciesDefinitions(): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const species of SPECIES_LIST) {
    if (ids.has(species.id)) {
      issues.push(`Duplicate species id ${species.id}`);
    }
    ids.add(species.id);
    if (species.compatibleSubstrates.length === 0) {
      issues.push(`${species.id} has no compatible substrate`);
    }
    if (!(species.growthPerHour > 0 && species.growthPerHour <= 0.2)) {
      issues.push(`${species.id} growthPerHour is out of range`);
    }
    if (!(species.maxBiomass > 0 && species.maxBiomass <= 2000)) {
      issues.push(`${species.id} maxBiomass is out of range`);
    }
    if (!(species.maxLifespanTicks >= 144)) {
      issues.push(`${species.id} lifespan is too short`);
    }
    if (!(species.matureGrowth > 0 && species.matureGrowth < 1)) {
      issues.push(`${species.id} matureGrowth is out of range`);
    }
    if (species.moistureRange.min >= species.moistureRange.max) {
      issues.push(`${species.id} moisture range is invalid`);
    }
    if (species.preferredMoisture.min > species.preferredMoisture.max) {
      issues.push(`${species.id} preferred moisture is invalid`);
    }
    if (species.sunlightRange.min >= species.sunlightRange.max) {
      issues.push(`${species.id} sunlight range is invalid`);
    }
    if (species.temperatureRange.min >= species.temperatureRange.max) {
      issues.push(`${species.id} temperature range is invalid`);
    }
    if (!(species.reproduction.probability > 0 && species.reproduction.probability <= 1)) {
      issues.push(`${species.id} reproduction probability is invalid`);
    }
    if (!(species.reproduction.radius >= 0 && species.reproduction.radius <= 4)) {
      issues.push(`${species.id} reproduction radius is out of range`);
    }
  }
  return issues;
}
