import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, SETTINGS_KEYS, parseAppSettings } from '@/domain/settings';

describe('parseAppSettings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(parseAppSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('reads stored booleans', () => {
    const settings = parseAppSettings({
      [SETTINGS_KEYS.onboardingCompleted]: 'true',
      [SETTINGS_KEYS.hapticsEnabled]: 'false',
      [SETTINGS_KEYS.reducedMotion]: 'true',
    });
    expect(settings).toEqual({
      ...DEFAULT_SETTINGS,
      onboardingCompleted: true,
      hapticsEnabled: false,
      reducedMotion: true,
    });
  });

  it('falls back per key when a value is malformed', () => {
    const settings = parseAppSettings({
      [SETTINGS_KEYS.hapticsEnabled]: '{not json',
      [SETTINGS_KEYS.reducedMotion]: '"yes"',
    });
    expect(settings.hapticsEnabled).toBe(DEFAULT_SETTINGS.hapticsEnabled);
    expect(settings.reducedMotion).toBe(DEFAULT_SETTINGS.reducedMotion);
  });
});
