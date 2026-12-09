import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { colors, spacing } from '@/theme';

export interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Preparing your worlds' }: LoadingStateProps) {
  return (
    <View style={styles.container} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={colors.accent} />
      <AppText variant="secondary">{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
});
