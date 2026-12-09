import { StyleSheet, View } from 'react-native';

import { PREVIEW_SIZE } from '@/engine/generation/preview';
import { colors, radius } from '@/theme';

export interface PreviewMosaicProps {
  cells: string[];
  size: number;
  label: string;
}

/** Renders a stored 12 × 12 terrain preview without regenerating terrain. */
export function PreviewMosaic({ cells, size, label }: PreviewMosaicProps) {
  const cellSize = size / PREVIEW_SIZE;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.frame, { width: size, height: size }]}
    >
      <View style={styles.grid}>
        {cells.map((color, index) => (
          <View
            key={`${index}-${color}`}
            style={{ width: cellSize, height: cellSize, backgroundColor: color }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
