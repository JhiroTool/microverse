import { daylightPhaseOfHour, MINUTES_PER_DAY } from '@/domain/simulation/constants';
import type { SimulationRules } from '@/domain/simulation/rules';
import type { DaylightPhase } from '@/domain/simulation/types';

/**
 * Simulation clock.
 *
 * Ticks are integers; simulated time is derived, never stored twice. Nothing
 * here reads the device clock, and changing the device date cannot change a
 * world's simulated time.
 */

export interface SimulatedTime {
  tick: number;
  /** 1-based simulated day. */
  day: number;
  /** Minutes since midnight, 0–1439. */
  minuteOfDay: number;
  hour: number;
  minute: number;
  phase: DaylightPhase;
}

export function simulatedTimeOf(tick: number, rules: SimulationRules): SimulatedTime {
  const minutes = tick * rules.tickMinutes;
  const minuteOfDay = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const day = Math.floor(tick / rules.ticksPerDay) + 1;

  return { tick, day, minuteOfDay, hour, minute, phase: daylightPhaseOfHour(hour) };
}

/** "Day 3 · 14:20" — presentation text only. */
export function formatSimulatedTime(time: SimulatedTime): string {
  const hours = String(time.hour).padStart(2, '0');
  const minutes = String(time.minute).padStart(2, '0');
  return `Day ${time.day} · ${hours}:${minutes}`;
}

export function formatDaylightPhase(phase: DaylightPhase): string {
  switch (phase) {
    case 'dawn':
      return 'Dawn';
    case 'daytime':
      return 'Daytime';
    case 'dusk':
      return 'Dusk';
    default:
      return 'Nighttime';
  }
}
