import { SUNLIGHT_MODIFIER_RANGE } from '@/domain/simulation/constants';
import type { SimulationRules } from '@/domain/simulation/rules';

/**
 * Continuous sunlight curve.
 *
 * Sunlight is 0 before sunrise and after sunset, rises smoothly through dawn,
 * peaks at midday and falls through dusk. The configured modifier scales the
 * curve; it never turns night into day unless a user explicitly raises it, and
 * the *displayed* day/night phase still comes from simulated time.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sunlightAtMinutes(
  minutesOfDay: number,
  modifier: number,
  rules: SimulationRules,
): number {
  const span = rules.sunsetMinute - rules.sunriseMinute;
  if (span <= 0) {
    return 0;
  }
  const phase = (minutesOfDay - rules.sunriseMinute) / span;
  if (phase <= 0 || phase >= 1) {
    return 0;
  }

  const curve = Math.sin(Math.PI * phase);
  const clampedModifier = clamp(
    modifier,
    SUNLIGHT_MODIFIER_RANGE.min,
    SUNLIGHT_MODIFIER_RANGE.max,
  );
  return clamp(curve * clampedModifier, 0, 1);
}

export function sunlightForTick(
  tick: number,
  modifier: number,
  rules: SimulationRules,
): number {
  const minutes = ((tick * rules.tickMinutes) % 1440 + 1440) % 1440;
  return sunlightAtMinutes(minutes, modifier, rules);
}
