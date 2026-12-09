import Slider from '@react-native-community/slider';
import { StyleSheet, View } from 'react-native';

import { haptics } from '@/services/haptics';
import { colors, spacing } from '@/theme';

import { AppText } from './Text';

export interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}

/** Shared labelled slider row used by world creation and environment controls. */
export function SliderField({ label, value, min, max, step, unit, onChange }: SliderFieldProps) {
  return (
    <View style={styles.container}>
      <View style={styles.headingRow}>
        <AppText variant="heading" style={styles.label}>
          {label}
        </AppText>
        <AppText variant="mono">
          {value} {unit}
        </AppText>
      </View>
      <Slider
        style={styles.slider}
        value={value}
        minimumValue={min}
        maximumValue={max}
        step={step}
        onValueChange={onChange}
        onSlidingComplete={() => {
          haptics.select();
        }}
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.borderStrong}
        thumbTintColor={colors.textPrimary}
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: `${value} ${unit}` }}
      />
      <View style={styles.rangeRow}>
        <AppText variant="caption">
          {min} {unit}
        </AppText>
        <AppText variant="caption">
          {max} {unit}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 2,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  label: {
    fontSize: 15,
  },
  slider: {
    height: 36,
    marginHorizontal: -spacing.sm,
  },
  rangeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -spacing.xs,
  },
});
