import { StyleSheet, View } from 'react-native';

import type { BiomePalette } from '@/domain/biomes';
import { colors, radius } from '@/theme';

export interface BiomeSwatchProps {
  palette: BiomePalette;
  size?: number;
}

/**
 * Four-colour palette swatch. It encodes a biome's palette, not a map: no
 * simulated terrain is implied.
 */
export function BiomeSwatch({ palette, size = 40 }: BiomeSwatchProps) {
  return (
    <View style={[styles.swatch, { width: size, height: size }]} accessibilityElementsHidden>
      <View style={[styles.row, { flex: 1 }]}>
        <View style={{ flex: 1, backgroundColor: palette.base }} />
        <View style={{ flex: 1, backgroundColor: palette.secondary }} />
      </View>
      <View style={[styles.row, { flex: 1 }]}>
        <View style={{ flex: 1, backgroundColor: palette.water }} />
        <View style={{ flex: 1, backgroundColor: palette.base, opacity: 0.7 }} />
      </View>
      <View
        style={[
          styles.accent,
          {
            width: Math.max(4, size * 0.16),
            height: Math.max(4, size * 0.16),
            backgroundColor: palette.accent,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  swatch: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
  },
  accent: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    borderRadius: 99,
  },
});
