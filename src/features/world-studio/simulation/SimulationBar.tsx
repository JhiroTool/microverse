import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/primitives/IconButton';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { AppText } from '@/components/primitives/Text';
import { SIMULATION_SPEEDS } from '@/domain/simulation/constants';
import type { SimulationSpeed, WorldSimulation } from '@/domain/simulation/types';
import type { SimulationCommand } from '@/engine/simulation/commands';
import { colors, spacing } from '@/theme';

import { rainLabelOf, weatherLabelOf } from './labels';

const SPEED_OPTIONS = SIMULATION_SPEEDS.map((speed) => ({
  value: String(speed),
  label: `${speed}×`,
}));

export interface SimulationBarProps {
  simulation: WorldSimulation;
  effectiveSpeed: number;
  environmentOpen: boolean;
  onTogglePlay: () => void;
  onStep: () => void;
  onCommand: (command: SimulationCommand) => void;
  onOpenEnvironment: () => void;
}

/**
 * Compact simulation transport above the world canvas: play/pause, speed,
 * single-step, environment controls, and the current effective speed.
 */
export function SimulationBar({
  simulation,
  effectiveSpeed,
  environmentOpen,
  onTogglePlay,
  onStep,
  onCommand,
  onOpenEnvironment,
}: SimulationBarProps) {
  const running = simulation.status === 'running';
  const limited = effectiveSpeed < simulation.speed - 0.05;

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <IconButton
          icon={running ? 'pause' : 'play'}
          accessibilityLabel={running ? 'Pause simulation' : 'Start simulation'}
          onPress={onTogglePlay}
          tone="accent"
        />
        <View style={styles.speed}>
          <SegmentedControl
            options={SPEED_OPTIONS}
            value={String(simulation.speed)}
            onChange={(value) => {
              onCommand({ type: 'SetSpeed', speed: Number(value) as SimulationSpeed });
            }}
            accessibilityLabel="Simulation speed"
          />
        </View>
        <IconButton
          icon="skip-forward"
          accessibilityLabel="Advance one simulation tick"
          onPress={onStep}
          disabled={running}
        />
        <IconButton
          icon="sliders"
          accessibilityLabel="Environment controls"
          onPress={onOpenEnvironment}
          tone={environmentOpen ? 'accent' : 'default'}
        />
      </View>
      <View style={styles.metaRow}>
        <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
          {running ? 'Running' : 'Paused'} · {simulation.speed}×
          {limited ? ` · limited to ${effectiveSpeed}×` : ''}
        </AppText>
        <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
          {weatherLabelOf(simulation.weather)} · {rainLabelOf(simulation.rainfallIntensity)}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.xs,
    gap: spacing.xxs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  speed: {
    flex: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
    gap: spacing.sm,
  },
});
