import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { spacing } from '@/theme';

import { Dialog } from './Dialog';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog visible={visible} onRequestClose={busy ? () => undefined : onCancel}>
      <View style={styles.copy}>
        <AppText variant="worldName">{title}</AppText>
        <AppText variant="body" style={styles.message}>
          {message}
        </AppText>
      </View>
      <View style={styles.actions}>
        <Button
          label={cancelLabel}
          variant="secondary"
          onPress={onCancel}
          disabled={busy}
          style={styles.action}
        />
        <Button
          label={confirmLabel}
          variant={destructive ? 'destructive' : 'primary'}
          onPress={onConfirm}
          loading={busy}
          style={styles.action}
        />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  copy: {
    gap: spacing.sm,
  },
  message: {
    maxWidth: 340,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  action: {
    flex: 1,
  },
});
