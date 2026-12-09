import type { DaylightPhase } from '@/domain/simulation/types';

/**
 * Environmental lighting tint.
 *
 * Presentation only: no simulation value is computed here. Sunlight, daylight
 * phase and season come from the simulation snapshot; the renderer applies a
 * translucent layer, never a terrain rebuild.
 */

export interface LightingTint {
  color: string;
  opacity: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

const SEASON_TINTS: Record<string, { color: string; opacity: number }> = {
  spring: { color: '#8FC79A', opacity: 0.05 },
  summer: { color: '#FFD98F', opacity: 0.05 },
  autumn: { color: '#D89A5B', opacity: 0.07 },
  winter: { color: '#B9D6E4', opacity: 0.06 },
  dry: { color: '#E0B36A', opacity: 0.06 },
  wet: { color: '#7FA8B8', opacity: 0.05 },
  thaw: { color: '#A9CDD8', opacity: 0.05 },
};

export function seasonTintFor(seasonId: string | null | undefined): LightingTint | null {
  if (!seasonId) {
    return null;
  }
  const tint = SEASON_TINTS[seasonId];
  return tint ? { color: tint.color, opacity: tint.opacity } : null;
}

export function lightingFor(
  sunlight: number,
  phase: DaylightPhase,
  seasonId?: string | null,
): LightingTint {
  const light = clamp01(sunlight);
  const season = seasonTintFor(seasonId);
  const blend = (tint: LightingTint, extra = 0): LightingTint => {
    if (!season) {
      return { color: tint.color, opacity: Math.min(0.6, tint.opacity + extra) };
    }
    return {
      color: tint.color,
      opacity: Math.min(0.6, tint.opacity + extra + season.opacity * 0.5),
    };
  };

  if (phase === 'nighttime') {
    // Dark enough to read as night, light enough to keep editing usable.
    return blend({ color: '#071426', opacity: 0.42 });
  }
  if (phase === 'dawn') {
    return blend({ color: '#8FB6D9', opacity: 0.2 * (1 - light) });
  }
  if (phase === 'dusk') {
    return blend({ color: '#FFA36B', opacity: 0.22 * (1 - light) });
  }
  return blend({ color: '#FFF1CF', opacity: 0.06 * (1 - light) });
}
