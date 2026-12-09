import Feather from '@expo/vector-icons/Feather';
import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/components/feedback/Toast';
import { Screen } from '@/components/layout/Screen';
import { AppText } from '@/components/primitives/Text';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { SliderField } from '@/components/primitives/SliderField';
import { SwitchRow } from '@/components/primitives/SwitchRow';
import { GRAPHICS_PROFILES } from '@/domain/settings';
import { countWorlds } from '@/database/repositories/worldsRepository';
import {
  OFFLINE_MAX_HOURS,
  OFFLINE_RATES,
  type OfflineMaxHours,
  type OfflineRateId,
} from '@/domain/progression/types';
import {
  cleanupPickedArchive,
  pickArchive,
  shareWorldArchive,
} from '@/services/archiveFileService';
import {
  exportLibraryArchive,
  inspectLibraryArchive,
  restoreLibraryArchive,
  type LibraryArchivePreview,
} from '@/services/worldArchiveService';
import {
  clearObservationStorage,
  clearTemporaryStorage,
  readStorageUsage,
  type StorageUsage,
} from '@/services/storageService';
import { APP_NAME, APP_TAGLINE } from '@/constants/app';
import type { IconName } from '@/components/primitives/types';
import { haptics } from '@/services/haptics';
import { useAppStore } from '@/store/appStore';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, spacing } from '@/theme';

export function SettingsScreen() {
  const router = useRouter();
  const toast = useToast();
  const settings = useAppStore((state) => state.settings);
  const setFlag = useAppStore((state) => state.setFlag);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const removeAllWorlds = useWorldsStore((state) => state.removeAll);
  const loadWorlds = useWorldsStore((state) => state.load);

  const [worldCount, setWorldCount] = useState<number | null>(null);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{
    text: string;
    uri: string;
    preview: LibraryArchivePreview;
  } | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [confirmObservations, setConfirmObservations] = useState(false);
  const [busy, setBusy] = useState(false);
  const [observationBusy, setObservationBusy] = useState(false);

  const version = Constants.expoConfig?.version ?? '0.1.0';

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([countWorlds(), readStorageUsage()])
        .then(([count, storage]) => {
          if (active) {
            setWorldCount(count);
            setUsage(storage);
          }
        })
        .catch(() => {
          if (active) {
            setWorldCount(null);
            setUsage(null);
          }
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const refreshStorage = async () => {
    try {
      setUsage(await readStorageUsage());
      setWorldCount(await countWorlds());
    } catch {
      setUsage(null);
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    try {
      const archive = await exportLibraryArchive();
      await shareWorldArchive(archive, 'microverse-library-backup');
      toast.show(
        (archive.failed ?? 0) > 0
          ? `${archive.worlds.length} worlds backed up, ${archive.failed ?? 0} could not be included`
          : `${archive.worlds.length} worlds backed up`,
      );
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'The backup could not be created.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async () => {
    setBackupBusy(true);
    let picked: Awaited<ReturnType<typeof pickArchive>> = null;
    try {
      picked = await pickArchive();
      if (!picked) {
        return;
      }
      const preview = inspectLibraryArchive(picked.text);
      setRestorePreview({ text: picked.text, uri: picked.uri, preview });
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'The backup could not be read.');
      if (picked) {
        await cleanupPickedArchive(picked);
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview) {
      return;
    }
    setBackupBusy(true);
    try {
      const result = await restoreLibraryArchive(restorePreview.text);
      await loadWorlds({ force: true });
      await refreshStorage();
      haptics.success();
      const skipped = result.failed + result.skipped.length;
      toast.show(
        skipped > 0
          ? `${result.imported.length} worlds restored, ${skipped} skipped`
          : `${result.imported.length} worlds restored`,
      );
      await cleanupPickedArchive({
        text: '',
        name: '',
        size: 0,
        uri: restorePreview.uri,
      });
      setRestorePreview(null);
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'The backup could not be restored.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleClearTemporary = async () => {
    try {
      const bytes = await clearTemporaryStorage();
      await refreshStorage();
      toast.show(
        bytes > 0 ? `${formatBytes(bytes)} of temporary files cleared` : 'No temporary files to clear',
      );
    } catch {
      toast.show('Temporary files could not be cleared.');
    }
  };

  const handleClearObservations = async () => {
    setObservationBusy(true);
    try {
      const segments = await clearObservationStorage();
      await refreshStorage();
      setConfirmObservations(false);
      toast.show(
        segments > 0
          ? 'Observation history cleared; worlds and snapshots were not modified'
          : 'No observation history to clear',
      );
    } catch {
      toast.show('Observation history could not be cleared.');
    } finally {
      setObservationBusy(false);
    }
  };

  const handleDeleteAll = async () => {
    setBusy(true);
    try {
      const deleted = await removeAllWorlds();
      setWorldCount(0);
      setConfirmVisible(false);
      haptics.warn();
      toast.show(deleted === 1 ? '1 world deleted' : `${deleted} worlds deleted`);
    } catch {
      toast.show('Your worlds could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <AppText variant="title">Settings</AppText>
        <AppText variant="secondary">Preferences and the data stored on this device.</AppText>
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Appearance</AppText>
        <SwitchRow
          title="Reduced motion"
          description="Stops water, weather and foliage motion and shortens interface transitions. Simulation speed is unchanged."
          value={settings.reducedMotion}
          onValueChange={(value) => {
            void setFlag('reducedMotion', value).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Show world information in immersive mode"
          description="Keeps the world name, simulated time and weather visible while you observe."
          value={settings.immersiveShowInfo}
          onValueChange={(value) => {
            void updateSettings({ immersiveShowInfo: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Graphics and performance</AppText>
        <SegmentedControl
          accessibilityLabel="Graphics quality"
          value={settings.graphicsProfile}
          options={GRAPHICS_PROFILES.map((profile) => ({
            value: profile.id,
            label: profile.label,
          }))}
          onChange={(profile) => {
            void updateSettings({ graphicsProfile: profile }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <AppText variant="secondary">
          {GRAPHICS_PROFILES.find((profile) => profile.id === settings.graphicsProfile)
            ?.description ?? 'Visual workload only. Ecology is identical at every profile.'}
        </AppText>
        <SwitchRow
          title="Weather effects"
          description="Rain and snow particles. Weather itself always follows the simulation."
          value={settings.weatherEffects}
          onValueChange={(value) => {
            void updateSettings({ weatherEffects: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Water surface motion"
          description="A subtle shimmer over surface water. It does not model water flow."
          value={settings.waterAnimation}
          onValueChange={(value) => {
            void updateSettings({ waterAnimation: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Contact shadows"
          description="Soft grounding shadows under plants. Turning this off can help older devices."
          value={settings.contactShadows}
          onValueChange={(value) => {
            void updateSettings({ contactShadows: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Extra terrain detail"
          description="Ground texture, cliff strata and water depth shading. Turn off for maximum performance."
          value={settings.foliageMovement}
          onValueChange={(value) => {
            void updateSettings({ foliageMovement: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Audio</AppText>
        <SwitchRow
          title="Ambient soundscapes"
          description="A quiet loop for each biome, generated for Microverse and stored on this device."
          value={settings.ambientAudioEnabled}
          onValueChange={(value) => {
            void updateSettings({ ambientAudioEnabled: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SliderField
          label="Master volume"
          value={Math.round(settings.masterVolume * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(value) => {
            void updateSettings({ masterVolume: value / 100 }).catch(() => undefined);
          }}
        />
        <SliderField
          label="Environment volume"
          value={Math.round(settings.ambientVolume * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(value) => {
            void updateSettings({ ambientVolume: value / 100 }).catch(() => undefined);
          }}
        />
        <SliderField
          label="Weather volume"
          value={Math.round(settings.weatherVolume * 100)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(value) => {
            void updateSettings({ weatherVolume: value / 100 }).catch(() => undefined);
          }}
        />
        <AppText variant="secondary">
          Audio plays only while World Studio is open. It pauses when Microverse is in the
          background and never uses the network.
        </AppText>
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Interaction</AppText>
        <SwitchRow
          title="Haptic feedback"
          description="Selection and confirmation feedback. Turning this off stops all app-generated haptics."
          value={settings.hapticsEnabled}
          onValueChange={(value) => {
            void setFlag('hapticsEnabled', value)
              .then(() => {
                if (value) {
                  haptics.tap();
                }
              })
              .catch(() => {
                toast.show('That preference could not be saved.');
              });
          }}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Offline evolution</AppText>
        <AppText variant="secondary">
          Defaults for new worlds. Each world can override them in World Studio. Evolution runs
          only while the app is open and a world is opened; there is no background service.
        </AppText>
        <SwitchRow
          title="Enable offline evolution"
          description="New worlds inherit this setting. Existing worlds keep their saved policy."
          value={settings.offlineDefaultEnabled}
          onValueChange={(value) => {
            void updateSettings({ offlineDefaultEnabled: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <AppText variant="caption" tone={colors.textSecondary}>
          Evolution rate
        </AppText>
        {(Object.keys(OFFLINE_RATES) as OfflineRateId[]).map((rate) => (
          <ChoiceRow
            key={rate}
            label={OFFLINE_RATES[rate].label}
            description={OFFLINE_RATES[rate].description}
            selected={settings.offlineDefaultRate === rate}
            onPress={() => {
              void updateSettings({ offlineDefaultRate: rate }).catch(() => {
                toast.show('That preference could not be saved.');
              });
            }}
          />
        ))}
        <AppText variant="caption" tone={colors.textSecondary}>
          Maximum elapsed time
        </AppText>
        <View style={styles.choiceRow}>
          {OFFLINE_MAX_HOURS.map((hours: OfflineMaxHours) => (
            <ChoiceRow
              key={hours}
              compact
              label={`${hours} h`}
              selected={settings.offlineDefaultMaxHours === hours}
              onPress={() => {
                void updateSettings({ offlineDefaultMaxHours: hours }).catch(() => {
                  toast.show('That preference could not be saved.');
                });
              }}
            />
          ))}
        </View>
        <SwitchRow
          title="Allow while manually paused"
          description="By default, a world you paused does not evolve while closed."
          value={settings.offlineAllowPaused}
          onValueChange={(value) => {
            void updateSettings({ offlineAllowPaused: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Create a safety snapshot before major evolution"
          description="Applies when more than one simulated day is pending, subject to snapshot storage limits."
          value={settings.offlineSafetySnapshots}
          onValueChange={(value) => {
            void updateSettings({ offlineSafetySnapshots: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
        <SwitchRow
          title="Show returning-world summaries"
          description="Summaries use actual births, deaths, growth and water changes from the run."
          value={settings.offlineShowSummaries}
          onValueChange={(value) => {
            void updateSettings({ offlineShowSummaries: value }).catch(() => {
              toast.show('That preference could not be saved.');
            });
          }}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Storage and backups</AppText>
        <View style={styles.table}>
          <InfoRow label="Worlds" value={usage ? String(usage.worldCount) : '—'} />
          <Divider />
          <InfoRow
            label="Manual snapshots"
            value={usage ? String(usage.manualSnapshotCount) : '—'}
          />
          <Divider />
          <InfoRow label="Database" value={usage ? formatBytes(usage.databaseBytes) : '—'} />
          <Divider />
          <InfoRow label="Snapshot payloads" value={usage ? formatBytes(usage.snapshotBytes) : '—'} />
          <Divider />
          <InfoRow
            label="Temporary archives"
            value={usage ? formatBytes(usage.temporaryBytes) : '—'}
          />
          <Divider />
          <InfoRow
            label="Observation samples"
            value={usage ? String(usage.analyticsSampleCount) : '—'}
          />
          <Divider />
          <InfoRow
            label="Observation storage (estimated)"
            value={usage ? formatBytes(usage.analyticsEstimatedBytes) : '—'}
          />
        </View>
        <AppText variant="caption" tone={colors.textSecondary}>
          Observation history keeps six-hour samples for 30 simulated days and daily aggregates for
          365 days. Retention never deletes manual snapshots. The storage estimate excludes SQLite
          page overhead.
        </AppText>
        <ActionRow
          label="Export library backup"
          description="Portable local file containing every generated world and its complete state."
          icon="share-2"
          disabled={backupBusy || (usage?.worldCount ?? 0) === 0}
          onPress={() => void handleExportBackup()}
        />
        <ActionRow
          label="Restore library backup"
          description="Validated worlds are added alongside existing worlds. Nothing is overwritten."
          icon="download"
          disabled={backupBusy}
          onPress={() => void handleRestoreBackup()}
        />
        <ActionRow
          label="Clear temporary files"
          description="Only regenerable export, import and photo staging files are removed. Worlds and snapshots stay intact."
          icon="trash-2"
          disabled={(usage?.temporaryBytes ?? 0) === 0}
          onPress={() => void handleClearTemporary()}
        />
        <ActionRow
          label="Clear all observation history"
          description="Removes recorded samples, daily aggregates and event timelines. Worlds, terrain, living organisms and manual snapshots are not modified."
          icon="activity"
          destructive
          disabled={(usage?.analyticsEstimatedBytes ?? 0) === 0 || observationBusy}
          onPress={() => setConfirmObservations(true)}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Application</AppText>
        <View style={styles.table}>
          <InfoRow label="Name" value={APP_NAME} />
          <Divider />
          <InfoRow label="Version" value={`v${version}`} />
          <Divider />
          <InfoRow label="Worlds stored" value={worldCount === null ? '—' : String(worldCount)} />
        </View>
        <AppText variant="secondary" style={styles.paragraph}>
          {APP_TAGLINE} {APP_NAME} runs entirely on this device: no account, no analytics and
          no network connection required.
        </AppText>
        <Divider />
        <ActionRow
          label="Revisit the introduction"
          description="See the three opening screens again."
          icon="chevron-right"
          onPress={() =>
            router.push({ pathname: '/onboarding', params: { replay: '1' } })
          }
        />
      </View>

      <View style={styles.section}>
        <AppText variant="caption">Local data</AppText>
        <AppText variant="secondary">
          Worlds, snapshots and recovery points live in a local SQLite database. Authoritative
          world data is never treated as disposable cache.
        </AppText>
        <Divider />
        <ActionRow
          label="Delete all worlds"
          description={
            worldCount === 0
              ? 'There are no worlds on this device.'
              : 'Removes every world configuration stored on this device.'
          }
          icon="trash-2"
          destructive
          disabled={worldCount === 0 || busy}
          onPress={() => setConfirmVisible(true)}
        />
      </View>

      <ConfirmDialog
        visible={restorePreview !== null}
        title="Restore library backup?"
        message={
          restorePreview
            ? `${restorePreview.preview.compatibleCount} of ${restorePreview.preview.worldCount} worlds are compatible (${formatBytes(restorePreview.preview.bytes)}).${restorePreview.preview.failed > 0 ? `\n${restorePreview.preview.failed} worlds were already excluded when this backup was created.` : ''}\n\nThey will be added as new paused worlds alongside your existing library. Nothing is overwritten.`
            : ''
        }
        confirmLabel="Restore worlds"
        busy={backupBusy}
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => {
          if (restorePreview) {
            void cleanupPickedArchive({
              text: '',
              name: '',
              size: 0,
              uri: restorePreview.uri,
            });
          }
          setRestorePreview(null);
        }}
      />

      <ConfirmDialog
        visible={confirmObservations}
        title="Clear all observation history?"
        message={
          usage
            ? `${usage.analyticsSampleCount} recorded samples and their daily aggregates will be removed from every world. Worlds, terrain, organisms, simulation clocks and manual snapshots are unchanged. Deleted observations cannot be recovered.`
            : 'Recorded observations will be removed from every world. Worlds and manual snapshots are unchanged.'
        }
        confirmLabel="Clear observations"
        destructive
        busy={observationBusy}
        onConfirm={() => void handleClearObservations()}
        onCancel={() => setConfirmObservations(false)}
      />

      <ConfirmDialog
        visible={confirmVisible}
        title="Delete all worlds?"
        message={`This removes ${worldCount ?? 0} world ${
          worldCount === 1 ? 'configuration' : 'configurations'
        } from this device. It cannot be undone.`}
        confirmLabel="Delete everything"
        destructive
        busy={busy}
        onConfirm={() => void handleDeleteAll()}
        onCancel={() => setConfirmVisible(false)}
      />
    </Screen>
  );
}

function ChoiceRow({
  label,
  description,
  selected,
  compact = false,
  onPress,
}: {
  label: string;
  description?: string;
  selected: boolean;
  compact?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, compact && styles.choiceCompact, selected && styles.choiceSelected]}
    >
      <AppText variant="body" tone={selected ? colors.textInverse : undefined}>
        {label}
      </AppText>
      {description ? (
        <AppText variant="caption" tone={selected ? colors.textInverse : colors.textSecondary}>
          {description}
        </AppText>
      ) : null}
    </Pressable>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Divider() {
  return <View style={styles.divider} />;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="body" style={styles.rowGrow}>
        {label}
      </AppText>
      <AppText variant="mono" tone={colors.textSecondary}>
        {value}
      </AppText>
    </View>
  );
}

interface ActionRowProps {
  label: string;
  description?: string;
  icon: IconName;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

function ActionRow({ label, description, icon, onPress, destructive = false, disabled = false }: ActionRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        styles.actionRow,
        pressed && !disabled && styles.rowPressed,
        disabled && styles.rowDisabled,
      ]}
    >
      <View style={styles.rowGrow}>
        <AppText variant="body" tone={destructive ? colors.danger : undefined}>
          {label}
        </AppText>
        {description ? (
          <AppText variant="secondary" style={styles.rowDescription}>
            {description}
          </AppText>
        ) : null}
      </View>
      <Feather
        name={icon}
        size={16}
        color={destructive ? colors.danger : colors.textSecondary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
  },
  section: {
    gap: spacing.sm,
  },
  table: {
    marginTop: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.sm,
  },
  actionRow: {
    minHeight: 56,
  },
  rowGrow: {
    flex: 1,
    gap: 2,
  },
  rowDescription: {
    maxWidth: 300,
  },
  rowPressed: {
    backgroundColor: colors.pressed,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  paragraph: {
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  choiceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  choice: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
  },
  choiceCompact: {
    minWidth: 64,
    alignItems: 'center',
    flexGrow: 1,
  },
  choiceSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
});
