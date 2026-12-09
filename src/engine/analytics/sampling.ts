import type {
  AnalyticsEventKind,
  AnalyticsSampleDraft,
  EventCountDraft,
  SpeciesMetricValues,
  WorldMetrics,
} from '@/domain/analytics/types';
import { getOrganismSpecies, ORGANISM_SPECIES_LIST } from '@/domain/organisms/species';
import type { OrganismSpeciesId, OrganismState } from '@/domain/organisms/types';
import type { WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { getSpecies as getPlantSpecies, SPECIES_LIST } from '@/domain/vegetation/species';
import type { VegetationSpeciesId, VegetationState } from '@/domain/vegetation/types';

import { computeWorldMetrics } from './metrics';

/**
 * Incremental observation collector.
 *
 * The session is fed only after a tick has produced a complete simulation
 * state. It keeps interval counters and never writes to the simulation,
 * vegetation, organisms or RNG.
 */

export interface SamplingInitialState {
  lastTick: number;
  /** Dead records per plant species at the previous sample, for interval deaths. */
  plantDeadBySpecies?: Partial<Record<VegetationSpeciesId, number>>;
  previousMetrics?: WorldMetrics;
}

interface ActionCounts {
  plantsAdded: Partial<Record<VegetationSpeciesId, number>>;
  plantsRemoved: Partial<Record<VegetationSpeciesId, number>>;
  organismsAdded: Partial<Record<OrganismSpeciesId, number>>;
  organismsRemoved: Partial<Record<OrganismSpeciesId, number>>;
}

function emptyActions(): ActionCounts {
  return {
    plantsAdded: {},
    plantsRemoved: {},
    organismsAdded: {},
    organismsRemoved: {},
  };
}

function addCount<T extends string>(map: Partial<Record<T, number>>, key: T, amount = 1): void {
  map[key] = (map[key] ?? 0) + amount;
}

function event(
  kind: AnalyticsEventKind,
  category: EventCountDraft['category'],
  count: number,
  speciesId?: VegetationSpeciesId | OrganismSpeciesId,
  detail?: string,
  x?: number,
  y?: number,
): EventCountDraft | null {
  if (count <= 0) {
    return null;
  }
  return {
    kind,
    category,
    count,
    ...(speciesId === undefined ? {} : { speciesId }),
    ...(detail === undefined ? {} : { detail }),
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
  };
}

function pushIfPresent(list: EventCountDraft[], item: EventCountDraft | null): void {
  if (item) {
    list.push(item);
  }
}

export interface SamplingSession {
  capture(
    grid: TerrainGrid,
    simulation: WorldSimulation,
    vegetation: VegetationState,
    organisms: OrganismState,
  ): AnalyticsSampleDraft | null;
  recordPlantAdded(speciesId: VegetationSpeciesId, count?: number): void;
  recordPlantRemoved(speciesId: VegetationSpeciesId, count?: number): void;
  recordOrganismAdded(speciesId: OrganismSpeciesId, count?: number): void;
  recordOrganismRemoved(speciesId: OrganismSpeciesId, count?: number): void;
  getLastTick(): number;
  getPreviousMetrics(): WorldMetrics | null;
}

export function createSamplingSession(initial: SamplingInitialState): SamplingSession {
  let lastTick = initial.lastTick;
  let previousMetrics = initial.previousMetrics ?? null;
  let previousWeather = initial.previousMetrics?.environmental.weather ?? null;
  let previousSeason = initial.previousMetrics?.environmental.seasonId ?? null;
  let previousEventIds = new Set<string>();
  let actions = emptyActions();
  const deadBySpecies = new Map<VegetationSpeciesId, number>();
  for (const species of SPECIES_LIST) {
    const value = initial.plantDeadBySpecies?.[species.id];
    if (typeof value === 'number' && Number.isFinite(value)) {
      deadBySpecies.set(species.id, Math.max(0, Math.floor(value)));
    }
  }

  return {
    recordPlantAdded(speciesId, count = 1) {
      addCount(actions.plantsAdded, speciesId, Math.max(0, Math.floor(count)));
    },
    recordPlantRemoved(speciesId, count = 1) {
      addCount(actions.plantsRemoved, speciesId, Math.max(0, Math.floor(count)));
    },
    recordOrganismAdded(speciesId, count = 1) {
      addCount(actions.organismsAdded, speciesId, Math.max(0, Math.floor(count)));
    },
    recordOrganismRemoved(speciesId, count = 1) {
      addCount(actions.organismsRemoved, speciesId, Math.max(0, Math.floor(count)));
    },
    getLastTick() {
      return lastTick;
    },
    getPreviousMetrics() {
      return previousMetrics;
    },
    capture(grid, simulation, vegetation, organisms) {
      const tick = Math.max(0, simulation.tick);
      if (tick <= lastTick) {
        return null;
      }

      const metrics = computeWorldMetrics(grid, simulation, vegetation, organisms);
      const events: EventCountDraft[] = [];
      const species: SpeciesMetricValues[] = [];

      const previous = previousMetrics;
      if (previous) {
        if (previous.environmental.rainfallPct === 0 && metrics.environmental.rainfallPct > 0) {
          pushIfPresent(events, event('rain_change', 'environment', 1, undefined, 'Rain started'));
        } else if (
          previous.environmental.rainfallPct > 0 &&
          metrics.environmental.rainfallPct === 0
        ) {
          pushIfPresent(events, event('rain_change', 'environment', 1, undefined, 'Rain stopped'));
        }
        const currentWeather = metrics.environmental.weather ?? simulation.weather;
        if (previousWeather !== null && currentWeather !== previousWeather) {
          pushIfPresent(
            events,
            event(
              'weather_change',
              'environment',
              1,
              undefined,
              `Weather changed from ${previousWeather} to ${currentWeather}`,
            ),
          );
        }
        const currentSeason = metrics.environmental.seasonId ?? null;
        if (previousSeason !== null && currentSeason !== null && currentSeason !== previousSeason) {
          pushIfPresent(
            events,
            event(
              'season_change',
              'environment',
              1,
              undefined,
              `Season changed from ${previousSeason} to ${currentSeason}`,
            ),
          );
        }
        const currentEventIds = new Set(
          (simulation.environment?.events ?? []).map((active) => active.instanceId),
        );
        for (const active of simulation.environment?.events ?? []) {
          if (!previousEventIds.has(active.instanceId)) {
            pushIfPresent(
              events,
              event(
                'environmental_event_started',
                'environment',
                1,
                undefined,
                `${active.type} (${active.origin}, intensity ${Math.round(active.intensity * 100)}%)`,
              ),
            );
          }
        }
        for (const previousEvent of previousEventIds) {
          if (!currentEventIds.has(previousEvent)) {
            pushIfPresent(
              events,
              event(
                'environmental_event_ended',
                'environment',
                1,
                undefined,
                previousEvent,
              ),
            );
          }
        }
        previousEventIds = currentEventIds;
        previousWeather = currentWeather;
        previousSeason = currentSeason;
        const temperatureDelta = Math.abs(
          metrics.environmental.temperatureC - previous.environmental.temperatureC,
        );
        if (temperatureDelta >= 3) {
          pushIfPresent(
            events,
            event(
              'temperature_change',
              'environment',
              1,
              undefined,
              `Ambient temperature changed by ${temperatureDelta.toFixed(1)} °C between samples`,
            ),
          );
        }
      }

      // Vegetation: births use authoritative entity birth ticks. Natural deaths
      // use the change in retained dead records for the species; this can
      // undercount when old records have already decomposed away.
      for (const definition of SPECIES_LIST) {
        const speciesId = definition.id;
        const livingEntities = vegetation.entities.filter(
          (entity) => !entity.dead && entity.speciesId === speciesId,
        );
        const deadEntities = vegetation.entities.filter(
          (entity) => entity.dead && entity.speciesId === speciesId,
        );
        const bornEntities = vegetation.entities.filter(
          (entity) => entity.speciesId === speciesId && entity.birthTick > lastTick && entity.birthTick <= tick,
        );
        const added = actions.plantsAdded[speciesId] ?? 0;
        const removed = actions.plantsRemoved[speciesId] ?? 0;
        const naturalBirths = Math.max(0, bornEntities.length - added);
        const previousDead = deadBySpecies.get(speciesId);
        const currentDead = deadEntities.length;
        const naturalDeaths =
          previousDead === undefined ? 0 : Math.max(0, currentDead - previousDead);

        let healthSum = 0;
        let biomass = 0;
        for (const entity of livingEntities) {
          healthSum += Math.max(0, Math.min(1, entity.health));
          biomass += Math.max(0, entity.biomass);
        }

        species.push({
          category: 'vegetation',
          speciesId,
          population: livingEntities.length,
          births: naturalBirths,
          naturalDeaths,
          predationDeaths: 0,
          introductions: added,
          removals: removed,
          averageHealthPct:
            livingEntities.length === 0 ? null : (healthSum / livingEntities.length) * 100,
          totalBiomass: biomass,
          deadRecords: currentDead,
        });

        deadBySpecies.set(speciesId, currentDead);

        pushIfPresent(events, event('plant_birth', 'biological', naturalBirths, speciesId));
        pushIfPresent(events, event('plant_death', 'biological', naturalDeaths, speciesId));
        pushIfPresent(events, event('plant_introduced', 'user', added, speciesId));
        pushIfPresent(events, event('plant_removed', 'user', removed, speciesId));
      }

      // Organism events are authoritative for reproduction and mortality.
      const intervalEvents = organisms.events.filter(
        (item) => item.tick > lastTick && item.tick <= tick,
      );
      let pollinations = 0;
      let vegetationDamage = 0;
      let predationEvents = 0;

      for (const item of intervalEvents) {
        if (item.type === 'pollination') {
          pollinations += 1;
        } else if (item.type === 'vegetation_damage') {
          vegetationDamage += 1;
        } else if (item.type === 'predation') {
          predationEvents += 1;
        } else if (item.type === 'species_extinct') {
          pushIfPresent(events, event('species_extinct', 'biological', 1, item.speciesId));
        }
      }

      for (const definition of ORGANISM_SPECIES_LIST) {
        const speciesId = definition.id;
        const livingEntities = organisms.entities.filter(
          (entity) => !entity.dead && entity.speciesId === speciesId,
        );
        const born = intervalEvents.filter(
          (item) => item.type === 'organism_born' && item.speciesId === speciesId,
        ).length;
        const introducedEvents = intervalEvents.filter(
          (item) => item.type === 'organism_introduced' && item.speciesId === speciesId,
        ).length;
        const actionAdded = actions.organismsAdded[speciesId] ?? 0;
        const introduced = Math.max(introducedEvents, actionAdded);

        let naturalDeaths = 0;
        let predationDeaths = 0;
        let removedDeaths = 0;
        const speciesCauseCounts = new Map<string, number>();
        for (const item of intervalEvents) {
          if (item.type !== 'organism_died' || item.speciesId !== speciesId) {
            continue;
          }
          const cause = item.cause ?? 'stress';
          if (cause === 'predation') {
            predationDeaths += 1;
          } else if (cause === 'removed') {
            removedDeaths += 1;
          } else {
            naturalDeaths += 1;
          }
          speciesCauseCounts.set(cause, (speciesCauseCounts.get(cause) ?? 0) + 1);
        }
        const actionRemoved = actions.organismsRemoved[speciesId] ?? 0;
        const removals = Math.max(removedDeaths, actionRemoved);

        let healthSum = 0;
        for (const entity of livingEntities) {
          healthSum += Math.max(0, Math.min(1, entity.health));
        }

        species.push({
          category: 'organism',
          speciesId,
          population: livingEntities.length,
          births: born,
          naturalDeaths,
          predationDeaths,
          introductions: introduced,
          removals,
          averageHealthPct:
            livingEntities.length === 0 ? null : (healthSum / livingEntities.length) * 100,
          totalBiomass: livingEntities.length * definition.bodyBiomass,
          deadRecords: 0,
        });

        pushIfPresent(events, event('organism_birth', 'biological', born, speciesId));
        if (predationDeaths > 0) {
          pushIfPresent(events, event('organism_death', 'biological', predationDeaths, speciesId, 'predation'));
        }
        if (removals > 0) {
          pushIfPresent(events, event('organism_removed', 'user', removals, speciesId));
        }
        if (introduced > 0) {
          pushIfPresent(events, event('organism_introduced', 'user', introduced, speciesId));
        }
        for (const [cause, count] of speciesCauseCounts) {
          if (cause === 'predation' || cause === 'removed') {
            continue;
          }
          pushIfPresent(
            events,
            event('organism_death', 'biological', count, speciesId, `natural: ${cause}`),
          );
        }
      }

      pushIfPresent(events, event('pollination', 'biological', pollinations));
      pushIfPresent(events, event('vegetation_damage', 'biological', vegetationDamage));
      pushIfPresent(events, event('predation', 'biological', predationEvents));

      const draft: AnalyticsSampleDraft = {
        tick,
        simulatedDay: metrics.simulatedDay,
        worldRevision: metrics.worldRevision,
        metrics,
        species,
        events,
      };

      lastTick = tick;
      previousMetrics = metrics;
      actions = emptyActions();
      return draft;
    },
  };
}

/** Build a session from the last persisted sample's species rows. */
export function samplingInitialFromSpecies(
  lastTick: number,
  speciesRows: readonly { category: string; speciesId: string; deadRecords: number }[],
): SamplingInitialState {
  const plantDeadBySpecies: Partial<Record<VegetationSpeciesId, number>> = {};
  for (const row of speciesRows) {
    if (row.category === 'vegetation') {
      plantDeadBySpecies[row.speciesId as VegetationSpeciesId] = Math.max(
        0,
        Math.floor(row.deadRecords),
      );
    }
  }
  return { lastTick, plantDeadBySpecies };
}

/** Species biomass fallback for observations that only need a label. */
export function organismBiomassFor(speciesId: OrganismSpeciesId): number {
  return getOrganismSpecies(speciesId).bodyBiomass;
}

/** Plant maturity helper shared by observation summaries. */
export function isMaturePlant(speciesId: VegetationSpeciesId, growth: number): boolean {
  return growth >= getPlantSpecies(speciesId).matureGrowth;
}
