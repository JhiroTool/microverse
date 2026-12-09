import { Pressable, StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import { WorldPreview } from '@/components/world/WorldPreview';
import { getBiome } from '@/domain/biomes';
import { getGoal } from '@/domain/challenges/goals';
import type { World } from '@/domain/world/types';
import { colors, spacing } from '@/theme';
import { formatDimensions, formatRelativeTime } from '@/utils/format';
import { evaluatePendingProgression } from '@/services/progressionService';

const STATUS_LABELS: Record<World['lifecycleStatus'], string> = {
  configured: 'Configured',
  generating: 'Generating',
  ready: 'Terrain generated',
  generation_failed: 'Generation failed',
};

export interface WorldRowProps {
  world: World;
  onOpen: () => void;
  onShowActions: () => void;
}

export function WorldRow({ world, onOpen, onShowActions }: WorldRowProps) {
  const biome = getBiome(world.biomeId);
  const statusLabel = STATUS_LABELS[world.lifecycleStatus];
  const activity =
    world.lastOpenedAt !== null
      ? `opened ${formatRelativeTime(world.lastOpenedAt)}`
      : `created ${formatRelativeTime(world.createdAt)}`;
  const pending = world.lifecycleStatus === 'ready' ? evaluatePendingProgression(world) : null;
  const recovery =
    world.simulationLoadState === 'corrupt' || world.simulationLoadState === 'unsupported';
  const goal = getGoal(world.goal.goalId);
  const goalLine = goal
    ? world.goal.status === 'active'
      ? `${goal.name} · active challenge`
      : `${goal.name} · ${world.goal.status === 'won' ? 'won' : 'lost'} · ${world.goal.stars}/3 stars`
    : null;
  const evolution = recovery
    ? 'Recovery required'
    : world.lifecycleStatus !== 'ready'
      ? null
      : (pending?.elapsed.simulatedTicks ?? 0) > 0
        ? `${pending?.simulatedDays.toFixed(1)} simulated days pending · opens paused`
        : world.progression.enabled
          ? world.progression.manuallyPaused && !world.progression.allowWhilePaused
            ? 'Manually paused · offline evolution blocked'
            : 'Offline evolution on'
          : 'Offline evolution off';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${world.name}. ${biome.name}, ${formatDimensions(world.width, world.height)}. ${statusLabel}, ${activity}.`}
      accessibilityHint="Opens the world studio"
      onPress={onOpen}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <WorldPreview world={world} size={76} />

      <View style={styles.copy}>
        <AppText variant="worldName" numberOfLines={1}>
          {world.name}
        </AppText>
        <AppText variant="secondary" numberOfLines={1}>
          {biome.name} · {formatDimensions(world.width, world.height)}
          {world.simulation ? ` · day ${Math.max(1, Math.floor(world.simulation.tick / 144))}` : ''}
        </AppText>
        <AppText variant="secondary" numberOfLines={1} style={styles.status}>
          {statusLabel} · {activity}
        </AppText>
        {goalLine ? (
          <AppText
            variant="caption"
            tone={world.goal.status === 'active' ? colors.sun : colors.accent}
            numberOfLines={1}
          >
            {goalLine}
          </AppText>
        ) : null}
        {evolution ? (
          <AppText
            variant="caption"
            tone={recovery ? colors.sun : (pending?.elapsed.simulatedTicks ?? 0) > 0 ? colors.accent : colors.textSecondary}
            numberOfLines={1}
          >
            {evolution}
          </AppText>
        ) : null}
      </View>

      <IconButton
        icon="more-horizontal"
        accessibilityLabel={`Actions for ${world.name}`}
        onPress={onShowActions}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.lg,
  },
  rowPressed: {
    backgroundColor: colors.pressed,
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  status: {
    color: colors.textSecondary,
    opacity: 0.8,
  },
});
