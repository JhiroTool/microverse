import { StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';

import { AppText } from './Text';

export interface SectionHeadingProps {
  eyebrow?: string;
  title: string;
  description?: string;
}

/**
 * Section headers use the uppercase eyebrow for structure and a single line of
 * sans heading. No icons, no counters, no decoration.
 */
export function SectionHeading({ eyebrow, title, description }: SectionHeadingProps) {
  return (
    <View style={styles.container}>
      {eyebrow ? <AppText variant="caption">{eyebrow}</AppText> : null}
      <AppText variant="heading">{title}</AppText>
      {description ? (
        <AppText variant="secondary" style={styles.description}>
          {description}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  description: {
    marginTop: 2,
  },
});
