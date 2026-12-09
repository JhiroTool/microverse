import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { InlineError } from '@/components/feedback/InlineError';
import { AppText } from '@/components/primitives/Text';
import { spacing } from '@/theme';

export interface StartupErrorScreenProps {
  message: string;
  onRetry: () => void;
}

/**
 * Shown when startup cannot complete. The message comes from the persistence
 * layer, and nothing is deleted: retrying re-runs the same sequence, and a
 * failure leaves the previous database version intact.
 */
export function StartupErrorScreen({ message, onRetry }: StartupErrorScreenProps) {
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.content}>
        <AppText variant="caption">Microverse</AppText>
        <AppText variant="display">The world could not open.</AppText>
        <InlineError message={message} />
        <AppText variant="secondary">
          Your saved worlds have not been deleted. Retrying will try to prepare local storage
          again.
        </AppText>
        <Button label="Try again" onPress={onRetry} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.lg,
    maxWidth: 420,
  },
});
