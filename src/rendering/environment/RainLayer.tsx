import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/**
 * Restrained rainfall veil.
 *
 * A fixed, deterministic set of streaks (no particle allocation, no random
 * numbers) sliding through a clipped layer. Intensity comes from the
 * simulation; the visuals never decide whether it rains, and they stop
 * completely when rain stops. Reduced-motion users get the same veil without
 * movement.
 */

const STREAKS = Array.from({ length: 46 }, (_, index) => ({
  left: (index * 37 + 11) % 100,
  top: (index * 53 + 7) % 100,
  height: 10 + (index % 3) * 7,
}));

const CYCLE_PX = 48;

export function RainLayer({
  intensity,
  kind = 'rain',
  maxParticles = 34,
  animate = true,
}: {
  intensity: number;
  kind?: 'rain' | 'snow';
  /** Bounded by the active graphics profile. */
  maxParticles?: number;
  /** False in reduced-motion mode or Battery saver. */
  animate?: boolean;
}) {
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = systemReducedMotion || !animate;
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 0;
      return undefined;
    }
    progress.value = withRepeat(
      withTiming(1, { duration: 1100, easing: Easing.linear }),
      -1,
      false,
    );
    return () => {
      cancelAnimation(progress);
    };
  }, [progress, reducedMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: progress.value * CYCLE_PX }],
  }));

  const visible = Math.max(0, Math.min(1, intensity));
  const limit = Math.max(4, Math.min(STREAKS.length, Math.round(maxParticles)));
  const count = Math.round(limit * (0.3 + 0.7 * visible));

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={styles.veil}
    >
      <View
        style={[
          styles.tint,
          kind === 'snow' ? styles.snowTint : null,
          { opacity: 0.1 + 0.16 * visible },
        ]}
      />
      <Animated.View
        style={[styles.streaks, reducedMotion ? null : animatedStyle, { opacity: 0.18 + 0.3 * visible }]}
      >
        {STREAKS.slice(0, count).map((streak, index) => (
          <View
            key={index}
            style={[
              styles.streak,
              kind === 'snow' ? styles.snowflake : null,
              {
                left: `${streak.left}%`,
                top: `${streak.top}%`,
                height: kind === 'snow' ? 3 : streak.height,
              },
            ]}
          />
        ))}
      </Animated.View>
    </View>
  );
}

export function FogLayer({ intensity }: { intensity: number }) {
  const visible = Math.max(0, Math.min(1, intensity));
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.veil, styles.fog, { opacity: 0.12 + visible * 0.35 }]}
    />
  );
}

const FILL = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as const;

const styles = StyleSheet.create({
  fog: {
    backgroundColor: '#D8DFDC',
  },
  snowTint: {
    backgroundColor: '#DCE7EA',
  },
  snowflake: {
    width: 3,
    borderRadius: 2,
    backgroundColor: '#F4F8F7',
    transform: [{ rotate: '0deg' }],
  },
  veil: {
    ...FILL,
    overflow: 'hidden',
  },
  tint: {
    ...FILL,
    backgroundColor: '#8FB6D9',
  },
  streaks: {
    ...FILL,
  },
  streak: {
    position: 'absolute',
    width: StyleSheet.hairlineWidth,
    backgroundColor: '#D8E7EE',
    transform: [{ rotate: '12deg' }],
  },
});
