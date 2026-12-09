import { describe, expect, it } from 'vitest';

import {
  GUIDE_STEPS,
  completedGuideSteps,
  guideProgressLabel,
  isGuideComplete,
  nextGuideStep,
  shouldShowGuide,
} from '@/domain/guide/steps';

const EMPTY = {
  painted: false,
  livingPlants: 0,
  livingAnimals: 0,
  elapsedTicks: 0,
};

describe('first-steps guide', () => {
  it('defines four steps', () => {
    expect(GUIDE_STEPS).toHaveLength(4);
    expect(GUIDE_STEPS.map((step) => step.id)).toEqual(['paint', 'plant', 'animal', 'day']);
  });

  it('starts with the paint step', () => {
    expect(completedGuideSteps(EMPTY)).toEqual([]);
    expect(nextGuideStep(EMPTY)?.id).toBe('paint');
    expect(guideProgressLabel(EMPTY)).toBe('0 of 4');
  });

  it('follows the fixed order', () => {
    const painted = { ...EMPTY, painted: true };
    expect(completedGuideSteps(painted)).toEqual(['paint']);
    expect(nextGuideStep(painted)?.id).toBe('plant');

    const planted = { ...painted, livingPlants: 2 };
    expect(completedGuideSteps(planted)).toEqual(['paint', 'plant']);
    expect(nextGuideStep(planted)?.id).toBe('animal');
  });

  it('needs one full simulated day of elapsed time', () => {
    const base = { ...EMPTY, painted: true, livingPlants: 1, livingAnimals: 1 };
    expect(isGuideComplete({ ...base, elapsedTicks: 143 })).toBe(false);
    expect(nextGuideStep({ ...base, elapsedTicks: 143 })?.id).toBe('day');
    expect(isGuideComplete({ ...base, elapsedTicks: 144 })).toBe(true);
    expect(nextGuideStep({ ...base, elapsedTicks: 144 })).toBeNull();
  });

  it('hides the card for a world that was finished or hidden when opened', () => {
    const open = { loaded: true, dismissed: false, completeOnLoad: false, hiddenAfterCompletion: false };
    expect(shouldShowGuide(open)).toBe(true);
    expect(shouldShowGuide({ ...open, loaded: false })).toBe(false);
    expect(shouldShowGuide({ ...open, dismissed: true })).toBe(false);
    expect(shouldShowGuide({ ...open, completeOnLoad: true })).toBe(false);
    expect(shouldShowGuide({ ...open, hiddenAfterCompletion: true })).toBe(false);
  });

  it('counts living entities only', () => {
    expect(completedGuideSteps({ ...EMPTY, livingPlants: 0, livingAnimals: 0 })).toEqual([]);
    expect(completedGuideSteps({ ...EMPTY, livingPlants: 1, livingAnimals: 1 })).toEqual([
      'plant',
      'animal',
    ]);
  });
});
