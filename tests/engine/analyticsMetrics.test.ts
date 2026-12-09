import { describe, expect, it } from 'vitest';

import { computeWorldMetrics, metricValue, shannonDiversity } from '@/engine/analytics/metrics';
import { makeWorld, organism, plant } from '../helpers/analyticsFixtures';

describe('current ecosystem metrics', () => {
  it('measures populations, richness, coverage and resources from authoritative state', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [
      plant('grass', { id: 1, health: 0.8, biomass: 0.5 }),
      plant('wildflower', { id: 2, health: 0.9, biomass: 0.7 }),
    ];
    world.organisms.entities = [
      organism('earthworm', { id: 1 }),
      organism('bee', { id: 2, health: 0.6 }),
    ];
    world.organisms.nectar.fill(2);
    world.organisms.aquaticFood.fill(1);
    world.vegetation.organicMatter.fill(3);

    const metrics = computeWorldMetrics(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );

    expect(metrics.vegetation.living).toBe(2);
    expect(metrics.vegetation.speciesRichness).toBe(2);
    expect(metrics.vegetation.coveragePct).toBeCloseTo((2 / 64) * 100, 6);
    expect(metrics.vegetation.averageHealthPct).toBeCloseTo(85, 6);
    expect(metrics.vegetation.populations).toEqual({ grass: 1, wildflower: 1 });
    expect(metrics.organisms.living).toBe(2);
    expect(metrics.organisms.speciesRichness).toBe(2);
    expect(metrics.organisms.averageHealthPct).toBeCloseTo(70, 6);
    expect(metrics.combinedSpeciesRichness).toBe(4);
    expect(metrics.resources.totalNectar).toBe(128);
    expect(metrics.resources.totalAquaticFood).toBe(64);
    expect(metrics.resources.totalOrganicMatter).toBe(192);
    expect(metrics.resources.aquaticTiles).toBe(0);
    expect(metrics.simulatedDay).toBe(1);
    expect(metrics.simulatedHour).toBe(6);
  });

  it('returns not-applicable averages for an empty ecosystem', () => {
    const world = makeWorld(0);
    const metrics = computeWorldMetrics(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );

    expect(metrics.vegetation.living).toBe(0);
    expect(metrics.vegetation.averageHealthPct).toBeNull();
    expect(metrics.organisms.living).toBe(0);
    expect(metrics.organisms.averageHealthPct).toBeNull();
    expect(metrics.organisms.averageEnergyPct).toBeNull();
    expect(metrics.combinedSpeciesRichness).toBe(0);
    expect(metrics.shannonVegetation).toBe(0);
    expect(metrics.shannonOrganisms).toBe(0);
    expect(metricValue(metrics, 'plantHealth')).toBeNaN();
    expect(metricValue(metrics, 'organismHealth')).toBeNaN();
  });

  it('sanitizes non-finite environmental state rather than displaying invalid numbers', () => {
    const world = makeWorld(36);
    world.simulation = {
      ...world.simulation,
      temperature: Number.NaN,
      humidity: Number.POSITIVE_INFINITY,
      sunlight: Number.NaN,
      rainfallIntensity: Number.NaN,
    };
    const metrics = computeWorldMetrics(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    expect(metrics.environmental.temperatureC).toBe(0);
    expect(metrics.environmental.humidityPct).toBe(0);
    expect(metrics.environmental.sunlightPct).toBe(0);
    expect(metrics.environmental.rainfallPct).toBe(0);
    expect(Number.isFinite(metrics.environmental.meanSoilMoisture)).toBe(true);
  });

  it('does not mutate simulation state while measuring', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [plant('grass', { id: 1 })];
    world.organisms.entities = [organism('bee', { id: 1 })];
    const vegetationBefore = JSON.stringify(world.vegetation.entities);
    const organismBefore = JSON.stringify(world.organisms.entities);
    const rngBefore = [world.vegetation.rngState, world.organisms.rngState];
    const revisionBefore = world.simulation.revision;

    computeWorldMetrics(world.grid, world.simulation, world.vegetation, world.organisms);

    expect(JSON.stringify(world.vegetation.entities)).toBe(vegetationBefore);
    expect(JSON.stringify(world.organisms.entities)).toBe(organismBefore);
    expect([world.vegetation.rngState, world.organisms.rngState]).toEqual(rngBefore);
    expect(world.simulation.revision).toBe(revisionBefore);
  });
});

describe('Shannon diversity', () => {
  it('handles empty and single-species populations safely', () => {
    expect(shannonDiversity([])).toBe(0);
    expect(shannonDiversity([0, 0])).toBe(0);
    expect(shannonDiversity([7])).toBeCloseTo(0, 12);
  });

  it('uses natural log proportions and ignores absent species', () => {
    expect(shannonDiversity([1, 1])).toBeCloseTo(Math.log(2), 12);
    expect(shannonDiversity([1, 1, 0])).toBeCloseTo(Math.log(2), 12);
    expect(shannonDiversity([3, 1])).toBeCloseTo(
      -(0.75 * Math.log(0.75) + 0.25 * Math.log(0.25)),
      12,
    );
  });
});
