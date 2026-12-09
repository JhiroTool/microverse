import { describe, expect, it } from 'vitest';

import { GOALS, evaluateGoal, getGoal, starsFor } from '@/domain/challenges/goals';
import type { GoalFacts } from '@/domain/challenges/types';
import { TICKS_PER_DAY } from '@/domain/simulation/constants';

const BASE: GoalFacts = {
  elapsedTicks: 0,
  livingPlants: 0,
  plantSpecies: 0,
  healthyPlants: 0,
  livingAnimals: 0,
  predators: 0,
  prey: 0,
};

describe('goals', () => {
  it('defines four goals with unique ids', () => {
    expect(GOALS).toHaveLength(4);
    expect(new Set(GOALS.map((goal) => goal.id)).size).toBe(4);
    expect(getGoal('green_again')?.name).toBe('Green Again');
    expect(getGoal('nope')).toBeNull();
  });

  it('stays active before the deadline', () => {
    const outcome = evaluateGoal('green_again', {
      ...BASE,
      livingPlants: 40,
      elapsedTicks: 19 * TICKS_PER_DAY,
    });
    expect(outcome.status).toBe('active');
    expect(outcome.measurement.met).toBe(true);
    expect(outcome.daysLeft).toBeCloseTo(1);
  });

  it('wins when the target is met at the deadline', () => {
    const outcome = evaluateGoal('green_again', {
      ...BASE,
      livingPlants: 20,
      elapsedTicks: 20 * TICKS_PER_DAY,
    });
    expect(outcome.status).toBe('won');
    expect(outcome.measurement.progress).toBe(1);
    expect(starsFor(outcome.measurement)).toBe(1);
  });

  it('loses when the target is missed', () => {
    const outcome = evaluateGoal('green_again', {
      ...BASE,
      livingPlants: 19,
      elapsedTicks: 20 * TICKS_PER_DAY,
    });
    expect(outcome.status).toBe('lost');
    expect(outcome.daysLeft).toBe(0);
    expect(starsFor(outcome.measurement)).toBe(0);
  });

  it('needs both predators and prey for Balance', () => {
    expect(
      evaluateGoal('balance', {
        ...BASE,
        predators: 5,
        prey: 7,
        elapsedTicks: 3 * TICKS_PER_DAY,
      }).status,
    ).toBe('lost');
    expect(
      evaluateGoal('balance', {
        ...BASE,
        predators: 2,
        prey: 8,
        elapsedTicks: 3 * TICKS_PER_DAY,
      }).status,
    ).toBe('won');
  });

  it('scores species and healthy plants', () => {
    expect(
      evaluateGoal('rich_ground', {
        ...BASE,
        plantSpecies: 3,
        elapsedTicks: 3 * TICKS_PER_DAY,
      }).status,
    ).toBe('won');
    expect(
      evaluateGoal('deep_roots', {
        ...BASE,
        healthyPlants: 12,
        elapsedTicks: 15 * TICKS_PER_DAY,
      }).status,
    ).toBe('won');
  });

  it('gives more stars for a stronger finish', () => {
    const base = { met: true, detail: '' };
    expect(starsFor({ ...base, value: 20, target: 20, progress: 1 })).toBe(1);
    expect(starsFor({ ...base, value: 24, target: 20, progress: 1 })).toBe(2);
    expect(starsFor({ ...base, value: 30, target: 20, progress: 1 })).toBe(3);
    expect(starsFor({ ...base, met: false, value: 0, target: 20, progress: 0 })).toBe(0);
  });
});
