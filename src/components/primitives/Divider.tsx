import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, sizes } from '@/theme';

export interface DividerProps {
  style?: StyleProp<ViewStyle>;
}

/** A hairline rule. Replaces shadows as the only separation device in the app. */
export function Divider({ style }: DividerProps) {
  return <View style={[styles.line, style]} />;
}

const styles = StyleSheet.create({
  line: {
    height: sizes.hairline,
    backgroundColor: colors.border,
  },
});
