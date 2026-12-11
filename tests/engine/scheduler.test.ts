import { describe, expect, it } from 'vitest';
import { requireValue } from '../helpers/requireValue';

import { MAX_STEPS_PER_CYCLE } from '@/domain/simulation/constants';
import { SimulationScheduler, type SchedulerTimers } from '@/engine/simulation/scheduler';

function createFakeEnvironment() {
  let now = 0;
  let nextHandle = 1;
  const queue = new Map<number, { at: number; callback: () => void }>();

  const time = { now: () => now };
  const timers: SchedulerTimers = {
    schedule: (callback, delayMs) => {
      const handle = nextHandle;
      nextHandle += 1;
      queue.set(handle, { at: now + Math.max(0, delayMs), callback });
      return handle;
    },
    cancel: (handle) => {
      queue.delete(handle);
    },
  };

  const advance = (ms: number) => {
    now += ms;
    let fired = true;
    while (fired) {
      fired = false;
      const due = [...queue.entries()]
        .filter(([, entry]) => entry.at <= now)
        .sort((left, right) => left[1].at - right[1].at);
      if (due.length > 0) {
        const [handle, entry] = requireValue(due[0]);
        queue.delete(handle);
        entry.callback();
        fired = true;
      }
    }
  };

  return { time, timers, advance, pending: () => queue.size };
}

describe('simulation scheduler', () => {
  it('does not step while paused', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: (count) => { steps += count; } },
    );

    fake.advance(5000);
    expect(steps).toBe(0);
    expect(fake.pending()).toBe(0);
    scheduler.dispose();
  });

  it('runs one tick per real second at 1× speed', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: (count) => { steps += count; } },
    );

    scheduler.start();
    fake.advance(4000);
    expect(steps).toBe(4);
    expect(scheduler.getStatus()).toBe('running');
    scheduler.dispose();
    expect(fake.pending()).toBe(0);
  });

  it('scales ticks with the requested speed', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: (count) => { steps += count; } },
    );

    scheduler.start();
    fake.advance(1000);
    expect(steps).toBe(1);

    scheduler.setSpeed(10);
    steps = 0;
    fake.advance(1000);
    expect(steps).toBe(10);

    scheduler.setSpeed(25);
    steps = 0;
    for (let i = 0; i < 20; i += 1) {
      fake.advance(50);
    }
    expect(steps).toBe(25);
    scheduler.dispose();
  });

  it('caps catch-up steps and reports a slower effective speed', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    let reported: number | null = null;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      {
        onStep: (count) => { steps += count; },
        onEffectiveSpeed: (speed) => { reported = speed; },
      },
    );

    scheduler.start();
    scheduler.setSpeed(10);
    steps = 0;
    fake.advance(10_000);
    expect(steps).toBeLessThanOrEqual(MAX_STEPS_PER_CYCLE * 1000);
    expect(reported).not.toBeNull();
    expect(reported ?? 10).toBeLessThan(10);
    scheduler.dispose();
  });

  it('pauses and resumes without advancing simulated time', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: (count) => { steps += count; } },
    );

    scheduler.start();
    fake.advance(2000);
    expect(steps).toBe(2);

    scheduler.pause();
    expect(scheduler.getStatus()).toBe('paused');
    fake.advance(5000);
    expect(steps).toBe(2);

    scheduler.resume();
    fake.advance(1000);
    expect(steps).toBe(3);
    scheduler.dispose();
  });

  it('advances a single tick only while paused', () => {
    const fake = createFakeEnvironment();
    let steps = 0;
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: (count) => { steps += count; } },
    );

    expect(scheduler.tickOnce()).toBe(true);
    expect(steps).toBe(1);
    expect(scheduler.getStatus()).toBe('paused');

    scheduler.start();
    fake.advance(500);
    expect(scheduler.tickOnce()).toBe(false);
    scheduler.dispose();
  });

  it('rejects unsupported speeds', () => {
    const fake = createFakeEnvironment();
    const scheduler = new SimulationScheduler(
      { time: fake.time, timers: fake.timers },
      { onStep: () => undefined },
    );

    expect(() => scheduler.setSpeed(3 as never)).toThrow();
    scheduler.dispose();
  });
});
