import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActionSheet, type ActionSheetItem } from '@/components/feedback/ActionSheet';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { InlineError } from '@/components/feedback/InlineError';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useToast } from '@/components/feedback/Toast';
import { TrendChart } from '@/components/charts/TrendChart';
import { PreviewMosaic } from '@/components/world/PreviewMosaic';
import { PageHeader } from '@/components/layout/PageHeader';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { AppText } from '@/components/primitives/Text';
import { TextField } from '@/components/primitives/TextField';
import { getMetricDefinition, type MetricId } from '@/domain/analytics/types';
import {
  EXPERIMENT_STATUS_LABELS,
  SCENARIO_STATUS_LABELS,
  type ExperimentNotes,
  type ExperimentRecord,
  type ScenarioRecord,
} from '@/domain/experiments/types';
import { buildComparisonRows, formatPercent, formatSigned } from '@/engine/experiments/comparison';
import { metricValue } from '@/engine/analytics/metrics';
import { parsePreview } from '@/engine/generation/preview';
import {
  archiveExperiment,
  convertScenarioToWorld,
  discardExperiment,
  loadExperimentConfiguration,
  requestExperimentCancel,
  requestExperimentPause,
  reproduceExperiment,
  runExperiment,
  saveExperimentNotes,
  type ExperimentProgress,
} from '@/services/experimentService';
import { exportExperimentArchive } from '@/services/experimentArchiveService';
import { shareExperimentReport } from '@/services/experimentReportService';
import { haptics } from '@/services/haptics';
import { colors, radius, spacing } from '@/theme';

const SERIES_COLORS = [colors.accent, colors.water, colors.earth, colors.sun];

const OUTCOME_OPTIONS = [
  { value: 'untested', label: 'Untested' },
  { value: 'supported', label: 'Supported' },
  { value: 'not_supported', label: 'Not supported' },
  { value: 'inconclusive', label: 'Inconclusive' },
  { value: 'mixed', label: 'Mixed' },
] as const;

const RUNNABLE = new Set(['ready', 'paused', 'cancelled', 'partially_completed', 'failed']);

export function ExperimentDetailScreen({ experimentId }: { experimentId: string }) {
  const router = useRouter();
  const toast = useToast();

  const [experiment, setExperiment] = useState<ExperimentRecord | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioRecord[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ExperimentProgress | null>(null);
  const [metric, setMetric] = useState<MetricId | null>(null);
  const [notes, setNotes] = useState<ExperimentNotes | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [convertTarget, setConvertTarget] = useState<ScenarioRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const config = await loadExperimentConfiguration(experimentId);
      setExperiment(config.experiment);
      setScenarios(config.scenarios);
      setNotes(config.experiment.notes);
      setMetric((current) =>
        current && config.experiment.outcomeMetrics.includes(current)
          ? current
          : config.experiment.outcomeMetrics[0] ?? null,
      );
      setStatus('ready');
      setError(null);
    } catch (failure) {
      const message =
        failure instanceof Error ? failure.message : 'This experiment could not be read.';
      setError(message);
      setStatus(message.includes('no longer exists') ? 'missing' : 'error');
    }
  }, [experimentId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const comparison = useMemo(
    () => (experiment ? buildComparisonRows(experiment, scenarios) : []),
    [experiment, scenarios],
  );

  const selectedRow = comparison.find((row) => row.metricId === metric) ?? comparison[0] ?? null;
  const chartSeries = useMemo(() => {
    if (!selectedRow) {
      return [];
    }
    return scenarios
      .filter((scenario) => scenario.samples.length > 0)
      .map((scenario, index) => ({
        id: scenario.id,
        label: scenario.name,
        color: SERIES_COLORS[index % SERIES_COLORS.length] ?? colors.accent,
        points: scenario.samples.map((sample) => ({
          tick: sample.tick,
          day: sample.tick / 144,
          value: metricValue(sample.metrics, selectedRow.metricId),
        })),
      }));
  }, [scenarios, selectedRow]);

  const run = async () => {
    if (!experiment || running) {
      return;
    }
    setRunning(true);
    setProgress(null);
    try {
      const updated = await runExperiment(experiment.id, { onProgress: setProgress });
      setExperiment(updated);
      await load();
      haptics.success();
      toast.show(
        updated.status === 'completed'
          ? 'Experiment completed'
          : `Experiment ${EXPERIMENT_STATUS_LABELS[updated.status].toLowerCase()}`,
      );
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'This experiment could not run.');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const pause = () => {
    if (experiment && requestExperimentPause(experiment.id)) {
      toast.show('Pausing after the current tick');
    }
  };

  const cancelRun = () => {
    if (experiment && requestExperimentCancel(experiment.id)) {
      toast.show('Stopping after the current tick');
    }
  };

  const saveNotes = async () => {
    if (!experiment || !notes) {
      return;
    }
    setSavingNotes(true);
    try {
      await saveExperimentNotes(experiment.id, notes);
      haptics.success();
      toast.show('Notes saved');
      await load();
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Notes could not be saved.');
    } finally {
      setSavingNotes(false);
    }
  };

  const exportFile = async () => {
    if (!experiment) {
      return;
    }
    try {
      await exportExperimentArchive(
        experiment.id,
        `${experiment.name.replace(/[^a-zA-Z0-9._ -]+/g, '') || 'experiment'}.microverse-experiment.json`,
      );
      toast.show('Experiment file prepared');
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Export failed.');
    }
  };

  const exportReport = async (format: 'csv' | 'json') => {
    if (!experiment) {
      return;
    }
    try {
      await shareExperimentReport(experiment, scenarios, format);
      toast.show('Report prepared');
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Report export failed.');
    }
  };

  const reproduce = async () => {
    if (!experiment) {
      return;
    }
    setBusy(true);
    try {
      const copy = await reproduceExperiment(experiment.id);
      toast.show('Reproduction created');
      router.push({
        pathname: '/lab/[experimentId]',
        params: { experimentId: copy.id },
      } as unknown as Href);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Reproduction failed.');
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!experiment) {
      return;
    }
    setBusy(true);
    try {
      await archiveExperiment(experiment.id);
      await load();
      toast.show('Experiment archived');
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Archive failed.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!experiment) {
      return;
    }
    setBusy(true);
    try {
      await discardExperiment(experiment.id);
      haptics.warn();
      toast.show('Experiment deleted');
      router.back();
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const convert = async () => {
    if (!experiment || !convertTarget) {
      return;
    }
    setBusy(true);
    try {
      const result = await convertScenarioToWorld(experiment.id, convertTarget.id);
      setConvertTarget(null);
      haptics.success();
      toast.show('World created from this branch');
      router.push({ pathname: '/world/[worldId]', params: { worldId: result.worldId } });
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'World conversion failed.');
    } finally {
      setBusy(false);
    }
  };

  const actionItems: ActionSheetItem[] = experiment
    ? [
        { label: 'Export CSV report', icon: 'file-text', onPress: () => void exportReport('csv') },
        { label: 'Export JSON report', icon: 'code', onPress: () => void exportReport('json') },
        { label: 'Export experiment file', icon: 'upload', onPress: () => void exportFile() },
        { label: 'Reproduce', icon: 'copy', onPress: () => void reproduce() },
        { label: 'Archive', icon: 'archive', onPress: () => void archive() },
        {
          label: 'Delete',
          icon: 'trash-2',
          destructive: true,
          onPress: () => setDeleteOpen(true),
        },
      ]
    : [];

  if (status === 'loading') {
    return (
      <Screen>
        <PageHeader onBack={() => router.back()} />
        <LoadingState label="Reading experiment" />
      </Screen>
    );
  }

  if (status !== 'ready' || !experiment || !notes) {
    return (
      <Screen>
        <PageHeader title="Experiment" onBack={() => router.back()} />
        <InlineError message={error ?? 'This experiment is not available.'} />
      </Screen>
    );
  }

  const completed = experiment.status === 'completed';
  const canRun = RUNNABLE.has(experiment.status) && !running;
  const totalTarget = progress?.totalPlannedTicks ?? scenarios.length * experiment.plannedTicks;
  const totalDone = progress?.totalCompletedTicks ?? scenarios.reduce((sum, entry) => sum + entry.completedTicks, 0);
  const ratio = totalTarget > 0 ? Math.min(1, totalDone / totalTarget) : 0;

  return (
    <Screen scroll>
      <PageHeader
        title="Experiment"
        onBack={() => router.back()}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Experiment actions"
            onPress={() => setActionsOpen(true)}
            hitSlop={8}
            style={styles.moreButton}
          >
            <AppText variant="title">⋯</AppText>
          </Pressable>
        }
      />

      <View style={styles.headerBlock}>
        <AppText variant="title">{experiment.name}</AppText>
        <AppText variant="caption">
          {EXPERIMENT_STATUS_LABELS[experiment.status]} · {scenarios.length} branches ·{' '}
          {Math.round(experiment.plannedTicks / 144)} days
        </AppText>
        <AppText variant="body">{experiment.question}</AppText>
        {experiment.hypothesis ? (
          <AppText variant="secondary">Hypothesis: {experiment.hypothesis}</AppText>
        ) : null}
      </View>

      <View style={styles.card}>
        <AppText variant="caption">Execution</AppText>
        {running ? (
          <>
            <AppText variant="heading">
              {progress
                ? `${progress.scenarioIndex + 1}/${progress.scenarioCount} · day ${Math.floor(progress.completedTicks / 144) + 1}`
                : 'Starting branches'}
            </AppText>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%` }]} />
            </View>
            <AppText variant="secondary">
              {Math.round(ratio * 100)}% · {totalDone} of {totalTarget} simulation ticks
            </AppText>
            <View style={styles.buttonRow}>
              <Button label="Pause" variant="secondary" onPress={pause} style={styles.flexButton} />
              <Button
                label="Stop"
                variant="destructive"
                onPress={cancelRun}
                style={styles.flexButton}
              />
            </View>
          </>
        ) : (
          <>
            <AppText variant="secondary">
              {completed
                ? 'This experiment is complete. Its configuration and results are immutable.'
                : 'Each branch starts from the same baseline and runs with the production simulation.'}
            </AppText>
            {canRun ? (
              <Button
                label={experiment.status === 'ready' ? 'Run experiment' : 'Resume experiment'}
                icon="play"
                onPress={() => void run()}
              />
            ) : null}
            <AppText variant="caption" tone={colors.textDisabled}>
              Baseline tick {experiment.baselineTick} · rules v{experiment.simulationRulesVersion}
            </AppText>
          </>
        )}
      </View>

      {error ? <InlineError message={error} /> : null}

      <View style={styles.section}>
        <AppText variant="caption">Branches</AppText>
        {scenarios.map((scenario) => (
          <View key={scenario.id} style={styles.card}>
            <View style={styles.rowBetween}>
              <AppText variant="heading">{scenario.name}</AppText>
              <AppText variant="caption" tone={statusTone(scenario.status)}>
                {SCENARIO_STATUS_LABELS[scenario.status]}
              </AppText>
            </View>
            <View style={styles.scenarioBody}>
              <View style={styles.scenarioCopy}>
                <AppText variant="secondary">
                  {scenario.category === 'control' ? 'Control' : 'Treatment'} · day{' '}
                  {Math.floor(scenario.completedTicks / 144) + 1} of{' '}
                  {Math.round(scenario.targetTicks / 144)}
                </AppText>
                {scenario.finalMetrics ? (
                  <AppText variant="secondary">
                    Plants {scenario.finalMetrics.vegetation.living} · organisms{' '}
                    {scenario.finalMetrics.organisms.living}
                  </AppText>
                ) : null}
              </View>
              <ScenarioPreview preview={scenario.preview} name={scenario.name} />
            </View>
            {scenario.variables.length > 0 ? (
              <AppText variant="secondary">
                {scenario.variables
                  .map((variable) => `${variable.variableId.replace(/_/g, ' ')}: ${String(variable.value)}`)
                  .join(' · ')}
              </AppText>
            ) : null}
            {scenario.interventions.length > 0 ? (
              <AppText variant="secondary">
                {scenario.interventions.length} scheduled change
                {scenario.interventions.length === 1 ? '' : 's'} ·{' '}
                {scenario.interventions.filter((entry) => entry.status === 'applied').length} applied
              </AppText>
            ) : null}
            {scenario.error ? <InlineError message={scenario.error} /> : null}
            {scenario.status === 'completed' && scenario.finalState ? (
              <Button
                label="Create world from this branch"
                variant="ghost"
                icon="globe"
                onPress={() => setConvertTarget(scenario)}
              />
            ) : null}
          </View>
        ))}
      </View>

      {selectedRow ? (
        <View style={styles.section}>
          <AppText variant="caption">Comparison</AppText>
          {experiment.outcomeMetrics.length > 1 ? (
            <SegmentedControl
              accessibilityLabel="Comparison metric"
              value={selectedRow.metricId}
              options={comparison.slice(0, 4).map((row) => ({
                value: row.metricId,
                label: getMetricDefinition(row.metricId).shortLabel,
              }))}
              onChange={(next) => setMetric(next)}
            />
          ) : null}
          <View style={styles.card}>
            <AppText variant="heading">{selectedRow.label}</AppText>
            <AppText variant="secondary">{getMetricDefinition(selectedRow.metricId).description}</AppText>
            {selectedRow.values.map((entry) => {
              const controlValue =
                selectedRow.values.find(
                  (value) =>
                    scenarios.find((scenario) => scenario.id === value.scenarioId)?.category ===
                    'control',
                )?.value ?? null;
              const difference =
                entry.value !== null && controlValue !== null ? entry.value - controlValue : null;
              return (
                <View key={entry.scenarioId} style={styles.rowBetween}>
                  <AppText variant="secondary" numberOfLines={1} style={styles.rowLabel}>
                    {entry.scenarioName}
                  </AppText>
                  <AppText variant="mono">
                    {entry.value === null ? '—' : `${formatSigned(entry.value)} ${selectedRow.unit}`}
                    {difference !== null && difference !== 0
                      ? ` (${formatSigned(difference)})`
                      : ''}
                  </AppText>
                </View>
              );
            })}
            {selectedRow.controlDifference !== null ? (
              <AppText variant="secondary">
                First treatment vs control: {formatSigned(selectedRow.controlDifference)}{' '}
                {selectedRow.unit} ({formatPercent(selectedRow.percentageDifference)})
              </AppText>
            ) : (
              <AppText variant="secondary">
                A difference needs a finished control and treatment.
              </AppText>
            )}
          </View>
          {chartSeries.length > 0 ? (
            <TrendChart
              series={chartSeries}
              unit={selectedRow.unit}
              zeroBased={getMetricDefinition(selectedRow.metricId).zeroBased}
            />
          ) : (
            <AppText variant="secondary">No measurements recorded yet.</AppText>
          )}
        </View>
      ) : null}

      <View style={styles.section}>
        <AppText variant="caption">Notebook</AppText>
        <AppText variant="secondary">
          Your interpretation is separate from the measured results. Notes stay editable.
        </AppText>
        <SegmentedControl
          accessibilityLabel="Hypothesis outcome"
          value={notes.hypothesisOutcome}
          options={OUTCOME_OPTIONS}
          onChange={(next) => setNotes({ ...notes, hypothesisOutcome: next })}
        />
        <TextField
          label="Rationale"
          value={notes.rationale}
          onChangeText={(value) => setNotes({ ...notes, rationale: value })}
          multiline
          numberOfLines={2}
          maxLength={1000}
        />
        <TextField
          label="Observations"
          value={notes.observations}
          onChangeText={(value) => setNotes({ ...notes, observations: value })}
          multiline
          numberOfLines={3}
          maxLength={2000}
        />
        <TextField
          label="Interpretation"
          value={notes.interpretation}
          onChangeText={(value) => setNotes({ ...notes, interpretation: value })}
          multiline
          numberOfLines={3}
          maxLength={2000}
        />
        <TextField
          label="Limitations"
          value={notes.limitations}
          onChangeText={(value) => setNotes({ ...notes, limitations: value })}
          multiline
          numberOfLines={2}
          maxLength={1000}
        />
        <TextField
          label="Conclusion"
          value={notes.conclusion}
          onChangeText={(value) => setNotes({ ...notes, conclusion: value })}
          multiline
          numberOfLines={2}
          maxLength={1000}
        />
        <TextField
          label="Follow-up"
          value={notes.followUp}
          onChangeText={(value) => setNotes({ ...notes, followUp: value })}
          multiline
          numberOfLines={2}
          maxLength={1000}
        />
        <Button
          label="Save notes"
          variant="secondary"
          onPress={() => void saveNotes()}
          loading={savingNotes}
        />
      </View>

      <ActionSheet
        visible={actionsOpen}
        title={experiment.name}
        subtitle="Experiment actions"
        items={actionItems}
        onClose={() => setActionsOpen(false)}
      />

      <ConfirmDialog
        visible={convertTarget !== null}
        title="Create a world from this branch?"
        message={`“${convertTarget?.name ?? ''}” will become a new independent world, paused with offline evolution off. The experiment and its baseline are not changed.`}
        confirmLabel="Create world"
        busy={busy}
        onConfirm={() => void convert()}
        onCancel={() => setConvertTarget(null)}
      />

      <ConfirmDialog
        visible={deleteOpen}
        title="Delete this experiment?"
        message={`“${experiment.name}”, its results and its baseline copy will be removed. Your source world is not changed. This cannot be undone.`}
        confirmLabel="Delete experiment"
        destructive
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleteOpen(false)}
      />
    </Screen>
  );
}

function ScenarioPreview({ preview, name }: { preview: string | null; name: string }) {
  const cells = parsePreview(preview);
  if (!cells) {
    return null;
  }
  return <PreviewMosaic cells={cells} size={72} label={`Terrain at the end of ${name}`} />;
}

function statusTone(status: ScenarioRecord['status']): string {
  if (status === 'completed') {
    return colors.accent;
  }
  if (status === 'failed') {
    return colors.danger;
  }
  if (status === 'running') {
    return colors.water;
  }
  return colors.textSecondary;
}


const styles = StyleSheet.create({
  moreButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBlock: {
    gap: spacing.sm,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  section: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLabel: {
    flex: 1,
  },
  scenarioBody: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  scenarioCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  track: {
    height: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSunken,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.accent,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flexButton: {
    flex: 1,
  },
});
