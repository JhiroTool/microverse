import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ActionSheet, type ActionSheetItem } from '@/components/feedback/ActionSheet';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { EmptyState } from '@/components/feedback/EmptyState';
import { InlineError } from '@/components/feedback/InlineError';
import { LoadingState } from '@/components/feedback/LoadingState';
import { useToast } from '@/components/feedback/Toast';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import {
  EXPERIMENT_STATUS_LABELS,
  type ExperimentRecord,
} from '@/domain/experiments/types';
import { cleanupPickedArchive, pickArchive } from '@/services/archiveFileService';
import {
  exportExperimentArchive,
  importExperimentArchive,
  inspectExperimentArchive,
  type ImportedExperimentPreview,
} from '@/services/experimentArchiveService';
import {
  archiveExperiment,
  discardExperiment,
  reproduceExperiment,
} from '@/services/experimentService';
import { listExperiments } from '@/database/repositories/experimentRepository';
import { haptics } from '@/services/haptics';
import { colors, layout, radius, spacing } from '@/theme';

const HISTORY_STATUSES = new Set(['completed', 'archived']);

function dayCount(ticks: number): number {
  return Math.max(1, Math.round(ticks / 144));
}

export function LaboratoryScreen() {
  const router = useRouter();
  const toast = useToast();

  const [experiments, setExperiments] = useState<ExperimentRecord[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [actionsFor, setActionsFor] = useState<ExperimentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExperimentRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportedExperimentPreview | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await listExperiments(true);
      setExperiments(rows);
      setStatus('ready');
      setError(null);
    } catch (failure) {
      setStatus('error');
      setError(
        failure instanceof Error ? failure.message : 'Your experiments could not be read.',
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const active = useMemo(
    () => experiments.filter((experiment) => !HISTORY_STATUSES.has(experiment.status)),
    [experiments],
  );
  const history = useMemo(
    () => experiments.filter((experiment) => HISTORY_STATUSES.has(experiment.status)),
    [experiments],
  );

  const open = (experimentId: string) => {
    router.push({
      pathname: '/lab/[experimentId]',
      params: { experimentId },
    } as unknown as Href);
  };

  const handleReproduce = async (experiment: ExperimentRecord) => {
    setBusy(true);
    try {
      const copy = await reproduceExperiment(experiment.id);
      await load();
      haptics.success();
      toast.show('Reproduction created');
      open(copy.id);
    } catch (failure) {
      toast.show(
        failure instanceof Error ? failure.message : 'This experiment could not be reproduced.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (experiment: ExperimentRecord) => {
    try {
      await exportExperimentArchive(
        experiment.id,
        `${experiment.name.replace(/[^a-zA-Z0-9._ -]+/g, '') || 'experiment'}.microverse-experiment.json`,
      );
      toast.show('Experiment file prepared');
    } catch (failure) {
      toast.show(
        failure instanceof Error ? failure.message : 'This experiment could not be exported.',
      );
    }
  };

  const handleArchive = async (experiment: ExperimentRecord) => {
    try {
      await archiveExperiment(experiment.id);
      await load();
      toast.show('Experiment archived');
    } catch (failure) {
      toast.show(
        failure instanceof Error ? failure.message : 'This experiment could not be archived.',
      );
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    setBusy(true);
    try {
      await discardExperiment(deleteTarget.id);
      await load();
      haptics.warn();
      toast.show('Experiment deleted');
      setDeleteTarget(null);
    } catch (failure) {
      toast.show(
        failure instanceof Error ? failure.message : 'This experiment could not be deleted.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePickImport = async () => {
    let picked: Awaited<ReturnType<typeof pickArchive>> = null;
    try {
      picked = await pickArchive();
      if (!picked) {
        return;
      }
      const inspected = inspectExperimentArchive(picked.text);
      setPreview(inspected);
      setPreviewText(picked.text);
      setPreviewUri(picked.uri);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That file could not be read.');
      if (picked) {
        await cleanupPickedArchive(picked);
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!previewText) {
      return;
    }
    setBusy(true);
    try {
      const imported = await importExperimentArchive(previewText);
      if (previewUri) {
        await cleanupPickedArchive({ text: '', name: '', size: 0, uri: previewUri });
      }
      setPreview(null);
      setPreviewText(null);
      setPreviewUri(null);
      haptics.success();
      toast.show(`“${imported.name}” imported`);
      open(imported.experimentId);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That experiment could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  const actionItems: ActionSheetItem[] = actionsFor
    ? [
        { label: 'Open experiment', icon: 'arrow-up-right', onPress: () => open(actionsFor.id) },
        {
          label: 'Reproduce',
          icon: 'copy',
          onPress: () => void handleReproduce(actionsFor),
        },
        {
          label: 'Export experiment file',
          icon: 'upload',
          onPress: () => void handleExport(actionsFor),
        },
        {
          label: 'Archive',
          icon: 'archive',
          onPress: () => void handleArchive(actionsFor),
        },
        {
          label: 'Delete',
          icon: 'trash-2',
          destructive: true,
          onPress: () => setDeleteTarget(actionsFor),
        },
      ]
    : [];

  return (
    <Screen
      scroll
      edges={['top', 'left', 'right']}
      footer={
        <View style={styles.footer}>
          <Button
            label="New experiment"
            icon="plus"
            onPress={() => router.push('/lab/create' as unknown as Href)}
          />
          <Button
            label="Import experiment"
            icon="download"
            variant="secondary"
            onPress={() => void handlePickImport()}
          />
        </View>
      }
    >
      <View style={styles.header}>
        <AppText variant="title">Laboratory</AppText>
        <AppText variant="secondary">
          Compare branches from the same moment. Every result comes from the real simulation.
        </AppText>
      </View>

      {status === 'loading' && experiments.length === 0 ? (
        <LoadingState label="Reading experiments" />
      ) : null}

      {status === 'error' ? (
        <View style={styles.errorBlock}>
          <InlineError message={error ?? 'Your experiments could not be read.'} />
          <Button label="Try again" variant="secondary" onPress={() => void load()} />
        </View>
      ) : null}

      {status === 'ready' && experiments.length === 0 ? (
        <EmptyState
          title="Ask a question. Run a world."
          description="Create an experiment to compare a control with treatments. Each branch starts from one fixed baseline."
          action={
            <Button
              label="New experiment"
              icon="plus"
              onPress={() => router.push('/lab/create' as unknown as Href)}
            />
          }
        />
      ) : null}

      {active.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="caption">Saved experiments</AppText>
          {active.map((experiment) => (
            <ExperimentRow
              key={experiment.id}
              experiment={experiment}
              onOpen={() => open(experiment.id)}
              onActions={() => setActionsFor(experiment)}
            />
          ))}
        </View>
      ) : null}

      {history.length > 0 ? (
        <View style={styles.section}>
          <AppText variant="caption">History</AppText>
          {history.map((experiment) => (
            <ExperimentRow
              key={experiment.id}
              experiment={experiment}
              onOpen={() => open(experiment.id)}
              onActions={() => setActionsFor(experiment)}
            />
          ))}
        </View>
      ) : null}

      <AppText variant="caption" style={styles.footnote}>
        Baselines are immutable copies. Completed experiments keep their configuration and
        measurements.
      </AppText>

      <ActionSheet
        visible={actionsFor !== null}
        title={actionsFor?.name}
        subtitle="Experiment actions"
        items={actionItems}
        onClose={() => setActionsFor(null)}
      />

      <ConfirmDialog
        visible={preview !== null}
        title={`Import “${preview?.name ?? 'experiment'}”?`}
        message={
          preview
            ? `${preview.scenarioCount} branches · ${preview.days} simulated day${preview.days === 1 ? '' : 's'}\n${preview.question}\n\nIts baseline is restored as a new independent world. The experiment imports as ready to run, and results are measured again on this device.`
            : ''
        }
        confirmLabel="Import experiment"
        busy={busy}
        onConfirm={() => void handleConfirmImport()}
        onCancel={() => {
          if (previewUri) {
            void cleanupPickedArchive({ text: '', name: '', size: 0, uri: previewUri });
          }
          setPreview(null);
          setPreviewText(null);
          setPreviewUri(null);
        }}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete this experiment?"
        message={`“${deleteTarget?.name ?? ''}”, its results and its baseline copy will be removed. Your source world is not changed. This cannot be undone.`}
        confirmLabel="Delete experiment"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </Screen>
  );
}

function ExperimentRow({
  experiment,
  onOpen,
  onActions,
}: {
  experiment: ExperimentRecord;
  onOpen: () => void;
  onActions: () => void;
}) {
  const totalDays = dayCount(experiment.plannedTicks);
  const scenarioCount = experiment.scenarios.length;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${experiment.name}, ${EXPERIMENT_STATUS_LABELS[experiment.status]}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}
      >
        <AppText variant="worldName" numberOfLines={1}>
          {experiment.name}
        </AppText>
        <AppText variant="secondary" numberOfLines={2}>
          {experiment.question}
        </AppText>
        <AppText variant="caption" tone={colors.textSecondary}>
          {EXPERIMENT_STATUS_LABELS[experiment.status]} · {scenarioCount} branches ·{' '}
          {totalDays} day{totalDays === 1 ? '' : 's'} · {experiment.outcomeMetrics.length} metrics
        </AppText>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Experiment actions"
        onPress={onActions}
        hitSlop={8}
        style={styles.rowActions}
      >
        <AppText variant="heading" tone={colors.textSecondary}>
          ⋯
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  section: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowMain: {
    flex: 1,
    gap: spacing.xs,
    padding: spacing.lg,
  },
  rowPressed: {
    backgroundColor: colors.pressed,
  },
  rowActions: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBlock: {
    gap: spacing.lg,
    alignItems: 'flex-start',
  },
  footnote: {
    lineHeight: 16,
  },
});
