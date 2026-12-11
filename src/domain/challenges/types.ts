import { SIMULATION_START_TICK } from '@/domain/simulation/constants';

/**
 * World goals (challenge mode).
 *
 * A goal reads the world's own state and never changes the ecology. It has a
 * deadline in simulated days, so it can be won or lost.
 */
export type GoalId = 'green_again' | 'balance' | 'rich_ground' | 'deep_roots';

export type GoalStatus = 'active' | 'won' | 'lost';

export const GOAL_IDS: readonly GoalId[] = [
  'green_again',
  'balance',
  'rich_ground',
  'deep_roots',
];

export function isGoalId(value: unknown): value is GoalId {
  return typeof value === 'string' && (GOAL_IDS as readonly string[]).includes(value);
}

/** Read-only world facts used to score a goal. */
export interface GoalFacts {
  /** Ticks since this goal began. */
  elapsedTicks: number;
  livingPlants: number;
  plantSpecies: number;
  healthyPlants: number;
  livingAnimals: number;
  predators: number;
  prey: number;
}

export interface GoalMeasurement {
  met: boolean;
  value: number;
  target: number;
  /** 0–1, clamped for the progress bar. */
  progress: number;
  detail: string;
}

export interface GoalDefinition {
  id: GoalId;
  name: string;
  description: string;
  /** Deadline in simulated days. */
  durationDays: number;
  evaluate(facts: GoalFacts): GoalMeasurement;
}

export interface WorldGoalState {
  /** null means a sandbox world. */
  goalId: GoalId | null;
  status: GoalStatus;
  startedTick: number;
  /** 0–3, only meaningful once the goal is finished. */
  stars: number;
  completedTick: number | null;
  /** Measurement text for the result shown at completion. */
  resultDetail?: string;
}

export function defaultGoalState(): WorldGoalState {
  return {
    goalId: null,
    status: 'active',
    startedTick: 0,
    stars: 0,
    completedTick: null,
  };
}

export function startGoalState(goalId: GoalId): WorldGoalState {
  return {
    goalId,
    status: 'active',
    startedTick: SIMULATION_START_TICK,
    stars: 0,
    completedTick: null,
  };
}

export function goalElapsedTicks(state: WorldGoalState, tick: number): number {
  return Math.max(0, tick - state.startedTick);
}
