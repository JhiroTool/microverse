import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { TextField } from '@/components/primitives/TextField';
import { spacing } from '@/theme';

import { Dialog } from './Dialog';

/**
 * Callers mount this dialog per target (a `key` per world id), so the field
 * always starts from the current value without a reset effect.
 */
export interface PromptDialogProps {
  visible: boolean;
  title: string;
  label: string;
  initialValue: string;
  error?: string | null;
  confirmLabel?: string;
  maxLength: number;
  busy?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

export function PromptDialog({
  visible,
  title,
  label,
  initialValue,
  error = null,
  confirmLabel = 'Save',
  maxLength,
  busy = false,
  onSubmit,
  onCancel,
}: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);

  return (
    <Dialog visible={visible} onRequestClose={busy ? () => undefined : onCancel}>
      <AppText variant="worldName">{title}</AppText>
      <View>
        <TextField
          label={label}
          value={value}
          onChangeText={setValue}
          error={error}
          maxLength={maxLength}
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => onSubmit(value)}
          editable={!busy}
        />
      </View>
      <View style={styles.actions}>
        <Button
          label="Cancel"
          variant="secondary"
          onPress={onCancel}
          disabled={busy}
          style={styles.action}
        />
        <Button
          label={confirmLabel}
          onPress={() => onSubmit(value)}
          loading={busy}
          style={styles.action}
        />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  action: {
    flex: 1,
  },
});
