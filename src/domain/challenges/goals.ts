import { TICKS_PER_DAY } from '@/domain/simulation/constants';

import { isGoalId, type GoalDefinition, type GoalFacts, type GoalId, type GoalMeasurement, type GoalStatus } from './types';

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

function measure(value: number, target: number, detail: string): GoalMeasurement {
  return {
    met: value >= target,
    value,
    target,
    progress: target <= 0 ? 1 : clamp01(value / target),
    detail,
  };
}

/**
 * The starting goal set. Targets are deliberately gentle: the engine can lose
 * a small world in about a month, so a careless player must be able to fail.
 */
export const GOALS: readonly GoalDefinition[] = [
  {
    id: 'green_again',
    name: 'Green Again',
    description: 'Grow a living plant cover on a bare world.',
    durationDays: 20,
    evaluate: (facts) =>
      measure(facts.livingPlants, 20, `${facts.livingPlants} plants living (need 20)`),
  },
  {
    id: 'balance',
    name: 'Balance',
    description: 'Keep hunters and their prey alive together.',
    // Measured: both supported sizes hold 2 predators and 8 prey for 3 days
    // when the player waters the world. At day 4 the predators are usually gone.
    durationDays: 3,
    evaluate: (facts) => {
      const ratio = Math.min(facts.predators / 2, facts.prey / 8);
      return {
        met: facts.predators >= 2 && facts.prey >= 8,
        value: ratio,
        target: 1,
        progress: clamp01(ratio),
        detail: `${facts.predators} predators (need 2) · ${facts.prey} prey (need 8)`,
      };
    },
  },
  {
    id: 'rich_ground',
    name: 'Rich Ground',
    description: 'Build a varied plant community.',
    // Measured: the community keeps 3 or more species for 3 days with care.
    durationDays: 3,
    evaluate: (facts) =>
      measure(facts.plantSpecies, 3, `${facts.plantSpecies} plant species (need 3)`),
  },
  {
    id: 'deep_roots',
    name: 'Deep Roots',
    description: 'Keep a healthy stand of plants alive.',
    durationDays: 15,
    evaluate: (facts) =>
      measure(facts.healthyPlants, 12, `${facts.healthyPlants} healthy plants (need 12)`),
  },
] as const;

const BY_ID = new Map<GoalId, GoalDefinition>(GOALS.map((goal) => [goal.id, goal]));

export function getGoal(id: unknown): GoalDefinition | null {
  return isGoalId(id) ? (BY_ID.get(id) ?? null) : null;
}

export interface GoalOutcome {
  status: GoalStatus;
  measurement: GoalMeasurement;
  /** Fractional simulated days left, 0 once the deadline passed. */
  daysLeft: number;
}

/** Scores a goal. Before the deadline it stays active even when already met. */
export function evaluateGoal(goalId: GoalId, facts: GoalFacts): GoalOutcome {
  const goal = BY_ID.get(goalId);
  if (!goal) {
    throw new Error(`Unknown goal: ${goalId}`);
  }
  const measurement = goal.evaluate(facts);
  const elapsedDays = facts.elapsedTicks / TICKS_PER_DAY;
  const daysLeft = Math.max(0, goal.durationDays - elapsedDays);
  const finished = elapsedDays >= goal.durationDays;
  const status: GoalStatus = finished ? (measurement.met ? 'won' : 'lost') : 'active';
  return { status, measurement, daysLeft };
}

/** 3 stars for a strong finish, 1 for a narrow win, 0 for a loss. */
export function starsFor(measurement: GoalMeasurement): 0 | 1 | 2 | 3 {
  if (!measurement.met) {
    return 0;
  }
  const ratio = measurement.target > 0 ? measurement.value / measurement.target : 1;
  if (ratio >= 1.5) {
    return 3;
  }
  if (ratio >= 1.2) {
    return 2;
  }
  return 1;
}
