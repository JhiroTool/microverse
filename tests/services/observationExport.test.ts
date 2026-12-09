import { describe, expect, it } from 'vitest';

import type { AnalyticsSample, DailyAggregate, HistorySegment, SpeciesSample } from '@/domain/analytics/types';
import { makeMetrics } from '../helpers/analyticsFixtures';
import {
  buildObservationCsv,
  buildObservationJson,
  type ExportData,
} from '@/engine/analytics/report';

function makeExportData(): ExportData {
  const metrics = makeMetrics({ tick: 36, simulatedDay: 1, vegetation: { living: 7, populations: { grass: 7 } } });
  const sample: AnalyticsSample = {
    id: 1,
    worldId: 'world-a',
    segmentId: 'segment-a',
    tick: 36,
    simulatedDay: 1,
    worldRevision: 1,
    capturedAt: 1000,
    metrics,
    species: [],
  };
  const speciesSample: SpeciesSample & { tick: number } = {
    tick: 36,
    segmentId: 'segment-a',
    category: 'vegetation',
    speciesId: 'grass',
    population: 7,
    births: 2,
    naturalDeaths: 1,
    predationDeaths: 0,
    introductions: 3,
    removals: 1,
    averageHealthPct: 80,
    totalBiomass: 12,
    deadRecords: 0,
  };
  const daily: DailyAggregate = {
    worldId: 'world-a',
    segmentId: 'segment-a',
    simulatedDay: 1,
    startTick: 0,
    endTick: 144,
    sampleCount: 4,
    metrics,
    ranges: {
      temperature: { min: 15, max: 20, mean: 17.5, start: 15, end: 18, count: 4 },
      plantPopulation: { min: 5, max: 8, mean: 7, start: 5, end: 7, count: 4 },
    },
    species: [],
    createdAt: 1000,
  };
  const segment: HistorySegment = {
    id: 'segment-a',
    worldId: 'world-a',
    startTick: 0,
    endTick: null,
    reason: 'initial',
    createdAt: 1000,
    endedAt: null,
    isActive: true,
  };

  return {
    world: {
      id: 'world-a',
      name: 'Moss Bank',
      biomeId: 'temperate_forest',
      seed: 42,
      width: 8,
      height: 8,
      initialTemperature: 18,
      initialHumidity: 60,
      initialWaterCoverage: 10,
      initialVegetationDensity: 30,
      initialBiodiversity: 'low',
      lifecycleStatus: 'ready',
      schemaVersion: 7,
      generationVersion: 1,
      terrainRevision: 1,
      previewRevision: 1,
      preview: null,
      createdAt: 1000,
      updatedAt: 1000,
      lastOpenedAt: 1000,
      progression: {
        enabled: true,
        rate: 'normal',
        maxHours: 24,
        manuallyPaused: false,
        accountedThrough: 1000,
        remainder: 0,
        lastSummary: null,
      },
    } as unknown as ExportData['world'],
    segment,
    fromTick: 0,
    toTick: 36,
    samples: [sample],
    daily: [daily],
    species: [speciesSample],
    events: [
      {
        id: 1,
        worldId: 'world-a',
        segmentId: 'segment-a',
        tick: 30,
        category: 'biological',
        kind: 'plant_birth',
        speciesId: 'grass',
        count: 2,
        x: null,
        y: null,
        detail: null,
        createdAt: 1000,
      },
    ],
  };
}

describe('observation report export', () => {
  it('writes actual sample and daily records with stable columns and units', () => {
    const csv = buildObservationCsv(makeExportData());
    const lines = csv.trimEnd().split('\n');
    expect(lines[0]).toContain('temperature_c');
    expect(lines[0]).toContain('mean_soil_moisture');
    expect(lines[0]).toContain('plant_grass');
    expect(lines[0]).toContain('recorded_plant_births');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('six_hour_sample');
    expect(lines[1]).toContain('360');
    expect(lines[2]).toContain('daily_aggregate');
    expect(lines[2]).toContain('1440');
    for (const line of lines.slice(1)) {
      expect(line).not.toMatch(/NaN|Infinity/);
    }
  });

  it('writes structured JSON with world, segment, range, definitions and events', () => {
    const json = buildObservationJson(makeExportData());
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.format).toBe('microverse-observations');
    expect(parsed.world).toMatchObject({ id: 'world-a', name: 'Moss Bank' });
    expect(parsed.historySegment).toMatchObject({ id: 'segment-a', startTick: 0 });
    expect(parsed.range).toMatchObject({ fromTick: 0, toTick: 36, sampleIntervalTicks: 36, tickMinutes: 10 });
    expect(Array.isArray(parsed.metricDefinitions)).toBe(true);
    expect(parsed.samples).toHaveLength(1);
    expect(parsed.dailyAggregates).toHaveLength(1);
    expect(parsed.events).toHaveLength(1);
    expect(JSON.stringify(parsed.notes)).toContain('not interpolated');
  });

  it('keeps export records reproducible from the same input', () => {
    expect(buildObservationCsv(makeExportData())).toBe(buildObservationCsv(makeExportData()));
  });
});
