import { useCallback, useEffect, useRef, useState } from 'react';

import {
  GUIDE_AUTO_HIDE_MS,
  GUIDE_STEPS,
  completedGuideSteps,
  isGuideComplete,
  shouldShowGuide,
  type GuideStepId,
  type GuideSignal,
} from '@/domain/guide/steps';
import { haptics } from '@/services/haptics';
import { loadGuideState, saveGuideState } from '@/services/worldGuideService';

export interface GuideStepView {
  id: GuideStepId;
  title: string;
  hint: string;
  done: boolean;
}

export interface WorldGuide {
  /** True only while the card should be on screen. */
  visible: boolean;
  steps: GuideStepView[];
  completed: number;
  total: number;
  allDone: boolean;
  /** The first unfinished step, or null when everything is done. */
  nextHint: string | null;
  /** Called by the studio when the player paints terrain. */
  markPainted: () => void;
  dismiss: () => void;
}

/**
 * Turns live world facts into guide progress.
 *
 * Storage is per world. Once every step is done, or the player hides the card,
 * it stays away for that world. A world that is already complete when it opens
 * never shows the card.
 */
export function useWorldGuide(options: {
  worldId: string | null;
  ready: boolean;
  livingPlants: number;
  livingAnimals: number;
  elapsedTicks: number;
}): WorldGuide {
  const { worldId, ready, livingPlants, livingAnimals, elapsedTicks } = options;
  const [loaded, setLoaded] = useState(false);
  const [painted, setPainted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [completeOnLoad, setCompleteOnLoad] = useState(false);
  const [hiddenAfterCompletion, setHiddenAfterCompletion] = useState(false);
  const paintedRef = useRef(false);
  const celebrated = useRef(false);

  useEffect(() => {
    let active = true;
    if (!worldId || !ready) {
      return undefined;
    }
    void loadGuideState(worldId).then((stored) => {
      if (!active) {
        return;
      }
      paintedRef.current = stored.painted;
      setPainted(stored.painted);
      setDismissed(stored.dismissed);
      setCompleteOnLoad(stored.complete);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [ready, worldId]);

  const signal: GuideSignal = {
    painted,
    livingPlants,
    livingAnimals,
    elapsedTicks,
  };
  const done = completedGuideSteps(signal);
  const allDone = isGuideComplete(signal);

  useEffect(() => {
    if (!worldId || !loaded || !allDone || celebrated.current) {
      return;
    }
    celebrated.current = true;
    haptics.success();
    void saveGuideState(worldId, { complete: true });
  }, [allDone, loaded, worldId]);

  // Show the finished card for a moment, then take it off the world.
  useEffect(() => {
    if (!allDone || completeOnLoad) {
      return undefined;
    }
    const timer = setTimeout(() => setHiddenAfterCompletion(true), GUIDE_AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [allDone, completeOnLoad]);

  const markPainted = useCallback(() => {
    if (paintedRef.current || !worldId) {
      return;
    }
    paintedRef.current = true;
    setPainted(true);
    void saveGuideState(worldId, { painted: true });
  }, [worldId]);

  const dismiss = useCallback(() => {
    setDismissed(true);
    if (worldId) {
      void saveGuideState(worldId, { dismissed: true });
    }
  }, [worldId]);

  const steps: GuideStepView[] = GUIDE_STEPS.map((step) => ({
    ...step,
    done: done.includes(step.id),
  }));
  const next = steps.find((step) => !step.done) ?? null;

  return {
    visible: shouldShowGuide({ loaded, dismissed, completeOnLoad, hiddenAfterCompletion }),
    steps,
    completed: done.length,
    total: GUIDE_STEPS.length,
    allDone,
    nextHint: next ? next.hint : null,
    markPainted,
    dismiss,
  };
}
