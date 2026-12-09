import { TerrainType, type SubstrateId, type TerrainTypeId } from './types';

/** Base substrate colours. Art direction starting points, not final artwork. */
export const SUBSTRATE_COLORS: Record<SubstrateId, string> = {
  [TerrainType.Grass]: '#78966D',
  [TerrainType.Soil]: '#94765A',
  [TerrainType.Sand]: '#C2AE84',
  [TerrainType.Rock]: '#828980',
  [TerrainType.Mud]: '#746B50',
  [TerrainType.Snow]: '#E4EAE6',
  [TerrainType.Ice]: '#B7CDD4',
};

export const WATER_SHALLOW = '#86BAC3';
export const WATER_DEEP = '#497C91';

/** Low grass reads slightly darker, giving elevation without harsh banding. */
export const DARK_GRASS = '#526E48';

export function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
}

/** Multiplies a colour's channels; `factor` below 1 darkens, above 1 lightens. */
export function shadeColor(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

export function mixColor(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const t = Math.max(0, Math.min(1, amount));
  return `#${toHex(a[0] + (b[0] - a[0]) * t)}${toHex(a[1] + (b[1] - a[1]) * t)}${toHex(
    a[2] + (b[2] - a[2]) * t,
  )}`;
}

/**
 * Elevation shading factor: 0.86 at sea level to 1.12 at the highest level.
 * Gentle enough to keep the palette natural.
 */
export function elevationShade(elevation: number, maxElevation: number): number {
  const ratio = maxElevation === 0 ? 0 : Math.max(0, Math.min(1, elevation / maxElevation));
  return 0.86 + ratio * 0.26;
}

/** Colour of a tile's base surface at a given elevation. */
export function topColor(substrate: number, elevation: number, maxElevation: number): string {
  const base =
    substrate === TerrainType.Grass && elevation <= 1
      ? DARK_GRASS
      : (SUBSTRATE_COLORS[substrate as SubstrateId] ?? SUBSTRATE_COLORS[TerrainType.Grass]);
  return shadeColor(base, elevationShade(elevation, maxElevation));
}

/** Colour of the vertical faces under a raised tile. */
export function sideColor(substrate: number, elevation: number, maxElevation: number): string {
  return shadeColor(topColor(substrate, elevation, maxElevation), 0.68);
}

export function waterColor(depth: number): string {
  const t = Math.max(0, Math.min(1, depth / 255));
  return mixColor(WATER_SHALLOW, WATER_DEEP, t);
}

export const TERRAIN_SWATCH: Record<TerrainTypeId, string> = {
  [TerrainType.Grass]: SUBSTRATE_COLORS[TerrainType.Grass],
  [TerrainType.Soil]: SUBSTRATE_COLORS[TerrainType.Soil],
  [TerrainType.Sand]: SUBSTRATE_COLORS[TerrainType.Sand],
  [TerrainType.Rock]: SUBSTRATE_COLORS[TerrainType.Rock],
  [TerrainType.Mud]: SUBSTRATE_COLORS[TerrainType.Mud],
  [TerrainType.ShallowWater]: WATER_SHALLOW,
  [TerrainType.DeepWater]: WATER_DEEP,
  [TerrainType.Snow]: SUBSTRATE_COLORS[TerrainType.Snow],
  [TerrainType.Ice]: SUBSTRATE_COLORS[TerrainType.Ice],
};
