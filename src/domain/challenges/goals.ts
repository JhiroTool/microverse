import { TICKS_PER_DAY } from '@/domain/simulation/constants';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismState } from '@/domain/organisms/types';
import type { VegetationState } from '@/domain/vegetation/types';

import { goalElapsedTicks, isGoalId, type GoalDefinition, type GoalFacts, type GoalId, type GoalMeasurement, type GoalStatus, type WorldGoalState } from './types';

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
    description: 'Add prey and shallow water early, then keep hunters and their prey alive together.',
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

export function collectGoalFacts(
  goal: WorldGoalState,
  tick: number,
  vegetation: VegetationState,
  organisms: OrganismState,
): GoalFacts {
  let predators = 0;
  let prey = 0;
  for (const entity of organisms.entities) {
    if (!entity.dead) {
      if (getOrganismSpecies(entity.speciesId).role === 'predator') {
        predators += 1;
      } else {
        prey += 1;
      }
    }
  }
  return {
    elapsedTicks: goalElapsedTicks(goal, tick),
    livingPlants: vegetation.stats.living,
    plantSpecies: vegetation.stats.speciesCount,
    healthyPlants: vegetation.entities.filter((plant) => !plant.dead && plant.health >= 0.7).length,
    livingAnimals: predators + prey,
    predators,
    prey,
  };
}

export function completeGoalAtTick(
  state: WorldGoalState,
  tick: number,
  vegetation: VegetationState,
  organisms: OrganismState,
): WorldGoalState {
  const definition = getGoal(state.goalId);
  if (!definition || state.status !== 'active' ||
      goalElapsedTicks(state, tick) < definition.durationDays * TICKS_PER_DAY) {
    return state;
  }
  const facts = collectGoalFacts(state, tick, vegetation, organisms);
  const outcome = evaluateGoal(definition.id, facts);
  return {
    ...state,
    status: outcome.status,
    stars: starsFor(outcome.measurement),
    completedTick: tick,
    resultDetail: outcome.measurement.detail,
  };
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
