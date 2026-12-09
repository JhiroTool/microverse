import Feather from '@expo/vector-icons/Feather';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/primitives/Text';
import { ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import type {
  OrganismSpeciesId,
  OrganismStats,
} from '@/domain/organisms/types';
import { colors, radius, sizes, spacing } from '@/theme';

export type OrganismMode = 'introduce' | 'remove';

export interface OrganismBarProps {
  species: OrganismSpeciesId;
  mode: OrganismMode;
  count: number;
  stats: OrganismStats | null;
  notice: string | null;
  reproductionEnabled: boolean;
  selectedOrganismId: number | null;
  followActive: boolean;
  onSpeciesChange: (species: OrganismSpeciesId) => void;
  onModeChange: (mode: OrganismMode) => void;
  onCountChange: (count: number) => void;
  onToggleFollow: () => void;
  onRemoveSelected: () => void;
  onToggleReproduction: () => void;
}

const COUNTS = [1, 3, 5, 10] as const;

/**
 * Life tool panel.
 *
 * Species chips are the real bundled definitions, population values are read
 * from the live organism state, and every action becomes a typed world command.
 */
export function OrganismBar({
  species,
  mode,
  count,
  stats,
  notice,
  reproductionEnabled,
  selectedOrganismId,
  followActive,
  onSpeciesChange,
  onModeChange,
  onCountChange,
  onToggleFollow,
  onRemoveSelected,
  onToggleReproduction,
}: OrganismBarProps) {
  const definition = ORGANISM_SPECIES_LIST.find((entry) => entry.id === species);

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.speciesRow}
      >
        {ORGANISM_SPECIES_LIST.map((entry) => {
          const selected = entry.id === species;
          return (
            <Pressable
              key={entry.id}
              accessibilityRole="button"
              accessibilityLabel={`Organism species ${entry.name}`}
              accessibilityState={{ selected }}
              onPress={() => onSpeciesChange(entry.id)}
              style={({ pressed }) => [
                styles.chip,
                selected && styles.chipSelected,
                pressed && !selected && styles.pressed,
              ]}
            >
              <View style={[styles.dot, { backgroundColor: entry.visual.color }]} />
              <AppText
                variant="caption"
                tone={selected ? colors.accent : colors.textSecondary}
                numberOfLines={1}
              >
                {entry.name}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      {definition ? (
        <View style={styles.speciesDetail}>
          <AppText variant="caption" tone={colors.accent}>
            {definition.role.toUpperCase()} · {definition.habitat.toUpperCase()}
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary} numberOfLines={2}>
            {definition.description}
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary}>
            Water depth {definition.minWaterDepth}–{definition.maxWaterDepth} · moisture{' '}
            {definition.moistureRange.min}–{definition.moistureRange.max} · temperature{' '}
            {definition.temperatureRange.min}–{definition.temperatureRange.max} °C
          </AppText>
        </View>
      ) : null}

      <View style={styles.controlRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Introduce organisms"
          accessibilityState={{ selected: mode === 'introduce' }}
          onPress={() => onModeChange('introduce')}
          style={[styles.mode, mode === 'introduce' && styles.modeSelected]}
        >
          <Feather
            name="plus-circle"
            size={sizes.iconSm}
            color={mode === 'introduce' ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={mode === 'introduce' ? colors.accent : colors.textSecondary}
          >
            Introduce
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove organisms at a tile"
          accessibilityState={{ selected: mode === 'remove' }}
          onPress={() => onModeChange('remove')}
          style={[styles.mode, mode === 'remove' && styles.modeSelected]}
        >
          <Feather
            name="minus-circle"
            size={sizes.iconSm}
            color={mode === 'remove' ? colors.accent : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={mode === 'remove' ? colors.accent : colors.textSecondary}
          >
            Remove
          </AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove the selected organism"
          onPress={onRemoveSelected}
          disabled={selectedOrganismId === null}
          style={[
            styles.mode,
            styles.singleAction,
            selectedOrganismId === null && styles.disabled,
          ]}
        >
          <Feather
            name="x-circle"
            size={sizes.iconSm}
            color={selectedOrganismId === null ? colors.textDisabled : colors.textSecondary}
          />
          <AppText
            variant="caption"
            tone={selectedOrganismId === null ? colors.textDisabled : colors.textSecondary}
          >
            Remove #1
          </AppText>
        </Pressable>
      </View>

      <View style={styles.controlRow}>
        <AppText variant="caption" tone={colors.textSecondary}>
          GROUP
        </AppText>
        {COUNTS.map((value) => {
          const selected = value === count;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={`Introduce ${value} organisms`}
              accessibilityState={{ selected }}
              onPress={() => onCountChange(value)}
              style={({ pressed }) => [
                styles.count,
                selected && styles.countSelected,
                pressed && !selected && styles.pressed,
              ]}
            >
              <AppText variant="mono" tone={selected ? colors.accent : colors.textSecondary}>
                {value}
              </AppText>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Follow selected organism with the camera"
          accessibilityState={{ selected: followActive }}
          onPress={onToggleFollow}
          disabled={selectedOrganismId === null}
          style={[
            styles.count,
            styles.follow,
            followActive && styles.countSelected,
            selectedOrganismId === null && styles.disabled,
          ]}
        >
          <Feather
            name="crosshair"
            size={sizes.iconSm}
            color={
              selectedOrganismId === null
                ? colors.textDisabled
                : followActive
                  ? colors.accent
                  : colors.textSecondary
            }
          />
          <AppText
            variant="caption"
            tone={
              selectedOrganismId === null
                ? colors.textDisabled
                : followActive
                  ? colors.accent
                  : colors.textSecondary
            }
          >
            {followActive ? 'Following' : 'Follow'}
          </AppText>
        </Pressable>
      </View>

      <View style={styles.controlRow}>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Organism reproduction"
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
            Reproduction {reproductionEnabled ? 'on' : 'off'}
          </AppText>
        </Pressable>
      </View>

      <View style={styles.summaryRow}>
        <AppText variant="caption" tone={colors.textSecondary}>
          {stats
            ? `${stats.living} living · ${stats.speciesCount} species · ${Math.round(
                stats.averageHealth * 100,
              )}% average health · ${stats.births} births · ${stats.deaths} deaths`
            : 'No organism data for this world yet'}
        </AppText>
        {selectedOrganismId !== null ? (
          <AppText variant="caption" tone={colors.sun}>
            Inspecting organism #{selectedOrganismId}
          </AppText>
        ) : null}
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
  speciesDetail: {
    gap: 2,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  singleAction: {
    flex: 0,
    paddingHorizontal: spacing.xs,
  },
  disabled: {
    opacity: 0.5,
  },
  count: {
    minWidth: 38,
    minHeight: 34,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  countSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  follow: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
  },
  summaryRow: {
    gap: 2,
  },
});
