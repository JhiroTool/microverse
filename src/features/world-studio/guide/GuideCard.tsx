import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { colors, radius, sizes, spacing } from '@/theme';

import type { GuideStepView } from './useWorldGuide';

/**
 * Small card over the world that shows the first four things to try.
 * It sits under the camera buttons and never covers the toolbar.
 */
export function GuideCard({
  steps,
  completed,
  total,
  allDone,
  nextHint,
  onDismiss,
}: {
  steps: GuideStepView[];
  completed: number;
  total: number;
  allDone: boolean;
  nextHint: string | null;
  onDismiss: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <AppText variant="caption" tone={colors.sun}>
          FIRST STEPS
        </AppText>
        <View style={styles.headerRight}>
          <AppText
            variant="caption"
            tone={colors.textSecondary}
            accessibilityLabel={`${completed} of ${total} steps done`}
          >
            {completed} of {total}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide first steps"
            hitSlop={spacing.sm}
            onPress={onDismiss}
          >
            <AppText variant="caption" tone={colors.accent}>
              Hide
            </AppText>
          </Pressable>
        </View>
      </View>

      {steps.map((step) => (
        <View key={step.id} style={styles.row}>
          <Feather
            name={step.done ? 'check-circle' : 'circle'}
            size={sizes.iconSm}
            color={step.done ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={step.done ? colors.textSecondary : colors.textPrimary}
            style={styles.rowText}
            numberOfLines={2}
          >
            {step.title}
          </AppText>
        </View>
      ))}

      <AppText variant="caption" tone={colors.textSecondary} numberOfLines={3}>
        {allDone ? 'All four steps are done. This world is yours.' : nextHint}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    width: 216,
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    backgroundColor: colors.overlay,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowText: {
    flex: 1,
  },
});
