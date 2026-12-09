import { useEffect, useRef } from 'react';
import { Image, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { AppText } from '@/components/primitives/Text';
import { colors, spacing } from '@/theme';

const splashMark = require('../../../assets/images/splash-mark.png');

const ENTER_MS = 900;
const HOLD_MS = 450;
const EXIT_MS = 380;
const TOTAL_MS = ENTER_MS + HOLD_MS + EXIT_MS;

interface AppOpeningProps {
  reducedMotion: boolean;
  onFinished: () => void;
}

/**
 * Short app-opening animation shown after the native splash.
 * The mark rises and settles, the name follows, then the layer fades.
 * It never blocks storage work: the root layout runs initialisation behind it.
 */
export function AppOpening({ reducedMotion, onFinished }: AppOpeningProps) {
  const progress = useSharedValue(0);
  const labelOpacity = useSharedValue(0);
  const finished = useRef(false);

  useEffect(() => {
    const finish = () => {
      if (!finished.current) {
        finished.current = true;
        onFinished();
      }
    };

    if (reducedMotion) {
      progress.value = 1;
      labelOpacity.value = 1;
      const timer = setTimeout(finish, 250);
      return () => clearTimeout(timer);
    }

    progress.value = withSequence(
      withTiming(1, { duration: ENTER_MS, easing: Easing.out(Easing.cubic) }),
      withTiming(1, { duration: HOLD_MS, easing: Easing.linear }),
      withTiming(0, { duration: EXIT_MS, easing: Easing.in(Easing.cubic) }),
    );
    labelOpacity.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });

    const timer = setTimeout(finish, TOTAL_MS);
    return () => {
      clearTimeout(timer);
      cancelAnimation(progress);
      cancelAnimation(labelOpacity);
    };
  }, [labelOpacity, onFinished, progress, reducedMotion]);

  const markStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { translateY: (1 - progress.value) * 18 },
      { scale: 0.92 + progress.value * 0.08 },
    ],
  }));

  const labelStyle = useAnimatedStyle(() => ({
    opacity: labelOpacity.value,
    transform: [{ translateY: (1 - labelOpacity.value) * 8 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.root, markStyle]}
    >
      <Image source={splashMark} style={styles.mark} resizeMode="contain" />
      <Animated.View style={labelStyle}>
        <AppText variant="display" style={styles.name}>
          Microverse
        </AppText>
        <AppText variant="caption" tone={colors.textSecondary} style={styles.caption}>
          A living world in your pocket
        </AppText>
      </Animated.View>
    </Animated.View>
  );
}

export const OPENING_DURATION_MS = TOTAL_MS;

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    gap: spacing.xl,
    zIndex: 10,
  },
  mark: {
    width: 160,
    height: 160,
  },
  name: {
    textAlign: 'center',
  },
  caption: {
    textAlign: 'center',
    marginTop: spacing.sm,
  },
});
