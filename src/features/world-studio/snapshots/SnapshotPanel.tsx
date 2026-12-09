import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ActionSheet, type ActionSheetItem } from '@/components/feedback/ActionSheet';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { InlineError } from '@/components/feedback/InlineError';
import { PromptDialog } from '@/components/feedback/PromptDialog';
import { useToast } from '@/components/feedback/Toast';
import { Button } from '@/components/primitives/Button';
import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import {
  createManualSnapshot,
  createWorldFromSnapshot,
  listWorldSnapshots,
  removeWorldSnapshot,
  renameWorldSnapshot,
  restoreWorldSnapshot,
  snapshotUsage,
} from '@/services/worldSnapshotService';
import {
  exportSnapshotArchive,
  importWorldArchive,
  inspectWorldArchive,
} from '@/services/worldArchiveService';
import {
  cleanupPickedArchive,
  pickArchive,
  shareWorldArchive,
} from '@/services/archiveFileService';
import type { SnapshotMetadata, SnapshotUsage } from '@/domain/snapshots/types';
import { formatDaylightPhase, formatSimulatedTime, simulatedTimeOf } from '@/engine/simulation/clock';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, spacing } from '@/theme';
import { haptics } from '@/services/haptics';

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function snapshotTime(snapshot: SnapshotMetadata): string {
  const time = simulatedTimeOf(snapshot.simulatedTick, TEMPERATE_FOREST_SIMULATION);
  return `${formatSimulatedTime(time)} · ${formatDaylightPhase(time.phase)}`;
}

interface Props {
  worldId: string;
  visible: boolean;
  onClose: () => void;
  onRestored: () => void;
  beforeRestore: () => Promise<void>;
}

export function SnapshotPanel({ worldId, visible, onClose, onRestored, beforeRestore }: Props) {
  const toast = useToast();
  const applyWorld = useWorldsStore((state) => state.applyWorld);
  const loadWorlds = useWorldsStore((state) => state.load);
  const [snapshots, setSnapshots] = useState<SnapshotMetadata[]>([]);
  const [usage, setUsage] = useState<SnapshotUsage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [target, setTarget] = useState<SnapshotMetadata | null>(null);
  const [actionTarget, setActionTarget] = useState<SnapshotMetadata | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SnapshotMetadata | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<SnapshotMetadata | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, counts] = await Promise.all([listWorldSnapshots(worldId), snapshotUsage(worldId)]);
      setSnapshots(list);
      setUsage(counts);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Snapshots could not be read.');
    } finally {
      setLoading(false);
    }
  }, [worldId]);

  useEffect(() => {
    if (!visible) {
      return undefined;
    }
    const handle = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(handle);
  }, [refresh, visible]);

  const handleCreate = async (name: string) => {
    setBusy(true);
    setCreateError(null);
    try {
      await createManualSnapshot(worldId, name, '');
      setCreating(false);
      haptics.success();
      toast.show('Snapshot created');
      await refresh();
    } catch (failure) {
      setCreateError(failure instanceof Error ? failure.message : 'That snapshot could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (name: string) => {
    if (!target) {
      return;
    }
    setBusy(true);
    setRenameError(null);
    try {
      await renameWorldSnapshot(target.id, name, target.description);
      setRenaming(false);
      setTarget(null);
      toast.show('Snapshot renamed');
      await refresh();
    } catch (failure) {
      setRenameError(failure instanceof Error ? failure.message : 'That name could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    setBusy(true);
    try {
      await removeWorldSnapshot(deleteTarget.id);
      setDeleteTarget(null);
      toast.show('Snapshot deleted');
      await refresh();
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That snapshot could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) {
      return;
    }
    setBusy(true);
    try {
      await beforeRestore();
      await restoreWorldSnapshot({ snapshotId: restoreTarget.id, createSafety: true });
      setRestoreTarget(null);
      haptics.success();
      toast.show('World restored from snapshot');
      onRestored();
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That snapshot could not be restored.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorld = async (snapshot: SnapshotMetadata) => {
    setBusy(true);
    try {
      const created = await createWorldFromSnapshot(snapshot.id);
      applyWorld(created);
      await loadWorlds({ force: true });
      haptics.success();
      toast.show(`“${created.name}” created from snapshot`);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'The snapshot could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    let picked: Awaited<ReturnType<typeof pickArchive>> = null;
    try {
      picked = await pickArchive();
      if (!picked) {
        return;
      }
      const preview = inspectWorldArchive(picked.text);
      const imported = await importWorldArchive(picked.text);
      applyWorld(imported);
      await loadWorlds({ force: true });
      haptics.success();
      toast.show(`“${imported.name}” imported from ${preview.archiveType} archive`);
      await refresh();
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That snapshot could not be imported.');
    } finally {
      if (picked) {
        await cleanupPickedArchive(picked);
      }
      setBusy(false);
    }
  };

  const handleExport = async (snapshot: SnapshotMetadata) => {
    setBusy(true);
    try {
      const archive = await exportSnapshotArchive(snapshot.id);
      await shareWorldArchive(archive, snapshot.name);
      toast.show('Snapshot archive ready');
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'The snapshot could not be exported.');
    } finally {
      setBusy(false);
    }
  };

  if (!visible) {
    return null;
  }

  const items: ActionSheetItem[] = actionTarget
    ? [
        {
          label: 'Restore snapshot',
          icon: 'rotate-ccw',
          onPress: () => setRestoreTarget(actionTarget),
        },
        {
          label: 'Export snapshot',
          icon: 'share-2',
          onPress: () => void handleExport(actionTarget),
        },
        {
          label: 'Create world from snapshot',
          icon: 'copy',
          onPress: () => void handleCreateWorld(actionTarget),
        },
        {
          label: 'Rename snapshot',
          icon: 'edit-3',
          onPress: () => {
            setTarget(actionTarget);
            setRenameError(null);
            setRenaming(true);
          },
        },
        {
          label: 'Delete snapshot',
          icon: 'trash-2',
          destructive: true,
          onPress: () => setDeleteTarget(actionTarget),
        },
      ]
    : [];

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <AppText variant="heading">Snapshots</AppText>
          <AppText variant="caption" tone={colors.textSecondary}>
            {usage
              ? `${usage.manualCount}/${usage.manualLimit} manual · ${formatBytes(usage.totalBytes)} of ${formatBytes(usage.byteLimit)}`
              : 'Loading restoration points…'}
          </AppText>
        </View>
        <IconButton icon="x" accessibilityLabel="Close snapshots" onPress={onClose} />
      </View>

      {error ? <InlineError message={error} /> : null}
      {loading ? <ActivityIndicator color={colors.accent} /> : null}

      <ScrollView style={styles.listScroll} contentContainerStyle={styles.list}>
        {snapshots.map((snapshot) => (
          <Pressable
            key={snapshot.id}
            onPress={() => setActionTarget(snapshot)}
            accessibilityRole="button"
            accessibilityLabel={`Snapshot ${snapshot.name}`}
            style={styles.row}
          >
            <View style={styles.rowCopy}>
              <AppText variant="body" numberOfLines={1}>
                {snapshot.name}
              </AppText>
              <AppText variant="caption" tone={colors.textSecondary}>
                {snapshotTime(snapshot)} · {formatBytes(snapshot.byteSize)} · {snapshot.type}
              </AppText>
              {snapshot.description ? (
                <AppText variant="caption" tone={colors.textSecondary} numberOfLines={2}>
                  {snapshot.description}
                </AppText>
              ) : null}
            </View>
            <AppText variant="caption" tone={colors.accent}>
              Open
            </AppText>
          </Pressable>
        ))}
        {!loading && snapshots.length === 0 && !error ? (
          <AppText variant="secondary">
            No manual snapshots yet. Create one before a large change so you can return to this
            exact ecosystem.
          </AppText>
        ) : null}
      </ScrollView>

      <View style={styles.actions}>
        <Button
          label="Create snapshot"
          icon="camera"
          disabled={busy || (usage?.manualCount ?? 0) >= (usage?.manualLimit ?? 10)}
          onPress={() => {
            setCreateError(null);
            setCreating(true);
          }}
        />
        <Button
          label="Import snapshot file"
          icon="download"
          variant="secondary"
          disabled={busy}
          onPress={() => void handleImport()}
        />
        {usage && usage.manualCount >= usage.manualLimit ? (
          <AppText variant="caption" tone={colors.sun}>
            Snapshot limit reached. Delete a snapshot to create another.
          </AppText>
        ) : null}
      </View>

      <ActionSheet
        visible={actionTarget !== null}
        title={actionTarget?.name}
        subtitle="Snapshot actions"
        items={items}
        onClose={() => setActionTarget(null)}
      />

      <PromptDialog
        visible={creating}
        title="Create snapshot"
        label="Snapshot name"
        initialValue={`Day ${Math.max(1, Math.floor((snapshots[0]?.simulatedTick ?? 0) / 144))}`}
        error={createError}
        maxLength={60}
        busy={busy}
        onSubmit={(name) => void handleCreate(name)}
        onCancel={() => setCreating(false)}
      />

      <PromptDialog
        visible={renaming}
        title="Rename snapshot"
        label="Snapshot name"
        initialValue={target?.name ?? ''}
        error={renameError}
        maxLength={60}
        busy={busy}
        onSubmit={(name) => void handleRename(name)}
        onCancel={() => {
          setRenaming(false);
          setTarget(null);
        }}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete this snapshot?"
        message={`“${deleteTarget?.name ?? ''}” will be removed permanently. Worlds are not affected.`}
        confirmLabel="Delete snapshot"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        visible={restoreTarget !== null}
        title="Restore this snapshot?"
        message={`${restoreTarget?.name ?? ''}: your current terrain, vegetation, organisms and simulated time will be replaced. A safety snapshot of the current world is created first.`}
        confirmLabel="Restore world"
        destructive
        busy={busy}
        onConfirm={() => void handleRestore()}
        onCancel={() => setRestoreTarget(null)}
      />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheet: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.sm,
    maxHeight: '62%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  listScroll: {
    maxHeight: 260,
  },
  list: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  actions: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
});
