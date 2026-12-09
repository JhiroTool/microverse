import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import type { Href } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { InlineError } from '@/components/feedback/InlineError';
import { PageHeader } from '@/components/layout/PageHeader';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { AppText } from '@/components/primitives/Text';
import { TextField } from '@/components/primitives/TextField';
import { METRIC_DEFINITIONS, type MetricId } from '@/domain/analytics/types';
import {
  MAX_SCENARIOS,
  MAX_TREATMENTS,
  type ExperimentDraft,
  type ExperimentMode,
  type ExperimentWeatherPolicy,
  type ScenarioDefinition,
} from '@/domain/experiments/types';
import { validateExperimentDraft } from '@/domain/experiments/validation';
import { hasTerrain, type World } from '@/domain/world/types';
import { listWorldSnapshots } from '@/services/worldSnapshotService';
import { ScenarioEditor } from '@/features/laboratory/components/ScenarioEditor';
import {
  captureSnapshotBaseline,
  captureWorldBaseline,
} from '@/services/experimentBaselineService';
import { createExperimentFromDraft } from '@/services/experimentService';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, radius, spacing } from '@/theme';
import type { SnapshotMetadata } from '@/domain/snapshots/types';
import { createLocalId } from '@/utils/random';

const STEP_TITLES = ['Baseline', 'Question', 'Measurements', 'Branches', 'Review'] as const;

const DURATION_OPTIONS = [
  { days: 1, label: '1 day' },
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 30, label: '1 month' },
  { days: 60, label: '2 months' },
  { days: 120, label: '4 months' },
];

const INTERVAL_OPTIONS = [
  { value: '36', label: '6 hours' },
  { value: '72', label: '12 hours' },
  { value: '144', label: '1 day' },
] as const;

const DEFAULT_METRICS: MetricId[] = [
  'plantPopulation',
  'organismPopulation',
  'plantHealth',
];

function newTreatment(index: number): ScenarioDefinition {
  return {
    id: createLocalId(),
    name: `Treatment ${index}`,
    description: '',
    category: 'treatment',
    variables: [{ variableId: 'humidity_target', value: 0.4 }],
    interventions: [],
  };
}

export function CreateExperimentScreen() {
  const router = useRouter();
  const worlds = useWorldsStore((state) => state.worlds);
  const loadWorlds = useWorldsStore((state) => state.load);

  const [step, setStep] = useState(0);
  const [worldId, setWorldId] = useState<string | null>(null);
  const [baselineMode, setBaselineMode] = useState<'current' | 'snapshot'>('current');
  const [snapshots, setSnapshots] = useState<SnapshotMetadata[]>([]);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [question, setQuestion] = useState('');
  const [hypothesis, setHypothesis] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<ExperimentMode>('controlled');
  const [days, setDays] = useState(7);
  const [intervalTicks, setIntervalTicks] = useState('144');
  const [metrics, setMetrics] = useState<MetricId[]>(DEFAULT_METRICS);
  const [weatherPolicy, setWeatherPolicy] = useState<ExperimentWeatherPolicy>('preserve');
  const [eventFrequency, setEventFrequency] = useState<'baseline' | 'disabled'>('baseline');
  const [control, setControl] = useState<ScenarioDefinition>(() => ({
    id: createLocalId(),
    name: 'Control',
    description: 'Unmodified baseline conditions.',
    category: 'control',
    variables: [],
    interventions: [],
  }));
  const [treatments, setTreatments] = useState<ScenarioDefinition[]>(() => [newTreatment(1)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadWorlds({ force: true });
  }, [loadWorlds]);

  const readyWorlds = useMemo(
    () => worlds.filter((world) => hasTerrain(world)),
    [worlds],
  );
  const selectedWorld: World | null =
    readyWorlds.find((world) => world.id === worldId) ?? null;

  const loadSnapshots = (world: World | null) => {
    if (!world) {
      setSnapshots([]);
      return;
    }
    void listWorldSnapshots(world.id)
      .then((entries) => setSnapshots(entries.filter((entry) => entry.type !== 'experiment')))
      .catch(() => setSnapshots([]));
  };

  const chooseWorld = (world: World) => {
    setWorldId(world.id);
    setSnapshotId(null);
    loadSnapshots(baselineMode === 'snapshot' ? world : null);
  };

  const chooseBaselineMode = (nextMode: 'current' | 'snapshot') => {
    setBaselineMode(nextMode);
    setSnapshotId(null);
    loadSnapshots(nextMode === 'snapshot' ? selectedWorld : null);
  };

  const draft: ExperimentDraft = {
    name,
    description,
    question,
    hypothesis,
    mode,
    sourceWorldId: worldId ?? '',
    baselineSnapshotId: snapshotId,
    plannedTicks: days * 144,
    measurementIntervalTicks: Number(intervalTicks),
    outcomeMetrics: metrics,
    weatherPolicy,
    eventFrequency,
    scenarios: [control, ...treatments],
  };

  const validation = validateExperimentDraft(draft);
  const firstIssue = validation.issues[0]?.message ?? null;

  const canContinue =
    step === 0
      ? selectedWorld !== null && (baselineMode === 'current' || snapshotId !== null)
      : step === 1
        ? name.trim().length > 0 && question.trim().length > 0
        : step === 2
          ? metrics.length > 0
          : step === 3
            ? validation.ok
            : validation.ok;

  const toggleMetric = (metric: MetricId) => {
    setMetrics((current) =>
      current.includes(metric)
        ? current.filter((entry) => entry !== metric)
        : current.length >= 6
          ? current
          : [...current, metric],
    );
  };

  const submit = async () => {
    if (!selectedWorld || !validation.ok) {
      setError(firstIssue ?? 'Finish the experiment setup first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const baseline =
        baselineMode === 'snapshot' && snapshotId
          ? await captureSnapshotBaseline(snapshotId)
          : await captureWorldBaseline(selectedWorld);
      const experiment = await createExperimentFromDraft(draft, baseline);
      router.replace({
        pathname: '/lab/[experimentId]',
        params: { experimentId: experiment.id },
      } as unknown as Href);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'This experiment could not be created.',
      );
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    if (step < STEP_TITLES.length - 1) {
      setError(null);
      setStep(step + 1);
    } else {
      void submit();
    }
  };

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          <Button
            label={step === 0 ? 'Cancel' : 'Back'}
            variant="secondary"
            onPress={() => (step === 0 ? router.back() : setStep(step - 1))}
            style={styles.footerButton}
            disabled={busy}
          />
          <Button
            label={step === STEP_TITLES.length - 1 ? 'Create experiment' : 'Continue'}
            onPress={next}
            loading={busy}
            disabled={!canContinue}
            style={styles.footerButton}
          />
        </View>
      }
    >
      <PageHeader title="New experiment" onBack={() => router.back()} />
      <View style={styles.stepHeader}>
        <AppText variant="caption">
          Step {step + 1} of {STEP_TITLES.length}
        </AppText>
        <AppText variant="title">{STEP_TITLES[step]}</AppText>
      </View>

      {error ? <InlineError message={error} /> : null}

      {step === 0 ? (
        <View style={styles.section}>
          <AppText variant="secondary">
            The baseline never changes. Every branch starts from this exact state, so
            differences come from your variables and not from the source world.
          </AppText>
          <AppText variant="caption">Start from</AppText>
          <SegmentedControl
            accessibilityLabel="Baseline source"
            value={baselineMode}
            options={[
              { value: 'current', label: 'Current world' },
              { value: 'snapshot', label: 'Snapshot' },
            ]}
            onChange={chooseBaselineMode}
          />
          <AppText variant="caption">World</AppText>
          {readyWorlds.length === 0 ? (
            <AppText variant="secondary">
              No generated world is available yet. Create and generate a world first.
            </AppText>
          ) : (
            readyWorlds.map((world) => (
              <Pressable
                key={world.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: world.id === worldId }}
                accessibilityLabel={world.name}
                onPress={() => chooseWorld(world)}
                style={[styles.choice, world.id === worldId && styles.choiceSelected]}
              >
                <AppText variant="heading">{world.name}</AppText>
                <AppText variant="secondary">
                  {world.biomeId.replace(/_/g, ' ')} · day{' '}
                  {Math.max(1, Math.floor((world.simulation?.tick ?? 0) / 144))}
                </AppText>
              </Pressable>
            ))
          )}
          {selectedWorld && baselineMode === 'snapshot' ? (
            <View style={styles.section}>
              <AppText variant="caption">Snapshot</AppText>
              {snapshots.length === 0 ? (
                <AppText variant="secondary">This world has no snapshots yet.</AppText>
              ) : (
                snapshots.map((snapshot) => (
                  <Pressable
                    key={snapshot.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: snapshot.id === snapshotId }}
                    accessibilityLabel={snapshot.name}
                    onPress={() => setSnapshotId(snapshot.id)}
                    style={[
                      styles.choice,
                      snapshot.id === snapshotId && styles.choiceSelected,
                    ]}
                  >
                    <AppText variant="heading">{snapshot.name}</AppText>
                    <AppText variant="secondary">
                      {snapshot.type} · day{' '}
                      {Math.max(1, Math.floor(snapshot.simulatedTick / 144))}
                    </AppText>
                  </Pressable>
                ))
              )}
            </View>
          ) : null}
        </View>
      ) : null}

      {step === 1 ? (
        <View style={styles.section}>
          <TextField
            label="Experiment name"
            value={name}
            onChangeText={setName}
            maxLength={80}
            autoCapitalize="sentences"
          />
          <TextField
            label="Research question"
            value={question}
            onChangeText={setQuestion}
            maxLength={500}
            multiline
            numberOfLines={3}
            helper="What do you want to find out?"
          />
          <TextField
            label="Hypothesis (optional)"
            value={hypothesis}
            onChangeText={setHypothesis}
            maxLength={1000}
            multiline
            numberOfLines={3}
            helper="What do you expect to happen, and why?"
          />
          <TextField
            label="Description (optional)"
            value={description}
            onChangeText={setDescription}
            maxLength={1000}
            multiline
            numberOfLines={2}
          />
          <AppText variant="caption">Mode</AppText>
          <SegmentedControl
            accessibilityLabel="Experiment mode"
            value={mode}
            options={[
              { value: 'controlled', label: 'Controlled' },
              { value: 'exploratory', label: 'Exploratory' },
            ]}
            onChange={setMode}
          />
          <AppText variant="secondary">
            {mode === 'controlled'
              ? 'One control is compared with treatments that change one or more variables.'
              : 'All branches are compared without requiring a changed variable.'}
          </AppText>
        </View>
      ) : null}

      {step === 2 ? (
        <View style={styles.section}>
          <AppText variant="caption">Duration</AppText>
          <View style={styles.chips}>
            {DURATION_OPTIONS.map((option) => (
              <Pressable
                key={option.days}
                accessibilityRole="radio"
                accessibilityState={{ selected: option.days === days }}
                accessibilityLabel={option.label}
                onPress={() => setDays(option.days)}
                style={[styles.chip, option.days === days && styles.chipSelected]}
              >
                <AppText variant="secondary">{option.label}</AppText>
              </Pressable>
            ))}
          </View>
          <AppText variant="caption">Measurement interval</AppText>
          <SegmentedControl
            accessibilityLabel="Measurement interval"
            value={intervalTicks}
            options={INTERVAL_OPTIONS}
            onChange={setIntervalTicks}
          />
          <AppText variant="caption">Outcome metrics</AppText>
          <AppText variant="secondary">Choose up to six. These drive the comparison.</AppText>
          <View style={styles.chips}>
            {METRIC_DEFINITIONS.map((definition) => {
              const selected = metrics.includes(definition.id);
              return (
                <Pressable
                  key={definition.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={definition.label}
                  onPress={() => toggleMetric(definition.id)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <AppText variant="secondary">{definition.shortLabel}</AppText>
                </Pressable>
              );
            })}
          </View>
          <AppText variant="caption">Shared environment policy</AppText>
          <SegmentedControl
            accessibilityLabel="Weather policy"
            value={weatherPolicy}
            options={[
              { value: 'preserve', label: 'Keep' },
              { value: 'disable_autonomous', label: 'No auto' },
              { value: 'fixed_clear', label: 'Clear' },
            ]}
            onChange={setWeatherPolicy}
          />
          <SegmentedControl
            accessibilityLabel="Autonomous events"
            value={eventFrequency}
            options={[
              { value: 'baseline', label: 'Keep events' },
              { value: 'disabled', label: 'No events' },
            ]}
            onChange={setEventFrequency}
          />
          <AppText variant="secondary">
            The policy applies to every branch. Disabling weather or events helps isolate the
            variables you change.
          </AppText>
        </View>
      ) : null}

      {step === 3 ? (
        <View style={styles.section}>
          <AppText variant="secondary">
            The control keeps the baseline conditions. Each treatment changes variables from the
            first tick and can schedule further changes by day.
          </AppText>
          <View style={styles.card}>
            <AppText variant="caption">Control branch</AppText>
            <TextField
              label="Scenario name"
              value={control.name}
              onChangeText={(next) => setControl({ ...control, name: next })}
              maxLength={60}
            />
          </View>
          {treatments.map((treatment, index) => (
            <View key={treatment.id} style={styles.card}>
              <AppText variant="caption">Treatment {index + 1}</AppText>
              <ScenarioEditor
                scenario={treatment}
                plannedTicks={days * 144}
                onChange={(next) =>
                  setTreatments((current) =>
                    current.map((entry) => (entry.id === treatment.id ? next : entry)),
                  )
                }
                onRemove={
                  treatments.length > 1
                    ? () =>
                        setTreatments((current) =>
                          current.filter((entry) => entry.id !== treatment.id),
                        )
                    : undefined
                }
              />
            </View>
          ))}
          {treatments.length < MAX_TREATMENTS ? (
            <Button
              label="Add treatment"
              icon="plus"
              variant="secondary"
              onPress={() => setTreatments((current) => [...current, newTreatment(current.length + 1)])}
            />
          ) : null}
          <AppText variant="caption">
            {1 + treatments.length} of {MAX_SCENARIOS} scenarios used
          </AppText>
          {!validation.ok && step === 3 ? (
            <InlineError message={validation.issues[0]?.message ?? 'Check the scenario setup.'} />
          ) : null}
        </View>
      ) : null}

      {step === 4 ? (
        <View style={styles.section}>
          <View style={styles.card}>
            <AppText variant="worldName">{name || 'Untitled experiment'}</AppText>
            <AppText variant="secondary">{question || 'No research question yet.'}</AppText>
            {hypothesis ? <AppText variant="secondary">Hypothesis: {hypothesis}</AppText> : null}
            <AppText variant="secondary">
              {selectedWorld?.name ?? 'No world'} · {baselineMode === 'snapshot' ? 'snapshot' : 'current state'} baseline
            </AppText>
            <AppText variant="secondary">
              {days} day{days === 1 ? '' : 's'} · measure every{' '}
              {intervalTicks === '36' ? '6 hours' : intervalTicks === '72' ? '12 hours' : 'day'}
            </AppText>
            <AppText variant="secondary">
              {1 + treatments.length} branches · {metrics.length} outcome metrics
            </AppText>
            <AppText variant="secondary">
              Weather: {weatherPolicy.replace(/_/g, ' ')} · Events: {eventFrequency}
            </AppText>
          </View>
          <AppText variant="secondary">
            Creating this experiment captures a new immutable baseline copy. Your world is not
            changed.
          </AppText>
          {!validation.ok ? (
            <InlineError message={validation.issues[0]?.message ?? 'Check the setup.'} />
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    padding: spacing.lg,
  },
  footerButton: {
    flex: 1,
  },
  stepHeader: {
    gap: spacing.xs,
  },
  section: {
    gap: spacing.lg,
  },
  choice: {
    gap: spacing.xxs,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.selected,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  chipSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentMuted,
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
