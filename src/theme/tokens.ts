import { StyleSheet } from 'react-native';

/**
 * Raw palette. Screens must never reference this directly — use `colors`.
 * Values come from the Microverse product specification.
 */
export const palette = {
  forestDeep: '#101A16',
  forestSurface: '#182820',
  forestRaised: '#1E3128',
  ivory: '#F0EDE4',
  sage: '#A5B5A1',
  moss: '#78966D',
  water: '#6DA9B8',
  earth: '#94765A',
  sun: '#D6B676',
  clay: '#B8735A',
  shade: '#0B1310',
} as const;

const withAlpha = (hex: string, alpha: number): string => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/**
 * Semantic tokens. Every colour decision in the app resolves to one of these.
 */
export const colors = {
  background: palette.forestDeep,
  surface: palette.forestSurface,
  surfaceRaised: palette.forestRaised,
  surfaceSunken: palette.shade,

  textPrimary: palette.ivory,
  textSecondary: palette.sage,
  textDisabled: withAlpha(palette.ivory, 0.32),
  textInverse: palette.forestDeep,

  accent: palette.moss,
  accentPressed: '#68855D',
  accentMuted: withAlpha(palette.moss, 0.16),
  accentBorder: withAlpha(palette.moss, 0.42),

  water: palette.water,
  earth: palette.earth,
  sun: palette.sun,

  danger: palette.clay,
  dangerMuted: withAlpha(palette.clay, 0.14),
  dangerBorder: withAlpha(palette.clay, 0.45),

  warning: palette.sun,
  warningMuted: withAlpha(palette.sun, 0.12),

  border: withAlpha(palette.ivory, 0.1),
  borderStrong: withAlpha(palette.ivory, 0.18),
  borderFocus: palette.sage,

  selected: withAlpha(palette.moss, 0.12),
  pressed: withAlpha(palette.ivory, 0.06),
  disabledSurface: withAlpha(palette.ivory, 0.04),

  overlay: withAlpha(palette.shade, 0.78),
} as const;

/** 4-point spacing scale. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radius = {
  sm: 4,
  md: 10,
  lg: 16,
} as const;

export const sizes = {
  touch: 44,
  iconSm: 16,
  iconMd: 20,
  iconLg: 24,
  hairline: StyleSheet.hairlineWidth,
  buttonHeight: 48,
  inputHeight: 46,
  tabBarHeight: 56,
} as const;

export const layout = {
  screenPadding: spacing.xl,
  sectionGap: spacing.xxxl,
  maxContentWidth: 560,
} as const;

export const theme = { colors, spacing, radius, sizes, layout } as const;
