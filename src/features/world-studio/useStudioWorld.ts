import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { getWorld } from '@/database/repositories/worldsRepository';
import { isBiomeId } from '@/domain/biomes';
import { getOrganismSpecies } from '@/domain/organisms/species';
import { getSpecies } from '@/domain/vegetation/species';
import { recordWeatherEvents, type StudioEvent } from './StudioEvents';
import { completeGoalAtTick } from '@/domain/challenges/goals';
import type { WorldGoalState } from '@/domain/challenges/types';
import { setManualPause } from '@/database/repositories/progressionRepository';
import { loadWorldTerrain, TerrainLoadError } from '@/database/repositories/terrainRepository';
import {
  loadWorldSimulation,
  SimulationLoadError,
} from '@/database/repositories/simulationRepository';
import {
  loadWorldVegetation,
  VegetationLoadError,
} from '@/database/repositories/vegetationRepository';
import {
  loadWorldOrganisms,
  OrganismLoadError,
} from '@/database/repositories/organismRepository';
import { AUTOSAVE_TICKS, TICKS_PER_DAY } from '@/domain/simulation/constants';
import { ANALYTICS_SAMPLE_INTERVAL_TICKS, type AnalyticsSampleDraft } from '@/domain/analytics/types';
import {
  applyAnalyticsRetention,
  getActiveHistorySegment,
  getLatestSampleInSegment,
  saveAnalyticsSamples,
} from '@/database/repositories/analyticsRepository';
import {
  createSamplingSession,
  samplingInitialFromSpecies,
  type SamplingSession,
} from '@/engine/analytics/sampling';
import { getSimulationRules, type SimulationRules } from '@/domain/simulation/rules';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import type { SimulationSpeed, WorldSimulation } from '@/domain/simulation/types';
import type { CatchUpProgress, EvolutionSummary } from '@/engine/offline/catchUp';
import type { OfflinePolicy, WorldProgressionState } from '@/domain/progression/types';
import {
  evaluatePendingProgression,
  persistOfflinePolicy,
  runOfflineProgression,
  type PendingProgression,
} from '@/services/progressionService';
import { SimulationError } from '@/domain/simulation/validation';
import type { BrushSizeId } from '@/domain/terrain/constants';
import type { TerrainGrid } from '@/domain/terrain/types';
import {
  BIOLOGICAL_INTERVAL_TICKS,
  type VegetationSpeciesId,
  type VegetationState,
} from '@/domain/vegetation/types';
import {
  createEmptyOrganisms,
  type OrganismSpeciesId,
  type OrganismState,
} from '@/domain/organisms/types';
import {
  applyOrganismCommand,
  placementMessage,
  type OrganismCommandResult,
} from '@/engine/organisms/commands';
import { stepOrganisms } from '@/engine/organisms/step';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import type { World } from '@/domain/world/types';
import { hasTerrain } from '@/domain/world/types';
import { applySimulationCommand, type SimulationCommand } from '@/engine/simulation/commands';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { SimulationScheduler, type SchedulerTimers } from '@/engine/simulation/scheduler';
import { createSimulationBuffers, stepSimulation, type SimulationBuffers } from '@/engine/simulation/step';
import { applyBrush, type TerrainToolId } from '@/engine/terrain/commands';
import type { EnvironmentContext } from '@/engine/terrain/environment';
import { stepVegetation } from '@/engine/vegetation/biology';
import {
  applyVegetationBrush,
  applyVegetationCommand,
  removeVegetationBrush,
  type VegetationBrushResult,
} from '@/engine/vegetation/commands';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import { PLANT_BLOCK_MESSAGES, type PlantBlockReason } from '@/engine/vegetation/placement';
import { ensureWorldTerrain, WorldGenerationError } from '@/services/worldGenerationService';
import {
  createWorldAutosave,
  type SaveStatus,
  type WorldAutosave,
} from '@/services/worldPersistenceService';
import { useWorldsStore } from '@/store/worldsStore';
import { useAppStore } from '@/store/appStore';

import type { TileCoordinate } from '@/rendering/isometric/hitTest';
import { describeTile, type TileInspection } from './inspection/describeTile';

export type StudioStatus = 'loading' | 'generating' | 'catching-up' | 'ready' | 'missing' | 'error';

export interface StudioWorldState {
  status: StudioStatus;
  world: World | null;
  grid: TerrainGrid | null;
  simulation: WorldSimulation | null;
  vegetation: VegetationState | null;
  organisms: OrganismState | null;
  vegetationNotice: string | null;
  organismNotice: string | null;
  simulationError: string | null;
  effectiveSpeed: number;
  error: string | null;
  generationStage: string | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  completedGoal: WorldGoalState | null;
  events: readonly StudioEvent[];
  renderVersion: number;
  progression: WorldProgressionState | null;
  offlinePlan: PendingProgression | null;
  offlineProgress: CatchUpProgress | null;
  offlineSummary: EvolutionSummary | null;
  offlineWarning: string | null;
  offlineActive: boolean;
  cancelOffline: (behavior: 'keep' | 'skip') => void;
  dismissOfflineSummary: () => void;
  updateOfflinePolicy: (policy: OfflinePolicy) => Promise<void>;
  selected: TileCoordinate | null;
  inspection: TileInspection | null;
  retry: () => void;
  select: (tile: TileCoordinate | null) => void;
  paint: (tile: TileCoordinate) => void;
  plantVegetation: (tile: TileCoordinate, speciesId: VegetationSpeciesId) => void;
  removeVegetation: (tile: TileCoordinate) => void;
  toggleReproduction: () => void;
  introduceOrganisms: (
    tile: TileCoordinate,
    speciesId: OrganismSpeciesId,
    count: number,
  ) => void;
  removeOrganisms: (tile: TileCoordinate) => void;
  removeOrganism: (organismId: number) => void;
  toggleOrganismReproduction: () => void;
  runCommand: (command: SimulationCommand) => void;
  togglePlay: () => void;
  stepOnce: () => void;
  flush: () => Promise<boolean>;
}

const RENDER_THROTTLE_MS = 90;
const PUBLISH_INTERVAL_MS = 250;
const NOTICE_DURATION_MS = 2600;

function messageOf(error: unknown, fallback: string): string {
  if (
    error instanceof TerrainLoadError ||
    error instanceof SimulationLoadError ||
    error instanceof VegetationLoadError ||
    error instanceof OrganismLoadError ||
    error instanceof WorldGenerationError ||
    error instanceof SimulationError
  ) {
    return error.message;
  }
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

function monotonicNow(): number {
  const clock = globalThis.performance;
  return typeof clock?.now === 'function' ? clock.now() : Date.now();
}

/**
 * Owns the studio's active world: terrain, environment and living vegetation.
 *
 * Terrain and simulation state are mutated through their engines; vegetation
 * updates are produced as validated drafts. React receives coalesced snapshots
 * (≤4/s) while the fixed-step scheduler runs independently of rendering.
 */
export function useStudioWorld(
  worldId: string | undefined,
  tool: TerrainToolId,
  brush: BrushSizeId,
): StudioWorldState {
  const [status, setStatus] = useState<StudioStatus>(worldId ? 'loading' : 'missing');
  const [world, setWorld] = useState<World | null>(null);
  const [grid, setGrid] = useState<TerrainGrid | null>(null);
  const [simulation, setSimulation] = useState<WorldSimulation | null>(null);
  const [vegetation, setVegetation] = useState<VegetationState | null>(null);
  const [organisms, setOrganisms] = useState<OrganismState | null>(null);
  const [vegetationNotice, setVegetationNotice] = useState<string | null>(null);
  const [organismNotice, setOrganismNotice] = useState<string | null>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [effectiveSpeed, setEffectiveSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [generationStage, setGenerationStage] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [completedGoal, setCompletedGoal] = useState<WorldGoalState | null>(null);
  const [events, setEvents] = useState<readonly StudioEvent[]>([]);
  const [renderVersion, setRenderVersion] = useState(0);
  const [progression, setProgression] = useState<WorldProgressionState | null>(null);
  const [offlinePlan, setOfflinePlan] = useState<PendingProgression | null>(null);
  const [offlineProgress, setOfflineProgress] = useState<CatchUpProgress | null>(null);
  const [offlineSummary, setOfflineSummary] = useState<EvolutionSummary | null>(null);
  const [offlineWarning, setOfflineWarning] = useState<string | null>(null);
  const [offlineActive, setOfflineActive] = useState(false);
  const [selected, setSelected] = useState<TileCoordinate | null>(null);
  const [inspection, setInspection] = useState<TileInspection | null>(null);
  const [loadKey, setLoadKey] = useState(0);

  const gridRef = useRef<TerrainGrid | null>(null);
  const simulationRef = useRef<WorldSimulation | null>(null);
  const vegetationRef = useRef<VegetationState | null>(null);
  const organismRef = useRef<OrganismState | null>(null);
  const buffersRef = useRef<SimulationBuffers | null>(null);
  const rulesRef = useRef<SimulationRules>(getSimulationRules('temperate_forest'));
  const schedulerRef = useRef<SimulationScheduler | null>(null);
  const autosaveRef = useRef<WorldAutosave | null>(null);
  const progressionRef = useRef<WorldProgressionState | null>(null);
  const worldRef = useRef<World | null>(null);
  const pendingGoalRef = useRef<WorldGoalState | null>(null);
  const terrainRevisionRef = useRef(0);
  const previewRevisionRef = useRef(0);
  const cancelCatchUpRef = useRef(false);
  const cancelBehaviorRef = useRef<'keep' | 'skip'>('keep');
  const offlineRunningRef = useRef(false);
  const migratedRef = useRef(false);
  const vegetationMigratedRef = useRef(false);
  const organismMigratedRef = useRef(false);
  const ticksSinceSaveRef = useRef(0);
  const samplingRef = useRef<SamplingSession | null>(null);
  const pendingSamplesRef = useRef<AnalyticsSampleDraft[]>([]);
  const analyticsFlushRef = useRef<Promise<void> | null>(null);
  const lastRetentionTickRef = useRef(0);
  const publishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contextRef = useRef<EnvironmentContext>({
    humidityPercent: 60,
    vegetationDensityPercent: 34,
  });
  const renderTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleRender = useCallback(() => {
    if (renderTimer.current !== null) {
      return;
    }
    renderTimer.current = setTimeout(() => {
      renderTimer.current = null;
      if (mountedRef.current) {
        setRenderVersion((version) => version + 1);
      }
    }, RENDER_THROTTLE_MS);
  }, []);

  /** Publishes the live simulation, vegetation and organism snapshot, coalesced. */
  const publishLive = useCallback((immediate = false) => {
    const publish = () => {
      publishTimerRef.current = null;
      if (mountedRef.current) {
        setSimulation(simulationRef.current);
        setVegetation(vegetationRef.current);
        setOrganisms(organismRef.current);
      }
    };

    if (immediate) {
      if (publishTimerRef.current !== null) {
        clearTimeout(publishTimerRef.current);
        publishTimerRef.current = null;
      }
      publish();
      return;
    }

    if (publishTimerRef.current !== null) {
      return;
    }
    publishTimerRef.current = setTimeout(publish, PUBLISH_INTERVAL_MS);
  }, []);

  const showNotice = useCallback((message: string) => {
    setVegetationNotice(message);
    setOrganismNotice(message);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      if (mountedRef.current) {
        setVegetationNotice(null);
        setOrganismNotice(null);
      }
    }, NOTICE_DURATION_MS);
  }, []);

  const handleSimulationError = useCallback(
    (cause: unknown) => {
      schedulerRef.current?.pause();
      const current = simulationRef.current;
      if (current) {
        simulationRef.current = { ...current, status: 'paused' };
      }
      setSimulationError(messageOf(cause, 'The simulation was suspended.'));
      publishLive(true);
      autosaveRef.current?.requestSimulationSave();
    },
    [publishLive],
  );

  /** Advances environment and biology by `steps` ticks, then publishes. */
  const flushPendingAnalytics = useCallback((committedTick: number) => {
    const worldId = worldRef.current?.id;
    if (!worldId || pendingSamplesRef.current.length === 0) {
      return Promise.resolve();
    }
    const batch = pendingSamplesRef.current.filter((sample) => sample.tick <= committedTick);
    if (batch.length === 0) {
      return Promise.resolve();
    }
    pendingSamplesRef.current = pendingSamplesRef.current.filter(
      (sample) => sample.tick > committedTick,
    );
    const run = async () => {
      try {
        await saveAnalyticsSamples(worldId, batch);
        if (committedTick - lastRetentionTickRef.current >= TICKS_PER_DAY) {
          lastRetentionTickRef.current = committedTick;
          await applyAnalyticsRetention(worldId, committedTick);
        }
      } catch (error) {
        // Preserve uncommitted observations for the next successful save, but
        // never let an analytics failure replace the world save state.
        pendingSamplesRef.current = [...batch, ...pendingSamplesRef.current].slice(-200);
        console.warn('[microverse] Observation samples were not saved.', error);
      }
    };
    const chained = (analyticsFlushRef.current ?? Promise.resolve()).then(run);
    analyticsFlushRef.current = chained;
    return chained;
  }, []);

  const advanceTicks = useCallback(
    (steps: number) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const buffers = buffersRef.current;
      if (!currentGrid || !currentSimulation || !buffers || steps <= 0) {
        return;
      }

      let next = currentSimulation;
      let waterChanged = false;
      let vegetationChanged = false;
      let organismsChanged = false;
      let goalCompleted = false;
      const newEvents: StudioEvent[] = [];

      try {
        for (let index = 0; index < steps; index += 1) {
          const outcome = stepSimulation({
            simulation: next,
            grid: currentGrid,
            buffers,
            rules: rulesRef.current,
          });
          recordWeatherEvents(newEvents, next, outcome.simulation);
          next = outcome.simulation;
          waterChanged = waterChanged || outcome.waterChanged;

          // Biology runs once per simulated hour, after that tick's
          // environmental update, so it reads current moisture and sunlight.
          if (next.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
            const currentVegetation = vegetationRef.current;
            const currentOrganisms = organismRef.current;
            if (currentVegetation) {
              const biological = stepVegetation(currentVegetation, currentGrid, next);
              if (biological.births > 0) {
                newEvents.push({ tick: next.tick, message: biological.births === 1
                  ? 'A new plant appeared.' : `${biological.births} new plants appeared.` });
              }
              if (biological.deaths > 0) {
                newEvents.push({ tick: next.tick, message: biological.deaths === 1
                  ? 'A plant died.' : `${biological.deaths} plants died.` });
                const survivingSpecies = new Set([...biological.state.byTile.values()].map((plant) => plant.speciesId));
                for (const speciesId of new Set([...currentVegetation.byTile.values()].map((plant) => plant.speciesId))) {
                  if (!survivingSpecies.has(speciesId)) {
                    newEvents.push({ tick: next.tick, message: `${getSpecies(speciesId).name} disappeared from this world.` });
                  }
                }
              }
              vegetationRef.current = biological.state;
              vegetationChanged = vegetationChanged || biological.changed;
              if (biological.structureChanged) {
                scheduleRender();
              }

              // Organisms run after vegetation in the same simulated hour, so
              // they consume the current plant biomass and floral resources.
              if (currentOrganisms && currentOrganisms.entities.length > 0) {
                const ecological = stepOrganisms(
                  currentOrganisms,
                  vegetationRef.current,
                  currentGrid,
                  next,
                );
                organismRef.current = ecological.organisms;
                vegetationRef.current = ecological.vegetation;
                organismsChanged = organismsChanged || ecological.changed;
                for (const event of ecological.organisms.events) {
                  if (event.tick !== next.tick) continue;
                  const species = getOrganismSpecies(event.speciesId).name;
                  if (event.type === 'organism_born') {
                    newEvents.push({ tick: next.tick, message: `${species} was born.` });
                  } else if (event.type === 'organism_died') {
                    const cause = event.cause?.replaceAll('_', ' ');
                    newEvents.push({ tick: next.tick, message: `${species} died${cause ? ` (${cause})` : ''}.` });
                  } else if (event.type === 'species_extinct') {
                    newEvents.push({ tick: next.tick, message: `${species} disappeared from this world.` });
                  }
                }
              }
            }
          }

          const activeGoal = worldRef.current?.goal;
          if (activeGoal && !pendingGoalRef.current && vegetationRef.current && organismRef.current) {
            const goal = completeGoalAtTick(activeGoal, next.tick, vegetationRef.current, organismRef.current);
            if (goal !== activeGoal) {
              pendingGoalRef.current = goal;
              goalCompleted = true;
            }
          }

          if (next.tick % ANALYTICS_SAMPLE_INTERVAL_TICKS === 0) {
            const sampler = samplingRef.current;
            const currentVegetation = vegetationRef.current;
            const currentOrganisms = organismRef.current;
            if (sampler && currentVegetation && currentOrganisms) {
              const sample = sampler.capture(
                currentGrid,
                next,
                currentVegetation,
                currentOrganisms,
              );
              if (sample) {
                pendingSamplesRef.current.push(sample);
              }
            }
          }
        }
      } catch (stepError) {
        simulationRef.current = next;
        handleSimulationError(stepError);
        return;
      }

      simulationRef.current = next;
      if (newEvents.length > 0) {
        const latestEvents = newEvents.reverse();
        setEvents((previous) => [...latestEvents, ...previous].slice(0, 20));
      }
      publishLive();

      if (waterChanged || vegetationChanged || organismsChanged) {
        scheduleRender();
      }

      ticksSinceSaveRef.current += steps;
      if (goalCompleted || ticksSinceSaveRef.current >= AUTOSAVE_TICKS) {
        ticksSinceSaveRef.current = 0;
        autosaveRef.current?.requestSimulationSave();
      }
    },
    [handleSimulationError, publishLive, scheduleRender],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (renderTimer.current !== null) {
        clearTimeout(renderTimer.current);
        renderTimer.current = null;
      }
      if (publishTimerRef.current !== null) {
        clearTimeout(publishTimerRef.current);
        publishTimerRef.current = null;
      }
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      schedulerRef.current?.dispose();
      schedulerRef.current = null;
    };
  }, []);

  // Load (or lazily generate) terrain, environmental state and vegetation.
  useEffect(() => {
    let active = true;

    if (!worldId) {
      return () => {
        active = false;
      };
    }

    const run = async () => {
      try {
        let loaded = await getWorld(worldId);
        if (!active) {
          return;
        }
        if (!loaded) {
          setStatus('missing');
          return;
        }

        if (!hasTerrain(loaded)) {
          setStatus('generating');
          loaded = await ensureWorldTerrain(loaded, {
            onProgress: (progress) => {
              if (active) {
                setGenerationStage(progress.stage);
              }
            },
          });
          if (!active) {
            return;
          }
          useWorldsStore.getState().applyWorld(loaded);
        }

        const stored = await loadWorldTerrain(loaded);
        if (!active) {
          return;
        }
        if (!stored) {
          throw new Error('This world has no saved terrain yet.');
        }

        // Phase 02 → 03 migration: initialize simulation while preserving
        // terrain and current water/moisture values.
        let storedSimulation = await loadWorldSimulation(loaded);
        let migrated = storedSimulation === null;
        if (!storedSimulation) {
          storedSimulation = createInitialSimulation(loaded);
        }
        // Phase 08 → 09 migration: existing worlds keep terrain and time and
        // gain environmental state in place. Terrain is never regenerated.
        if (!storedSimulation.environment) {
          storedSimulation = {
            ...storedSimulation,
            biomeId: loaded.biomeId,
            environment: createInitialEnvironment({
              biomeId: loaded.biomeId,
              seed: loaded.seed,
              tick: storedSimulation.tick,
              grid: stored.grid,
            }),
          };
          migrated = true;
        } else if (!storedSimulation.biomeId) {
          storedSimulation = { ...storedSimulation, biomeId: loaded.biomeId };
          migrated = true;
        }
        const activeRules = getSimulationRules(loaded.biomeId);

        // Phase 03 → 04 migration: grow an initial population from the saved
        // density, or restore the stored ecosystem.
        let storedVegetation = await loadWorldVegetation(loaded);
        let vegetationMigrated = false;
        if (!storedVegetation) {
          storedVegetation = {
            state: createInitialVegetation({
              grid: stored.grid,
              simulation: storedSimulation,
              densityPercent: loaded.initialVegetationDensity,
              seed: loaded.seed,
            }),
            revision: 1,
          };
          vegetationMigrated = true;
        }

        // Phase 04 → 05 migration: migrated worlds default to no organisms.
        // An existing organism document is restored unchanged.
        let storedOrganisms = await loadWorldOrganisms(loaded);
        let organismMigrated = false;
        if (!storedOrganisms) {
          if (loaded.initialBiodiversity !== 'none' && storedVegetation) {
            const seeded = createInitialOrganisms({
              grid: stored.grid,
              vegetation: storedVegetation.state,
              simulation: storedSimulation,
              diversity: loaded.initialBiodiversity,
              seed: (loaded.seed ^ 0x51ed270b) >>> 0,
            });
            storedVegetation = {
              state: seeded.vegetation,
              revision: storedVegetation.revision + 1,
            };
            storedOrganisms = {
              state: seeded.organisms,
              revision: seeded.organisms.revision,
            };
          } else {
            const empty = createEmptyOrganisms(
              stored.grid.width,
              stored.grid.height,
              (loaded.seed ^ 0x51ed270b) >>> 0,
            );
            empty.initialized = true;
            empty.revision = 1;
            storedOrganisms = { state: empty, revision: 1 };
          }
          organismMigrated = true;
        }
        if (!active) {
          return;
        }

        let liveGrid = stored.grid;
        let liveSimulation = storedSimulation;
        let liveVegetation = storedVegetation.state;
        let liveOrganisms = storedOrganisms.state;
        let liveWorld = loaded;
        progressionRef.current = loaded.progression;
        worldRef.current = loaded;
        terrainRevisionRef.current = loaded.terrainRevision;
        previewRevisionRef.current = loaded.previewRevision;

        const pending = evaluatePendingProgression(loaded);
        if (pending.elapsed.simulatedTicks > 0) {
          setStatus('catching-up');
          setOfflinePlan(pending);
          setOfflineProgress({
            completedTicks: 0,
            requestedTicks: pending.elapsed.simulatedTicks,
            remainingTicks: pending.elapsed.simulatedTicks,
            percent: 0,
          });
          cancelCatchUpRef.current = false;
          cancelBehaviorRef.current = 'keep';
          const settings = useAppStore.getState().settings;
          const result = await runOfflineProgression({
            world: loaded,
            grid: liveGrid,
            simulation: liveSimulation,
            vegetation: liveVegetation,
            organisms: liveOrganisms,
            rules: activeRules,
            safetySnapshots: settings.offlineSafetySnapshots,
            shouldCancel: () => cancelCatchUpRef.current,
            getCancelBehavior: () => cancelBehaviorRef.current,
            onProgress: (progress) => {
              if (active) {
                setOfflineProgress(progress);
              }
            },
          });
          if (!active) {
            return;
          }
          if (result.saved) {
            liveGrid = result.grid;
            liveSimulation = result.simulation;
            liveVegetation = result.vegetation;
            liveOrganisms = result.organisms;
            if (liveWorld.goal.status === 'active' && result.world.goal.status !== 'active') {
              setCompletedGoal(result.world.goal);
            }
            liveWorld = result.world;
            progressionRef.current = result.world.progression;
            useWorldsStore.getState().applyWorld(result.world);
          }
          if (result.safetyWarning) {
            setOfflineWarning(result.safetyWarning);
          } else if (result.status === 'failed') {
            setOfflineWarning(result.summary ? 'Offline evolution stopped safely.' : 'Offline evolution failed.');
          }
          if (result.summary && result.completedTicks > 0 && settings.offlineShowSummaries) {
            setOfflineSummary(result.summary);
          } else {
            setOfflinePlan(null);
          }
        }

        // Start a new foreground observation session after any offline
        // catch-up has committed its own samples. A missing history starts
        // with one baseline sample of the actual loaded state.
        const activeSegment = await getActiveHistorySegment(liveWorld.id);
        const latestSample = activeSegment
          ? await getLatestSampleInSegment(liveWorld.id, activeSegment.id)
          : null;
        const sampler = createSamplingSession(
          latestSample
            ? samplingInitialFromSpecies(latestSample.tick, latestSample.species)
            : { lastTick: liveSimulation.tick > 0 ? liveSimulation.tick - 1 : -1 },
        );
        samplingRef.current = sampler;
        pendingSamplesRef.current = [];
        analyticsFlushRef.current = null;
        lastRetentionTickRef.current = liveSimulation.tick;
        if (!latestSample) {
          const baseline = sampler.capture(
            liveGrid,
            liveSimulation,
            liveVegetation,
            liveOrganisms,
          );
          if (baseline) {
            pendingSamplesRef.current.push(baseline);
          }
        }

        contextRef.current = {
          humidityPercent: liveWorld.initialHumidity,
          vegetationDensityPercent: liveWorld.initialVegetationDensity,
        };
        rulesRef.current = activeRules;
        gridRef.current = liveGrid;
        simulationRef.current = liveSimulation;
        vegetationRef.current = liveVegetation;
        organismRef.current = liveOrganisms;
        buffersRef.current = createSimulationBuffers(liveGrid.width, liveGrid.height);
        migratedRef.current = migrated;
        vegetationMigratedRef.current = vegetationMigrated;
        organismMigratedRef.current = organismMigrated;
        setProgression(liveWorld.progression);

        const scheduler = new SimulationScheduler(
          {
            time: { now: monotonicNow },
            timers: createSchedulerTimers(),
            speed: liveSimulation.speed,
          },
          {
            onStep: (steps) => {
              advanceTicks(steps);
            },
            onStatusChange: (nextStatus) => {
              const current = simulationRef.current;
              if (current) {
                simulationRef.current = { ...current, status: nextStatus };
                publishLive(true);
              }
            },
            onEffectiveSpeed: (speed) => {
              if (mountedRef.current) {
                setEffectiveSpeed(speed);
              }
            },
          },
        );
        schedulerRef.current = scheduler;
        if (liveSimulation.status === 'running') {
          scheduler.start();
        }

        const goalOnLoad = completeGoalAtTick(liveWorld.goal, liveSimulation.tick, liveVegetation, liveOrganisms);
        pendingGoalRef.current = goalOnLoad !== liveWorld.goal ? goalOnLoad : null;
        setGrid(liveGrid);
        setSimulation(liveSimulation);
        setVegetation(liveVegetation);
        setOrganisms(liveOrganisms);
        setEffectiveSpeed(liveSimulation.speed);
        setSimulationError(null);
        setVegetationNotice(null);
        setOrganismNotice(null);
        const displayWorld = {
          ...liveWorld,
          terrainRevision: liveWorld.terrainRevision,
          simulationSchemaVersion: liveSimulation.schemaVersion,
          simulation: liveSimulation,
          simulationLoadState: 'ok' as const,
        };
        worldRef.current = displayWorld;
        setWorld(displayWorld);
        setRenderVersion((version) => version + 1);
        setStatus('ready');
      } catch (loadError) {
        if (active) {
          setError(messageOf(loadError, 'This world could not be opened.'));
          setStatus('error');
        }
      }
    };

    void run();

    return () => {
      active = false;
      schedulerRef.current?.dispose();
      schedulerRef.current = null;
    };
  }, [advanceTicks, loadKey, publishLive, worldId]);

  // Autosave is tied to a loaded world; terrain, environment and vegetation are
  // written together in one transactional snapshot.
  useEffect(() => {
    if (status !== 'ready' || !grid || !world) {
      return undefined;
    }

    const autosave = createWorldAutosave({
      world: {
        ...world,
        terrainRevision: Math.max(world.terrainRevision, terrainRevisionRef.current),
        previewRevision: Math.max(world.previewRevision, previewRevisionRef.current),
      },
      grid,
      getSimulation: () => {
        const current = simulationRef.current;
        if (!current) {
          throw new Error('The simulation is not ready.');
        }
        return current;
      },
      getVegetation: () => {
        const current = vegetationRef.current;
        if (!current) {
          throw new Error('The vegetation is not ready.');
        }
        return current;
      },
      getOrganisms: () => {
        const current = organismRef.current;
        if (!current) {
          throw new Error('The organisms are not ready.');
        }
        return current;
      },
      getProgression: () => progressionRef.current ?? world.progression,
      getGoal: () => pendingGoalRef.current ?? worldRef.current?.goal ?? world.goal,
      callbacks: {
        onStatus: setSaveStatus,
        onError: (cause) => setSaveError(cause instanceof Error ? cause.message : 'The world could not be saved.'),
        onSaved: (savedAt, committedTick, goal) => {
          setSaveError(null);
          if (goal && goal === pendingGoalRef.current) {
            pendingGoalRef.current = null;
            if (worldRef.current?.id === world.id) {
              worldRef.current = { ...worldRef.current, goal };
              setCompletedGoal(goal);
              void getWorld(world.id).then((updated) => {
                if (updated) {
                  useWorldsStore.getState().applyWorld(updated);
                }
              }).catch((cause: unknown) => {
                console.warn('[microverse] Goal was saved but the library could not be refreshed.', cause);
              });
            }
          }
          const current = simulationRef.current;
          if (current) {
            simulationRef.current = { ...current, savedAt };
          }
          void flushPendingAnalytics(committedTick);
          const currentProgression = progressionRef.current;
          if (currentProgression) {
            const updatedProgression = { ...currentProgression, accountedThrough: savedAt };
            progressionRef.current = updatedProgression;
            const currentWorld = worldRef.current;
            if (currentWorld) {
              worldRef.current = { ...currentWorld, progression: updatedProgression };
            }
          }
          const liveAutosave = autosaveRef.current;
          if (liveAutosave) {
            terrainRevisionRef.current = liveAutosave.getTerrainRevision();
            previewRevisionRef.current = liveAutosave.getPreviewRevision();
          }
        },
      },
    });
    autosaveRef.current = autosave;

    if (
      migratedRef.current ||
      vegetationMigratedRef.current ||
      organismMigratedRef.current ||
      pendingGoalRef.current
    ) {
      migratedRef.current = false;
      vegetationMigratedRef.current = false;
      organismMigratedRef.current = false;
      autosave.requestSimulationSave();
    }

    return () => {
      terrainRevisionRef.current = autosave.getTerrainRevision();
      previewRevisionRef.current = autosave.getPreviewRevision();
      autosaveRef.current = null;
      void autosave.dispose();
    };
  }, [flushPendingAnalytics, grid, status, world]);

  // Suspend on backgrounding, then evaluate real elapsed time on return. The
  // world is never evolved by a background process: only this active runtime
  // executes real ticks, and never twice.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        const currentWorld = worldRef.current;
        if (!currentWorld || offlineRunningRef.current) {
          return;
        }
        const currentGrid = gridRef.current;
        const currentSimulation = simulationRef.current;
        const currentVegetation = vegetationRef.current;
        const currentOrganisms = organismRef.current;
        if (!currentGrid || !currentSimulation || !currentVegetation || !currentOrganisms) {
          return;
        }
        const pending = evaluatePendingProgression(currentWorld);
        if (pending.elapsed.simulatedTicks <= 0) {
          return;
        }
        offlineRunningRef.current = true;
        setOfflineActive(true);
        setOfflineWarning(null);
        setOfflinePlan(pending);
        setOfflineProgress({
          completedTicks: 0,
          requestedTicks: pending.elapsed.simulatedTicks,
          remainingTicks: pending.elapsed.simulatedTicks,
          percent: 0,
        });
        cancelCatchUpRef.current = false;
        cancelBehaviorRef.current = 'keep';
        schedulerRef.current?.pause();
        const settings = useAppStore.getState().settings;
        void runOfflineProgression({
          world: {
            ...currentWorld,
            terrainRevision: Math.max(currentWorld.terrainRevision, terrainRevisionRef.current),
            previewRevision: Math.max(currentWorld.previewRevision, previewRevisionRef.current),
          },
          grid: currentGrid,
          simulation: currentSimulation,
          vegetation: currentVegetation,
          organisms: currentOrganisms,
          rules: getSimulationRules(
            isBiomeId(currentWorld.biomeId) ? currentWorld.biomeId : 'temperate_forest',
          ),
          safetySnapshots: settings.offlineSafetySnapshots,
          shouldCancel: () => cancelCatchUpRef.current,
          getCancelBehavior: () => cancelBehaviorRef.current,
          onProgress: (progress) => {
            if (mountedRef.current) {
              setOfflineProgress(progress);
            }
          },
        })
          .then((result) => {
            if (!mountedRef.current) {
              return;
            }
            if (result.saved) {
              if (currentWorld.goal.status === 'active' && result.world.goal.status !== 'active') {
                pendingGoalRef.current = null;
                setCompletedGoal(result.world.goal);
              }
              gridRef.current = result.grid;
              simulationRef.current = result.simulation;
              vegetationRef.current = result.vegetation;
              organismRef.current = result.organisms;
              progressionRef.current = result.world.progression;
              worldRef.current = result.world;
              setGrid(result.grid);
              setSimulation(result.simulation);
              setVegetation(result.vegetation);
              setOrganisms(result.organisms);
              setProgression(result.world.progression);
              setWorld(result.world);
              setSaveStatus('saved');
              setRenderVersion((version) => version + 1);
              useWorldsStore.getState().applyWorld(result.world);
            }
            if (result.safetyWarning) {
              setOfflineWarning(result.safetyWarning);
            }
            if (result.summary && result.completedTicks > 0 && settings.offlineShowSummaries) {
              setOfflineSummary(result.summary);
            } else {
              setOfflinePlan(null);
            }
          })
          .catch((error) => {
            if (mountedRef.current) {
              setOfflineWarning(
                error instanceof Error ? error.message : 'Offline evolution could not continue.',
              );
            }
          })
          .finally(() => {
            offlineRunningRef.current = false;
            if (mountedRef.current) {
              setOfflineActive(false);
            }
          });
        return;
      }
      const scheduler = schedulerRef.current;
      const current = simulationRef.current;
      if (scheduler) {
        scheduler.pause();
      }
      if (current) {
        simulationRef.current = { ...current, status: 'paused' };
        publishLive(true);
      }
      autosaveRef.current?.requestSimulationSave();
      void autosaveRef.current?.flush();
    });
    return () => subscription.remove();
  }, [publishLive]);

  const select = useCallback((tile: TileCoordinate | null) => {
    setSelected(tile);
    const current = gridRef.current;
    setInspection(
      tile && current
        ? describeTile(
            current,
            tile.x,
            tile.y,
            simulationRef.current ?? undefined,
            vegetationRef.current ?? undefined,
            organismRef.current ?? undefined,
          )
        : null,
    );
  }, []);

  const paint = useCallback(
    (tile: TileCoordinate) => {
      const current = gridRef.current;
      if (!current) {
        return;
      }

      const result = applyBrush(current, tool, tile.x, tile.y, brush, contextRef.current);

      setSelected(tile);
      setInspection(
        describeTile(
          current,
          tile.x,
          tile.y,
          simulationRef.current ?? undefined,
          vegetationRef.current ?? undefined,
          organismRef.current ?? undefined,
        ),
      );

      if (result.changed > 0) {
        autosaveRef.current?.requestSave();
        scheduleRender();
      }
    },
    [brush, scheduleRender, tool],
  );

  const finishVegetationBrush = useCallback(
    (result: VegetationBrushResult, action: string, emptyMessage: string) => {
      if (result.changed > 0) {
        vegetationRef.current = result.state;
        setVegetation(result.state);
        autosaveRef.current?.requestSimulationSave();
        scheduleRender();
        showNotice(`${action} ${result.changed} ${result.changed === 1 ? 'plant' : 'plants'}`);

        const currentGrid = gridRef.current;
        const tile = selected;
        if (currentGrid && tile) {
          setInspection(
            describeTile(
              currentGrid,
              tile.x,
              tile.y,
              simulationRef.current ?? undefined,
              result.state,
              organismRef.current ?? undefined,
            ),
          );
        }
      } else {
        const reason = result.reason;
        showNotice(
          reason && reason !== 'no_plant'
            ? PLANT_BLOCK_MESSAGES[reason as PlantBlockReason]
            : emptyMessage,
        );
      }
    },
    [scheduleRender, selected, showNotice],
  );

  const plantVegetation = useCallback(
    (tile: TileCoordinate, speciesId: VegetationSpeciesId) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const currentVegetation = vegetationRef.current;
      if (!currentGrid || !currentSimulation || !currentVegetation) {
        return;
      }
      const result = applyVegetationBrush(
        currentVegetation,
        currentGrid,
        currentSimulation,
        speciesId,
        tile.x,
        tile.y,
        brush,
      );
      if (result.changed > 0) {
        samplingRef.current?.recordPlantAdded(speciesId, result.changed);
      }
      setSelected(tile);
      finishVegetationBrush(result, 'Planted', 'No compatible tiles in the brush.');
    },
    [brush, finishVegetationBrush],
  );

  const removeVegetation = useCallback(
    (tile: TileCoordinate) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const currentVegetation = vegetationRef.current;
      if (!currentGrid || !currentSimulation || !currentVegetation) {
        return;
      }
      const result = removeVegetationBrush(
        currentVegetation,
        currentGrid,
        currentSimulation,
        tile.x,
        tile.y,
        brush,
      );
      if (result.changed > 0) {
        const remaining = new Set<number>();
        for (const entity of result.state.byTile.values()) {
          remaining.add(entity.id);
        }
        const removedBySpecies = new Map<VegetationSpeciesId, number>();
        for (const entity of currentVegetation.byTile.values()) {
          if (!remaining.has(entity.id)) {
            removedBySpecies.set(
              entity.speciesId,
              (removedBySpecies.get(entity.speciesId) ?? 0) + 1,
            );
          }
        }
        for (const [speciesId, count] of removedBySpecies) {
          samplingRef.current?.recordPlantRemoved(speciesId, count);
        }
      }
      setSelected(tile);
      finishVegetationBrush(result, 'Removed', 'Nothing to remove in the brush.');
    },
    [brush, finishVegetationBrush],
  );

  const toggleReproduction = useCallback(() => {
    const currentGrid = gridRef.current;
    const currentSimulation = simulationRef.current;
    const currentVegetation = vegetationRef.current;
    if (!currentGrid || !currentSimulation || !currentVegetation) {
      return;
    }
    const result = applyVegetationCommand(
      currentVegetation,
      currentGrid,
      currentSimulation,
      {
        type: 'SetReproduction',
        enabled: !currentVegetation.reproductionEnabled,
      },
    );
    if (result.ok) {
      vegetationRef.current = result.state;
      setVegetation(result.state);
      autosaveRef.current?.requestSimulationSave();
    }
  }, []);

  const finishOrganismCommand = useCallback(
    (result: OrganismCommandResult, action: string) => {
      if (!result.ok) {
        showNotice(placementMessage(result.reason));
        return;
      }
      organismRef.current = result.state;
      vegetationRef.current = result.vegetation;
      setOrganisms(result.state);
      setVegetation(result.vegetation);
      autosaveRef.current?.requestSimulationSave();
      scheduleRender();
      showNotice(
        action === 'introduce'
          ? `Introduced ${result.placed} ${result.placed === 1 ? 'organism' : 'organisms'}`
          : action === 'remove'
            ? `Removed ${result.removed} ${result.removed === 1 ? 'organism' : 'organisms'}`
            : 'Organism reproduction updated',
      );

      const currentGrid = gridRef.current;
      const tile = selected;
      if (currentGrid && tile) {
        setInspection(
          describeTile(
            currentGrid,
            tile.x,
            tile.y,
            simulationRef.current ?? undefined,
            result.vegetation,
            result.state,
          ),
        );
      }
    },
    [scheduleRender, selected, showNotice],
  );

  const introduceOrganisms = useCallback(
    (tile: TileCoordinate, speciesId: OrganismSpeciesId, count: number) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const currentVegetation = vegetationRef.current;
      const currentOrganisms = organismRef.current;
      if (!currentGrid || !currentSimulation || !currentVegetation || !currentOrganisms) {
        return;
      }
      const result =
        count > 1
          ? applyOrganismCommand(
              currentOrganisms,
              currentVegetation,
              currentGrid,
              currentSimulation,
              {
                type: 'IntroduceGroup',
                speciesId,
                x: tile.x,
                y: tile.y,
                count,
              },
            )
          : applyOrganismCommand(
              currentOrganisms,
              currentVegetation,
              currentGrid,
              currentSimulation,
              { type: 'Introduce', speciesId, x: tile.x, y: tile.y },
            );
      if (result.ok && result.placed > 0) {
        samplingRef.current?.recordOrganismAdded(speciesId, result.placed);
      }
      setSelected(tile);
      finishOrganismCommand(result, 'introduce');
    },
    [finishOrganismCommand],
  );

  const removeOrganisms = useCallback(
    (tile: TileCoordinate) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const currentVegetation = vegetationRef.current;
      const currentOrganisms = organismRef.current;
      if (!currentGrid || !currentSimulation || !currentVegetation || !currentOrganisms) {
        return;
      }
      const removedBySpecies = new Map<OrganismSpeciesId, number>();
      for (const entity of currentOrganisms.byTile.get(tile.y * currentOrganisms.width + tile.x) ?? []) {
        if (!entity.dead) {
          removedBySpecies.set(
            entity.speciesId,
            (removedBySpecies.get(entity.speciesId) ?? 0) + 1,
          );
        }
      }
      const result = applyOrganismCommand(
        currentOrganisms,
        currentVegetation,
        currentGrid,
        currentSimulation,
        { type: 'RemoveAt', x: tile.x, y: tile.y },
      );
      if (result.ok && result.removed > 0) {
        for (const [speciesId, count] of removedBySpecies) {
          samplingRef.current?.recordOrganismRemoved(speciesId, Math.min(count, result.removed));
        }
      }
      setSelected(tile);
      finishOrganismCommand(result, 'remove');
    },
    [finishOrganismCommand],
  );

  const removeOrganism = useCallback(
    (organismId: number) => {
      const currentGrid = gridRef.current;
      const currentSimulation = simulationRef.current;
      const currentVegetation = vegetationRef.current;
      const currentOrganisms = organismRef.current;
      if (!currentGrid || !currentSimulation || !currentVegetation || !currentOrganisms) {
        return;
      }
      const target = currentOrganisms.entities.find((entity) => entity.id === organismId);
      const result = applyOrganismCommand(
        currentOrganisms,
        currentVegetation,
        currentGrid,
        currentSimulation,
        { type: 'Remove', organismId },
      );
      if (result.ok && result.removed > 0 && target) {
        samplingRef.current?.recordOrganismRemoved(target.speciesId, result.removed);
      }
      finishOrganismCommand(result, 'remove');
    },
    [finishOrganismCommand],
  );

  const toggleOrganismReproduction = useCallback(() => {
    const currentGrid = gridRef.current;
    const currentSimulation = simulationRef.current;
    const currentVegetation = vegetationRef.current;
    const currentOrganisms = organismRef.current;
    if (!currentGrid || !currentSimulation || !currentVegetation || !currentOrganisms) {
      return;
    }
    const result = applyOrganismCommand(
      currentOrganisms,
      currentVegetation,
      currentGrid,
      currentSimulation,
      {
        type: 'SetReproduction',
        enabled: !currentOrganisms.reproductionEnabled,
      },
    );
    finishOrganismCommand(result, 'reproduce');
  }, [finishOrganismCommand]);

  const runCommand = useCallback(
    (command: SimulationCommand) => {
      const current = simulationRef.current;
      if (!current) {
        return;
      }
      try {
        const next = applySimulationCommand(current, command, rulesRef.current);
        simulationRef.current = next;
        const weatherEvents: StudioEvent[] = [];
        recordWeatherEvents(weatherEvents, current, next);
        if (weatherEvents.length > 0) {
          setEvents((previous) => [...weatherEvents, ...previous].slice(0, 20));
        }
        if (command.type === 'Pause' || command.type === 'Resume') {
          const manuallyPaused = command.type === 'Pause';
          const currentProgression = progressionRef.current;
          if (currentProgression) {
            const updated = { ...currentProgression, manuallyPaused };
            progressionRef.current = updated;
            setProgression(updated);
            const currentWorld = worldRef.current;
            if (currentWorld) {
              const nextWorld = { ...currentWorld, progression: updated };
              worldRef.current = nextWorld;
              setWorld(nextWorld);
              useWorldsStore.getState().applyWorld(nextWorld);
            }
          }
          if (world) {
            void setManualPause(world.id, manuallyPaused).catch(() => undefined);
          }
        }

        const scheduler = schedulerRef.current;
        if (scheduler) {
          if (command.type === 'SetSpeed') {
            scheduler.setSpeed(next.speed as SimulationSpeed);
          }
          if (next.status === 'running') {
            scheduler.start();
          } else {
            scheduler.pause();
          }
        }
        setEffectiveSpeed(next.speed);
        setSimulationError(null);
        publishLive(true);
        autosaveRef.current?.requestSimulationSave();
      } catch (commandError) {
        setSimulationError(messageOf(commandError, 'That environment change is not valid.'));
      }
    },
    [publishLive, world],
  );

  const togglePlay = useCallback(() => {
    const current = simulationRef.current;
    if (!current) {
      return;
    }
    runCommand(current.status === 'running' ? { type: 'Pause' } : { type: 'Resume' });
  }, [runCommand]);

  const stepOnce = useCallback(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler || !simulationRef.current) {
      return;
    }
    if (simulationRef.current.status === 'running') {
      return;
    }
    scheduler.tickOnce();
  }, []);

  const flush = useCallback(async () => {
    const autosave = autosaveRef.current;
    if (!autosave) {
      return true;
    }
    // Persist the current tick so any pending samples have a committed world
    // state to belong to; onSaved then flushes those samples.
    autosave.requestSimulationSave();
    const saved = await autosave.flush();
    if (analyticsFlushRef.current) {
      await analyticsFlushRef.current;
    }
    return saved;
  }, []);

  const cancelOffline = useCallback((behavior: 'keep' | 'skip') => {
    cancelBehaviorRef.current = behavior;
    cancelCatchUpRef.current = true;
  }, []);

  const dismissOfflineSummary = useCallback(() => {
    setOfflineSummary(null);
    setOfflinePlan(null);
    setOfflineWarning(null);
  }, []);

  const updateOfflinePolicy = useCallback(
    async (policy: OfflinePolicy) => {
      if (!world) {
        return;
      }
      const updated = await persistOfflinePolicy(world, policy, progressionRef.current);
      progressionRef.current = updated;
      const nextWorld = { ...world, progression: updated };
      worldRef.current = nextWorld;
      setProgression(updated);
      setWorld(nextWorld);
      useWorldsStore.getState().applyWorld(nextWorld);
    },
    [world],
  );

  const retry = useCallback(() => {
    setStatus('loading');
    setError(null);
    setSimulationError(null);
    setGenerationStage(null);
    setSelected(null);
    setInspection(null);
    setSaveStatus('saved');
    setSaveError(null);
    setCompletedGoal(null);
    setEvents([]);
    pendingGoalRef.current = null;
    setWorld(null);
    setGrid(null);
    setSimulation(null);
    setVegetation(null);
    setOrganisms(null);
    setProgression(null);
    setOfflinePlan(null);
    setOfflineProgress(null);
    setOfflineSummary(null);
    setOfflineWarning(null);
    setOfflineActive(false);
    progressionRef.current = null;
    worldRef.current = null;
    terrainRevisionRef.current = 0;
    previewRevisionRef.current = 0;
    gridRef.current = null;
    simulationRef.current = null;
    vegetationRef.current = null;
    organismRef.current = null;
    buffersRef.current = null;
    samplingRef.current = null;
    pendingSamplesRef.current = [];
    analyticsFlushRef.current = null;
    schedulerRef.current?.dispose();
    schedulerRef.current = null;
    setLoadKey((key) => key + 1);
  }, []);

  return {
    status,
    world,
    grid,
    simulation,
    vegetation,
    organisms,
    vegetationNotice,
    organismNotice,
    simulationError,
    effectiveSpeed,
    error,
    generationStage,
    saveStatus,
    saveError,
    completedGoal,
    events,
    renderVersion,
    progression,
    offlinePlan,
    offlineProgress,
    offlineSummary,
    offlineWarning,
    offlineActive,
    cancelOffline,
    dismissOfflineSummary,
    updateOfflinePolicy,
    selected,
    inspection,
    retry,
    select,
    paint,
    plantVegetation,
    removeVegetation,
    toggleReproduction,
    introduceOrganisms,
    removeOrganisms,
    removeOrganism,
    toggleOrganismReproduction,
    runCommand,
    togglePlay,
    stepOnce,
    flush,
  };
}

function createSchedulerTimers(): SchedulerTimers {
  return {
    schedule: (callback, delayMs) =>
      setTimeout(callback, delayMs) as unknown as number,
    cancel: (handle) => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>),
  };
}
