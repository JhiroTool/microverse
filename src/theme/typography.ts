import type { TextStyle } from 'react-native';

import { colors } from './tokens';

/**
 * Bundled fonts, both OFL-1.1 and shipped inside the @expo-google-fonts packages
 * (their LICENSE files ship with them). Nothing is fetched at runtime.
 * Fraunces is the editorial voice for world names; Inter carries all controls
 * and technical data. Both are loaded in the root layout before first paint.
 */
export const fontFamily = {
  display: 'Fraunces_600SemiBold',
  body: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
} as const;

export const textVariants = {
  /** Onboarding and empty-state headline. Used sparingly. */
  display: {
    fontFamily: fontFamily.display,
    fontSize: 30,
    lineHeight: 37,
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  /** Screen title. */
  title: {
    fontFamily: fontFamily.display,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.2,
    color: colors.textPrimary,
  },
  /** World names in lists and headers. */
  worldName: {
    fontFamily: fontFamily.display,
    fontSize: 19,
    lineHeight: 25,
    color: colors.textPrimary,
  },
  /** Section heading in the UI sans. */
  heading: {
    fontFamily: fontFamily.semibold,
    fontSize: 16,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  body: {
    fontFamily: fontFamily.body,
    fontSize: 15,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  secondary: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  /** Eyebrow labels. Uppercase, letterspaced, never larger than 11px. */
  caption: {
    fontFamily: fontFamily.medium,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  /** Technical readouts and identifiers. */
  mono: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  /** Large numeric values (measurements, counts). */
  number: {
    fontFamily: fontFamily.semibold,
    fontSize: 20,
    lineHeight: 26,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
} satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof textVariants;
