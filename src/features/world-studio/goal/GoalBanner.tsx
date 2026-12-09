import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { colors, radius, spacing } from '@/theme';

import type { GoalView } from './useWorldGoal';

function starText(stars: number): string {
  return '★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars));
}

/** One compact line under the transport bar: goal, progress and time left. */
export function GoalBanner({ view }: { view: GoalView }) {
  const { definition, outcome, status, stars } = view;
  const finished = status !== 'active';
  const daysLeft = Math.ceil(outcome.daysLeft);
  const statusText = finished
    ? status === 'won'
      ? `Won · ${starText(stars)}`
      : 'Lost'
    : `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;

  return (
    <View
      style={styles.container}
      accessible
      accessibilityLabel={`Goal ${definition.name}. ${outcome.measurement.detail}. ${
        finished ? (status === 'won' ? `Won with ${stars} of 3 stars` : 'Lost') : `${daysLeft} days left`
      }`}
    >
      <View style={styles.row}>
        <AppText variant="caption" tone={colors.sun} numberOfLines={1}>
          GOAL · {definition.name}
        </AppText>
        <AppText
          variant="caption"
          tone={finished ? (status === 'won' ? colors.accent : colors.danger) : colors.textSecondary}
          numberOfLines={1}
        >
          {statusText}
        </AppText>
      </View>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            {
              width: `${Math.round(outcome.measurement.progress * 100)}%`,
              backgroundColor: status === 'lost' ? colors.danger : colors.accent,
            },
          ]}
        />
      </View>
      <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
        {outcome.measurement.detail}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xxs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  track: {
    height: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.disabledSurface,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: radius.sm,
  },
});
