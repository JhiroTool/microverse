import Feather from '@expo/vector-icons/Feather';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { BRUSHES, BRUSH_SIZE_IDS, type BrushSizeId } from '@/domain/terrain/constants';
import { TERRAIN_TOOLS, type TerrainToolId } from '@/engine/terrain/commands';
import { colors, radius, sizes, spacing } from '@/theme';

import type { IconName } from '@/components/primitives/types';

const TOOL_ORDER: TerrainToolId[] = [
  'navigate',
  'grass',
  'soil',
  'sand',
  'rock',
  'water',
  'removeWater',
  'raise',
  'lower',
];

const TOOL_ICONS: Record<TerrainToolId, IconName> = {
  navigate: 'eye',
  grass: 'feather',
  soil: 'layers',
  sand: 'sun',
  rock: 'hexagon',
  water: 'droplet',
  removeWater: 'wind',
  raise: 'arrow-up',
  lower: 'arrow-down',
};

export interface ToolbarProps {
  tool: TerrainToolId;
  brush: BrushSizeId;
  plantsActive?: boolean;
  onPlantsPress?: () => void;
  lifeActive?: boolean;
  onLifePress?: () => void;
  onToolChange: (tool: TerrainToolId) => void;
  onBrushChange: (brush: BrushSizeId) => void;
}

/**
 * Bottom editing toolbar. One horizontal strip so the world stays the largest
 * element on screen; brush sizes only appear while an editing tool is active.
 */
export function Toolbar({
  tool,
  brush,
  plantsActive = false,
  onPlantsPress,
  lifeActive = false,
  onLifePress,
  onToolChange,
  onBrushChange,
}: ToolbarProps) {
  const editing = tool !== 'navigate' || plantsActive;

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.toolRow}
      >
        {TOOL_ORDER.map((id) => {
          const definition = TERRAIN_TOOLS[id];
          const selected = id === tool;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={definition.accessibilityLabel}
              accessibilityState={{ selected }}
              onPress={() => onToolChange(id)}
              style={({ pressed }) => [
                styles.tool,
                selected && styles.toolSelected,
                pressed && !selected && styles.toolPressed,
              ]}
            >
              <Feather
                name={TOOL_ICONS[id]}
                size={sizes.iconSm}
                color={selected ? colors.accent : colors.textSecondary}
              />
              <AppText
                variant="caption"
                tone={selected ? colors.accent : colors.textSecondary}
                numberOfLines={1}
              >
                {definition.label}
              </AppText>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Vegetation tools"
          accessibilityState={{ selected: plantsActive }}
          onPress={onPlantsPress}
          style={({ pressed }) => [
            styles.tool,
            plantsActive && styles.toolSelected,
            pressed && !plantsActive && styles.toolPressed,
          ]}
        >
          <Feather
            name="feather"
            size={sizes.iconSm}
            color={plantsActive ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={plantsActive ? colors.accent : colors.textSecondary}
            numberOfLines={1}
          >
            Plants
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Life and organism tools"
          accessibilityState={{ selected: lifeActive }}
          onPress={onLifePress}
          style={({ pressed }) => [
            styles.tool,
            lifeActive && styles.toolSelected,
            pressed && !lifeActive && styles.toolPressed,
          ]}
        >
          <Feather
            name="activity"
            size={sizes.iconSm}
            color={lifeActive ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={lifeActive ? colors.accent : colors.textSecondary}
            numberOfLines={1}
          >
            Life
          </AppText>
        </Pressable>
      </ScrollView>

      {editing ? (
        <View style={styles.brushRow}>
          <AppText variant="caption" tone={colors.textSecondary}>
            BRUSH
          </AppText>
          {BRUSH_SIZE_IDS.map((id) => {
            const selected = id === brush;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`Brush size ${BRUSHES[id].label} tiles`}
                accessibilityState={{ selected }}
                onPress={() => onBrushChange(id)}
                style={({ pressed }) => [
                  styles.brush,
                  selected && styles.brushSelected,
                  pressed && !selected && styles.toolPressed,
                ]}
              >
                <AppText
                  variant="mono"
                  tone={selected ? colors.accent : colors.textSecondary}
                >
                  {BRUSHES[id].label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  toolRow: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  tool: {
    minHeight: sizes.touch,
    minWidth: 64,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  toolSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  toolPressed: {
    backgroundColor: colors.pressed,
  },
  brushRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  brush: {
    minWidth: sizes.touch,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  brushSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
});
