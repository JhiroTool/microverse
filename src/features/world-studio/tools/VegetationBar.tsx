import Feather from '@expo/vector-icons/Feather';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { SPECIES_LIST } from '@/domain/vegetation/species';
import type { VegetationSpeciesId, VegetationStats } from '@/domain/vegetation/types';
import { colors, radius, sizes, spacing } from '@/theme';

export type VegetationMode = 'plant' | 'remove';

export interface VegetationBarProps {
  species: VegetationSpeciesId;
  mode: VegetationMode;
  reproductionEnabled: boolean;
  stats: VegetationStats | null;
  notice: string | null;
  onSpeciesChange: (species: VegetationSpeciesId) => void;
  onModeChange: (mode: VegetationMode) => void;
  onToggleReproduction: () => void;
}

/**
 * Vegetation tool panel. Species chips are the actual bundled definitions; the
 * summary is computed from the live vegetation state, never from estimates.
 */
export function VegetationBar({
  species,
  mode,
  reproductionEnabled,
  stats,
  notice,
  onSpeciesChange,
  onModeChange,
  onToggleReproduction,
}: VegetationBarProps) {
  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.speciesRow}
      >
        {SPECIES_LIST.map((definition) => {
          const selected = definition.id === species;
          return (
            <Pressable
              key={definition.id}
              accessibilityRole="button"
              accessibilityLabel={`Plant species ${definition.name}`}
              accessibilityState={{ selected }}
              onPress={() => onSpeciesChange(definition.id)}
              style={({ pressed }) => [
                styles.chip,
                selected && styles.chipSelected,
                pressed && !selected && styles.pressed,
              ]}
            >
              <View style={[styles.dot, { backgroundColor: definition.visual.color }]} />
              <AppText
                variant="caption"
                tone={selected ? colors.accent : colors.textSecondary}
                numberOfLines={1}
              >
                {definition.name}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.controlRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Plant vegetation"
          accessibilityState={{ selected: mode === 'plant' }}
          onPress={() => onModeChange('plant')}
          style={[styles.mode, mode === 'plant' && styles.modeSelected]}
        >
          <Feather
            name="feather"
            size={sizes.iconSm}
            color={mode === 'plant' ? colors.accent : colors.textSecondary}
          />
          <AppText variant="caption" tone={mode === 'plant' ? colors.accent : colors.textSecondary}>
            Plant
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove vegetation"
          accessibilityState={{ selected: mode === 'remove' }}
          onPress={() => onModeChange('remove')}
          style={[styles.mode, mode === 'remove' && styles.modeSelected]}
        >
          <Feather
            name="scissors"
            size={sizes.iconSm}
            color={mode === 'remove' ? colors.accent : colors.textSecondary}
          />
          <AppText variant="caption" tone={mode === 'remove' ? colors.accent : colors.textSecondary}>
            Remove
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Natural reproduction"
          accessibilityState={{ checked: reproductionEnabled }}
          onPress={onToggleReproduction}
          style={[styles.mode, reproductionEnabled && styles.modeSelected]}
        >
          <Feather
            name="repeat"
            size={sizes.iconSm}
            color={reproductionEnabled ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={reproductionEnabled ? colors.accent : colors.textSecondary}
          >
            Seeds {reproductionEnabled ? 'on' : 'off'}
          </AppText>
        </Pressable>
      </View>

      <View style={styles.summaryRow}>
        <AppText variant="caption" tone={colors.textSecondary}>
          {stats
            ? `${stats.living} living · ${Math.round(stats.coverage * 100)}% cover · ${stats.speciesCount} species · ${Math.round(stats.averageHealth * 100)}% health`
            : 'No vegetation data'}
        </AppText>
      </View>
      {notice ? (
        <AppText variant="caption" tone={colors.sun} numberOfLines={2}>
          {notice}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  speciesRow: {
    gap: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 34,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  pressed: {
    backgroundColor: colors.pressed,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  controlRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  mode: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flex: 1,
    minHeight: sizes.touch,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  summaryRow: {
    gap: 2,
  },
});
