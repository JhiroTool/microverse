import { useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, radius, sizes, spacing, textVariants } from '@/theme';

import { AppText } from './Text';

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  error?: string | null;
  helper?: string;
  suffix?: ReactNode;
}

export function TextField({
  label,
  error = null,
  helper,
  suffix,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const hasError = error !== null && error.length > 0;

  return (
    <View style={styles.wrapper}>
      {label ? (
        <AppText variant="caption" style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <View
        style={[
          styles.field,
          focused && styles.fieldFocused,
          hasError && styles.fieldError,
        ]}
      >
        <TextInput
          {...rest}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          placeholderTextColor={colors.textDisabled}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          style={[styles.input, textVariants.body]}
        />
        {suffix ? <View style={styles.suffix}>{suffix}</View> : null}
      </View>
      {hasError ? (
        <AppText variant="secondary" tone={colors.danger} style={styles.message}>
          {error}
        </AppText>
      ) : helper ? (
        <AppText variant="secondary" style={styles.message}>
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.xs,
  },
  label: {
    marginBottom: spacing.xxs,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: sizes.inputHeight,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSunken,
    paddingHorizontal: spacing.md,
  },
  fieldFocused: {
    borderColor: colors.borderFocus,
  },
  fieldError: {
    borderColor: colors.dangerBorder,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.md,
    color: colors.textPrimary,
  },
  suffix: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginLeft: spacing.sm,
  },
  message: {
    marginTop: spacing.xxs,
  },
});
