import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, StyleSheet, View } from 'react-native';

import { ActionSheet, type ActionSheetItem } from '@/components/feedback/ActionSheet';
import { EmptyState } from '@/components/feedback/EmptyState';
import { InlineError } from '@/components/feedback/InlineError';
import { PromptDialog } from '@/components/feedback/PromptDialog';
import { useToast } from '@/components/feedback/Toast';
import { Screen } from '@/components/layout/Screen';
import { IconButton } from '@/components/primitives/IconButton';
import { AppText } from '@/components/primitives/Text';
import { SIMULATION_START_TICK } from '@/domain/simulation/constants';
import type { PhotoFrameId } from '@/domain/photography';
import { TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import { getBiome, isBiomeId } from '@/domain/biomes';
import { positionalSeason } from '@/domain/environment/seasons';
import { BRUSHES, type BrushSizeId } from '@/domain/terrain/constants';
import type { VegetationSpeciesId } from '@/domain/vegetation/types';
import type { OrganismSpeciesId } from '@/domain/organisms/types';
import { WORLD_NAME_MAX_LENGTH } from '@/domain/world/constants';
import { formatDaylightPhase, formatSimulatedTime, simulatedTimeOf } from '@/engine/simulation/clock';
import { TERRAIN_TOOLS, type TerrainToolId } from '@/engine/terrain/commands';
import { GoalBanner } from '@/features/world-studio/goal/GoalBanner';
import { GoalSummaryDialog } from '@/features/world-studio/goal/GoalSummaryDialog';
import { useWorldGoal } from '@/features/world-studio/goal/useWorldGoal';
import { GuideCard } from '@/features/world-studio/guide/GuideCard';
import { useWorldGuide } from '@/features/world-studio/guide/useWorldGuide';
import { InspectionPanel } from '@/features/world-studio/inspection/InspectionPanel';
import {
  OfflineEvolutionOverlay,
  WorldOfflinePanel,
} from '@/features/offline-evolution/OfflineEvolutionOverlay';
import { SnapshotPanel } from '@/features/world-studio/snapshots/SnapshotPanel';
import {
  createSafetySnapshot,
  listRecoveryCheckpoints,
  listWorldSnapshots,
  restoreWorldSnapshot,
} from '@/services/worldSnapshotService';
import type { SnapshotMetadata } from '@/domain/snapshots/types';
import { exportWorldArchive } from '@/services/worldArchiveService';
import { shareWorldArchive } from '@/services/archiveFileService';
import { EnvironmentPanel } from '@/features/world-studio/simulation/EnvironmentPanel';
import { SimulationBar } from '@/features/world-studio/simulation/SimulationBar';
import { weatherLabelOf } from '@/features/world-studio/simulation/labels';
import {
  OrganismBar,
  type OrganismMode,
} from '@/features/world-studio/tools/OrganismBar';
import { Toolbar } from '@/features/world-studio/tools/Toolbar';
import { VegetationBar, type VegetationMode } from '@/features/world-studio/tools/VegetationBar';
import { useStudioWorld } from '@/features/world-studio/useStudioWorld';
import { StudioEvents } from '@/features/world-studio/StudioEvents';
import { TerrainCanvas, type TerrainCanvasHandle } from '@/rendering/TerrainCanvas';
import type { TerrainOverlayId } from '@/rendering/environment/overlay';
import { ImmersiveChrome, PhotographyChrome } from '@/features/world-studio/immersion/StudioModes';
import { resolveRenderQuality } from '@/domain/settings';
import { saveCapturedPhoto } from '@/services/photographyService';
import {
  setWorldAmbience,
  startAudioLifecycle,
  stopWorldAmbience,
} from '@/services/audio/ambience';
import { isRainCondition } from '@/domain/environment/types';
import { useAppStore } from '@/store/appStore';
import { haptics } from '@/services/haptics';
import type { SaveStatus } from '@/services/worldPersistenceService';
import { useWorldsStore } from '@/store/worldsStore';
import { colors, radius, spacing } from '@/theme';
import { formatDimensions } from '@/utils/format';

/**
 * World Studio.
 *
 * The terrain canvas owns the screen; controls float over it and the toolbar
 * sits at the bottom edge. Everything the interface reports about the world
 * comes from stored terrain or an in-flight autosave — there is no simulated
 * measurement anywhere on this screen.
 */
/** Route entry: remounts the workspace per world so studio state is fresh. */
export function WorldStudioScreen({
  worldId,
  initialOverlay,
  initialFocus,
}: {
  worldId: string | undefined;
  initialOverlay?: TerrainOverlayId;
  initialFocus?: { x: number; y: number };
}) {
  return (
    <StudioWorkspace
      key={worldId ?? 'missing'}
      worldId={worldId}
      initialOverlay={initialOverlay}
      initialFocus={initialFocus}
    />
  );
}

function StudioWorkspace({
  worldId,
  initialOverlay,
  initialFocus,
}: {
  worldId: string | undefined;
  initialOverlay?: TerrainOverlayId;
  initialFocus?: { x: number; y: number };
}) {
  const router = useRouter();
  const toast = useToast();
  const markOpened = useWorldsStore((store) => store.markOpened);
  const duplicateWorld = useWorldsStore((store) => store.duplicate);
  const renameWorld = useWorldsStore((store) => store.rename);
  const settings = useAppStore((store) => store.settings);
  const quality = useMemo(() => resolveRenderQuality(settings), [settings]);

  const [tool, setTool] = useState<TerrainToolId>('navigate');
  const [brush, setBrush] = useState<BrushSizeId>('single');
  const [plantMode, setPlantMode] = useState<VegetationMode | null>(null);
  const [organismMode, setOrganismMode] = useState<OrganismMode | null>(null);
  const [species, setSpecies] = useState<VegetationSpeciesId>('grass');
  const [organismSpecies, setOrganismSpecies] =
    useState<OrganismSpeciesId>('earthworm');
  const [organismCount, setOrganismCount] = useState(3);
  const [followOrganismId, setFollowOrganismId] = useState<number | null>(null);
  const studio = useStudioWorld(worldId, tool, brush);
  const canvasRef = useRef<TerrainCanvasHandle | null>(null);
  const openedWorldId = useRef<string | null>(null);
  const initialFocusApplied = useRef(false);

  const [environmentOpen, setEnvironmentOpen] = useState(false);
  const [overlay, setOverlay] = useState<TerrainOverlayId>(initialOverlay ?? 'normal');
  const [immersive, setImmersive] = useState(false);
  const [photoMode, setPhotoMode] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [photoFrame, setPhotoFrame] = useState<PhotoFrameId>('full');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [localName, setLocalName] = useState<string | null>(null);

  const world = studio.world;
  const simulation = studio.simulation;
  const inspectedOrganismId = studio.inspection?.organisms[0]?.id ?? null;
  const goal = useWorldGoal(
    world?.goal ?? null,
    studio.completedGoal,
    simulation?.tick ?? null,
    studio.vegetation,
    studio.organisms,
  );
  const guide = useWorldGuide({
    worldId: world?.id ?? null,
    ready: studio.status === 'ready',
    livingPlants: studio.vegetation?.stats.living ?? 0,
    livingAnimals: studio.organisms?.stats.living ?? 0,
    elapsedTicks: simulation ? Math.max(0, simulation.tick - SIMULATION_START_TICK) : 0,
  });
  const simulatedTime = simulation
    ? simulatedTimeOf(simulation.tick, TEMPERATE_FOREST_SIMULATION)
    : null;
  const seasonLabel =
    simulation?.environment && world && isBiomeId(world.biomeId)
      ? (() => {
          const profile = getBiome(world.biomeId).environment;
          const position = positionalSeason(
            { yearDays: profile.yearDays, seasons: profile.seasons },
            simulation.tick,
            simulation.environment?.seasonsEnabled ?? true,
          );
          return `${position.season.label} · Year ${position.year}`;
        })()
      : null;

  useEffect(() => {
    if (world && openedWorldId.current !== world.id) {
      openedWorldId.current = world.id;
      void markOpened(world.id).catch(() => undefined);
    }
  }, [markOpened, world]);

  // Audio is observation-only. It follows the saved preferences and stops when
  // the screen closes; no layer is tied to a simulation tick.
  useEffect(() => {
    const stopLifecycle = startAudioLifecycle();
    return stopLifecycle;
  }, []);

  useEffect(() => {
    if (!world) {
      return undefined;
    }
    setWorldAmbience({
      biomeId: world.biomeId,
      rainIntensity: 0,
    });
    return () => stopWorldAmbience();
  }, [world]);

  const rainIntensity =
    simulation && isRainCondition(simulation.weather) ? simulation.rainfallIntensity : 0;

  useEffect(() => {
    if (!world) {
      return;
    }
    setWorldAmbience({ biomeId: world.biomeId, rainIntensity });
  }, [rainIntensity, world]);

  const displayName = localName ?? world?.name ?? 'World';

  const capturePhoto = useCallback(async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const base64 = await canvasRef.current?.capturePng(photoFrame);
      if (!base64) {
        toast.show('The world image could not be captured.');
        return;
      }
      const photo = await saveCapturedPhoto(base64, displayName, Date.now());
      haptics.success();
      toast.show(
        photo.shared ? 'Photo ready to save or share' : 'Photo saved to app storage',
      );
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'This photo could not be saved.');
    } finally {
      setCapturing(false);
    }
  }, [capturing, displayName, photoFrame, toast]);

  // Observation links open Studio with an overlay and, where recorded, the
  // affected tile centered. This is read-only navigation; it does not edit.
  useEffect(() => {
    if (
      studio.status !== 'ready' ||
      !initialFocus ||
      initialFocusApplied.current ||
      !studio.grid
    ) {
      return;
    }
    const timer = setTimeout(() => {
      initialFocusApplied.current = true;
      canvasRef.current?.focusTile(initialFocus.x, initialFocus.y);
      studio.select(initialFocus);
    }, 240);
    return () => clearTimeout(timer);
  }, [initialFocus, studio]);

  // Following also keeps the inspector on the organism as it moves.
  useEffect(() => {
    if (followOrganismId === null || !studio.organisms) {
      return;
    }
    const followed = studio.organisms.entities.find(
      (entity) => entity.id === followOrganismId,
    );
    if (
      followed &&
      (studio.selected?.x !== followed.x || studio.selected?.y !== followed.y)
    ) {
      studio.select({ x: followed.x, y: followed.y });
    }
  }, [followOrganismId, studio]);

  const goBack = useCallback(() => {
    const leave = () => {
      if (router.canGoBack()) {
        router.back();
        return;
      }
      router.replace('/worlds');
    };
    void studio.flush().then((saved) => {
      if (saved) {
        leave();
      } else {
        Alert.alert('World could not be saved', 'Leaving discards unsaved changes.', [
          { text: 'Stay here', style: 'cancel' },
          { text: 'Leave anyway', style: 'destructive', onPress: leave },
        ]);
      }
    });
  }, [router, studio]);

  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (photoMode) {
        setPhotoMode(false);
      } else if (immersive) {
        setImmersive(false);
      } else {
        goBack();
      }
      return true;
    });
    return () => back.remove();
  }, [goBack, immersive, photoMode]));

  const handleRename = async (value: string) => {
    if (!world) {
      return;
    }
    setRenamingBusy(true);
    setRenameError(null);
    try {
      const renamed = await renameWorld(world.id, value);
      setLocalName(renamed.name);
      setRenaming(false);
      haptics.tap();
      toast.show('World renamed');
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : 'That name could not be saved.');
    } finally {
      setRenamingBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!world) {
      return;
    }
    try {
      // Persist the latest simulation revision before copying from storage.
      await studio.flush();
      const copy = await duplicateWorld(world.id);
      haptics.success();
      toast.show(`“${copy.name}” created with this terrain, environment and vegetation`);
    } catch {
      toast.show('That world could not be duplicated.');
    }
  };

  const handleExportWorld = async () => {
    if (!world || exporting) {
      return;
    }
    setExporting(true);
    try {
      await studio.flush();
      const archive = await exportWorldArchive(world.id);
      await shareWorldArchive(archive, world.name);
      toast.show('World archive ready');
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'This world could not be exported.');
    } finally {
      setExporting(false);
    }
  };

  const menuItems: ActionSheetItem[] = [
    {
      label: 'Reset camera',
      icon: 'maximize',
      onPress: () => canvasRef.current?.reset(),
    },
    {
      label: 'Offline evolution',
      icon: 'clock',
      onPress: () => setOfflineOpen(true),
    },
    {
      label: 'Recent events',
      icon: 'list',
      onPress: () => setEventsOpen(true),
    },
    {
      label: 'Observatory',
      icon: 'activity',
      onPress: () => {
        void studio.flush().then(() => {
          router.push(`/observatory/${world?.id ?? worldId}` as unknown as Href);
        });
      },
    },
    {
      label: 'Snapshots',
      icon: 'camera',
      onPress: () => setSnapshotsOpen(true),
    },
    {
      label: immersive ? 'Leave immersive mode' : 'Immersive observation',
      icon: 'eye',
      onPress: () => {
        setPhotoMode(false);
        setImmersive((current) => !current);
        setPlantMode(null);
        setOrganismMode(null);
        setFollowOrganismId(null);
      },
    },
    {
      label: 'Photography mode',
      icon: 'aperture',
      onPress: () => {
        setImmersive(false);
        setPhotoMode(true);
        setPlantMode(null);
        setOrganismMode(null);
        setFollowOrganismId(null);
        setEnvironmentOpen(false);
      },
    },
    {
      label: exporting ? 'Exporting world…' : 'Export world',
      icon: 'share-2',
      onPress: () => void handleExportWorld(),
    },
    {
      label: 'Rename world',
      icon: 'edit-3',
      onPress: () => {
        setRenameError(null);
        setRenaming(true);
      },
    },
    { label: 'Duplicate world', icon: 'copy', onPress: () => void handleDuplicate() },
  ];

  const chromeHidden = immersive || photoMode;
  const subtitle = world
    ? `${getBiome(world.biomeId).name} · ${formatDimensions(world.width, world.height)} · seed ${world.seed}`
    : '';

  return (
    <Screen padded={false} edges={['top', 'left', 'right', 'bottom']}>
      {!chromeHidden ? (
      <View style={styles.header}>
        <IconButton icon="chevron-left" accessibilityLabel="Back to worlds" onPress={goBack} />
        <View style={styles.headerCopy}>
          <AppText variant="heading" numberOfLines={1}>
            {displayName}
          </AppText>
          <AppText variant="caption" tone={colors.textSecondary} numberOfLines={1}>
            {subtitle}
          </AppText>
          {simulation && simulatedTime ? (
            <AppText variant="caption" tone={colors.sun} numberOfLines={1}>
              {formatSimulatedTime(simulatedTime)} · {formatDaylightPhase(simulatedTime.phase)} ·{' '}
              {seasonLabel ? `${seasonLabel} · ` : ''}
              {weatherLabelOf(simulation.weather)} · {simulation.temperature.toFixed(1)} °C
            </AppText>
          ) : null}
        </View>
        <SaveStatusBadge status={studio.saveStatus} />
        <IconButton
          icon="more-horizontal"
          accessibilityLabel="World menu"
          onPress={() => setMenuOpen(true)}
        />
      </View>
      ) : null}

      {!chromeHidden && studio.status === 'ready' && simulation ? (
        <SimulationBar
          simulation={simulation}
          effectiveSpeed={studio.effectiveSpeed}
          environmentOpen={environmentOpen}
          onTogglePlay={studio.togglePlay}
          onStep={studio.stepOnce}
          onCommand={studio.runCommand}
          onOpenEnvironment={() => setEnvironmentOpen((open) => !open)}
        />
      ) : null}
      {!chromeHidden && studio.status === 'ready' && goal.view ? (
        <GoalBanner view={goal.view} />
      ) : null}
      {studio.saveError ? (
        <View style={styles.simulationError}>
          <InlineError message={studio.saveError} />
        </View>
      ) : null}
      {studio.simulationError ? (
        <View style={styles.simulationError}>
          <InlineError message={studio.simulationError} />
        </View>
      ) : null}

      <View style={styles.body}>
        {studio.status === 'ready' && studio.grid ? (
          <>
            <View style={styles.canvasWrap}>
              <TerrainCanvas
                photoFrame={photoMode ? photoFrame : undefined}
                grid={studio.grid}
                renderVersion={studio.renderVersion}
                tool={plantMode || organismMode ? 'navigate' : tool}
                brush={brush}
                editing={
                  !chromeHidden && (plantMode !== null || organismMode !== null)
                }
                quality={quality}
                reducedMotion={settings.reducedMotion}
                chromeHidden={chromeHidden}
                vegetation={studio.vegetation}
                vegetationRevision={studio.vegetation?.revision ?? 0}
                organisms={studio.organisms}
                organismsRevision={studio.organisms?.revision ?? 0}
                followOrganismId={followOrganismId}
                selectedOrganismId={inspectedOrganismId}
                onCancelFollow={() => setFollowOrganismId(null)}
                simulation={simulation}
                overlay={overlay}
                overlayOrganismSpecies={organismSpecies}
                selected={studio.selected}
                onSelect={(tile) => {
                  studio.select(tile);
                }}
                onPaint={(tile) => {
                  if (organismMode === 'introduce') {
                    studio.introduceOrganisms(tile, organismSpecies, organismCount);
                  } else if (organismMode === 'remove') {
                    studio.removeOrganisms(tile);
                  } else if (plantMode === 'plant') {
                    studio.plantVegetation(tile, species);
                  } else if (plantMode === 'remove') {
                    studio.removeVegetation(tile);
                  } else {
                    if (tool !== 'navigate') {
                      guide.markPainted();
                    }
                    studio.paint(tile);
                  }
                }}
                canvasRef={canvasRef}
              />

              {!chromeHidden ? (
              <View style={styles.floatingControls}>
                <IconButton
                  icon="plus"
                  accessibilityLabel="Zoom in"
                  onPress={() => {
                    setFollowOrganismId(null);
                    canvasRef.current?.zoomBy(1.25);
                  }}
                  style={styles.floatingButton}
                />
                <IconButton
                  icon="minus"
                  accessibilityLabel="Zoom out"
                  onPress={() => {
                    setFollowOrganismId(null);
                    canvasRef.current?.zoomBy(0.8);
                  }}
                  style={styles.floatingButton}
                />
                <IconButton
                  icon="maximize"
                  accessibilityLabel="Reset camera to fit the world"
                  onPress={() => {
                    setFollowOrganismId(null);
                    canvasRef.current?.reset();
                  }}
                  style={styles.floatingButton}
                />
              </View>
              ) : null}

              {!chromeHidden && guide.visible ? (
                <GuideCard
                  steps={guide.steps}
                  completed={guide.completed}
                  total={guide.total}
                  allDone={guide.allDone}
                  nextHint={guide.nextHint}
                  onDismiss={guide.dismiss}
                />
              ) : null}

              {!chromeHidden ? (
              <View style={styles.hint} pointerEvents="none">
                <AppText variant="caption" tone={colors.textSecondary}>
                  {organismMode
                    ? `${organismMode === 'introduce' ? 'Introducing' : 'Removing'} organisms · tap or drag a compatible tile`
                    : plantMode
                    ? `${plantMode === 'plant' ? 'Planting' : 'Removing'} vegetation · brush ${BRUSHES[brush].label} · drag across the world`
                    : tool === 'navigate'
                      ? 'Drag to pan · pinch to zoom · tap a tile to inspect'
                      : `${TERRAIN_TOOLS[tool].label} · brush ${BRUSHES[brush].label} · drag to paint`                  }
                </AppText>
              </View>
              ) : null}
            </View>
          </>
        ) : (
          <StudioStatusPanel studio={studio} onBack={goBack} worldId={worldId} />
        )}

        {!chromeHidden && studio.status === 'ready' && simulation && world && environmentOpen ? (
          <EnvironmentPanel
            simulation={simulation}
            world={world}
            vegetation={studio.vegetation}
            organisms={studio.organisms}
            organismSpecies={organismSpecies}
            onOrganismSpeciesChange={setOrganismSpecies}
            overlay={overlay}
            onOverlayChange={setOverlay}
            onCommand={studio.runCommand}
            onBeforeEvent={async () => {
              if (!world) {
                return;
              }
              await studio.flush();
              await createSafetySnapshot(world.id, 'manual environmental event').catch(
                () => undefined,
              );
            }}
            onClose={() => setEnvironmentOpen(false)}
          />
        ) : null}
      </View>

      {studio.status === 'ready' && !chromeHidden ? (
        <>
          <InspectionPanel
            inspection={studio.inspection}
            simulation={simulation}
            onClose={() => {
              setFollowOrganismId(null);
              studio.select(null);
            }}
          />
          {organismMode ? (
            <OrganismBar
              species={organismSpecies}
              mode={organismMode}
              count={organismCount}
              stats={studio.organisms?.stats ?? null}
              notice={studio.organismNotice}
              reproductionEnabled={studio.organisms?.reproductionEnabled ?? true}
              selectedOrganismId={inspectedOrganismId}
              followActive={followOrganismId !== null}
              onSpeciesChange={setOrganismSpecies}
              onModeChange={setOrganismMode}
              onCountChange={setOrganismCount}
              onToggleFollow={() => {
                setFollowOrganismId((current) =>
                  current === null ? inspectedOrganismId : null,
                );
                haptics.select();
              }}
              onRemoveSelected={() => {
                if (inspectedOrganismId !== null) {
                  studio.removeOrganism(inspectedOrganismId);
                }
              }}
              onToggleReproduction={studio.toggleOrganismReproduction}
            />
          ) : null}
          {plantMode ? (
            <VegetationBar
              species={species}
              mode={plantMode}
              reproductionEnabled={studio.vegetation?.reproductionEnabled ?? true}
              stats={studio.vegetation?.stats ?? null}
              notice={studio.vegetationNotice}
              onSpeciesChange={setSpecies}
              onModeChange={setPlantMode}
              onToggleReproduction={studio.toggleReproduction}
            />
          ) : null}
          <Toolbar
            tool={tool}
            brush={brush}
            plantsActive={plantMode !== null}
            lifeActive={organismMode !== null}
            onPlantsPress={() => {
              setPlantMode((current) => (current ? null : 'plant'));
              setOrganismMode(null);
              setFollowOrganismId(null);
              setTool('navigate');
              haptics.select();
            }}
            onLifePress={() => {
              setOrganismMode((current) => (current ? null : 'introduce'));
              setPlantMode(null);
              setFollowOrganismId(null);
              setTool('navigate');
              haptics.select();
            }}
            onToolChange={(next) => {
              setTool(next);
              setPlantMode(null);
              setOrganismMode(null);
              setFollowOrganismId(null);
              haptics.select();
            }}
            onBrushChange={(next) => {
              setBrush(next);
              haptics.select();
            }}
          />
        </>
      ) : null}

      {immersive ? (
        <ImmersiveChrome
          worldName={displayName}
          timeLabel={
            simulation && simulatedTime
              ? `${formatSimulatedTime(simulatedTime)} · ${weatherLabelOf(simulation.weather)}`
              : null
          }
          showInfo={settings.immersiveShowInfo}
          onExit={() => setImmersive(false)}
        />
      ) : null}

      {photoMode ? (
        <PhotographyChrome
          busy={capturing}
          frame={photoFrame}
          onFrameChange={setPhotoFrame}
          onExit={() => setPhotoMode(false)}
          onCapture={() => void capturePhoto()}
        />
      ) : null}

      <OfflineEvolutionOverlay
        worldName={displayName}
        plan={studio.offlinePlan}
        progress={studio.offlineProgress}
        summary={studio.offlineSummary}
        warning={studio.offlineWarning}
        catchingUp={studio.status === 'catching-up' || studio.offlineActive}
        onCancel={studio.cancelOffline}
        onDismiss={studio.dismissOfflineSummary}
        onReviewSettings={() => {
          studio.dismissOfflineSummary();
          setOfflineOpen(true);
        }}
      />

      {offlineOpen && studio.progression ? (
        <WorldOfflinePanel
          key={studio.progression.enabled ? 'on' : 'off'}
          progression={studio.progression}
          onSave={studio.updateOfflinePolicy}
          onClose={() => setOfflineOpen(false)}
        />
      ) : null}

      {world ? (
        <SnapshotPanel
          worldId={world.id}
          visible={snapshotsOpen}
          onClose={() => setSnapshotsOpen(false)}
          beforeRestore={async () => {
            studio.runCommand({ type: 'Pause' });
            await studio.flush();
          }}
          onRestored={() => {
            setSnapshotsOpen(false);
            studio.retry();
          }}
        />
      ) : null}

      <GoalSummaryDialog summary={goal.summary} onClose={goal.dismissSummary} />
      <StudioEvents events={studio.events} visible={eventsOpen} onClose={() => setEventsOpen(false)} />

      <ActionSheet
        visible={menuOpen}
        title={displayName}
        subtitle="World menu"
        items={menuItems}
        onClose={() => setMenuOpen(false)}
      />

      <PromptDialog
        key={`rename-${world?.id ?? 'none'}`}
        visible={renaming}
        title="Rename world"
        label="World name"
        initialValue={displayName}
        error={renameError}
        maxLength={WORLD_NAME_MAX_LENGTH}
        busy={renamingBusy}
        onSubmit={(value) => void handleRename(value)}
        onCancel={() => {
          setRenameError(null);
          setRenaming(false);
        }}
      />
    </Screen>
  );
}

function SaveStatusBadge({ status }: { status: SaveStatus }) {
  const label =
    status === 'saved'
      ? 'Saved'
      : status === 'saving'
        ? 'Saving…'
        : status === 'unsaved'
          ? 'Unsaved changes'
          : 'Save failed';
  const tone =
    status === 'error' ? colors.danger : status === 'saved' ? colors.textSecondary : colors.sun;

  return (
    <View
      style={styles.saveBadge}
      accessible
      accessibilityLabel={`Save status: ${label}`}
    >
      <View style={[styles.saveDot, { backgroundColor: tone }]} />
      <AppText variant="caption" tone={tone} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function StudioStatusPanel({
  studio,
  onBack,
  worldId,
}: {
  studio: ReturnType<typeof useStudioWorld>;
  onBack: () => void;
  worldId: string | undefined;
}) {
  const toast = useToast();
  const [recoveryPoints, setRecoveryPoints] = useState<SnapshotMetadata[]>([]);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    if (!worldId || studio.status !== 'error') {
      return undefined;
    }
    let active = true;
    Promise.all([listRecoveryCheckpoints(worldId), listWorldSnapshots(worldId)])
      .then(([recovery, snapshots]) => {
        if (active) {
          setRecoveryPoints([...recovery, ...snapshots]);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [studio.status, worldId]);

  const recover = async () => {
    const point = recoveryPoints[0];
    if (!point) {
      return;
    }
    setRecovering(true);
    try {
      await restoreWorldSnapshot({ snapshotId: point.id, createSafety: false });
      haptics.success();
      toast.show('Recovered the latest valid point');
      studio.retry();
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'Recovery could not be completed.');
    } finally {
      setRecovering(false);
    }
  };
  if (studio.status === 'catching-up') {
    return (
      <View style={styles.statusPanel}>
        <ActivityIndicator color={colors.accent} />
        <AppText variant="heading">Your world has been evolving</AppText>
        <AppText variant="secondary" style={styles.statusCopy}>
          Running real simulation steps for the time this world was closed.
        </AppText>
      </View>
    );
  }

  if (studio.status === 'generating' || studio.status === 'loading') {
    const generating = studio.status === 'generating';
    return (
      <View style={styles.statusPanel}>
        <ActivityIndicator color={colors.accent} />
        <AppText variant="heading">{generating ? 'Generating terrain' : 'Opening world'}</AppText>
        <AppText variant="secondary" style={styles.statusCopy}>
          {generating
            ? 'Building elevation, water and soil from this world’s seed. This happens once.'
            : 'Reading saved terrain from this device.'}
        </AppText>
        {generating ? (
          <AppText variant="caption" tone={colors.textSecondary}>
            {studio.generationStage === 'saving'
              ? 'Saving terrain…'
              : studio.generationStage === 'generating'
                ? 'Shaping the landscape…'
                : 'Preparing…'}
          </AppText>
        ) : null}
      </View>
    );
  }

  if (studio.status === 'missing') {
    return (
      <EmptyState
        title="This world is no longer available."
        description="It may have been deleted on this device. Your other worlds are unaffected."
        action={
          <AppText variant="secondary" onPress={onBack} style={styles.link}>
            Back to worlds
          </AppText>
        }
      />
    );
  }

  return (
    <View style={styles.statusPanel}>
      <InlineError message={studio.error ?? 'This world’s terrain could not be opened.'} />
      <AppText variant="caption" tone={colors.textSecondary} style={styles.statusCopy}>
        {recoveryPoints.length > 0
          ? 'A recovery point or snapshot is available. Restoring replaces the unreadable state; terrain is never silently regenerated.'
          : 'No validated recovery point is available for this world. The unreadable data has not been regenerated or deleted.'}
      </AppText>
      <View style={styles.statusActions}>
        {recoveryPoints.length > 0 ? (
          <AppText
            variant="secondary"
            tone={colors.accent}
            onPress={() => void recover()}
            accessibilityRole="button"
            style={styles.link}
          >
            {recovering ? 'Recovering…' : 'Restore latest valid point'}
          </AppText>
        ) : null}
        <AppText
          variant="secondary"
          tone={colors.accent}
          onPress={studio.retry}
          accessibilityRole="button"
          style={styles.link}
        >
          Try opening again
        </AppText>
        <AppText
          variant="secondary"
          tone={colors.textSecondary}
          onPress={onBack}
          accessibilityRole="button"
          style={styles.link}
        >
          Back to worlds
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  body: {
    flex: 1,
  },
  simulationError: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  canvasWrap: {
    flex: 1,
  },
  floatingControls: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    gap: spacing.xs,
  },
  floatingButton: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
  },
  hint: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    backgroundColor: colors.overlay,
    borderRadius: radius.sm,
  },
  saveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  saveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusPanel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xxl,
  },
  statusCopy: {
    textAlign: 'center',
    maxWidth: 320,
  },
  statusActions: {
    flexDirection: 'row',
    gap: spacing.xl,
  },
  link: {
    paddingVertical: spacing.sm,
  },
});
