import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { colors, layout, spacing } from '@/theme';

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  /** Applies the standard horizontal gutter. */
  padded?: boolean;
  edges?: readonly Edge[];
  footer?: ReactNode;
}

/**
 * Every screen sits inside this container so safe areas, gutters and the
 * background colour are handled in one place. Tab screens include the bottom
 * edge; immersive screens pass an explicit edge list.
 */
export function Screen({
  children,
  scroll = false,
  padded = true,
  edges = ['top', 'left', 'right'],
  footer,
}: ScreenProps) {
  return (
    <SafeAreaView style={styles.safeArea} edges={[...edges]}>
      {scroll ? (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, padded && styles.gutter]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.flex, padded && styles.gutter]}>{children}</View>
      )}
      {footer}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingBottom: spacing.huge,
    gap: layout.sectionGap,
  },
  gutter: {
    paddingHorizontal: layout.screenPadding,
  },
});
