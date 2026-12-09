import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius, sizes, spacing, textVariants as variants } from '@/theme';

import { AppText } from './Text';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  caption?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: SegmentedControlProps<T>) {
  return (
    <View style={styles.container} accessibilityLabel={accessibilityLabel}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.caption ? `${option.label}, ${option.caption}` : option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              selected && styles.segmentSelected,
              pressed && !selected && styles.segmentPressed,
            ]}
          >
            <AppText
              style={[variants.heading, styles.label, selected ? null : styles.labelMuted]}
              numberOfLines={1}
            >
              {option.label}
            </AppText>
            {option.caption ? (
              <AppText variant="secondary" style={styles.caption} numberOfLines={1}>
                {option.caption}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: spacing.xs,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
  },
  segment: {
    flex: 1,
    minHeight: sizes.touch,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    gap: 2,
  },
  segmentSelected: {
    backgroundColor: colors.surfaceSunken,
  },
  segmentPressed: {
    backgroundColor: colors.pressed,
  },
  label: {
    fontSize: 14,
    color: colors.textPrimary,
  },
  labelMuted: {
    color: colors.textSecondary,
  },
  caption: {
    fontSize: 11,
    lineHeight: 15,
  },
});
