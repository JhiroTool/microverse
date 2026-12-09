import Feather from '@expo/vector-icons/Feather';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, sizes, spacing, textVariants } from '@/theme';

import { AppText } from './Text';
import type { IconName } from './types';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  fullWidth = false,
  style,
  accessibilityHint,
}: ButtonProps) {
  const inactive = disabled || loading;
  const isPrimary = variant === 'primary';
  const contentColor = inactive
    ? colors.textDisabled
    : isPrimary
      ? colors.textInverse
      : variant === 'destructive'
        ? colors.danger
        : variant === 'secondary'
          ? colors.textPrimary
          : colors.textSecondary;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'destructive' && styles.destructive,
        pressed && !inactive && variant === 'primary' && styles.primaryPressed,
        pressed && !inactive && variant !== 'primary' && styles.pressed,
        inactive && styles.inactive,
        fullWidth && styles.fullWidth,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={contentColor} />
      ) : (
        <View style={styles.content}>
          {icon ? <Feather name={icon} size={sizes.iconSm} color={contentColor} /> : null}
          <AppText
            numberOfLines={1}
            style={[textVariants.heading, styles.label, { color: contentColor }]}
          >
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: sizes.buttonHeight,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    fontSize: 15,
  },
  primary: {
    backgroundColor: colors.accent,
  },
  primaryPressed: {
    backgroundColor: colors.accentPressed,
  },
  secondary: {
    borderColor: colors.borderStrong,
    backgroundColor: 'transparent',
  },
  destructive: {
    backgroundColor: colors.dangerMuted,
    borderColor: colors.dangerBorder,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  inactive: {
    backgroundColor: colors.disabledSurface,
    borderColor: colors.border,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
});
