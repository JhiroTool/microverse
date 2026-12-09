import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { spacing } from '@/theme';

export default function NotFoundRoute() {
  const router = useRouter();
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.content}>
        <AppText variant="caption">Not found</AppText>
        <AppText variant="display">This page does not exist.</AppText>
        <AppText variant="secondary">
          The link may be out of date. Your worlds are still in the library.
        </AppText>
        <Button label="Back to worlds" onPress={() => router.replace('/worlds')} />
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
