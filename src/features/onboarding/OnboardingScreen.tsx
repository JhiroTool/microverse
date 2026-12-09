import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { useToast } from '@/components/feedback/Toast';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { haptics } from '@/services/haptics';
import { useAppStore } from '@/store/appStore';
import { colors, spacing } from '@/theme';

interface OnboardingStep {
  eyebrow: string;
  title: string;
  body: string;
}

const STEPS: readonly OnboardingStep[] = [
  {
    eyebrow: 'One',
    title: 'Every world begins somewhere.',
    body: 'Shape terrain, water and vegetation into a miniature environment of your own. Each world starts from a name, a seed and the conditions you choose.',
  },
  {
    eyebrow: 'Two',
    title: 'Watch nature take its course.',
    body: 'Environmental conditions and ecological relationships will gradually change a world over time — temperature, moisture, growth and decay, all within the small space you built.',
  },
  {
    eyebrow: 'Three',
    title: 'Change the conditions. Discover the possibilities.',
    body: 'Adjust the climate, reshape the land and compare what happens. Worlds are meant to be experimented with, not completed.',
  },
];

export function OnboardingScreen({ replay }: { replay: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const completeOnboarding = useAppStore((state) => state.completeOnboarding);

  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (index > 0) {
        setIndex((current) => current - 1);
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [index]);

  const step = STEPS[index];
  if (step === undefined) {
    return null;
  }

  const isLast = index === STEPS.length - 1;

  const leave = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/worlds');
  };

  const finish = async () => {
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      await completeOnboarding();
      haptics.success();
      if (replay) {
        leave();
      } else {
        router.replace('/worlds');
      }
    } catch {
      toast.show('The introduction could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.topRow}>
        <View style={styles.progress} accessibilityElementsHidden>
          {STEPS.map((entry, entryIndex) => (
            <View
              key={entry.eyebrow}
              style={[styles.segment, entryIndex <= index && styles.segmentActive]}
            />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip the introduction"
          onPress={() => void finish()}
          hitSlop={8}
        >
          <AppText variant="secondary">Skip</AppText>
        </Pressable>
      </View>

      <View style={styles.body}>
        <AppText variant="caption">
          {step.eyebrow} · {index + 1} of {STEPS.length}
        </AppText>
        <AppText variant="display">{step.title}</AppText>
        <AppText variant="body" style={styles.paragraph}>
          {step.body}
        </AppText>
      </View>

      <View style={styles.note}>
        <AppText variant="caption">In development</AppText>
        <AppText variant="secondary">
          This first version saves world configurations. Terrain, simulation and living
          organisms arrive in later milestones.
        </AppText>
      </View>

      <View style={styles.actions}>
        {index > 0 ? (
          <Button
            label="Back"
            variant="secondary"
            onPress={() => setIndex((current) => current - 1)}
            style={styles.backAction}
          />
        ) : null}
        <Button
          label={isLast ? 'Get started' : 'Next'}
          onPress={() => {
            if (isLast) {
              void finish();
            } else {
              setIndex((current) => current + 1);
            }
          }}
          loading={saving}
          style={styles.nextAction}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.lg,
    paddingTop: spacing.sm,
  },
  progress: {
    flexDirection: 'row',
    gap: spacing.xs,
    flex: 1,
  },
  segment: {
    height: 2,
    flex: 1,
    backgroundColor: colors.border,
  },
  segmentActive: {
    backgroundColor: colors.accent,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  paragraph: {
    maxWidth: 420,
  },
  note: {
    gap: spacing.xs,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.xl,
  },
  backAction: {
    flex: 1,
  },
  nextAction: {
    flex: 2,
  },
});
