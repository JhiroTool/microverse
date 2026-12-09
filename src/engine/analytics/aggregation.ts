import {
  METRIC_DEFINITIONS,
  type AnalyticsSample,
  type DailyAggregate,
  type DailySpeciesAggregate,
  type MetricRange,
} from '@/domain/analytics/types';

import { metricValue } from './metrics';

/**
 * Daily aggregation preserves the shape of each metric:
 * - continuous values keep min/max/mean and start/end;
 * - populations keep start/end/min/max rather than being summed;
 * - event counters are summed from non-overlapping sample intervals.
 */

export interface AggregateGroup {
  simulatedDay: number;
  samples: AnalyticsSample[];
}

export function groupSamplesByDay(samples: readonly AnalyticsSample[]): AggregateGroup[] {
  const byDay = new Map<number, AnalyticsSample[]>();
  for (const sample of samples) {
    const list = byDay.get(sample.simulatedDay);
    if (list) {
      list.push(sample);
    } else {
      byDay.set(sample.simulatedDay, [sample]);
    }
  }
  return [...byDay.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([simulatedDay, group]) => ({
      simulatedDay,
      samples: [...group].sort((left, right) => left.tick - right.tick),
    }));
}

function rangeFor(values: readonly number[]): MetricRange | null {
  if (values.length === 0) {
    return null;
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) {
      continue;
    }
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return null;
  }
  return {
    min,
    max,
    mean: sum / values.length,
    start: values[0] ?? min,
    end: values[values.length - 1] ?? max,
    count: values.length,
  };
}

function aggregateSpecies(samples: readonly AnalyticsSample[]): DailySpeciesAggregate[] {
  const groups = new Map<
    string,
    {
      category: DailySpeciesAggregate['category'];
      speciesId: DailySpeciesAggregate['speciesId'];
      populations: number[];
      births: number;
      naturalDeaths: number;
      predationDeaths: number;
      introductions: number;
      removals: number;
    }
  >();

  for (const sample of samples) {
    for (const entry of sample.species) {
      const key = `${entry.category}:${entry.speciesId}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          category: entry.category,
          speciesId: entry.speciesId,
          populations: [],
          births: 0,
          naturalDeaths: 0,
          predationDeaths: 0,
          introductions: 0,
          removals: 0,
        };
        groups.set(key, group);
      }
      group.populations.push(entry.population);
      group.births += entry.births;
      group.naturalDeaths += entry.naturalDeaths;
      group.predationDeaths += entry.predationDeaths;
      group.introductions += entry.introductions;
      group.removals += entry.removals;
    }
  }

  return [...groups.values()].map((group) => ({
    category: group.category,
    speciesId: group.speciesId,
    startPopulation: group.populations[0] ?? 0,
    endPopulation: group.populations[group.populations.length - 1] ?? 0,
    minPopulation: group.populations.length === 0 ? 0 : Math.min(...group.populations),
    maxPopulation: group.populations.length === 0 ? 0 : Math.max(...group.populations),
    births: group.births,
    naturalDeaths: group.naturalDeaths,
    predationDeaths: group.predationDeaths,
    introductions: group.introductions,
    removals: group.removals,
  }));
}

export function aggregateDay(
  worldId: string,
  segmentId: string,
  group: AggregateGroup,
  createdAt: number,
): DailyAggregate | null {
  if (group.samples.length === 0) {
    return null;
  }
  const sorted = [...group.samples].sort((left, right) => left.tick - right.tick);
  const last = sorted[sorted.length - 1];
  if (!last) {
    return null;
  }
  const ranges: DailyAggregate['ranges'] = {};
  for (const definition of METRIC_DEFINITIONS) {
    const values = sorted
      .map((sample) => metricValue(sample.metrics, definition.id))
      .filter((value) => Number.isFinite(value));
    const range = rangeFor(values);
    if (range) {
      ranges[definition.id] = range;
    }
  }

  return {
    worldId,
    segmentId,
    simulatedDay: group.simulatedDay,
    startTick: sorted[0]?.tick ?? last.tick,
    endTick: last.tick,
    sampleCount: sorted.length,
    metrics: last.metrics,
    ranges,
    species: aggregateSpecies(sorted),
    createdAt,
  };
}

/**
 * Downsample for charts while retaining the first/last observations and the
 * series' global minimum and maximum. Remaining slots are evenly spaced.
 * The result never exceeds `limit` points and never invents a value.
 */
export function downsamplePoints<T extends { tick: number; value: number }>(
  points: readonly T[],
  limit: number,
): T[] {
  if (points.length <= limit || limit <= 0) {
    return [...points];
  }
  const sorted = [...points].sort((left, right) => left.tick - right.tick);
  if (limit === 1) {
    return [sorted[sorted.length - 1] as T];
  }
  if (limit === 2) {
    return [sorted[0] as T, sorted[sorted.length - 1] as T];
  }

  let minIndex = 0;
  let maxIndex = 0;
  for (let index = 1; index < sorted.length; index += 1) {
    const value = (sorted[index] as T).value;
    if (value < (sorted[minIndex] as T).value) {
      minIndex = index;
    }
    if (value > (sorted[maxIndex] as T).value) {
      maxIndex = index;
    }
  }

  const selected = new Set<number>([0, sorted.length - 1, minIndex, maxIndex]);
  const remaining = Math.max(0, limit - selected.size);
  for (let slot = 1; slot <= remaining; slot += 1) {
    const index = Math.round((slot * (sorted.length - 1)) / (remaining + 1));
    selected.add(index);
  }
  // Evenly spaced candidates can collide with mandatory indices. Fill any
  // spare slots deterministically so charts stay bounded without padding.
  for (let index = 0; index < sorted.length && selected.size < limit; index += 1) {
    selected.add(index);
  }

  return [...selected]
    .sort((left, right) => left - right)
    .slice(0, limit)
    .map((index) => sorted[index] as T);
}
