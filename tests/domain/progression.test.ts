import { describe, expect, it } from 'vitest';

import {
  MAX_CATCH_UP_TICKS,
  calculateElapsedTime,
  type OfflinePolicy,
} from '@/domain/progression/types';

const HOUR = 60 * 60 * 1000;
const policy: OfflinePolicy = {
  enabled: true,
  rate: 'natural',
  maxHours: 8,
  allowWhilePaused: false,
};

function at(hours: number): number {
  return 1_700_000_000_000 + hours * HOUR;
}

describe('offline elapsed time', () => {
  it('converts a four-hour absence into one simulated day at the natural rate', () => {
    const result = calculateElapsedTime({
      now: at(4),
      checkpoint: at(0),
      policy,
      manuallyPaused: false,
    });
    expect(result.simulatedTicks).toBe(144);
    expect(result.actualElapsedMs).toBe(4 * HOUR);
    expect(result.eligibleElapsedMs).toBe(4 * HOUR);
    expect(result.nextAccountedThrough).toBe(at(4));
    expect(result.reason).toBe('ready');
  });

  it('uses the slow and accelerated rates without applying foreground speed', () => {
    const slow = calculateElapsedTime({
      now: at(12),
      checkpoint: at(0),
      policy: { ...policy, rate: 'slow', maxHours: 24 },
      manuallyPaused: false,
    });
    const fast = calculateElapsedTime({
      now: at(1),
      checkpoint: at(0),
      policy: { ...policy, rate: 'accelerated' },
      manuallyPaused: false,
    });
    expect(slow.simulatedTicks).toBe(144);
    expect(fast.simulatedTicks).toBe(144);
  });

  it('caps eligible time and accounts through the discarded absence', () => {
    const result = calculateElapsedTime({
      now: at(20),
      checkpoint: at(0),
      policy,
      manuallyPaused: false,
    });
    expect(result.actualElapsedMs).toBe(20 * HOUR);
    expect(result.eligibleElapsedMs).toBe(8 * HOUR);
    expect(result.simulatedTicks).toBe(288);
    expect(result.capped).toBe(true);
    expect(result.nextAccountedThrough).toBe(at(20));

    // Reopening immediately must not replay the discarded twelve hours.
    const reopened = calculateElapsedTime({
      now: at(20),
      checkpoint: result.nextAccountedThrough,
      policy,
      manuallyPaused: false,
    });
    expect(reopened.simulatedTicks).toBe(0);
  });

  it('enforces the engineering tick budget even for accelerated time', () => {
    const result = calculateElapsedTime({
      now: at(24),
      checkpoint: at(0),
      policy: { ...policy, rate: 'accelerated', maxHours: 24 },
      manuallyPaused: false,
    });
    expect(result.simulatedTicks).toBe(MAX_CATCH_UP_TICKS);
    expect(result.capped).toBe(true);
  });

  it('preserves fractional ticks between small intervals', () => {
    const first = calculateElapsedTime({
      now: at(0) + 60_000,
      checkpoint: at(0),
      policy: { ...policy, rate: 'slow' },
      manuallyPaused: false,
    });
    expect(first.simulatedTicks).toBe(0);
    expect(first.remainder).toBeGreaterThan(0);

    const second = calculateElapsedTime({
      now: at(0) + 6 * 60_000,
      checkpoint: at(0),
      policy: { ...policy, rate: 'slow' },
      manuallyPaused: false,
      remainder: first.remainder,
    });
    expect(second.simulatedTicks).toBe(1);
  });

  it('never returns negative ticks when the clock moves backwards', () => {
    const result = calculateElapsedTime({
      now: at(1),
      checkpoint: at(5),
      policy,
      manuallyPaused: false,
    });
    expect(result.simulatedTicks).toBe(0);
    expect(result.clockDiscrepancy).toBe(true);
    expect(result.reason).toBe('clock_discrepancy');
    expect(result.nextAccountedThrough).toBe(at(1));
  });

  it('respects disabled, manual pause and missing checkpoints', () => {
    expect(
      calculateElapsedTime({
        now: at(4),
        checkpoint: at(0),
        policy: { ...policy, enabled: false },
        manuallyPaused: false,
      }).reason,
    ).toBe('disabled');
    expect(
      calculateElapsedTime({
        now: at(4),
        checkpoint: at(0),
        policy,
        manuallyPaused: true,
      }).reason,
    ).toBe('manually_paused');
    expect(
      calculateElapsedTime({
        now: at(4),
        checkpoint: null,
        policy,
        manuallyPaused: false,
      }).reason,
    ).toBe('missing_checkpoint');
  });

  it('allows a manually paused world only when explicitly configured', () => {
    const allowed = calculateElapsedTime({
      now: at(4),
      checkpoint: at(0),
      policy: { ...policy, allowWhilePaused: true },
      manuallyPaused: true,
    });
    expect(allowed.simulatedTicks).toBe(144);
  });
});
