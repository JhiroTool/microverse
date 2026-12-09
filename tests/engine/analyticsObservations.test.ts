import { describe, expect, it } from 'vitest';

import {
  buildConditionDimensions,
  buildTrendObservations,
} from '@/engine/analytics/observations';
import { makeMetrics } from '../helpers/analyticsFixtures';

describe('ecosystem condition dimensions', () => {
  it('handles an intentionally empty world without artificial zero scores', () => {
    const dimensions = buildConditionDimensions(
      makeMetrics({
        vegetation: {
          living: 0,
          deadRecords: 0,
          coveragePct: 0,
          speciesRichness: 0,
          averageHealthPct: null,
          totalBiomass: 0,
          mature: 0,
          stressed: 0,
          populations: {},
        },
        organisms: {
          living: 0,
          speciesRichness: 0,
          averageHealthPct: null,
          averageEnergyPct: null,
          averageHungerPct: null,
          criticallyHungry: 0,
          stressed: 0,
          immature: 0,
          populations: {},
        },
        resources: { totalNectar: 0, totalAquaticFood: 0, totalOrganicMatter: 0, aquaticTiles: 0, floweringPlants: 0 },
        environmental: { meanSoilMoisture: 0, meanSoilNutrients: 0, waterCoveragePct: 0 },
      }),
    );
    expect(dimensions.find((entry) => entry.id === 'vegetation')?.status).toBe('not_applicable');
    expect(dimensions.find((entry) => entry.id === 'organisms')?.status).toBe('not_applicable');
    expect(dimensions.find((entry) => entry.id === 'biodiversity')?.status).toBe('not_applicable');
    expect(dimensions.find((entry) => entry.id === 'resources')?.status).toBe('neutral');
    expect(dimensions.find((entry) => entry.id === 'vegetation')?.status).toBe('not_applicable');
    expect(dimensions.find((entry) => entry.id === 'vegetation')?.summary).toContain('No living vegetation');
  });

  it('uses documented thresholds for resource and biological condition', () => {
    const healthy = buildConditionDimensions(makeMetrics());
    expect(healthy.find((entry) => entry.id === 'resources')?.status).toBe('good');
    expect(healthy.find((entry) => entry.id === 'vegetation')?.status).toBe('good');
    expect(healthy.find((entry) => entry.id === 'organisms')?.status).toBe('watch');
    expect(healthy.find((entry) => entry.id === 'biodiversity')?.status).toBe('neutral');

    const stressed = buildConditionDimensions(
      makeMetrics({
        environmental: { meanSoilMoisture: 40, meanSoilNutrients: 20, waterCoveragePct: 0 },
        vegetation: { living: 10, averageHealthPct: 40, stressed: 8, coveragePct: 10, deadRecords: 0, speciesRichness: 2, totalBiomass: 30, mature: 2, populations: { grass: 10 } },
        organisms: { living: 10, averageHealthPct: 40, criticallyHungry: 6, stressed: 5, averageEnergyPct: 30, averageHungerPct: 80, immature: 3, speciesRichness: 1, populations: { fish: 10 } },
      }),
    );
    expect(stressed.find((entry) => entry.id === 'resources')?.status).toBe('stress');
    expect(stressed.find((entry) => entry.id === 'vegetation')?.status).toBe('stress');
    expect(stressed.find((entry) => entry.id === 'organisms')?.status).toBe('stress');
  });
});

describe('rule-based trend observations', () => {
  it('returns no historical observation without a previous sample', () => {
    expect(buildTrendObservations(null, makeMetrics())).toEqual([]);
  });

  it('reports measured changes with units and no unsupported causation', () => {
    const previous = makeMetrics({
      tick: 36,
      environmental: { temperatureC: 15, waterCoveragePct: 10, meanSoilNutrients: 120 },
      vegetation: { living: 10, totalBiomass: 40, deadRecords: 0, coveragePct: 20, speciesRichness: 2, averageHealthPct: 80, mature: 4, stressed: 1, populations: { grass: 10 } },
      organisms: { living: 6, averageHealthPct: 75, averageEnergyPct: 70, averageHungerPct: 30, criticallyHungry: 1, stressed: 1, immature: 2, speciesRichness: 2, populations: { bee: 6 } },
    });
    const current = makeMetrics({
      tick: 72,
      environmental: { temperatureC: 19, waterCoveragePct: 13, meanSoilNutrients: 110 },
      vegetation: { living: 16, totalBiomass: 55, deadRecords: 0, coveragePct: 24, speciesRichness: 2, averageHealthPct: 80, mature: 4, stressed: 1, populations: { grass: 16 } },
      organisms: { living: 4, averageHealthPct: 75, averageEnergyPct: 70, averageHungerPct: 30, criticallyHungry: 1, stressed: 1, immature: 2, speciesRichness: 2, populations: { bee: 4 } },
    });

    const observations = buildTrendObservations(previous, current);
    expect(observations.find((entry) => entry.id === 'trend:plants')?.detail).toContain('10 to 16');
    expect(observations.find((entry) => entry.id === 'trend:organisms')?.detail).toContain('6 to 4');
    expect(observations.find((entry) => entry.id === 'trend:temperature')?.detail).toContain('15.0 °C to 19.0 °C');
    expect(observations.find((entry) => entry.id === 'trend:water')?.detail).toContain('10.0% to 13.0%');
    const association = observations.find((entry) => entry.id === 'trend:nutrient-biomass');
    expect(association?.detail).toContain('observed together');
    expect(association?.detail).toContain('do not establish');
    expect(observations.map((entry) => entry.detail).join(' ')).not.toMatch(/caused by|proves|scientific forecast/i);
  });

  it('omits changes below documented material thresholds', () => {
    const observations = buildTrendObservations(
      makeMetrics({ tick: 36 }),
      makeMetrics({ tick: 72, vegetation: { living: 11 }, organisms: { living: 7 } }),
    );
    expect(observations).toEqual([]);
  });
});
