import { describe, expect, it } from 'vitest';

import { compareMetrics } from '@/engine/analytics/comparison';
import { makeMetrics } from '../helpers/analyticsFixtures';

describe('snapshot comparison', () => {
  it('computes identical-unit deltas without mutating either state', () => {
    const current = makeMetrics({
      tick: 144,
      simulatedDay: 2,
      environmental: { temperatureC: 20, waterCoveragePct: 15, meanSoilMoisture: 100, meanSoilNutrients: 80 },
      vegetation: { living: 8, averageHealthPct: 70, deadRecords: 0, coveragePct: 20, speciesRichness: 2, totalBiomass: 30, mature: 3, stressed: 1, populations: { grass: 8 } },
      organisms: { living: 4, averageHealthPct: 60, averageEnergyPct: 60, averageHungerPct: 40, criticallyHungry: 1, stressed: 1, immature: 1, speciesRichness: 1, populations: { bee: 4 } },
      resources: { totalOrganicMatter: 200, totalNectar: 100, totalAquaticFood: 0, aquaticTiles: 4, floweringPlants: 2 },
    });
    const baseline = makeMetrics({
      tick: 36,
      simulatedDay: 1,
      environmental: { temperatureC: 18, waterCoveragePct: 10, meanSoilMoisture: 140, meanSoilNutrients: 120 },
      vegetation: { living: 12, averageHealthPct: 80, deadRecords: 0, coveragePct: 20, speciesRichness: 2, totalBiomass: 40, mature: 4, stressed: 1, populations: { grass: 12 } },
      organisms: { living: 6, averageHealthPct: 75, averageEnergyPct: 70, averageHungerPct: 30, criticallyHungry: 1, stressed: 1, immature: 2, speciesRichness: 2, populations: { bee: 6 } },
      resources: { totalOrganicMatter: 300, totalNectar: 200, totalAquaticFood: 80, aquaticTiles: 8, floweringPlants: 4 },
    });
    const currentBefore = JSON.stringify(current);
    const baselineBefore = JSON.stringify(baseline);

    const comparison = compareMetrics(current, baseline);
    expect(comparison.currentTick).toBe(144);
    expect(comparison.baselineTick).toBe(36);
    expect(comparison.currentDay).toBe(2);
    expect(comparison.baselineDay).toBe(1);
    expect(comparison.metrics.find((entry) => entry.id === 'plants')).toMatchObject({
      current: 8,
      baseline: 12,
      delta: -4,
      percentChange: (-4 / 12) * 100,
    });
    expect(comparison.metrics.find((entry) => entry.id === 'waterCoverage')?.delta).toBe(5);
    expect(comparison.metrics.find((entry) => entry.id === 'plantHealth')?.delta).toBe(-10);
    expect(JSON.stringify(current)).toBe(currentBefore);
    expect(JSON.stringify(baseline)).toBe(baselineBefore);
  });

  it('returns null percentage change for a zero baseline and null health values', () => {
    const empty = makeMetrics({
      vegetation: { living: 0, averageHealthPct: null, deadRecords: 0, coveragePct: 0, speciesRichness: 0, totalBiomass: 0, mature: 0, stressed: 0, populations: {} },
      organisms: { living: 0, averageHealthPct: null, averageEnergyPct: null, averageHungerPct: null, criticallyHungry: 0, stressed: 0, immature: 0, speciesRichness: 0, populations: {} },
    });
    const current = makeMetrics({ vegetation: { living: 2, averageHealthPct: 60 }, organisms: { living: 3, averageHealthPct: 50 } });
    const comparison = compareMetrics(current, empty);

    expect(comparison.metrics.find((entry) => entry.id === 'plants')?.percentChange).toBeNull();
    expect(comparison.metrics.find((entry) => entry.id === 'plantHealth')?.delta).toBeNull();
    expect(comparison.metrics.find((entry) => entry.id === 'organismHealth')?.current).toBe(50);
  });

  it('records zero change for identical states', () => {
    const metrics = makeMetrics();
    const comparison = compareMetrics(metrics, metrics);
    for (const entry of comparison.metrics) {
      expect(entry.delta).toBe(0);
      expect(entry.percentChange).toBe(entry.baseline === 0 ? null : 0);
    }
  });
});
