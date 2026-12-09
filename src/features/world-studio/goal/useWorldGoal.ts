import { useEffect, useMemo, useRef, useState } from 'react';

import { getWorld, updateWorldGoal } from '@/database/repositories/worldsRepository';
import { evaluateGoal, getGoal, starsFor, type GoalOutcome } from '@/domain/challenges/goals';
import {
  goalElapsedTicks,
  type GoalDefinition,
  type GoalFacts,
  type WorldGoalState,
} from '@/domain/challenges/types';
import { getOrganismSpecies } from '@/domain/organisms/species';
import type { OrganismState } from '@/domain/organisms/types';
import type { VegetationState } from '@/domain/vegetation/types';
import type { World } from '@/domain/world/types';
import { haptics } from '@/services/haptics';
import { useWorldsStore } from '@/store/worldsStore';

/** A plant counts as healthy at or above this value. */
const HEALTHY_PLANT_HEALTH = 0.7;

export interface GoalView {
  definition: GoalDefinition;
  outcome: GoalOutcome;
  status: WorldGoalState['status'];
  stars: number;
}

export interface GoalSummary {
  goalName: string;
  status: 'won' | 'lost';
  stars: number;
  detail: string;
}

export interface WorldGoal {
  view: GoalView | null;
  summary: GoalSummary | null;
  dismissSummary: () => void;
}

function factsOf(
  world: World,
  tick: number,
  vegetation: VegetationState | null,
  organisms: OrganismState | null,
): GoalFacts {
  const state = world.goal;
  let predators = 0;
  let prey = 0;
  for (const entity of organisms?.entities ?? []) {
    if (entity.dead) {
      continue;
    }
    if (getOrganismSpecies(entity.speciesId).role === 'predator') {
      predators += 1;
    } else {
      prey += 1;
    }
  }
  let healthyPlants = 0;
  for (const plant of vegetation?.entities ?? []) {
    if (!plant.dead && plant.health >= HEALTHY_PLANT_HEALTH) {
      healthyPlants += 1;
    }
  }
  return {
    elapsedTicks: goalElapsedTicks(state, tick),
    livingPlants: vegetation?.stats.living ?? 0,
    plantSpecies: vegetation?.stats.speciesCount ?? 0,
    healthyPlants,
    livingAnimals: organisms?.stats.living ?? 0,
    predators,
    prey,
  };
}

/**
 * Scores the world's goal and records the result once the deadline passes.
 *
 * The goal only reads state. Its result is written once, then the world store
 * is updated so the library badge matches.
 */
export function useWorldGoal(input: {
  world: World | null;
  ready: boolean;
  tick: number | null;
  vegetation: VegetationState | null;
  organisms: OrganismState | null;
}): WorldGoal {
  const { world, ready, tick, vegetation, organisms } = input;
  const [finalized, setFinalized] = useState<WorldGoalState | null>(null);
  const [summary, setSummary] = useState<GoalSummary | null>(null);
  const finalizedKey = useRef<string | null>(null);

  const facts = useMemo<GoalFacts | null>(() => {
    if (!world || !world.goal.goalId || tick === null) {
      return null;
    }
    return factsOf(world, tick, vegetation, organisms);
  }, [organisms, tick, vegetation, world]);

  const definition = useMemo(() => getGoal(world?.goal.goalId), [world]);
  const outcome = useMemo(
    () => (definition && facts ? evaluateGoal(definition.id, facts) : null),
    [definition, facts],
  );

  useEffect(() => {
    if (!ready || !world || !definition || !facts || !outcome || tick === null) {
      return;
    }
    const state = world.goal;
    if (!state.goalId || state.status !== 'active' || outcome.status === 'active') {
      return;
    }
    const key = `${world.id}:${state.goalId}`;
    if (finalizedKey.current === key) {
      return;
    }
    finalizedKey.current = key;

    const next: WorldGoalState = {
      ...state,
      status: outcome.status,
      stars: starsFor(outcome.measurement),
      completedTick: tick,
    };
    setFinalized(next);
    setSummary({
      goalName: definition.name,
      status: outcome.status,
      stars: next.stars,
      detail: outcome.measurement.detail,
    });
    if (outcome.status === 'won') {
      haptics.success();
    } else {
      haptics.warn();
    }
    void updateWorldGoal(world.id, next, Date.now())
      .then(async () => {
        // Re-read the row so the library keeps the latest simulation values.
        const updated = await getWorld(world.id);
        if (updated) {
          useWorldsStore.getState().applyWorld(updated);
        }
      })
      .catch(() => {
        // Keep the local result on screen. The row stays active, so the result
        // is written again on the next open instead of retrying every render.
      });
  }, [definition, facts, outcome, ready, tick, world]);

  const view = useMemo<GoalView | null>(() => {
    if (!definition || !outcome) {
      return null;
    }
    const stored = finalized ?? world?.goal ?? null;
    const status = stored && stored.status !== 'active' ? stored.status : outcome.status;
    return {
      definition,
      outcome,
      status,
      stars: stored?.stars ?? 0,
    };
  }, [definition, finalized, outcome, world]);

  return {
    view,
    summary,
    dismissSummary: () => setSummary(null),
  };
}
