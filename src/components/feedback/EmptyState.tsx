import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { spacing } from '@/theme';

export interface EmptyStateProps {
  title: string;
  description: string;
  illustration?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, illustration, action }: EmptyStateProps) {
  return (
    <View style={styles.container}>
      {illustration ? <View style={styles.illustration}>{illustration}</View> : null}
      <View style={styles.copy}>
        <AppText variant="display">{title}</AppText>
        <AppText variant="body" style={styles.description}>
          {description}
        </AppText>
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: spacing.xxxl,
    paddingVertical: spacing.huge,
  },
  illustration: {
    marginBottom: spacing.sm,
  },
  copy: {
    gap: spacing.md,
  },
  description: {
    maxWidth: 320,
  },
  action: {
    alignSelf: 'stretch',
    maxWidth: 320,
  },
});
