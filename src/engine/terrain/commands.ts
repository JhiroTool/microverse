import {
  MAX_ELEVATION,
  MIN_WATER_LEVEL,
  WATER_TOOL_LEVEL,
  BRUSHES,
  type BrushSizeId,
} from '@/domain/terrain/constants';
import { clampBrushIntensity, type BrushShape } from '@/domain/editing/types';
import {
  clampElevation,
  inBounds,
  indexOf,
  planeAt,
  substrateAt,
  waterAt,
} from '@/domain/terrain/grid';
import { TerrainType, type SubstrateId, type TerrainGrid } from '@/domain/terrain/types';
import {
  refreshArea,
  refreshTileEnvironment,
  type EnvironmentContext,
} from './environment';

/**
 * Typed terrain commands.
 *
 * UI components never touch planes. They call `applyBrush`, which validates the
 * target, clips to the world, applies each tool's rules, refreshes derived
 * environment values for the affected area, and reports the touched bounds so
 * persistence can save only the chunks that changed.
 */

export type TerrainToolId =
  | 'navigate'
  | 'grass'
  | 'soil'
  | 'sand'
  | 'rock'
  | 'water'
  | 'removeWater'
  | 'raise'
  | 'lower';

export interface TerrainToolDefinition {
  id: TerrainToolId;
  label: string;
  group: 'navigate' | 'terrain' | 'water' | 'elevation';
  accessibilityLabel: string;
}

export const TERRAIN_TOOLS: Record<TerrainToolId, TerrainToolDefinition> = {
  navigate: {
    id: 'navigate',
    label: 'Inspect',
    group: 'navigate',
    accessibilityLabel: 'Navigation and inspection tool',
  },
  grass: { id: 'grass', label: 'Grass', group: 'terrain', accessibilityLabel: 'Paint grass' },
  soil: { id: 'soil', label: 'Soil', group: 'terrain', accessibilityLabel: 'Paint soil' },
  sand: { id: 'sand', label: 'Sand', group: 'terrain', accessibilityLabel: 'Paint sand' },
  rock: { id: 'rock', label: 'Rock', group: 'terrain', accessibilityLabel: 'Paint rock' },
  water: { id: 'water', label: 'Water', group: 'water', accessibilityLabel: 'Add water' },
  removeWater: {
    id: 'removeWater',
    label: 'Dry',
    group: 'water',
    accessibilityLabel: 'Remove water',
  },
  raise: { id: 'raise', label: 'Raise', group: 'elevation', accessibilityLabel: 'Raise terrain' },
  lower: { id: 'lower', label: 'Lower', group: 'elevation', accessibilityLabel: 'Lower terrain' },
};

const SUBSTRATE_TOOLS: Partial<Record<TerrainToolId, SubstrateId>> = {
  grass: TerrainType.Grass,
  soil: TerrainType.Soil,
  sand: TerrainType.Sand,
  rock: TerrainType.Rock,
};

export function isEditingTool(tool: TerrainToolId): boolean {
  return tool !== 'navigate';
}

export function brushRadius(size: BrushSizeId): number {
  return BRUSHES[size].radius;
}

/** Deterministic brush footprint, offsets relative to the centre. */
export function brushOffsets(
  size: BrushSizeId,
  shape: BrushShape = 'circle',
): [number, number][] {
  const radius = brushRadius(size);
  const offsets: [number, number][] = [];
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const inside =
        shape === 'square'
          ? true
          : shape === 'diamond'
            ? Math.abs(dx) + Math.abs(dy) <= radius
            : dx * dx + dy * dy <= radius * radius + radius;
      if (inside) {
        offsets.push([dx, dy]);
      }
    }
  }
  return offsets;
}

/** Unique in-bounds affected coordinates for one brush position. */
export function brushTiles(
  grid: TerrainGrid,
  centerX: number,
  centerY: number,
  size: BrushSizeId,
  shape: BrushShape = 'circle',
): { x: number; y: number; index: number }[] {
  const seen = new Set<number>();
  const tiles: { x: number; y: number; index: number }[] = [];
  for (const [dx, dy] of brushOffsets(size, shape)) {
    const x = centerX + dx;
    const y = centerY + dy;
    if (!inBounds(grid, x, y)) {
      continue;
    }
    const index = indexOf(grid, x, y);
    if (seen.has(index)) {
      continue;
    }
    seen.add(index);
    tiles.push({ x, y, index });
  }
  return tiles;
}

export interface TerrainEditResult {
  changed: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const NO_CHANGES: TerrainEditResult = {
  changed: 0,
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
};

/** Paints substrate. Water blocks painting: the lake bed is edited with water tools. */
function paintSubstrate(
  grid: TerrainGrid,
  x: number,
  y: number,
  substrate: SubstrateId,
  context: EnvironmentContext,
): boolean {
  if (!inBounds(grid, x, y) || waterAt(grid, x, y) > 0 || substrateAt(grid, x, y) === substrate) {
    return false;
  }
  grid.substrate[indexOf(grid, x, y)] = substrate;
  refreshTileEnvironment(grid, x, y, context);
  return true;
}

function addWater(
  grid: TerrainGrid,
  x: number,
  y: number,
  context: EnvironmentContext,
  intensity = 1,
): boolean {
  if (!inBounds(grid, x, y)) {
    return false;
  }
  const index = indexOf(grid, x, y);
  const current = planeAt(grid.water, index);
  const target = Math.max(
    MIN_WATER_LEVEL,
    Math.round(WATER_TOOL_LEVEL * clampBrushIntensity(intensity)),
  );
  if (current >= target) {
    return false;
  }
  grid.water[index] = target;
  refreshArea(grid, x - 2, y - 2, x + 2, y + 2, context);
  return true;
}

function removeWaterAt(
  grid: TerrainGrid,
  x: number,
  y: number,
  context: EnvironmentContext,
  intensity = 1,
): boolean {
  if (!inBounds(grid, x, y)) {
    return false;
  }
  const index = indexOf(grid, x, y);
  const current = planeAt(grid.water, index);
  if (current === 0) {
    return false;
  }
  const removals = Math.max(
    1,
    Math.round(WATER_TOOL_LEVEL * clampBrushIntensity(intensity)),
  );
  grid.water[index] = Math.max(0, current - removals);
  refreshArea(grid, x - 2, y - 2, x + 2, y + 2, context);
  return true;
}

function adjustElevation(
  grid: TerrainGrid,
  x: number,
  y: number,
  delta: number,
  context: EnvironmentContext,
): boolean {
  if (!inBounds(grid, x, y)) {
    return false;
  }
  const index = indexOf(grid, x, y);
  const current = planeAt(grid.elevation, index);
  const next = clampElevation(current + delta);
  if (next === current || next < 0 || next > MAX_ELEVATION) {
    return false;
  }
  grid.elevation[index] = next;
  refreshTileEnvironment(grid, x, y, context);
  return true;
}

/** Applies one tool to one tile; returns whether anything changed. */
export function applyToolToTile(
  grid: TerrainGrid,
  tool: TerrainToolId,
  x: number,
  y: number,
  context: EnvironmentContext,
  intensity = 1,
): boolean {
  if (!inBounds(grid, x, y)) {
    return false;
  }

  const substrate = SUBSTRATE_TOOLS[tool];
  if (substrate !== undefined) {
    return paintSubstrate(grid, x, y, substrate, context);
  }

  switch (tool) {
    case 'water':
      return addWater(grid, x, y, context, intensity);
    case 'removeWater':
      return removeWaterAt(grid, x, y, context, intensity);
    case 'raise':
      return adjustElevation(grid, x, y, 1, context);
    case 'lower':
      return adjustElevation(grid, x, y, -1, context);
    default:
      return false;
  }
}

/**
 * Applies a brush stroke. One call == one logical editing transaction: the
 * caller debounces a single persistence write for the whole stroke.
 */
export function applyBrush(
  grid: TerrainGrid,
  tool: TerrainToolId,
  centerX: number,
  centerY: number,
  size: BrushSizeId,
  context: EnvironmentContext,
  shape: BrushShape = 'circle',
  intensity = 1,
): TerrainEditResult {
  if (!isEditingTool(tool) || !inBounds(grid, centerX, centerY)) {
    return NO_CHANGES;
  }

  let changed = 0;
  let minX = Number.MAX_SAFE_INTEGER;
  let minY = Number.MAX_SAFE_INTEGER;
  let maxX = -1;
  let maxY = -1;

  for (const [dx, dy] of brushOffsets(size, shape)) {
    const x = centerX + dx;
    const y = centerY + dy;
    if (applyToolToTile(grid, tool, x, y, context, intensity)) {
      changed += 1;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  if (changed === 0) {
    return NO_CHANGES;
  }

  return { changed, minX, minY, maxX, maxY };
}
