import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import { spacing } from '@/theme';

export interface PageHeaderProps {
  title?: string;
  onBack?: () => void;
  backLabel?: string;
  right?: ReactNode;
}

export function PageHeader({ title, onBack, backLabel = 'Go back', right }: PageHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.leading}>
        {onBack ? (
          <IconButton icon="chevron-left" accessibilityLabel={backLabel} onPress={onBack} />
        ) : null}
        {title ? (
          <AppText variant="heading" numberOfLines={1} style={styles.title}>
            {title}
          </AppText>
        ) : null}
      </View>
      {right ? <View style={styles.trailing}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    gap: spacing.sm,
  },
  leading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  title: {
    flexShrink: 1,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
