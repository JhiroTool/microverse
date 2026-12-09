import {
  DEFAULT_OFFLINE_MAX_HOURS,
  isOfflineMaxHours,
  isOfflineRateId,
  type OfflineMaxHours,
  type OfflineRateId,
} from '@/domain/progression/types';

export type GraphicsProfileId = 'battery' | 'balanced' | 'high';

export const GRAPHICS_PROFILES: readonly { id: GraphicsProfileId; label: string; description: string }[] = [
  {
    id: 'battery',
    label: 'Battery saver',
    description: 'Minimal particles, no water motion, simple terrain detail. Best for long sessions.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Moderate weather, gentle water motion and standard terrain detail.',
  },
  {
    id: 'high',
    label: 'High quality',
    description: 'Richer terrain detail, more particles and livelier water. Uses more battery.',
  },
] as const;

export function isGraphicsProfileId(value: unknown): value is GraphicsProfileId {
  return value === 'battery' || value === 'balanced' || value === 'high';
}

export interface AppSettings {
  onboardingCompleted: boolean;
  hapticsEnabled: boolean;
  reducedMotion: boolean;
  offlineDefaultEnabled: boolean;
  offlineDefaultRate: OfflineRateId;
  offlineDefaultMaxHours: OfflineMaxHours;
  offlineAllowPaused: boolean;
  offlineSafetySnapshots: boolean;
  offlineShowSummaries: boolean;
  /** Presentation only. Never affects ecological rules. */
  graphicsProfile: GraphicsProfileId;
  weatherEffects: boolean;
  waterAnimation: boolean;
  contactShadows: boolean;
  foliageMovement: boolean;
  ambientAudioEnabled: boolean;
  masterVolume: number;
  ambientVolume: number;
  weatherVolume: number;
  immersiveShowInfo: boolean;
}

/**
 * Persistence keys for application preferences. Kept stable and namespaced so
 * they can never collide with per-world settings, which live on the world row.
 */
export const SETTINGS_KEYS = {
  onboardingCompleted: 'app.onboarding_completed',
  hapticsEnabled: 'app.haptics_enabled',
  reducedMotion: 'app.reduced_motion',
  offlineDefaultEnabled: 'app.offline_default_enabled',
  offlineDefaultRate: 'app.offline_default_rate',
  offlineDefaultMaxHours: 'app.offline_default_max_hours',
  offlineAllowPaused: 'app.offline_allow_paused',
  offlineSafetySnapshots: 'app.offline_safety_snapshots',
  offlineShowSummaries: 'app.offline_show_summaries',
  graphicsProfile: 'app.graphics_profile',
  weatherEffects: 'app.graphics_weather',
  waterAnimation: 'app.graphics_water',
  contactShadows: 'app.graphics_shadows',
  foliageMovement: 'app.graphics_foliage',
  ambientAudioEnabled: 'app.audio_ambient_enabled',
  masterVolume: 'app.audio_master_volume',
  ambientVolume: 'app.audio_ambient_volume',
  weatherVolume: 'app.audio_weather_volume',
  immersiveShowInfo: 'app.immersive_show_info',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  onboardingCompleted: false,
  hapticsEnabled: true,
  reducedMotion: false,
  offlineDefaultEnabled: false,
  offlineDefaultRate: 'natural',
  offlineDefaultMaxHours: DEFAULT_OFFLINE_MAX_HOURS,
  offlineAllowPaused: false,
  offlineSafetySnapshots: true,
  offlineShowSummaries: true,
  graphicsProfile: 'balanced',
  weatherEffects: true,
  waterAnimation: true,
  contactShadows: true,
  foliageMovement: true,
  ambientAudioEnabled: true,
  masterVolume: 0.6,
  ambientVolume: 0.7,
  weatherVolume: 0.6,
  immersiveShowInfo: true,
};

function readBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) {
    return fallback;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'boolean' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Converts stored key/value rows into settings. Malformed values fall back to
 * defaults instead of throwing, so one bad row cannot block startup.
 */
function readString(raw: string | undefined, fallback: string): string {
  if (raw === undefined) {
    return fallback;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'string' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function readNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'number' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function readVolume(raw: string | undefined, fallback: number): number {
  const value = readNumber(raw, fallback);
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, value));
}

export function parseAppSettings(rows: Readonly<Record<string, string>>): AppSettings {
  const rate = readString(rows[SETTINGS_KEYS.offlineDefaultRate], DEFAULT_SETTINGS.offlineDefaultRate);
  const profile = readString(
    rows[SETTINGS_KEYS.graphicsProfile],
    DEFAULT_SETTINGS.graphicsProfile,
  );
  const maxHours = readNumber(
    rows[SETTINGS_KEYS.offlineDefaultMaxHours],
    DEFAULT_SETTINGS.offlineDefaultMaxHours,
  );
  return {
    onboardingCompleted: readBoolean(rows[SETTINGS_KEYS.onboardingCompleted], DEFAULT_SETTINGS.onboardingCompleted),
    hapticsEnabled: readBoolean(rows[SETTINGS_KEYS.hapticsEnabled], DEFAULT_SETTINGS.hapticsEnabled),
    reducedMotion: readBoolean(rows[SETTINGS_KEYS.reducedMotion], DEFAULT_SETTINGS.reducedMotion),
    offlineDefaultEnabled: readBoolean(
      rows[SETTINGS_KEYS.offlineDefaultEnabled],
      DEFAULT_SETTINGS.offlineDefaultEnabled,
    ),
    offlineDefaultRate: isOfflineRateId(rate) ? rate : DEFAULT_SETTINGS.offlineDefaultRate,
    offlineDefaultMaxHours: isOfflineMaxHours(maxHours)
      ? maxHours
      : DEFAULT_SETTINGS.offlineDefaultMaxHours,
    offlineAllowPaused: readBoolean(
      rows[SETTINGS_KEYS.offlineAllowPaused],
      DEFAULT_SETTINGS.offlineAllowPaused,
    ),
    offlineSafetySnapshots: readBoolean(
      rows[SETTINGS_KEYS.offlineSafetySnapshots],
      DEFAULT_SETTINGS.offlineSafetySnapshots,
    ),
    offlineShowSummaries: readBoolean(
      rows[SETTINGS_KEYS.offlineShowSummaries],
      DEFAULT_SETTINGS.offlineShowSummaries,
    ),
    graphicsProfile: isGraphicsProfileId(profile) ? profile : DEFAULT_SETTINGS.graphicsProfile,
    weatherEffects: readBoolean(
      rows[SETTINGS_KEYS.weatherEffects],
      DEFAULT_SETTINGS.weatherEffects,
    ),
    waterAnimation: readBoolean(
      rows[SETTINGS_KEYS.waterAnimation],
      DEFAULT_SETTINGS.waterAnimation,
    ),
    contactShadows: readBoolean(
      rows[SETTINGS_KEYS.contactShadows],
      DEFAULT_SETTINGS.contactShadows,
    ),
    foliageMovement: readBoolean(
      rows[SETTINGS_KEYS.foliageMovement],
      DEFAULT_SETTINGS.foliageMovement,
    ),
    ambientAudioEnabled: readBoolean(
      rows[SETTINGS_KEYS.ambientAudioEnabled],
      DEFAULT_SETTINGS.ambientAudioEnabled,
    ),
    masterVolume: readVolume(rows[SETTINGS_KEYS.masterVolume], DEFAULT_SETTINGS.masterVolume),
    ambientVolume: readVolume(rows[SETTINGS_KEYS.ambientVolume], DEFAULT_SETTINGS.ambientVolume),
    weatherVolume: readVolume(rows[SETTINGS_KEYS.weatherVolume], DEFAULT_SETTINGS.weatherVolume),
    immersiveShowInfo: readBoolean(
      rows[SETTINGS_KEYS.immersiveShowInfo],
      DEFAULT_SETTINGS.immersiveShowInfo,
    ),
  };
}

export function serializeSettingValue(value: boolean | string | number): string {
  return JSON.stringify(value);
}

/** Concrete render workload derived from a profile plus the advanced overrides. */
export interface RenderQuality {
  profile: GraphicsProfileId;
  terrainDetail: 'simple' | 'standard' | 'rich';
  weatherParticles: number;
  weatherEnabled: boolean;
  waterAnimation: boolean;
  contactShadows: boolean;
  foliageMovement: boolean;
}

export function resolveRenderQuality(settings: AppSettings): RenderQuality {
  const base: RenderQuality =
    settings.graphicsProfile === 'battery'
      ? {
          profile: 'battery',
          terrainDetail: 'simple',
          weatherParticles: 12,
          weatherEnabled: true,
          waterAnimation: false,
          contactShadows: false,
          foliageMovement: false,
        }
      : settings.graphicsProfile === 'high'
        ? {
            profile: 'high',
            terrainDetail: 'rich',
            weatherParticles: 46,
            weatherEnabled: true,
            waterAnimation: true,
            contactShadows: true,
            foliageMovement: true,
          }
        : {
            profile: 'balanced',
            terrainDetail: 'standard',
            weatherParticles: 28,
            weatherEnabled: true,
            waterAnimation: true,
            contactShadows: true,
            foliageMovement: true,
          };
  return {
    ...base,
    // The advanced detail switch and reduced motion both simplify drawing only.
    terrainDetail: settings.foliageMovement ? base.terrainDetail : 'simple',
    weatherEnabled: settings.weatherEffects,
    waterAnimation: base.waterAnimation && settings.waterAnimation && !settings.reducedMotion,
    contactShadows: base.contactShadows && settings.contactShadows,
    foliageMovement: base.foliageMovement && settings.foliageMovement && !settings.reducedMotion,
  };
}
