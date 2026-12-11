import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SETTINGS,
  GRAPHICS_PROFILES,
  SETTINGS_KEYS,
  parseAppSettings,
  resolveRenderQuality,
} from '@/domain/settings';
import { lightingFor, seasonTintFor } from '@/rendering/environment/lighting';
import {
  TILE_HALF_HEIGHT,
  TILE_HALF_WIDTH,
  tileCenterWorld,
  worldContentBounds,
} from '@/rendering/isometric/projection';
import {
  MAX_PHOTO_BYTES,
  isPhotoSizeAllowed,
  photoBytesFromBase64,
  photoCrop,
  photoFileName,
} from '@/domain/photography';

describe('presentation settings', () => {
  it('returns the documented defaults, including new presentation fields', () => {
    expect(parseAppSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.graphicsProfile).toBe('balanced');
    expect(DEFAULT_SETTINGS.ambientAudioEnabled).toBe(true);
    expect(DEFAULT_SETTINGS.masterVolume).toBeLessThanOrEqual(0.7);
  });

  it('persists and restores graphics, audio and immersive preferences', () => {
    const settings = parseAppSettings({
      [SETTINGS_KEYS.graphicsProfile]: '"high"',
      [SETTINGS_KEYS.weatherEffects]: 'false',
      [SETTINGS_KEYS.waterAnimation]: 'false',
      [SETTINGS_KEYS.contactShadows]: 'false',
      [SETTINGS_KEYS.foliageMovement]: 'false',
      [SETTINGS_KEYS.ambientAudioEnabled]: 'false',
      [SETTINGS_KEYS.masterVolume]: '0.35',
      [SETTINGS_KEYS.ambientVolume]: '0.25',
      [SETTINGS_KEYS.weatherVolume]: '0.15',
      [SETTINGS_KEYS.immersiveShowInfo]: 'false',
    });
    expect(settings.graphicsProfile).toBe('high');
    expect(settings.weatherEffects).toBe(false);
    expect(settings.waterAnimation).toBe(false);
    expect(settings.contactShadows).toBe(false);
    expect(settings.foliageMovement).toBe(false);
    expect(settings.ambientAudioEnabled).toBe(false);
    expect(settings.masterVolume).toBeCloseTo(0.35);
    expect(settings.immersiveShowInfo).toBe(false);
  });

  it('clamps stored volumes and rejects unknown profiles', () => {
    const settings = parseAppSettings({
      [SETTINGS_KEYS.masterVolume]: '4',
      [SETTINGS_KEYS.ambientVolume]: '-2',
      [SETTINGS_KEYS.graphicsProfile]: '"cinematic"',
    });
    expect(settings.masterVolume).toBe(1);
    expect(settings.ambientVolume).toBe(0);
    expect(settings.graphicsProfile).toBe('balanced');
  });

  it('keeps every graphics profile bounded and free of simulation data', () => {
    for (const profile of GRAPHICS_PROFILES) {
      const quality = resolveRenderQuality({ ...DEFAULT_SETTINGS, graphicsProfile: profile.id });
      expect(quality.profile).toBe(profile.id);
      expect(quality.weatherParticles).toBeGreaterThan(0);
      expect(quality.weatherParticles).toBeLessThanOrEqual(46);
      expect(Object.keys(quality).sort()).toEqual(
        [
          'contactShadows',
          'foliageMovement',
          'profile',
          'terrainDetail',
          'waterAnimation',
          'weatherEnabled',
          'weatherParticles',
        ].sort(),
      );
    }
  });

  it('reduced motion and advanced switches only remove decorative work', () => {
    const base = resolveRenderQuality({ ...DEFAULT_SETTINGS, graphicsProfile: 'high' });
    const reduced = resolveRenderQuality({
      ...DEFAULT_SETTINGS,
      graphicsProfile: 'high',
      reducedMotion: true,
    });
    expect(base.waterAnimation).toBe(true);
    expect(reduced.waterAnimation).toBe(false);
    expect(reduced.foliageMovement).toBe(false);
    expect(reduced.terrainDetail).toBe(base.terrainDetail);
    expect(reduced.weatherParticles).toBe(base.weatherParticles);

    const noWeather = resolveRenderQuality({ ...DEFAULT_SETTINGS, weatherEffects: false });
    expect(noWeather.weatherEnabled).toBe(false);
  });

  it('does not change the saved settings object when resolving a profile', () => {
    const snapshot = JSON.stringify(DEFAULT_SETTINGS);
    resolveRenderQuality({ ...DEFAULT_SETTINGS, graphicsProfile: 'battery' });
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(snapshot);
  });
});

describe('environmental lighting', () => {
  it('darkens night and keeps day readable', () => {
    const day = lightingFor(1, 'daytime', 'summer');
    const night = lightingFor(0, 'nighttime', 'summer');
    expect(night.opacity).toBeGreaterThan(day.opacity);
    expect(night.opacity).toBeLessThanOrEqual(0.6);
  });

  it('is deterministic and keys season tint to the real season id', () => {
    expect(lightingFor(0.4, 'dusk', 'autumn')).toEqual(lightingFor(0.4, 'dusk', 'autumn'));
    expect(seasonTintFor('autumn')?.color).not.toBe(seasonTintFor('winter')?.color);
    expect(seasonTintFor('unknown-season')).toBeNull();
    expect(seasonTintFor(null)).toBeNull();
  });
});

describe('photography output rules', () => {
  it('builds safe local PNG file names', () => {
    const name = photoFileName('Moss Lake / Spring?', Date.UTC(2026, 11, 9, 10, 30, 0));
    expect(name).toBe('Moss-Lake-Spring-2026-12-09T10-30-00.png');
    expect(name).not.toMatch(/[\\/:*?"<>|]/);
    expect(photoFileName('   ', 0)).toContain('microverse-world');
  });

  it('bounds captured image size before writing a file', () => {
    expect(photoBytesFromBase64(0)).toBe(0);
    expect(isPhotoSizeAllowed(0)).toBe(false);
    expect(isPhotoSizeAllowed(1024)).toBe(true);
    expect(isPhotoSizeAllowed(MAX_PHOTO_BYTES + 1)).toBe(false);
  });
});

describe('isometric model', () => {
  it('keeps the established tile geometry and bounds', () => {
    expect(tileCenterWorld(0, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(tileCenterWorld(1, 0, 0)).toEqual({ x: TILE_HALF_WIDTH, y: TILE_HALF_HEIGHT });
    const bounds = worldContentBounds(24, 24);
    expect(bounds.centerX).toBeCloseTo(0);
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.height).toBeGreaterThan(0);
  });
});
describe('photo framing', () => {
  it('centers a crop in either orientation and keeps the original full view', () => {
    expect(photoCrop(360, 640, 'full')).toEqual({ x: 0, y: 0, width: 360, height: 640 });
    expect(photoCrop(360, 640, 'square')).toEqual({ x: 0, y: 140, width: 360, height: 360 });
    expect(photoCrop(640, 360, 'square')).toEqual({ x: 140, y: 0, width: 360, height: 360 });
    const landscape = photoCrop(360, 640, 'landscape');
    expect(landscape.width / landscape.height).toBeCloseTo(16 / 9);
    expect(landscape.y + landscape.height / 2).toBe(320);
  });
});
