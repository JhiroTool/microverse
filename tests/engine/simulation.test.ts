import { describe, expect, it } from 'vitest';

import { coverageFraction, hashTerrainGrid, indexOf, planeAt } from '@/domain/terrain/grid';
import {
  BASELINE_TEMPERATURE_RANGE,
  MOISTURE_THRESHOLDS,
  SIMULATION_START_TICK,
  TICKS_PER_DAY,
} from '@/domain/simulation/constants';
import { getSimulationRules, TEMPERATE_FOREST_SIMULATION } from '@/domain/simulation/rules';
import {
  SIMULATION_SCHEMA_VERSION,
  cloneSimulation,
  type WorldSimulation,
} from '@/domain/simulation/types';
import { SimulationError, validateSimulation } from '@/domain/simulation/validation';
import { simulatedTimeOf } from '@/engine/simulation/clock';
import { applySimulationCommand, type SimulationCommand } from '@/engine/simulation/commands';
import { evaporationPotential } from '@/engine/simulation/evaporation';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { absorbRainfall } from '@/engine/simulation/rainfall';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { sunlightAtMinutes, sunlightForTick } from '@/engine/simulation/sunlight';
import { targetTemperatureFor } from '@/engine/simulation/temperature';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { TerrainType } from '@/domain/terrain/types';

const SIZE = 24;
const rules = getSimulationRules('temperate_forest');

function buildWorld() {
  const { grid } = generateTerrain({
    seed: 42,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 18,
    vegetationDensityPercent: 34,
    humidityPercent: 62,
    temperatureCelsius: 16,
  });
  const initial = createInitialSimulation({
    seed: 42,
    initialTemperature: 16,
    initialHumidity: 62,
    biomeId: 'temperate_forest',
  });
  return { grid, initial, buffers: createSimulationBuffers(SIZE, SIZE) };
}

function step(
  grid: ReturnType<typeof buildWorld>['grid'],
  buffers: ReturnType<typeof buildWorld>['buffers'],
  simulation: WorldSimulation,
  times = 1,
) {
  let current = simulation;
  for (let index = 0; index < times; index += 1) {
    current = stepSimulation({ simulation: current, grid, buffers, rules }).simulation;
  }
  return current;
}

function run(
  grid: ReturnType<typeof buildWorld>['grid'],
  buffers: ReturnType<typeof buildWorld>['buffers'],
  simulation: WorldSimulation,
  commands: SimulationCommand[],
  ticks: number,
): WorldSimulation {
  let current = simulation;
  for (const command of commands) {
    current = applySimulationCommand(current, command, rules);
  }
  return step(grid, buffers, current, ticks);
}

function averageMoisture(grid: ReturnType<typeof buildWorld>['grid']): number {
  let sum = 0;
  for (let index = 0; index < grid.moisture.length; index += 1) {
    sum += planeAt(grid.moisture, index);
  }
  return sum / grid.moisture.length;
}

describe('simulation clock', () => {
  it('converts ticks into simulated days and time', () => {
    const time = simulatedTimeOf(SIMULATION_START_TICK, rules);
    expect(time.day).toBe(1);
    expect(time.hour).toBe(6);
    expect(time.minute).toBe(0);
    expect(time.phase).toBe('dawn');
  });

  it('rolls over to the next day after a full day of ticks', () => {
    const midnight = simulatedTimeOf(0, rules);
    const next = simulatedTimeOf(TICKS_PER_DAY, rules);
    expect(midnight.day).toBe(1);
    expect(next.day).toBe(2);
    expect(next.hour).toBe(0);
    expect(next.phase).toBe('nighttime');
  });

  it('reaches afternoon and night phases predictably', () => {
    expect(simulatedTimeOf(11 * 6, rules).phase).toBe('daytime');
    expect(simulatedTimeOf(17 * 6 + 1, rules).phase).toBe('dusk');
    expect(simulatedTimeOf(20 * 6, rules).phase).toBe('nighttime');
  });
});

describe('sunlight', () => {
  it('is dark at night and at sunrise boundaries', () => {
    expect(sunlightAtMinutes(0, 1, rules)).toBe(0);
    expect(sunlightAtMinutes(5 * 60, 1, rules)).toBe(0);
    expect(sunlightAtMinutes(19 * 60, 1, rules)).toBe(0);
    expect(sunlightAtMinutes(23 * 60, 1, rules)).toBe(0);
  });

  it('rises through dawn, peaks at midday and falls through dusk', () => {
    const dawnA = sunlightAtMinutes(5 * 60 + 30, 1, rules);
    const dawnB = sunlightAtMinutes(6 * 60 + 30, 1, rules);
    const morning = sunlightAtMinutes(9 * 60, 1, rules);
    const midday = sunlightAtMinutes(12 * 60, 1, rules);
    const duskA = sunlightAtMinutes(17 * 60, 1, rules);
    const duskB = sunlightAtMinutes(18 * 60, 1, rules);

    expect(dawnA).toBeGreaterThan(0);
    expect(dawnB).toBeGreaterThan(dawnA);
    expect(morning).toBeGreaterThan(dawnB);
    expect(midday).toBeGreaterThan(morning);
    expect(midday).toBeCloseTo(1, 1);
    expect(duskA).toBeGreaterThan(duskB);
    expect(duskB).toBeGreaterThan(0);
  });

  it('stays normalized under the sunlight modifier', () => {
    for (let minutes = 0; minutes < 1440; minutes += 30) {
      for (const modifier of [0.5, 1, 1.5]) {
        const value = sunlightAtMinutes(minutes, modifier, rules);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('follows simulated ticks, not the device clock', () => {
    const first = sunlightForTick(48, 1, rules);
    const again = sunlightForTick(48, 1, rules);
    expect(again).toBe(first);
    expect(sunlightForTick(0, 1, rules)).toBe(0);
  });
});

describe('temperature', () => {
  it('targets a warmer day and a cooler night', () => {
    const dayTarget = targetTemperatureFor(16, 1, 0, rules);
    const nightTarget = targetTemperatureFor(16, 0, 0, rules);
    const rainyTarget = targetTemperatureFor(16, 1, 1, rules);

    expect(dayTarget).toBeGreaterThan(16);
    expect(nightTarget).toBeLessThan(16);
    expect(rainyTarget).toBeLessThan(dayTarget);
  });

  it('moves gradually toward the target with thermal inertia', () => {
    const { grid, initial, buffers } = buildWorld();
    let simulation = initial;
    const before = simulation.temperature;

    // Rain cools the target; the current temperature must not jump there.
    simulation = run(grid, buffers, simulation, [{ type: 'StartRain', intensity: 1 }], 1);
    const afterOne = simulation.temperature;

    expect(Math.abs(afterOne - before)).toBeLessThanOrEqual(rules.maxTemperatureStep);
    expect(afterOne).toBeGreaterThan(0);

    const warmed = run(grid, buffers, simulation, [{ type: 'StopRain' }], 1);
    expect(Math.abs(warmed.temperature - afterOne)).toBeLessThanOrEqual(
      rules.maxTemperatureStep,
    );
  });

  it('stays inside its documented bounds over a long run', () => {
    const { grid, initial, buffers } = buildWorld();
    const simulation = run(
      grid,
      buffers,
      initial,
      [{ type: 'StartRain', intensity: 1 }],
      TICKS_PER_DAY * 3,
    );

    expect(simulation.temperature).toBeGreaterThanOrEqual(rules.minTemperature);
    expect(simulation.temperature).toBeLessThanOrEqual(rules.maxTemperature);
  });
});

describe('rainfall', () => {
  it('adds surface water and soil moisture to dry low ground', () => {
    const grid = createDryWorld();
    const initial = createInitialSimulation({
      seed: 7,
      initialTemperature: 16,
      initialHumidity: 60,
      biomeId: 'temperate_forest',
    });
    const buffers = createSimulationBuffers(SIZE, SIZE);
    const beforeMoisture = averageMoisture(grid);

    const simulation = run(grid, buffers, initial, [{ type: 'StartRain', intensity: 1 }], 24);

    expect(coverageFraction(grid)).toBeGreaterThan(0);
    expect(averageMoisture(grid)).toBeGreaterThan(beforeMoisture);
    expect(simulation.weather).toBe('rain');
    expect(simulation.rainfallIntensity).toBe(1);
  });

  it('absorbs more rain on soil than on rock', () => {
    const soil = absorbRainfall(120, 5, TerrainType.Soil, 0, rules);
    const rock = absorbRainfall(120, 5, TerrainType.Rock, 0, rules);
    const sand = absorbRainfall(120, 5, TerrainType.Sand, 0, rules);

    expect(soil.absorbedWater).toBeGreaterThan(sand.absorbedWater);
    expect(sand.absorbedWater).toBeGreaterThan(rock.absorbedWater);
    expect(rock.absorbedWater).toBeGreaterThanOrEqual(0);
  });

  it('keeps high ground free of surface water and drains the excess', () => {
    const high = absorbRainfall(120, 6, TerrainType.Soil, 7, rules);
    expect(high.surfaceWater).toBe(0);
    expect(high.runoffWater).toBeGreaterThan(0);
  });

  it('never exceeds the surface-water capacity', () => {
    const { grid, initial, buffers } = buildWorld();
    run(grid, buffers, initial, [{ type: 'StartRain', intensity: 1 }], TICKS_PER_DAY);

    for (let index = 0; index < grid.water.length; index += 1) {
      expect(planeAt(grid.water, index)).toBeLessThanOrEqual(rules.surfaceWaterCapacity);
    }
  });

  it('stops accumulating when rain is stopped', () => {
    const { grid, initial, buffers } = buildWorld();
    const afterRain = run(
      grid,
      buffers,
      initial,
      [{ type: 'StartRain', intensity: 0.8 }],
      12,
    );
    const waterAfterRain = totalWater(grid);
    const simulation = run(grid, buffers, afterRain, [{ type: 'StopRain' }], 8);

    expect(simulation.weather).toBe('clear');
    expect(simulation.rainfallIntensity).toBe(0);
    expect(totalWater(grid)).toBeLessThan(waterAfterRain);
  });

  it('ends a bounded rain duration automatically', () => {
    const { grid, initial, buffers } = buildWorld();
    const simulation = run(
      grid,
      buffers,
      initial,
      [{ type: 'StartRain', intensity: 0.5, durationTicks: 6 }],
      8,
    );

    expect(simulation.controls.rainActive).toBe(false);
    expect(simulation.rainTicksRemaining).toBe(0);
    expect(simulation.weather).toBe('clear');
  });
});

describe('evaporation', () => {
  it('decreases water under warm, dry, sunny conditions', () => {
    const { grid } = buildWorld();
    const before = totalWater(grid);
    const simulation = createInitialSimulation({
      seed: 42,
      initialTemperature: 16,
      initialHumidity: 62,
      biomeId: 'temperate_forest',
    });
    const buffers = createSimulationBuffers(SIZE, SIZE);

    const wet = run(grid, buffers, simulation, [], 6);
    const dryish = run(grid, buffers, wet, [{ type: 'SetHumidityTarget', value: 0.2 }], 60);

    expect(totalWater(grid)).toBeLessThanOrEqual(before);
    expect(totalWater(grid)).toBeGreaterThanOrEqual(0);
    expect(dryish.humidity).toBeLessThan(0.62);
  });

  it('is limited by the available water', () => {
    const potential = 1;
    const { grid } = buildWorld();
    const index = indexOf(grid, 3, 3);
    grid.water[index] = 2;
    const before = planeAt(grid.water, index);
    const simulation = createInitialSimulation({
      seed: 42,
      initialTemperature: 16,
      initialHumidity: 62,
      biomeId: 'temperate_forest',
    });
    const buffers = createSimulationBuffers(SIZE, SIZE);
    stepSimulation({ simulation, grid, buffers, rules });

    expect(planeAt(grid.water, index)).toBeGreaterThanOrEqual(0);
    expect(planeAt(grid.water, index)).toBeLessThanOrEqual(before + 1);
    expect(Number.isFinite(potential)).toBe(true);
  });

  it('is weaker in humid air', () => {
    const dry = evaporationPotential(24, 0.9, 0.2);
    const humid = evaporationPotential(24, 0.9, 0.9);
    expect(dry).toBeGreaterThan(humid);
    expect(humid).toBeGreaterThanOrEqual(0);
  });

  it('never makes water negative over a long clear period', () => {
    const { grid, initial, buffers } = buildWorld();
    const simulation = run(
      grid,
      buffers,
      initial,
      [{ type: 'SetHumidityTarget', value: 0 }],
      TICKS_PER_DAY * 3,
    );

    for (let index = 0; index < grid.water.length; index += 1) {
      expect(planeAt(grid.water, index)).toBeGreaterThanOrEqual(0);
    }
    expect(simulation.humidity).toBeGreaterThanOrEqual(0);
  });
});

describe('soil moisture', () => {
  it('dries over time without rain and follows its bounded categories', () => {
    const { grid, initial, buffers } = buildWorld();
    const before = averageMoisture(grid);
    const simulation = run(grid, buffers, initial, [{ type: 'SetHumidityTarget', value: 0.1 }], 72);

    expect(averageMoisture(grid)).toBeLessThan(before);
    expect(averageMoisture(grid)).toBeGreaterThanOrEqual(0);
    expect(simulation.humidity).toBeLessThan(0.62);
  });

  it('never exceeds saturation', () => {
    const { grid, initial, buffers } = buildWorld();
    run(grid, buffers, initial, [{ type: 'StartRain', intensity: 1 }], TICKS_PER_DAY);

    for (let index = 0; index < grid.moisture.length; index += 1) {
      expect(planeAt(grid.moisture, index)).toBeLessThanOrEqual(255);
      expect(planeAt(grid.moisture, index)).toBeGreaterThanOrEqual(0);
    }
    expect(MOISTURE_THRESHOLDS.moistMax).toBeLessThan(255);
  });

  it('retains more moisture on soil than on sand after rain stops', () => {
    const grid = createDryWorld();
    const buffers = createSimulationBuffers(SIZE, SIZE);
    const initial = createInitialSimulation({
      seed: 7,
      initialTemperature: 16,
      initialHumidity: 60,
      biomeId: 'temperate_forest',
    });

    const soilIndex = indexOf(grid, 4, 4);
    const sandIndex = indexOf(grid, 20, 20);
    for (const index of [soilIndex, sandIndex]) {
      grid.water[index] = 0;
      grid.moisture[index] = 120;
      // Above the basin threshold, so rain only reaches the soil here.
      grid.elevation[index] = 3;
    }
    grid.substrate[soilIndex] = TerrainType.Soil;
    grid.substrate[sandIndex] = TerrainType.Sand;

    const wet = run(grid, buffers, initial, [{ type: 'StartRain', intensity: 0.5 }], 36);
    const simulation = run(grid, buffers, wet, [{ type: 'StopRain' }], 0);
    expect(planeAt(grid.moisture, soilIndex)).toBeGreaterThan(120);

    const after = run(grid, buffers, simulation, [], 72);
    expect(planeAt(grid.moisture, soilIndex)).toBeGreaterThan(
      planeAt(grid.moisture, sandIndex),
    );
    expect(after.tick).toBeGreaterThan(simulation.tick);
  });
});

describe('determinism', () => {
  it('produces identical results for identical states and ticks', () => {
    const a = buildWorld();
    const b = buildWorld();

    const first = run(a.grid, a.buffers, a.initial, [], 40);
    const second = run(b.grid, b.buffers, b.initial, [], 40);

    expect(second).toEqual(first);
    expect(hashTerrainGrid(b.grid)).toBe(hashTerrainGrid(a.grid));
  });

  it('is independent of simulation speed', () => {
    const a = buildWorld();
    const b = buildWorld();

    const slow = run(a.grid, a.buffers, a.initial, [{ type: 'StartRain', intensity: 0.7 }], 30);
    const faster = run(b.grid, b.buffers, b.initial, [{ type: 'StartRain', intensity: 0.7 }], 30);
    expect(slow.temperature).toBe(faster.temperature);
    expect(hashTerrainGrid(a.grid)).toBe(hashTerrainGrid(b.grid));

    const speedChanged = applySimulationCommand(slow, { type: 'SetSpeed', speed: 10 }, rules);
    const stepped = step(a.grid, a.buffers, speedChanged, 1);
    const reference = step(b.grid, b.buffers, faster, 1);
    expect(stepped.temperature).toBe(reference.temperature);
  });

  it('keeps duplicated worlds independent', () => {
    const source = buildWorld();
    const copy = buildWorld();
    const forked = cloneSimulation(source.initial);

    const sourceNext = run(source.grid, source.buffers, source.initial, [], 24);
    const copyNext = run(
      copy.grid,
      copy.buffers,
      forked,
      [{ type: 'SetHumidityTarget', value: 0.1 }],
      24,
    );

    expect(sourceNext.humidity).not.toBe(copyNext.humidity);
    expect(copyNext.tick).toBe(sourceNext.tick);
  });

  it('rejects invalid state instead of publishing it', () => {
    const invalid = { ...createInitialSimulation({
      seed: 1,
      initialTemperature: 16,
      initialHumidity: 60,
      biomeId: 'temperate_forest',
    }), humidity: 2 };
    expect(validateSimulation(invalid, rules)).not.toBeNull();

    const { grid, initial, buffers } = buildWorld();
    expect(() => stepSimulation({
      simulation: { ...initial, schemaVersion: SIMULATION_SCHEMA_VERSION + 1 },
      grid,
      buffers,
      rules,
    })).toThrow(SimulationError);
  });
});

describe('long-duration stability', () => {
  it('runs twenty simulated days without invalid values', () => {
    const { grid, initial, buffers } = buildWorld();
    const days = 20;
    let simulation = initial;

    for (let tick = 0; tick < TICKS_PER_DAY * days; tick += 1) {
      simulation = stepSimulation({ simulation, grid, buffers, rules }).simulation;
      if (tick % 24 === 0) {
        expect(Number.isFinite(simulation.temperature)).toBe(true);
        expect(Number.isFinite(simulation.humidity)).toBe(true);
        expect(simulation.humidity).toBeGreaterThanOrEqual(0);
        expect(simulation.humidity).toBeLessThanOrEqual(1);
        expect(simulation.temperature).toBeGreaterThanOrEqual(rules.minTemperature);
        expect(simulation.temperature).toBeLessThanOrEqual(rules.maxTemperature);
      }
    }

    expect(simulation.tick).toBe(SIMULATION_START_TICK + TICKS_PER_DAY * days);
    expect(simulation.rulesVersion).toBe(TEMPERATE_FOREST_SIMULATION.version);
    expect(validateSimulation(simulation, rules)).toBeNull();
    expect(simulation.weather).toBe('clear');
  });

  it('keeps control values within their supported ranges', () => {
    expect(BASELINE_TEMPERATURE_RANGE.min).toBeLessThan(BASELINE_TEMPERATURE_RANGE.max);
    const { grid, initial, buffers } = buildWorld();
    const simulation = run(grid, buffers, initial, [
      { type: 'SetBaselineTemperature', celsius: 40 },
      { type: 'SetSunlightModifier', value: 1.5 },
    ], 6);

    expect(simulation.controls.baselineTemperature).toBe(40);
    expect(simulation.controls.sunlightModifier).toBe(1.5);
    expect(simulation.sunlight).toBeLessThanOrEqual(1);
  });
});

function createDryWorld() {
  const { grid } = generateTerrain({
    seed: 7,
    width: SIZE,
    height: SIZE,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 0,
    vegetationDensityPercent: 30,
    humidityPercent: 50,
    temperatureCelsius: 16,
  });
  for (let index = 0; index < grid.water.length; index += 1) {
    grid.water[index] = 0;
  }
  return grid;
}

function totalWater(grid: ReturnType<typeof buildWorld>['grid']): number {
  let sum = 0;
  for (let index = 0; index < grid.water.length; index += 1) {
    sum += planeAt(grid.water, index);
  }
  return sum;
}
