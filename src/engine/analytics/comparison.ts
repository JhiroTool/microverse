import type { WorldMetrics } from '@/domain/analytics/types';
import type { ComparisonMetric, SnapshotComparison } from '@/domain/observations/types';

function change(current: number | null, baseline: number | null): number | null {
  if (current === null || baseline === null) {
    return null;
  }
  return current - baseline;
}

function percent(current: number | null, baseline: number | null): number | null {
  if (current === null || baseline === null || baseline === 0) {
    return null;
  }
  return ((current - baseline) / Math.abs(baseline)) * 100;
}

/** Compares two states using exactly the same metric definitions. */
export function compareMetrics(
  current: WorldMetrics,
  baseline: WorldMetrics,
): SnapshotComparison {
  const definitions: {
    id: string;
    label: string;
    unit: string;
    current: number | null;
    baseline: number | null;
  }[] = [
    {
      id: 'tick',
      label: 'Simulated step',
      unit: 'ticks',
      current: current.tick,
      baseline: baseline.tick,
    },
    {
      id: 'plants',
      label: 'Living vegetation',
      unit: 'plants',
      current: current.vegetation.living,
      baseline: baseline.vegetation.living,
    },
    {
      id: 'organisms',
      label: 'Living organisms',
      unit: 'organisms',
      current: current.organisms.living,
      baseline: baseline.organisms.living,
    },
    {
      id: 'richness',
      label: 'Combined species richness',
      unit: 'species',
      current: current.combinedSpeciesRichness,
      baseline: baseline.combinedSpeciesRichness,
    },
    {
      id: 'waterCoverage',
      label: 'Surface-water coverage',
      unit: '%',
      current: current.environmental.waterCoveragePct,
      baseline: baseline.environmental.waterCoveragePct,
    },
    {
      id: 'moisture',
      label: 'Mean soil moisture',
      unit: '0–255',
      current: current.environmental.meanSoilMoisture,
      baseline: baseline.environmental.meanSoilMoisture,
    },
    {
      id: 'nutrients',
      label: 'Mean available nutrients',
      unit: '0–255',
      current: current.environmental.meanSoilNutrients,
      baseline: baseline.environmental.meanSoilNutrients,
    },
    {
      id: 'organic',
      label: 'Total organic matter',
      unit: 'tile units',
      current: current.resources.totalOrganicMatter,
      baseline: baseline.resources.totalOrganicMatter,
    },
    {
      id: 'plantHealth',
      label: 'Average plant health',
      unit: '%',
      current: current.vegetation.averageHealthPct,
      baseline: baseline.vegetation.averageHealthPct,
    },
    {
      id: 'organismHealth',
      label: 'Average organism health',
      unit: '%',
      current: current.organisms.averageHealthPct,
      baseline: baseline.organisms.averageHealthPct,
    },
  ];

  const metrics: ComparisonMetric[] = definitions.map((definition) => ({
    ...definition,
    delta: change(definition.current, definition.baseline),
    percentChange: percent(definition.current, definition.baseline),
  }));

  return {
    currentTick: current.tick,
    baselineTick: baseline.tick,
    currentDay: current.simulatedDay,
    baselineDay: baseline.simulatedDay,
    metrics,
  };
}
