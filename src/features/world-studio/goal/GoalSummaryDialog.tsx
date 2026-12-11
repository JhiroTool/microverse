import { View, StyleSheet } from 'react-native';

import { Dialog } from '@/components/feedback/Dialog';
import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { colors, spacing } from '@/theme';

import type { GoalSummary } from './useWorldGoal';

/** Result sheet shown once, when a goal is won or lost. */
export function GoalSummaryDialog({
  summary,
  onClose,
}: {
  summary: GoalSummary | null;
  onClose: () => void;
}) {
  if (!summary) {
    return null;
  }
  const won = summary.status === 'won';

  return (
    <Dialog visible onRequestClose={onClose}>
      <View style={styles.copy}>
        <AppText variant="caption" tone={colors.sun}>
          {won ? 'GOAL COMPLETE' : 'GOAL FAILED'}
        </AppText>
        <AppText variant="title">{summary.goalName}</AppText>
        <AppText variant="heading" tone={won ? colors.accent : colors.danger}>
          {'★'.repeat(summary.stars) + '☆'.repeat(Math.max(0, 3 - summary.stars))}
        </AppText>
        {summary.detail ? <AppText variant="secondary">{summary.detail}</AppText> : null}
        <AppText variant="caption" tone={colors.textSecondary}>
          {won
            ? 'The world keeps running. Only the goal is finished.'
            : 'The world keeps running. Try again with a new world.'}
        </AppText>
      </View>
      <Button label="Continue" onPress={onClose} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  copy: {
    gap: spacing.sm,
    alignItems: 'center',
  },
});
