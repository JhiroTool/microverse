import { describe, expect, it } from 'vitest';

import type { AnalyticsSampleDraft } from '@/domain/analytics/types';
import { computeWorldMetrics } from '@/engine/analytics/metrics';
import { createSamplingSession, samplingInitialFromSpecies } from '@/engine/analytics/sampling';
import { makeMetrics, makeWorld, organism, plant } from '../helpers/analyticsFixtures';

function speciesRow(draft: AnalyticsSampleDraft, speciesId: string, category: 'vegetation' | 'organism') {
  return draft.species.find((row) => row.speciesId === speciesId && row.category === category);
}

function eventCount(draft: AnalyticsSampleDraft, kind: string, detail?: string): number {
  return draft.events
    .filter((event) => event.kind === kind && (detail === undefined || event.detail === detail))
    .reduce((sum, event) => sum + event.count, 0);
}

describe('history sampling session', () => {
  it('captures a baseline at tick zero and refuses duplicate boundaries', () => {
    const world = makeWorld(0);
    world.vegetation.entities = [plant('grass', { id: 1 })];
    const session = createSamplingSession({ lastTick: -1 });

    const baseline = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    expect(baseline?.tick).toBe(0);
    expect(baseline?.species.find((row) => row.speciesId === 'grass')?.population).toBe(1);
    expect(session.getLastTick()).toBe(0);
    expect(
      session.capture(world.grid, world.simulation, world.vegetation, world.organisms),
    ).toBeNull();
  });

  it('uses entity birth ticks and retained dead records for plant interval accounting', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [
      plant('grass', { id: 1, birthTick: 0 }),
      plant('grass', { id: 2, birthTick: 12 }),
      plant('wildflower', { id: 3, birthTick: 0 }),
    ];
    const session = createSamplingSession({
      lastTick: 0,
      previousMetrics: makeMetrics({
        tick: 0,
        environmental: { temperatureC: 18, rainfallPct: 0 },
      }),
    });
    const first = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    expect(first).not.toBeNull();
    const grass = speciesRow(first as AnalyticsSampleDraft, 'grass', 'vegetation');
    expect(grass).toMatchObject({
      population: 2,
      births: 1,
      naturalDeaths: 0,
      introductions: 0,
      removals: 0,
      deadRecords: 0,
    });
    expect(eventCount(first as AnalyticsSampleDraft, 'plant_birth')).toBe(1);

    world.vegetation.entities = [
      ...world.vegetation.entities,
      plant('grass', { id: 4, birthTick: 0, dead: true }),
    ];
    world.simulation = { ...world.simulation, tick: 72 };
    const second = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    const secondGrass = speciesRow(second as AnalyticsSampleDraft, 'grass', 'vegetation');
    expect(secondGrass?.naturalDeaths).toBe(1);
    expect(secondGrass?.deadRecords).toBe(1);
    expect(eventCount(second as AnalyticsSampleDraft, 'plant_death')).toBe(1);
  });

  it('separates manual introductions and removals from natural births and deaths', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [
      plant('grass', { id: 1, birthTick: 30 }),
      plant('grass', { id: 2, birthTick: 31 }),
    ];
    const session = createSamplingSession({
      lastTick: 24,
      previousMetrics: makeMetrics({
        tick: 24,
        environmental: { temperatureC: 18, rainfallPct: 0 },
      }),
    });
    session.recordPlantAdded('grass', 2);
    session.recordPlantRemoved('grass', 1);
    session.recordOrganismAdded('bee', 1);
    session.recordOrganismRemoved('bee', 2);

    const draft = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    ) as AnalyticsSampleDraft;
    const grass = speciesRow(draft, 'grass', 'vegetation');
    const bee = speciesRow(draft, 'bee', 'organism');

    expect(grass).toMatchObject({
      births: 0,
      naturalDeaths: 0,
      introductions: 2,
      removals: 1,
    });
    expect(bee).toMatchObject({
      births: 0,
      naturalDeaths: 0,
      introductions: 1,
      removals: 2,
    });
    expect(eventCount(draft, 'plant_birth')).toBe(0);
    expect(eventCount(draft, 'plant_introduced')).toBe(2);
    expect(eventCount(draft, 'plant_removed')).toBe(1);
    expect(eventCount(draft, 'organism_introduced')).toBe(1);
    expect(eventCount(draft, 'organism_removed')).toBe(2);
  });

  it('separates natural, predation and manual organism mortality without double-counted events', () => {
    const world = makeWorld(36);
    world.organisms.entities = [
      organism('bee', { id: 1 }),
      organism('bee', { id: 2 }),
      organism('ant', { id: 3 }),
    ];
    world.organisms.events = [
      { type: 'organism_born', tick: 30, speciesId: 'bee' },
      { type: 'organism_introduced', tick: 31, speciesId: 'bee' },
      { type: 'organism_died', tick: 32, speciesId: 'bee', cause: 'age' },
      { type: 'organism_died', tick: 33, speciesId: 'bee', cause: 'predation' },
      { type: 'organism_died', tick: 34, speciesId: 'bee', cause: 'removed' },
      { type: 'pollination', tick: 34, speciesId: 'bee' },
      { type: 'predation', tick: 35, speciesId: 'frog' },
    ];
    const session = createSamplingSession({
      lastTick: 24,
      previousMetrics: makeMetrics({
        tick: 24,
        environmental: { temperatureC: 18, rainfallPct: 0 },
      }),
    });
    const draft = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    ) as AnalyticsSampleDraft;
    const bee = speciesRow(draft, 'bee', 'organism');

    expect(bee).toMatchObject({
      births: 1,
      naturalDeaths: 1,
      predationDeaths: 1,
      introductions: 1,
      removals: 1,
    });
    expect(eventCount(draft, 'organism_death')).toBe(2);
    expect(eventCount(draft, 'organism_death', 'natural: age')).toBe(1);
    expect(eventCount(draft, 'organism_death', 'predation')).toBe(1);
    expect(eventCount(draft, 'organism_removed')).toBe(1);
    expect(eventCount(draft, 'pollination')).toBe(1);
    expect(eventCount(draft, 'predation')).toBe(1);
    expect(draft.events.some((event) => event.detail === 'natural')).toBe(false);
  });

  it('does not consume biological RNG state while observing', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [plant('grass', { id: 1, birthTick: 1 })];
    world.organisms.entities = [organism('bee', { id: 1, birthTick: 1 })];
    const plantRng = world.vegetation.rngState;
    const organismRng = world.organisms.rngState;
    const session = createSamplingSession({ lastTick: 0 });
    session.capture(world.grid, world.simulation, world.vegetation, world.organisms);
    expect(world.vegetation.rngState).toBe(plantRng);
    expect(world.organisms.rngState).toBe(organismRng);
  });

  it('reconstructs retained plant dead-record state from persisted species rows', () => {
    const initial = samplingInitialFromSpecies(36, [
      { category: 'vegetation', speciesId: 'grass', deadRecords: 4 },
      { category: 'organism', speciesId: 'bee', deadRecords: 0 },
    ]);
    expect(initial.lastTick).toBe(36);
    expect(initial.plantDeadBySpecies).toEqual({ grass: 4 });
  });

  it('matches one sampling pass to the same metrics as a direct measurement', () => {
    const world = makeWorld(36);
    world.vegetation.entities = [plant('grass', { id: 1 })];
    world.organisms.entities = [organism('earthworm', { id: 1 })];
    const session = createSamplingSession({ lastTick: 0 });
    const draft = session.capture(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    const direct = computeWorldMetrics(
      world.grid,
      world.simulation,
      world.vegetation,
      world.organisms,
    );
    expect(draft?.metrics).toEqual(direct);
  });
});
