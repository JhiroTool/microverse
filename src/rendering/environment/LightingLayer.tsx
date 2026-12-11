import { Fill } from '@shopify/react-native-skia';

import type { DaylightPhase } from '@/domain/simulation/types';

import { lightingFor } from './lighting';

/**
 * One translucent tint above the terrain canvas. It follows the simulated
 * sunlight and phase but never touches terrain geometry.
 */
export function LightingLayer({
  sunlight,
  phase,
  seasonId,
}: {
  sunlight: number;
  phase: DaylightPhase;
  /** Presentation tint only; the season itself comes from the simulation. */
  seasonId?: string | null;
}) {
  const tint = lightingFor(sunlight, phase, seasonId);
  return <Fill color={tint.color} opacity={tint.opacity} />;
}
