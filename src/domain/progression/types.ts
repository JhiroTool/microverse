/**
 * Offline evolution policy and checkpoints.
 *
 * These are wall-clock gameplay settings, not ecological inputs: the simulator
 * only ever sees integer ticks. Elapsed time is calculated from UTC epoch
 * milliseconds stored with the committed world state.
 */

export type OfflineRateId = 'slow' | 'natural' | 'accelerated';
export type OfflineMaxHours = 1 | 4 | 8 | 24;

export const SIMULATION_TICKS_PER_DAY = 144;
export const SIMULATION_TICK_MINUTES = 10;
export const MAX_CATCH_UP_TICKS = SIMULATION_TICKS_PER_DAY * 8;
export const CATCH_UP_BATCH_TICKS = 32;
export const MAX_SIMULATED_CATCH_UP_DAYS = MAX_CATCH_UP_TICKS / SIMULATION_TICKS_PER_DAY;

export const OFFLINE_RATES: Record<
  OfflineRateId,
  { label: string; description: string; realHoursPerSimulatedDay: number }
> = {
  slow: {
    label: 'Slow',
    description: 'One simulated day per 12 real hours',
    realHoursPerSimulatedDay: 12,
  },
  natural: {
    label: 'Natural',
    description: 'One simulated day per 4 real hours',
    realHoursPerSimulatedDay: 4,
  },
  accelerated: {
    label: 'Accelerated',
    description: 'One simulated day per real hour',
    realHoursPerSimulatedDay: 1,
  },
};

export const OFFLINE_MAX_HOURS: readonly OfflineMaxHours[] = [1, 4, 8, 24];
export const DEFAULT_OFFLINE_MAX_HOURS: OfflineMaxHours = 8;

export interface OfflinePolicy {
  enabled: boolean;
  rate: OfflineRateId;
  maxHours: OfflineMaxHours;
  allowWhilePaused: boolean;
}

export interface ProgressionCheckpoint {
  accountedThrough: number | null;
  remainder: number;
  lastSummary: string | null;
  manuallyPaused: boolean;
}

export interface WorldProgressionState extends OfflinePolicy, ProgressionCheckpoint {}

export const DEFAULT_OFFLINE_POLICY: OfflinePolicy = {
  enabled: false,
  rate: 'natural',
  maxHours: DEFAULT_OFFLINE_MAX_HOURS,
  allowWhilePaused: false,
};

export function defaultProgressionState(accountedThrough: number | null = null): WorldProgressionState {
  return {
    ...DEFAULT_OFFLINE_POLICY,
    accountedThrough,
    remainder: 0,
    lastSummary: null,
    manuallyPaused: false,
  };
}

export function isOfflineRateId(value: unknown): value is OfflineRateId {
  return value === 'slow' || value === 'natural' || value === 'accelerated';
}

export function isOfflineMaxHours(value: unknown): value is OfflineMaxHours {
  return value === 1 || value === 4 || value === 8 || value === 24;
}

export interface ElapsedTimeInput {
  now: number;
  checkpoint: number | null;
  policy: OfflinePolicy;
  manuallyPaused: boolean;
  remainder?: number;
}

export type ElapsedTimeReason =
  | 'ready'
  | 'disabled'
  | 'manually_paused'
  | 'missing_checkpoint'
  | 'clock_discrepancy'
  | 'nothing_elapsed';

export interface ElapsedTimeResult {
  eligibleElapsedMs: number;
  actualElapsedMs: number;
  simulatedTicks: number;
  simulatedMs: number;
  remainder: number;
  nextAccountedThrough: number;
  capped: boolean;
  clockDiscrepancy: boolean;
  reason: ElapsedTimeReason;
}

/**
 * Converts eligible wall time into whole simulation ticks at the configured
 * rate. Any time beyond the user's cap is intentionally accounted through:
 * discarded intervals must never be applied on a later reopen.
 */
export function calculateElapsedTime(input: ElapsedTimeInput): ElapsedTimeResult {
  const { now, checkpoint, policy, manuallyPaused } = input;
  const remainder = Number.isFinite(input.remainder) ? Math.max(0, input.remainder ?? 0) : 0;

  const none = (reason: ElapsedTimeReason, nextAccountedThrough = checkpoint ?? now): ElapsedTimeResult => ({
    eligibleElapsedMs: 0,
    actualElapsedMs: 0,
    simulatedTicks: 0,
    simulatedMs: 0,
    remainder,
    nextAccountedThrough,
    capped: false,
    clockDiscrepancy: reason === 'clock_discrepancy',
    reason,
  });

  if (!policy.enabled) {
    return none('disabled');
  }
  if (manuallyPaused && !policy.allowWhilePaused) {
    return none('manually_paused');
  }
  if (checkpoint === null || !Number.isFinite(checkpoint)) {
    return none('missing_checkpoint', now);
  }
  if (!Number.isFinite(now)) {
    return none('missing_checkpoint');
  }
  if (now < checkpoint) {
    return none('clock_discrepancy', now);
  }
  const actualElapsedMs = now - checkpoint;
  if (actualElapsedMs === 0 && remainder < 1) {
    return none('nothing_elapsed', checkpoint);
  }

  const capMs = policy.maxHours * 60 * 60 * 1000;
  const eligibleElapsedMs = Math.min(actualElapsedMs, capMs);
  const rate = OFFLINE_RATES[policy.rate];
  const simulatedMsPerRealMs =
    (SIMULATION_TICKS_PER_DAY * SIMULATION_TICK_MINUTES * 60 * 1000) /
    (rate.realHoursPerSimulatedDay * 60 * 60 * 1000);
  const rawTicks = eligibleElapsedMs * simulatedMsPerRealMs / (SIMULATION_TICK_MINUTES * 60 * 1000);
  const requestedTicks = Math.floor(rawTicks + remainder);
  const simulatedTicks = Math.min(requestedTicks, MAX_CATCH_UP_TICKS);
  const nextRemainder = Math.max(0, rawTicks + remainder - simulatedTicks);
  const capped = eligibleElapsedMs < actualElapsedMs || requestedTicks > MAX_CATCH_UP_TICKS;

  return {
    eligibleElapsedMs,
    actualElapsedMs,
    simulatedTicks,
    simulatedMs: simulatedTicks * SIMULATION_TICK_MINUTES * 60 * 1000,
    remainder: nextRemainder,
    // Account through the whole absence, including intervals discarded by a
    // cap. Otherwise reopening the same world would apply them again.
    nextAccountedThrough: now,
    capped,
    clockDiscrepancy: false,
    reason: simulatedTicks > 0 ? 'ready' : 'nothing_elapsed',
  };
}

export function realMsForTicks(ticks: number, policy: OfflinePolicy): number {
  const rate = OFFLINE_RATES[policy.rate];
  const tickMs = SIMULATION_TICK_MINUTES * 60 * 1000;
  const simulatedPerReal =
    (SIMULATION_TICKS_PER_DAY * tickMs) /
    (rate.realHoursPerSimulatedDay * 60 * 60 * 1000);
  return simulatedPerReal <= 0 ? 0 : (ticks * tickMs) / simulatedPerReal;
}

export function formatOfflineDuration(ms: number): string {
  if (ms <= 0) {
    return 'no time';
  }
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 48) {
    return `${hours} h`;
  }
  return `${Math.round(hours / 24)} days`;
}
