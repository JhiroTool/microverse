import type { VegetationSpeciesId } from '@/domain/vegetation/types';
import type { OrganismSpeciesId } from '@/domain/organisms/types';

/** Explicit World Studio interaction modes. */
export type InteractionMode = 'observe' | 'edit' | 'select';

export type BrushShape = 'square' | 'circle' | 'diamond';

export type SandboxToolCategory =
  | 'navigate'
  | 'terrain'
  | 'elevation'
  | 'water'
  | 'vegetation'
  | 'organisms'
  | 'selection'
  | 'environment';

export type SandboxToolId =
  | 'navigate'
  | 'replaceGrass'
  | 'replaceSoil'
  | 'replaceSand'
  | 'replaceRock'
  | 'raise'
  | 'lower'
  | 'flatten'
  | 'smooth'
  | 'addWater'
  | 'removeWater'
  | 'setWater'
  | 'plant'
  | 'plantRandom'
  | 'removePlants'
  | 'introduceOrganism'
  | 'removeOrganisms'
  | 'select'
  | 'environment';

export type EditTargetType =
  | 'terrain'
  | 'elevation'
  | 'water'
  | 'vegetation'
  | 'organisms'
  | 'region'
  | 'environment';

export interface SandboxToolDefinition {
  id: SandboxToolId;
  label: string;
  category: SandboxToolCategory;
  icon: string;
  description: string;
  targets: readonly EditTargetType[];
  supportsBrush: boolean;
  supportsIntensity: boolean;
  supportsUndo: boolean;
  requiresConfirmation: boolean;
  /** Marks a destructive area operation for the confirmation policy. */
  destructive: boolean;
}

export const SANDBOX_TOOLS: Record<SandboxToolId, SandboxToolDefinition> = {
  navigate: {
    id: 'navigate',
    label: 'Observe',
    category: 'navigate',
    icon: 'eye',
    description: 'Pan, zoom and inspect the living world without changing it.',
    targets: ['region'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: false,
    requiresConfirmation: false,
    destructive: false,
  },
  replaceGrass: {
    id: 'replaceGrass',
    label: 'Grass',
    category: 'terrain',
    icon: 'feather',
    description: 'Replace exposed terrain with grass.',
    targets: ['terrain'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  replaceSoil: {
    id: 'replaceSoil',
    label: 'Soil',
    category: 'terrain',
    icon: 'layers',
    description: 'Replace exposed terrain with soil.',
    targets: ['terrain'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  replaceSand: {
    id: 'replaceSand',
    label: 'Sand',
    category: 'terrain',
    icon: 'sun',
    description: 'Replace exposed terrain with sand.',
    targets: ['terrain'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  replaceRock: {
    id: 'replaceRock',
    label: 'Rock',
    category: 'terrain',
    icon: 'hexagon',
    description: 'Replace exposed terrain with rock.',
    targets: ['terrain'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  raise: {
    id: 'raise',
    label: 'Raise',
    category: 'elevation',
    icon: 'arrow-up',
    description: 'Raise terrain by a controlled amount.',
    targets: ['elevation'],
    supportsBrush: true,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  lower: {
    id: 'lower',
    label: 'Lower',
    category: 'elevation',
    icon: 'arrow-down',
    description: 'Lower terrain by a controlled amount.',
    targets: ['elevation'],
    supportsBrush: true,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  flatten: {
    id: 'flatten',
    label: 'Flatten',
    category: 'elevation',
    icon: 'minus-square',
    description: 'Move a selected region toward its average elevation.',
    targets: ['elevation'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: true,
    destructive: true,
  },
  smooth: {
    id: 'smooth',
    label: 'Smooth',
    category: 'elevation',
    icon: 'activity',
    description: 'Reduce abrupt elevation differences inside a selected region.',
    targets: ['elevation'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  addWater: {
    id: 'addWater',
    label: 'Water',
    category: 'water',
    icon: 'droplet',
    description: 'Add surface water without changing the lake bed substrate.',
    targets: ['water'],
    supportsBrush: true,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  removeWater: {
    id: 'removeWater',
    label: 'Drain',
    category: 'water',
    icon: 'wind',
    description: 'Remove surface water from compatible tiles.',
    targets: ['water'],
    supportsBrush: true,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: true,
  },
  setWater: {
    id: 'setWater',
    label: 'Set level',
    category: 'water',
    icon: 'sliders',
    description: 'Set every selected tile to one explicit water level.',
    targets: ['water'],
    supportsBrush: false,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: true,
    destructive: true,
  },
  plant: {
    id: 'plant',
    label: 'Plant',
    category: 'vegetation',
    icon: 'feather',
    description: 'Place compatible vegetation across a brush or selection.',
    targets: ['vegetation'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  plantRandom: {
    id: 'plantRandom',
    label: 'Wild seed',
    category: 'vegetation',
    icon: 'shuffle',
    description: 'Place seeded, compatible vegetation at a chosen density.',
    targets: ['vegetation'],
    supportsBrush: false,
    supportsIntensity: true,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  removePlants: {
    id: 'removePlants',
    label: 'Clear plants',
    category: 'vegetation',
    icon: 'scissors',
    description: 'Remove vegetation from the selected region.',
    targets: ['vegetation'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: true,
    destructive: true,
  },
  introduceOrganism: {
    id: 'introduceOrganism',
    label: 'Introduce',
    category: 'organisms',
    icon: 'activity',
    description: 'Introduce compatible organisms across valid nearby tiles.',
    targets: ['organisms'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: false,
    destructive: false,
  },
  removeOrganisms: {
    id: 'removeOrganisms',
    label: 'Remove life',
    category: 'organisms',
    icon: 'x-circle',
    description: 'Remove organisms from the selected region.',
    targets: ['organisms'],
    supportsBrush: true,
    supportsIntensity: false,
    supportsUndo: true,
    requiresConfirmation: true,
    destructive: true,
  },
  select: {
    id: 'select',
    label: 'Select',
    category: 'selection',
    icon: 'crop',
    description: 'Select a tile or drag a rectangular region.',
    targets: ['region'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: false,
    requiresConfirmation: false,
    destructive: false,
  },
  environment: {
    id: 'environment',
    label: 'Environment',
    category: 'environment',
    icon: 'cloud',
    description: 'Adjust environmental targets and Creative Mode policies.',
    targets: ['environment'],
    supportsBrush: false,
    supportsIntensity: false,
    supportsUndo: false,
    requiresConfirmation: false,
    destructive: false,
  },
};

export const SANDBOX_TOOL_LIST = Object.values(SANDBOX_TOOLS);

export function toolsForCategory(category: SandboxToolCategory): SandboxToolDefinition[] {
  return SANDBOX_TOOL_LIST.filter((tool) => tool.category === category);
}

export type SelectedEntity =
  | { kind: 'vegetation'; id: number }
  | { kind: 'organism'; id: number };

export interface TileCoordinate {
  x: number;
  y: number;
}

export interface RegionSelection {
  start: TileCoordinate;
  end: TileCoordinate;
}

export interface SelectionState {
  mode: InteractionMode;
  region: RegionSelection | null;
  entity: SelectedEntity | null;
}

export function emptySelection(): SelectionState {
  return { mode: 'observe', region: null, entity: null };
}

/** Brush intensity is normalized; each tool interprets it explicitly. */
export const MIN_BRUSH_INTENSITY = 0.1;
export const MAX_BRUSH_INTENSITY = 1;

export function clampBrushIntensity(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return Math.max(MIN_BRUSH_INTENSITY, Math.min(MAX_BRUSH_INTENSITY, value));
}

export type PlantDensity = 'sparse' | 'moderate' | 'dense' | 'maximum';

export const PLANT_DENSITIES: Record<PlantDensity, number> = {
  sparse: 0.15,
  moderate: 0.4,
  dense: 0.7,
  maximum: 1,
};

export interface VegetationPlacementOptions {
  speciesId: VegetationSpeciesId;
  density: PlantDensity;
  stage: 'seed' | 'sprout' | 'juvenile' | 'mature';
}

export interface OrganismPlacementOptions {
  speciesId: OrganismSpeciesId;
  count: number;
}
