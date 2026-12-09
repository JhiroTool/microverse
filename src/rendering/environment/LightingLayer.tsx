import { StyleSheet, View } from 'react-native';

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
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.fill,
        { backgroundColor: tint.color, opacity: tint.opacity },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
