import { readSettings, writeSetting } from '@/database/repositories/settingsRepository';

/**
 * Per-world storage for the first-steps guide.
 *
 * The guide is presentation only: a failed read or write must never block the
 * studio, so every error falls back to the default state.
 */
export interface StoredGuideState {
  painted: boolean;
  dismissed: boolean;
  complete: boolean;
}

export const EMPTY_GUIDE_STATE: StoredGuideState = {
  painted: false,
  dismissed: false,
  complete: false,
};

function keyOf(worldId: string, field: keyof StoredGuideState): string {
  return `world.${worldId}.guide.${field}`;
}

export async function loadGuideState(worldId: string): Promise<StoredGuideState> {
  try {
    const rows = await readSettings();
    return {
      painted: rows[keyOf(worldId, 'painted')] === 'true',
      dismissed: rows[keyOf(worldId, 'dismissed')] === 'true',
      complete: rows[keyOf(worldId, 'complete')] === 'true',
    };
  } catch {
    return { ...EMPTY_GUIDE_STATE };
  }
}

export async function saveGuideState(
  worldId: string,
  patch: Partial<StoredGuideState>,
): Promise<void> {
  try {
    const entries = (Object.keys(patch) as (keyof StoredGuideState)[]).map((field) => ({
      key: keyOf(worldId, field),
      value: String(patch[field] === true),
    }));
    for (const entry of entries) {
      await writeSetting(entry.key, entry.value);
    }
  } catch {
    // The guide is optional; the studio keeps working without it.
  }
}
