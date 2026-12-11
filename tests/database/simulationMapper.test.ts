import { describe, expect, it } from 'vitest';
import { requireValue } from '../helpers/requireValue';

import { toSimulationColumns, mapSimulationRow } from '@/database/mappers/simulationMapper';
import { getSimulationRules } from '@/domain/simulation/rules';
import type { WorldSimulation } from '@/domain/simulation/types';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createSimulationBuffers, stepSimulation } from '@/engine/simulation/step';
import { generateTerrain } from '@/engine/generation/generateTerrain';

const rules = getSimulationRules('temperate_forest');

function steppedSimulation(): { simulation: WorldSimulation; grid: ReturnType<typeof generateTerrain>['grid'] } {
  const { grid } = generateTerrain({
    seed: 21,
    width: 24,
    height: 24,
    biomeId: 'temperate_forest',
    waterCoveragePercent: 12,
    vegetationDensityPercent: 30,
    humidityPercent: 60,
    temperatureCelsius: 18,
  });
  const buffers = createSimulationBuffers(24, 24);
  let simulation = createInitialSimulation({
    seed: 21,
    initialTemperature: 18,
    initialHumidity: 60,
    biomeId: 'temperate_forest',
  });

  for (let index = 0; index < 24; index += 1) {
    simulation = stepSimulation({ simulation, grid, buffers, rules }).simulation;
  }
  return { simulation, grid };
}

describe('simulation row mapping', () => {
  it('round-trips a simulated world without losing environmental values', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns({ ...simulation, savedAt: 1_700_000_000_000 });
    const mapped = mapSimulationRow(columns);

    expect(mapped.loadState).toBe('ok');
    expect(mapped.schemaVersion).toBe(1);
    expect(mapped.simulation).not.toBeNull();
    const loaded = requireValue(mapped.simulation);

    expect(loaded.tick).toBe(simulation.tick);
    expect(loaded.rulesVersion).toBe(simulation.rulesVersion);
    expect(loaded.temperature).toBe(simulation.temperature);
    expect(loaded.humidity).toBe(simulation.humidity);
    expect(loaded.sunlight).toBe(simulation.sunlight);
    expect(loaded.weather).toBe(simulation.weather);
    expect(loaded.rainfallIntensity).toBe(simulation.rainfallIntensity);
    expect(loaded.controls).toEqual(simulation.controls);
    expect(loaded.rngState).toBe(simulation.rngState);
    expect(loaded.revision).toBe(simulation.revision);
    expect(loaded.savedAt).toBe(1_700_000_000_000);
  });

  it('reopens a stored world paused', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns({ ...simulation, status: 'running' });
    const loaded = mapSimulationRow(columns).simulation;

    expect(loaded?.status).toBe('paused');
  });

  it('distinguishes uninitialized worlds from initialized ones', () => {
    const uninitialized = mapSimulationRow(toSimulationColumns(null));
    expect(uninitialized.loadState).toBe('none');
    expect(uninitialized.simulation).toBeNull();
    expect(uninitialized.schemaVersion).toBe(0);
  });

  it('reports an unsupported simulation schema instead of resetting it', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);
    const mapped = mapSimulationRow({ ...columns, simulation_schema_version: 99 });

    expect(mapped.loadState).toBe('unsupported');
    expect(mapped.simulation).toBeNull();
    expect(mapped.schemaVersion).toBe(99);
  });

  it('reports unsupported rules versions', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);
    const mapped = mapSimulationRow({ ...columns, simulation_rules_version: 42 });

    expect(mapped.loadState).toBe('unsupported');
  });

  it('treats malformed state JSON as corrupt', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);
    const mapped = mapSimulationRow({ ...columns, simulation_state: '{"controls":' });

    expect(mapped.loadState).toBe('corrupt');
    expect(mapped.simulation).toBeNull();
  });

  it('treats out-of-range values as corrupt', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);

    expect(mapSimulationRow({ ...columns, simulation_humidity: 2 }).loadState).toBe('corrupt');
    expect(mapSimulationRow({ ...columns, simulation_temperature: 500 }).loadState).toBe(
      'corrupt',
    );
    expect(mapSimulationRow({ ...columns, simulation_status: 'exploded' }).loadState).toBe(
      'corrupt',
    );
  });

  it('preserves the simulation revision for the stale-write guard', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);
    expect(columns.simulation_revision).toBe(simulation.revision);
    expect(simulation.revision).toBeGreaterThan(1);
  });

  it('does not share control objects between a simulation and its serialized row', () => {
    const { simulation } = steppedSimulation();
    const columns = toSimulationColumns(simulation);
    const loaded = requireValue(mapSimulationRow(columns).simulation);

    loaded.controls.baselineTemperature = 40;
    expect(simulation.controls.baselineTemperature).not.toBe(40);
  });
});
