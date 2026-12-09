import { create } from 'zustand';

import { getDatabase } from '@/database/client';
import { runMigrations } from '@/database/migrations';
import { readSettings, writeSetting, writeSettings } from '@/database/repositories/settingsRepository';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEYS,
  parseAppSettings,
  serializeSettingValue,
  type AppSettings,
} from '@/domain/settings';

export type AppStatus = 'idle' | 'loading' | 'ready' | 'error';

interface AppState {
  status: AppStatus;
  error: string | null;
  settings: AppSettings;
  /** Opens the database, applies migrations and loads preferences. Safe to call twice. */
  initialize: () => Promise<void>;
  retry: () => Promise<void>;
  setFlag: (key: 'hapticsEnabled' | 'reducedMotion', value: boolean) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  completeOnboarding: () => Promise<void>;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

export const useAppStore = create<AppState>((set, get) => ({
  status: 'idle',
  error: null,
  settings: DEFAULT_SETTINGS,

  initialize: async () => {
    const { status } = get();
    if (status === 'loading' || status === 'ready') {
      return;
    }

    set({ status: 'loading', error: null });

    try {
      const database = await getDatabase();
      await runMigrations(database);
      const rows = await readSettings();
      set({ settings: parseAppSettings(rows), status: 'ready', error: null });
    } catch (error) {
      // The partially built state is discarded: nothing is committed until the
      // whole sequence succeeds, and startup never proceeds past this point.
      set({
        status: 'error',
        error: messageOf(error, 'Microverse could not start.'),
      });
    }
  },

  retry: async () => {
    set({ status: 'idle', error: null });
    await get().initialize();
  },

  setFlag: async (key, value) => {
    const previous = get().settings;
    set({ settings: { ...previous, [key]: value } });
    try {
      await writeSetting(SETTINGS_KEYS[key], serializeSettingValue(value));
    } catch (error) {
      set({ settings: previous });
      throw error;
    }
  },

  updateSettings: async (patch) => {
    const previous = get().settings;
    const next = { ...previous, ...patch };
    set({ settings: next });
    const entries = (Object.keys(patch) as (keyof AppSettings)[]).map((key) => ({
      key: SETTINGS_KEYS[key],
      value: serializeSettingValue(next[key]),
    }));
    try {
      await writeSettings(entries);
    } catch (error) {
      set({ settings: previous });
      throw error;
    }
  },

  completeOnboarding: async () => {
    const previous = get().settings;
    set({ settings: { ...previous, onboardingCompleted: true } });
    try {
      await writeSetting(
        SETTINGS_KEYS.onboardingCompleted,
        serializeSettingValue(true),
      );
    } catch (error) {
      set({ settings: previous });
      throw error;
    }
  },
}));
