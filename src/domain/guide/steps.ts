import { TICKS_PER_DAY } from '@/domain/simulation/constants';

/**
 * First-steps guide.
 *
 * Four goals that teach the studio tools. They are derived from the world's own
 * state, so the guide never changes ecology and needs no engine support.
 */
export type GuideStepId = 'paint' | 'plant' | 'animal' | 'day';

export interface GuideStep {
  id: GuideStepId;
  title: string;
  hint: string;
}

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    id: 'paint',
    title: 'Paint the ground',
    hint: 'Pick grass, sand or water in the toolbar, then drag across the world.',
  },
  {
    id: 'plant',
    title: 'Plant a seed',
    hint: 'Open Plants, choose a species and tap a suitable tile.',
  },
  {
    id: 'animal',
    title: 'Add an animal',
    hint: 'Open Life, pick a species and tap a compatible tile.',
  },
  {
    id: 'day',
    title: 'Run one full day',
    hint: 'Press play and let the world clock pass one day.',
  },
] as const;

/** Read-only world facts used to score the guide. */
export interface GuideSignal {
  painted: boolean;
  livingPlants: number;
  livingAnimals: number;
  /** Whole simulation ticks since the world started. Never negative. */
  elapsedTicks: number;
}

export function completedGuideSteps(signal: GuideSignal): GuideStepId[] {
  const done: GuideStepId[] = [];
  if (signal.painted) {
    done.push('paint');
  }
  if (signal.livingPlants > 0) {
    done.push('plant');
  }
  if (signal.livingAnimals > 0) {
    done.push('animal');
  }
  if (signal.elapsedTicks >= TICKS_PER_DAY) {
    done.push('day');
  }
  return done;
}

export function isGuideComplete(signal: GuideSignal): boolean {
  return completedGuideSteps(signal).length === GUIDE_STEPS.length;
}

/** The first unfinished step, or null when all four are done. */
export function nextGuideStep(signal: GuideSignal): GuideStep | null {
  const done = completedGuideSteps(signal);
  return GUIDE_STEPS.find((step) => !done.includes(step.id)) ?? null;
}

export function guideProgressLabel(signal: GuideSignal): string {
  return `${completedGuideSteps(signal).length} of ${GUIDE_STEPS.length}`;
}

/** Time the finished card stays on screen before it hides itself. */
export const GUIDE_AUTO_HIDE_MS = 2600;

/**
 * Whether the card should be on screen.
 *
 * A world that was already finished or hidden when it opened never shows the
 * card, even if its plants later die back to zero.
 */
export function shouldShowGuide(state: {
  loaded: boolean;
  dismissed: boolean;
  completeOnLoad: boolean;
  hiddenAfterCompletion: boolean;
}): boolean {
  return (
    state.loaded &&
    !state.dismissed &&
    !state.completeOnLoad &&
    !state.hiddenAfterCompletion
  );
}
