import { StyleSheet, Switch, View } from 'react-native';

import { colors, spacing } from '@/theme';

import { AppText } from './Text';

export interface SwitchRowProps {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}

export function SwitchRow({ title, description, value, onValueChange, disabled = false }: SwitchRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        <AppText variant="heading" style={styles.title}>
          {title}
        </AppText>
        {description ? (
          <AppText variant="secondary" style={styles.description}>
            {description}
          </AppText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityHint={description}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.borderStrong, true: colors.accentBorder }}
        thumbColor={value ? colors.accent : colors.textSecondary}
        ios_backgroundColor={colors.borderStrong}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
  },
  description: {
    maxWidth: 280,
  },
});
