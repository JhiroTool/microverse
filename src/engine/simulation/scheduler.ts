import { MAX_STEPS_PER_CYCLE, REAL_MS_PER_TICK_AT_1X } from '@/domain/simulation/constants';
import type { SimulationSpeed, SimulationStatus } from '@/domain/simulation/types';
import { SimulationError, isSupportedSpeed } from '@/domain/simulation/validation';

/**
 * Fixed-step simulation scheduler.
 *
 * - elapsed time comes from an injected monotonic clock, never from rendering
 *   frames or the device wall clock;
 * - time accumulates in a bounded accumulator and is converted into at most
 *   `maxStepsPerCycle` fixed steps per cycle;
 * - a backlog beyond the cap is dropped and reported through
 *   `onEffectiveSpeed`, so a slow device slows down instead of hanging;
 * - paused means no timer and no execution; paused ticks can be advanced
 *   one at a time through `tickOnce`.
 *
 * Timers and the clock are injected so the scheduler is pure and testable.
 */

export interface SchedulerTimeSource {
  now(): number;
}

export interface SchedulerTimers {
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
}

export interface SimulationSchedulerOptions {
  time: SchedulerTimeSource;
  timers: SchedulerTimers;
  speed?: SimulationSpeed;
  maxStepsPerCycle?: number;
  realMsPerTickAt1x?: number;
}

export interface SimulationSchedulerCallbacks {
  onStep: (steps: number) => void;
  onStatusChange?: (status: SimulationStatus) => void;
  onEffectiveSpeed?: (speed: number) => void;
}

const SAMPLE_INTERVAL_MAX_MS = 250;

export class SimulationScheduler {
  private readonly options: Required<SimulationSchedulerOptions>;
  private readonly callbacks: SimulationSchedulerCallbacks;

  private speed: SimulationSpeed;
  private status: SimulationStatus = 'paused';
  private accumulator = 0;
  private lastNow = 0;
  private timerHandle: number | null = null;
  private disposed = false;

  constructor(
    options: SimulationSchedulerOptions,
    callbacks: SimulationSchedulerCallbacks,
  ) {
    const speed = options.speed ?? 1;
    if (!isSupportedSpeed(speed)) {
      throw new SimulationError('invalid_command', 'That simulation speed is not supported.');
    }

    this.options = {
      time: options.time,
      timers: options.timers,
      speed,
      maxStepsPerCycle: options.maxStepsPerCycle ?? MAX_STEPS_PER_CYCLE,
      realMsPerTickAt1x: options.realMsPerTickAt1x ?? REAL_MS_PER_TICK_AT_1X,
    };
    this.callbacks = callbacks;
    this.speed = speed;
  }

  getStatus(): SimulationStatus {
    return this.status;
  }

  getSpeed(): SimulationSpeed {
    return this.speed;
  }

  setSpeed(speed: SimulationSpeed): void {
    if (!isSupportedSpeed(speed)) {
      throw new SimulationError('invalid_command', 'That simulation speed is not supported.');
    }
    if (speed === this.speed) {
      return;
    }
    this.speed = speed;
    if (this.status === 'running') {
      // Reset the accumulator so a speed increase cannot fire a burst of
      // backlog steps for time that elapsed at the previous speed.
      this.clearTimer();
      this.accumulator = 0;
      this.lastNow = this.options.time.now();
      this.scheduleNext();
    }
  }

  start(): void {
    if (this.disposed || this.status === 'running') {
      return;
    }
    this.status = 'running';
    this.accumulator = 0;
    this.lastNow = this.options.time.now();
    this.callbacks.onStatusChange?.(this.status);
    this.scheduleNext();
  }

  resume(): void {
    this.start();
  }

  pause(): void {
    if (this.status === 'paused') {
      return;
    }
    this.clearTimer();
    this.status = 'paused';
    this.accumulator = 0;
    this.callbacks.onStatusChange?.(this.status);
  }

  stop(): void {
    this.pause();
    this.accumulator = 0;
  }

  /** Advances exactly one tick, available while paused for inspection. */
  tickOnce(): boolean {
    if (this.disposed || this.status !== 'paused') {
      return false;
    }
    this.callbacks.onStep(1);
    return true;
  }

  dispose(): void {
    this.clearTimer();
    this.disposed = true;
    this.accumulator = 0;
  }

  private tickIntervalMs(): number {
    return this.options.realMsPerTickAt1x / this.speed;
  }

  private scheduleNext(): void {
    if (this.disposed || this.status !== 'running' || this.timerHandle !== null) {
      return;
    }
    const delay = Math.max(16, Math.min(this.tickIntervalMs(), SAMPLE_INTERVAL_MAX_MS));
    this.timerHandle = this.options.timers.schedule(() => {
      this.onTimer();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timerHandle !== null) {
      this.options.timers.cancel(this.timerHandle);
      this.timerHandle = null;
    }
  }

  private onTimer(): void {
    this.timerHandle = null;
    if (this.disposed || this.status !== 'running') {
      return;
    }

    const now = this.options.time.now();
    const elapsed = Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.accumulator += elapsed;

    const tickMs = this.tickIntervalMs();
    let steps = 0;
    while (this.accumulator >= tickMs && steps < this.options.maxStepsPerCycle) {
      this.accumulator -= tickMs;
      steps += 1;
    }

    const droppedBacklog = this.accumulator >= tickMs;
    if (droppedBacklog) {
      // The device cannot keep up: drop the excess instead of building an
      // unbounded catch-up loop. The effective speed reported below tells the
      // user the simulation is running slower than requested.
      this.accumulator = 0;
    }

    if (steps > 0) {
      this.callbacks.onStep(steps);
    }

    if (this.callbacks.onEffectiveSpeed) {
      const expected = elapsed > 0 ? elapsed / tickMs : 0;
      const instantaneous =
        expected > 0 ? this.speed * Math.min(1, steps / expected) : this.speed;
      this.callbacks.onEffectiveSpeed(
        Math.round(Math.max(0.1, Math.min(this.speed, instantaneous)) * 100) / 100,
      );
    }

    this.scheduleNext();
  }
}
