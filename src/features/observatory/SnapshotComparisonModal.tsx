import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import { Screen } from '@/components/layout/Screen';
import { WorldPreview } from '@/components/world/WorldPreview';
import type { SnapshotMetadata } from '@/domain/snapshots/types';
import type { World } from '@/domain/world/types';
import {
  compareTwoSnapshots,
  compareWorldWithSnapshot,
  type SnapshotComparisonResult,
} from '@/services/observatoryService';
import { colors, radius, spacing } from '@/theme';

type ComparisonMode = 'current' | 'snapshots';

export function SnapshotComparisonModal({
  visible,
  world,
  snapshots,
  onClose,
}: {
  visible: boolean;
  world: World;
  snapshots: SnapshotMetadata[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<ComparisonMode>('current');
  const [currentId, setCurrentId] = useState<string | null>(snapshots[0]?.id ?? null);
  const [baselineId, setBaselineId] = useState<string | null>(
    snapshots[1]?.id ?? snapshots[0]?.id ?? null,
  );
  const [result, setResult] = useState<SnapshotComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!currentId) {
      setError('Choose a snapshot first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const comparison =
        mode === 'current'
          ? await compareWorldWithSnapshot(world.id, currentId)
          : baselineId
            ? await compareTwoSnapshots(world.id, currentId, baselineId)
            : null;
      if (!comparison) {
        throw new Error('Choose two snapshots to compare.');
      }
      setResult(comparison);
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : 'Those states could not be compared.');
    } finally {
      setLoading(false);
    }
  };

  const selectedCurrent = snapshots.find((snapshot) => snapshot.id === currentId) ?? null;
  const selectedBaseline = snapshots.find((snapshot) => snapshot.id === baselineId) ?? null;
  const leftWorld = result
    ? { ...world, preview: result.currentPreview }
    : selectedCurrent
      ? { ...world, preview: selectedCurrent.preview }
      : null;
  const rightWorld = result
    ? { ...world, preview: result.baselinePreview }
    : selectedBaseline
      ? { ...world, preview: selectedBaseline.preview }
      : null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <Screen scroll edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.header}>
          <IconButton icon="x" accessibilityLabel="Close comparison" onPress={onClose} />
          <View style={styles.headerCopy}>
            <AppText variant="heading">Snapshot comparison</AppText>
            <AppText variant="caption" tone={colors.textSecondary}>
              Same metric definitions · observation only
            </AppText>
          </View>
        </View>

        <View style={styles.modeRow}>
          <Choice
            label="Current vs snapshot"
            selected={mode === 'current'}
            onPress={() => {
              setMode('current');
              setResult(null);
            }}
          />
          <Choice
            label="Snapshot vs snapshot"
            selected={mode === 'snapshots'}
            onPress={() => {
              setMode('snapshots');
              setResult(null);
            }}
          />
        </View>

        {snapshots.length === 0 ? (
          <View style={styles.empty}>
            <AppText variant="secondary" tone={colors.textSecondary}>
              No snapshots exist for this world yet. Create one in World Studio to compare states.
            </AppText>
          </View>
        ) : (
          <>
            <SnapshotPicker
              label={mode === 'current' ? 'Compare against' : 'Later snapshot'}
              snapshots={snapshots}
              selectedId={currentId}
              onSelect={(id) => {
                setCurrentId(id);
                setResult(null);
              }}
            />
            {mode === 'snapshots' ? (
              <SnapshotPicker
                label="Earlier snapshot"
                snapshots={snapshots.filter((snapshot) => snapshot.id !== currentId)}
                selectedId={baselineId}
                onSelect={(id) => {
                  setBaselineId(id);
                  setResult(null);
                }}
              />
            ) : null}

            <View style={styles.previewRow}>
              <View style={styles.previewColumn}>
                {leftWorld ? <WorldPreview world={leftWorld} size={112} /> : null}
                <AppText variant="caption" tone={colors.sun}>
                  {mode === 'current' ? 'Current committed state' : selectedCurrent?.name ?? 'Later snapshot'}
                </AppText>
                <AppText variant="caption" tone={colors.textSecondary}>
                  {result
                    ? `Day ${result.comparison.currentDay} · tick ${result.comparison.currentTick}`
                    : selectedCurrent
                      ? `Saved at tick ${selectedCurrent.simulatedTick}`
                      : ''}
                </AppText>
              </View>
              <View style={styles.previewDivider} />
              <View style={styles.previewColumn}>
                {rightWorld ? <WorldPreview world={rightWorld} size={112} /> : null}
                <AppText variant="caption" tone={colors.water}>
                  {mode === 'current' ? selectedCurrent?.name ?? 'Snapshot' : selectedBaseline?.name ?? 'Earlier snapshot'}
                </AppText>
                <AppText variant="caption" tone={colors.textSecondary}>
                  {result
                    ? `Day ${result.comparison.baselineDay} · tick ${result.comparison.baselineTick}`
                    : selectedBaseline
                      ? `Saved at tick ${selectedBaseline.simulatedTick}`
                      : ''}
                </AppText>
              </View>
            </View>

            <Button
              label={loading ? 'Comparing…' : 'Compare states'}
              onPress={() => void run()}
              loading={loading}
              disabled={!currentId || (mode === 'snapshots' && !baselineId)}
              fullWidth
            />
            {error ? (
              <AppText variant="secondary" tone={colors.danger}>
                {error}
              </AppText>
            ) : null}

            {result ? (
              <View style={styles.table}>
                <View style={[styles.tableRow, styles.tableHead]}>
                  <AppText variant="caption" style={styles.metricCell}>Metric</AppText>
                  <AppText variant="caption" style={styles.numberCell}>Current</AppText>
                  <AppText variant="caption" style={styles.numberCell}>Baseline</AppText>
                  <AppText variant="caption" style={styles.numberCell}>Change</AppText>
                </View>
                {result.comparison.metrics.map((metric) => (
                  <View key={metric.id} style={styles.tableRow}>
                    <View style={styles.metricCell}>
                      <AppText variant="secondary">{metric.label}</AppText>
                      <AppText variant="caption" tone={colors.textDisabled}>
                        {metric.unit}
                      </AppText>
                    </View>
                    <AppText variant="caption" style={styles.numberCell}>
                      {formatMetric(metric.current)}
                    </AppText>
                    <AppText variant="caption" style={styles.numberCell}>
                      {formatMetric(metric.baseline)}
                    </AppText>
                    <View style={styles.numberCell}>
                      <AppText
                        variant="caption"
                        tone={metric.delta !== null && metric.delta < 0 ? colors.water : colors.textPrimary}
                        style={styles.changeText}
                      >
                        {formatDelta(metric.delta, metric.percentChange)}
                      </AppText>
                      <AppText variant="caption" tone={colors.textDisabled} style={styles.changeText}>
                        {metric.delta === null ? 'Not applicable' : metric.delta > 0 ? 'Increasing' : metric.delta < 0 ? 'Decreasing' : 'Stable'}
                      </AppText>
                    </View>
                  </View>
                ))}
                <AppText variant="caption" tone={colors.textSecondary}>
                  Comparisons use the committed current state and immutable snapshot state. No
                  world, snapshot, RNG or simulation value is modified by this comparison.
                </AppText>
              </View>
            ) : null}
          </>
        )}
      </Screen>
    </Modal>
  );
}

function SnapshotPicker({
  label,
  snapshots,
  selectedId,
  onSelect,
}: {
  label: string;
  snapshots: SnapshotMetadata[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <View style={styles.picker}>
      <AppText variant="caption" tone={colors.textSecondary}>
        {label.toUpperCase()}
      </AppText>
      {snapshots.map((snapshot) => {
        const selected = snapshot.id === selectedId;
        return (
          <Pressable
            key={snapshot.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onSelect(snapshot.id)}
            style={({ pressed }) => [
              styles.pickerRow,
              selected && styles.pickerSelected,
              pressed && styles.pickerPressed,
            ]}
          >
            <View style={styles.pickerCopy}>
              <AppText variant="secondary" numberOfLines={1}>
                {snapshot.name}
              </AppText>
              <AppText variant="caption" tone={colors.textSecondary}>
                Day {Math.floor(snapshot.simulatedTick / 144) + 1} · tick {snapshot.simulatedTick} · {snapshot.type}
              </AppText>
            </View>
            <AppText variant="caption" tone={selected ? colors.sun : colors.textDisabled}>
              {selected ? 'Selected' : 'Select'}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceSelected]}
    >
      <AppText variant="secondary" tone={selected ? colors.textPrimary : colors.textSecondary}>
        {label}
      </AppText>
    </Pressable>
  );
}

function formatMetric(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '—';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatDelta(delta: number | null, percentChange: number | null): string {
  if (delta === null) {
    return '—';
  }
  const sign = delta > 0 ? '+' : '';
  return percentChange === null
    ? `${sign}${formatMetric(delta)}`
    : `${sign}${formatMetric(delta)} (${sign}${percentChange.toFixed(1)}%)`;
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  choice: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
  },
  choiceSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  empty: {
    paddingVertical: spacing.xl,
  },
  picker: {
    gap: spacing.xs,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  pickerSelected: {
    backgroundColor: colors.selected,
  },
  pickerPressed: {
    backgroundColor: colors.pressed,
  },
  pickerCopy: {
    flex: 1,
    gap: 1,
  },
  previewRow: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  previewColumn: {
    flex: 1,
    gap: spacing.xs,
    alignItems: 'center',
  },
  previewDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    backgroundColor: colors.border,
  },
  table: {
    gap: spacing.xs,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  tableHead: {
    borderBottomColor: colors.borderStrong,
  },
  metricCell: {
    flex: 2,
    gap: 1,
  },
  numberCell: {
    flex: 1,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  changeText: {
    textAlign: 'right',
  },
});
