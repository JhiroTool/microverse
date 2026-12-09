import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ActionSheet, type ActionSheetItem } from '@/components/feedback/ActionSheet';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { EmptyState } from '@/components/feedback/EmptyState';
import { InlineError } from '@/components/feedback/InlineError';
import { LoadingState } from '@/components/feedback/LoadingState';
import { PromptDialog } from '@/components/feedback/PromptDialog';
import { useToast } from '@/components/feedback/Toast';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/primitives/Button';
import { AppText } from '@/components/primitives/Text';
import { TerrainPattern } from '@/components/world/TerrainPattern';
import { BIOMES } from '@/domain/biomes';
import { WORLD_NAME_MAX_LENGTH } from '@/domain/world/constants';
import type { World } from '@/domain/world/types';
import { WorldRow } from '@/features/world-library/components/WorldRow';
import { haptics } from '@/services/haptics';
import { cleanupPickedArchive, pickArchive } from '@/services/archiveFileService';
import {
  importWorldArchive,
  inspectWorldArchive,
  type ImportPreview,
} from '@/services/worldArchiveService';
import { formatOfflineDuration } from '@/domain/progression/types';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, layout, spacing } from '@/theme';

export function WorldLibraryScreen() {
  const router = useRouter();
  const toast = useToast();

  const worlds = useWorldsStore((state) => state.worlds);
  const status = useWorldsStore((state) => state.status);
  const error = useWorldsStore((state) => state.error);
  const load = useWorldsStore((state) => state.load);
  const rename = useWorldsStore((state) => state.rename);
  const duplicate = useWorldsStore((state) => state.duplicate);
  const remove = useWorldsStore((state) => state.remove);

  const [actionsFor, setActionsFor] = useState<World | null>(null);
  const [renameTarget, setRenameTarget] = useState<World | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<World | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const [importUri, setImportUri] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void load({ force: true });
    }, [load]),
  );

  const openWorld = (worldId: string) => {
    router.push({ pathname: '/world/[worldId]', params: { worldId } });
  };

  const handleRename = async (value: string) => {
    if (renameTarget === null) {
      return;
    }
    setBusy(true);
    setRenameError(null);
    try {
      await rename(renameTarget.id, value);
      setRenameTarget(null);
      haptics.tap();
      toast.show('World renamed');
    } catch (renameFailure) {
      setRenameError(
        renameFailure instanceof Error ? renameFailure.message : 'That name could not be saved.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicate = async (world: World) => {
    try {
      const copy = await duplicate(world.id);
      haptics.success();
      toast.show(`“${copy.name}” created`);
    } catch {
      toast.show('That world could not be duplicated.');
    }
  };

  const handlePickImport = async () => {
    let picked: Awaited<ReturnType<typeof pickArchive>> = null;
    try {
      picked = await pickArchive();
      if (!picked) {
        return;
      }
      const preview = inspectWorldArchive(picked.text);
      setImportPreview(preview);
      setImportText(picked.text);
      setImportUri(picked.uri);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That archive could not be read.');
      if (picked) {
        await cleanupPickedArchive(picked);
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!importText) {
      return;
    }
    setBusy(true);
    try {
      const imported = await importWorldArchive(importText);
      await load({ force: true });
      haptics.success();
      toast.show(`“${imported.name}” imported`);
      if (importUri) {
        await cleanupPickedArchive({ text: '', name: '', size: 0, uri: importUri });
      }
      setImportPreview(null);
      setImportText(null);
      setImportUri(null);
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : 'That archive could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (deleteTarget === null) {
      return;
    }
    setBusy(true);
    try {
      await remove(deleteTarget.id);
      haptics.warn();
      toast.show('World deleted');
      setDeleteTarget(null);
    } catch {
      toast.show('That world could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  const actionItems: ActionSheetItem[] = actionsFor
    ? [
        { label: 'Open world', icon: 'arrow-up-right', onPress: () => openWorld(actionsFor.id) },
        {
          label: 'Observatory',
          icon: 'activity',
          onPress: () =>
            router.push({
              pathname: '/observatory/[worldId]',
              params: { worldId: actionsFor.id },
            } as unknown as Href),
        },
        {
          label: 'Rename',
          icon: 'edit-3',
          onPress: () => {
            setRenameError(null);
            setRenameTarget(actionsFor);
          },
        },
        { label: 'Duplicate', icon: 'copy', onPress: () => void handleDuplicate(actionsFor) },
        {
          label: 'Delete',
          icon: 'trash-2',
          destructive: true,
          onPress: () => setDeleteTarget(actionsFor),
        },
      ]
    : [];

  const showEmpty = status === 'ready' && worlds.length === 0;
  const showLoading = worlds.length === 0 && (status === 'idle' || status === 'loading');
  const showError = worlds.length === 0 && status === 'error';

  return (
    <Screen
      scroll
      edges={['top', 'left', 'right']}
      footer={
        <View style={styles.footer}>
          <Button
            label="Create world"
            icon="plus"
            onPress={() => router.push('/world/create')}
          />
          <Button
            label="Import world"
            icon="download"
            variant="secondary"
            onPress={() => void handlePickImport()}
          />
        </View>
      }
    >
      <View style={styles.header}>
        <AppText variant="title">Microverse</AppText>
        <AppText variant="secondary">A little world. Endless possibilities.</AppText>
      </View>

      {showLoading ? <LoadingState /> : null}

      {showError ? (
        <View style={styles.errorBlock}>
          <InlineError message={error ?? 'Your worlds could not be read.'} />
          <Button label="Try again" variant="secondary" onPress={() => void load({ force: true })} />
        </View>
      ) : null}

      {showEmpty ? (
        <EmptyState
          illustration={
            <TerrainPattern
              seed={20_260_102}
              palette={BIOMES.temperate_forest.palette}
              size={132}
            />
          }
          title="Your universe starts here."
          description="Create a miniature world and prepare the conditions for life to grow."
          action={
            <Button label="Create world" icon="plus" onPress={() => router.push('/world/create')} />
          }
        />
      ) : null}

      {worlds.length > 0 ? (
        <View>
          {worlds.map((world, index) => (
            <View key={world.id}>
              {index > 0 ? <View style={styles.separator} /> : null}
              <WorldRow
                world={world}
                onOpen={() => openWorld(world.id)}
                onShowActions={() => setActionsFor(world)}
              />
            </View>
          ))}
          <AppText variant="caption" style={styles.footnote}>
            Previews show saved terrain. Worlds that have not been generated yet keep a
            representative biome pattern.
          </AppText>
        </View>
      ) : null}

      <ActionSheet
        visible={actionsFor !== null}
        title={actionsFor?.name}
        subtitle={actionsFor ? 'World actions' : undefined}
        items={actionItems}
        onClose={() => setActionsFor(null)}
      />

      <PromptDialog
        key={renameTarget?.id ?? 'no-rename-target'}
        visible={renameTarget !== null}
        title="Rename world"
        label="World name"
        initialValue={renameTarget?.name ?? ''}
        error={renameError}
        maxLength={WORLD_NAME_MAX_LENGTH}
        busy={busy}
        onSubmit={(value) => void handleRename(value)}
        onCancel={() => {
          setRenameError(null);
          setRenameTarget(null);
        }}
      />

      <ConfirmDialog
        visible={importPreview !== null}
        title={`Import “${importPreview?.name ?? 'world'}”?`}
        message={
          importPreview
            ? `${importPreview.biomeId.replace(/_/g, ' ')} · ${importPreview.width}×${importPreview.height}\nSimulated day ${Math.max(1, Math.floor(importPreview.simulatedTick / 144))} · ${formatOfflineDuration(importPreview.simulatedTick * 10 * 60 * 1000)}\n${importPreview.plants} plants · ${importPreview.organisms} organisms · ${importPreview.species} species\nArchive v${importPreview.formatVersion} · ${formatBytes(importPreview.payloadSize)}\n\nIt will be added as a new independent world, paused with offline evolution off.`
            : ''
        }
        confirmLabel="Import world"
        busy={busy}
        onConfirm={() => void handleConfirmImport()}
        onCancel={() => {
          if (importUri) {
            void cleanupPickedArchive({ text: '', name: '', size: 0, uri: importUri });
          }
          setImportPreview(null);
          setImportText(null);
          setImportUri(null);
        }}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="Delete this world?"
        message={`“${deleteTarget?.name ?? ''}” and its configuration will be removed from this device. This cannot be undone.`}
        confirmLabel="Delete world"
        destructive
        busy={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </Screen>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  footnote: {
    marginTop: spacing.xxl,
    lineHeight: 16,
  },
  errorBlock: {
    gap: spacing.lg,
    alignItems: 'flex-start',
  },
});
