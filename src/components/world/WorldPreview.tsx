import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { getBiome } from '@/domain/biomes';
import { hasTerrain, type World } from '@/domain/world/types';
import { PREVIEW_SIZE, parsePreview } from '@/engine/generation/preview';
import { colors, radius } from '@/theme';

import { TerrainPattern } from './TerrainPattern';

export interface WorldPreviewProps {
  world: World;
  size: number;
}

/**
 * World Library thumbnail.
 *
 * Generated worlds show their stored terrain preview (a 12 × 12 surface mosaic
 * saved with the world). Worlds that have no terrain yet — or whose preview is
 * unreadable — fall back to the representative biome pattern, which is labelled
 * as such for accessibility.
 */
export function WorldPreview({ world, size }: WorldPreviewProps) {
  const biome = getBiome(world.biomeId);
  const cells = useMemo(
    () => (hasTerrain(world) ? parsePreview(world.preview) : null),
    [world],
  );

  if (!cells) {
    return <TerrainPattern seed={world.seed} palette={biome.palette} size={size} />;
  }

  const cellSize = size / PREVIEW_SIZE;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Saved terrain preview of ${world.name}, ${biome.name}`}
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
