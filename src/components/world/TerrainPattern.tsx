import { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { BiomePalette } from '@/domain/biomes';
import { colors, radius } from '@/theme';

export interface TerrainPatternProps {
  seed: number;
  palette: BiomePalette;
  size: number;
  columns?: number;
  style?: StyleProp<ViewStyle>;
}

const COLUMNS = 7;

function hash(seed: number, index: number): number {
  let value = (seed ^ Math.imul(index + 1, 2654435761)) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 2246822507) >>> 0;
  value = Math.imul(value ^ (value >>> 13), 3266489909) >>> 0;
  return (value ^ (value >>> 16)) >>> 0;
}

interface Cell {
  color: string;
  opacity: number;
}

/**
 * Tile-mosaic derived from the world seed.
 *
 * This is *representative* artwork, not rendered simulation data: Phase 01 has
 * no terrain. It exists so a saved configuration has a stable visual identity,
 * and it will be replaced by the real canvas renderer in Phase 02.
 */
export function TerrainPattern({
  seed,
  palette,
  size,
  columns = COLUMNS,
  style,
}: TerrainPatternProps) {
  const cells = useMemo<Cell[]>(() => {
    const count = columns * columns;
    const raw: number[] = [];
    for (let index = 0; index < count; index += 1) {
      raw.push(hash(seed, index) % 100);
    }

    // Blend each cell with its left and upper neighbour so shapes read as
    // terrain patches rather than noise.
    return raw.map((value, index) => {
      const left = index % columns === 0 ? value : (raw[index - 1] ?? value);
      const above = index - columns < 0 ? value : (raw[index - columns] ?? value);
      const blended = Math.round((value * 2 + left + above) / 4);

      let color: string;
      if (blended < 42) {
        color = palette.base;
      } else if (blended < 66) {
        color = palette.secondary;
      } else if (blended < 88) {
        color = palette.base;
      } else if (blended < 96) {
        color = palette.water;
      } else {
        color = palette.accent;
      }

      return { color, opacity: 0.82 + ((value % 13) / 100) };
    });
  }, [columns, palette, seed]);

  const cellSize = Math.floor(size / columns);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Representative biome pattern, not generated terrain"
      style={[
        styles.frame,
        { width: size, height: size, borderRadius: radius.md },
        style,
      ]}
    >
      <View style={styles.grid}>
        {cells.map((cell, index) => (
          <View
            key={index}
            style={{
              width: cellSize,
              height: cellSize,
              backgroundColor: cell.color,
              opacity: cell.opacity,
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: colors.surfaceSunken,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
