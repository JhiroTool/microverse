import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { colors, radius, spacing } from '@/theme';

export interface BarDatum {
  id: string;
  label: string;
  value: number;
  color: string;
  note?: string;
}

export function BarChart({ data, unit }: { data: BarDatum[]; unit: string }) {
  const max = Math.max(1, ...data.map((entry) => Math.max(0, entry.value)));
  return (
    <View style={styles.container}>
      {data.map((entry) => {
        const width = Math.max(0, Math.min(1, entry.value / max));
        return (
          <View
            key={entry.id}
            style={styles.row}
            accessible
            accessibilityLabel={`${entry.label}: ${entry.value} ${unit}${entry.note ? `. ${entry.note}` : ''}`}
          >
            <View style={styles.labelRow}>
              <AppText variant="secondary" numberOfLines={1} style={styles.label}>
                {entry.label}
              </AppText>
              <AppText variant="caption" tone={colors.textSecondary} style={styles.value}>
                {entry.value}
              </AppText>
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  { width: `${width * 100}%`, backgroundColor: entry.color },
                ]}
              />
            </View>
            {entry.note ? (
              <AppText variant="caption" tone={colors.textDisabled}>
                {entry.note}
              </AppText>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  row: {
    gap: spacing.xxs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  label: {
    flex: 1,
  },
  value: {
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSunken,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: radius.sm,
  },
});
