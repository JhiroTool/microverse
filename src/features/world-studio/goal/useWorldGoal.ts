import { useEffect, useState } from 'react';

import { collectGoalFacts, evaluateGoal, getGoal, type GoalOutcome } from '@/domain/challenges/goals';
import type { GoalDefinition, WorldGoalState } from '@/domain/challenges/types';
import type { OrganismState } from '@/domain/organisms/types';
import type { VegetationState } from '@/domain/vegetation/types';
import { haptics } from '@/services/haptics';

export interface GoalView {
  definition: GoalDefinition;
  outcome: GoalOutcome | null;
  status: WorldGoalState['status'];
  stars: number;
}

export interface GoalSummary {
  goalName: string;
  status: 'won' | 'lost';
  stars: number;
  detail?: string;
}

export function useWorldGoal(
  goal: WorldGoalState | null,
  completedGoal: WorldGoalState | null,
  tick: number | null,
  vegetation: VegetationState | null,
  organisms: OrganismState | null,
) {
  const [dismissedGoal, setDismissedGoal] = useState<WorldGoalState | null>(null);

  useEffect(() => {
    if (completedGoal?.status === 'won') {
      haptics.success();
    } else if (completedGoal?.status === 'lost') {
      haptics.warn();
    }
  }, [completedGoal]);

  const state = completedGoal ?? goal;
  const definition = getGoal(state?.goalId);
  const view: GoalView | null = state && definition ? {
    definition,
    outcome: state.status === 'active' && tick !== null && vegetation && organisms
      ? evaluateGoal(definition.id, collectGoalFacts(state, tick, vegetation, organisms))
      : null,
    status: state.status,
    stars: state.stars,
  } : null;

  const summary: GoalSummary | null = definition && completedGoal && completedGoal !== dismissedGoal &&
    completedGoal.status !== 'active'
    ? { goalName: definition.name, status: completedGoal.status, stars: completedGoal.stars, detail: completedGoal.resultDetail }
    : null;

  return { view, summary, dismissSummary: () => setDismissedGoal(completedGoal) };
}
