import { describe, expect, it } from 'vitest';
import { requireValue } from '../helpers/requireValue';

import { BIOME_LIST, getBiome } from '@/domain/biomes';
import { generateTerrain } from '@/engine/generation/generateTerrain';
import { createInitialSimulation } from '@/engine/simulation/initialize';
import { createInitialEnvironment } from '@/engine/environment/initialize';
import { createInitialVegetation } from '@/engine/vegetation/initialize';
import {
  applySimulationCommand,
  type SimulationCommand,
} from '@/engine/simulation/commands';
import {
  createSimulationBuffers,
  stepSimulation,
} from '@/engine/simulation/step';
import { getSimulationRules } from '@/domain/simulation/rules';
import { validateTerrainGrid } from '@/domain/terrain/validation';
import { validateSimulation } from '@/domain/simulation/validation';
import { validateVegetation } from '@/domain/vegetation/validation';
import { validateOrganisms } from '@/domain/organisms/validation';
import type { WeatherCondition, WorldSimulation } from '@/domain/simulation/types';
import type { TerrainGrid } from '@/domain/terrain/types';
import { positionalSeason } from '@/domain/environment/seasons';
import { activeEventModifiers, startEnvironmentalEvent } from '@/engine/environment/events';
import { isSnowCondition, isRainCondition } from '@/domain/environment/types';
import { createInitialOrganisms } from '@/engine/organisms/initialize';
import { processCatchUp } from '@/engine/offline/catchUp';
import { stepVegetation } from '@/engine/vegetation/biology';
import { stepOrganisms } from '@/engine/organisms/step';
import { BIOLOGICAL_INTERVAL_TICKS } from '@/domain/vegetation/types';
import { toSimulationColumns , mapSimulationRow } from '@/database/mappers/simulationMapper';

function worldFor(biomeId: (typeof BIOME_LIST)[number]['id'], seed = 12345) {
  const profile = getBiome(biomeId).environment;
  return {
    id: `world-${biomeId}`,
    name: biomeId,
    biomeId,
    seed,
    width: 24,
    height: 24,
    initialTemperature: profile.climate.defaultTemperatureC,
    initialHumidity: profile.climate.defaultHumidityPct,
    initialWaterCoverage: profile.climate.defaultWaterCoveragePct,
    initialVegetationDensity: profile.climate.defaultVegetationDensityPct,
    initialBiodiversity: 'balanced' as const,
    lifecycleStatus: 'ready' as const,
    schemaVersion: 7,
    generationVersion: 2,
    terrainRevision: 1,
    generatedAt: 1,
    previewRevision: 0,
    preview: null,
    createdAt: 1,
    updatedAt: 1,
    lastOpenedAt: null,
    simulationSchemaVersion: 1,
    simulation: null,
    simulationLoadState: 'none' as const,
    progression: {
      enabled: false,
      rate: 'natural' as const,
      maxHours: 25,
      allowWhilePaused: false,
      accountedThrough: null,
      remainder: 0,
      lastSummary: null,
      manuallyPaused: false,
    },
  };
}

function buildWorld(biomeId: (typeof BIOME_LIST)[number]['id']) {
  const world = worldFor(biomeId);
  const rules = getSimulationRules(biomeId);
  const generated = generateTerrain({
    seed: world.seed,
    width: world.width,
    height: world.height,
    biomeId,
    waterCoveragePercent: world.initialWaterCoverage,
    vegetationDensityPercent: world.initialVegetationDensity,
    humidityPercent: world.initialHumidity,
    temperatureCelsius: world.initialTemperature,
  });
  const base = createInitialSimulation(world, rules);
  const simulation: WorldSimulation = {
    ...base,
    biomeId,
    environment: createInitialEnvironment({
      biomeId,
      seed: world.seed,
      tick: base.tick,
      grid: generated.grid,
    }),
  };
  return { world, rules, grid: generated.grid, simulation };
}

function advance(
  grid: TerrainGrid,
  simulation: WorldSimulation,
  rules: ReturnType<typeof getSimulationRules>,
  ticks: number,
) {
  const buffers = createSimulationBuffers(grid.width, grid.height);
  let current = simulation;
  let precipitation: WeatherCondition[] = [];
  for (let index = 0; index < ticks; index += 1) {
    const outcome = stepSimulation({ simulation: current, grid, buffers, rules });
    current = outcome.simulation;
    precipitation.push(current.weather);
  }
  return { simulation: current, weather: precipitation };
}

describe('Phase 09 biome generation', () => {
  it.each(BIOME_LIST.map((biome) => biome.id))('%s generates valid deterministic terrain', (biomeId) => {
    const world = worldFor(biomeId);
    const input = {
      seed: world.seed,
      width: world.width,
      height: world.height,
      biomeId,
      waterCoveragePercent: world.initialWaterCoverage,
      vegetationDensityPercent: world.initialVegetationDensity,
      humidityPercent: world.initialHumidity,
      temperatureCelsius: world.initialTemperature,
    };
    const first = generateTerrain(input);
    const second = generateTerrain(input);
    expect(validateTerrainGrid(first.grid).ok).toBe(true);
    expect(first.generationVersion).toBe(2);
    expect(first.grid.width).toBe(24);
    expect(first.grid.height).toBe(24);
    expect(Array.from(first.grid.substrate)).toEqual(Array.from(second.grid.substrate));
    expect(Array.from(first.grid.water)).toEqual(Array.from(second.grid.water));
  });

  it('generates distinct biome substrate distributions', () => {
    const signatures = new Set<string>();
    for (const biome of BIOME_LIST) {
      const world = worldFor(biome.id);
      const generated = generateTerrain({
        seed: world.seed,
        width: world.width,
        height: world.height,
        biomeId: biome.id,
        waterCoveragePercent: 20,
        vegetationDensityPercent: 40,
        humidityPercent: world.initialHumidity,
        temperatureCelsius: world.initialTemperature,
      });
      signatures.add(JSON.stringify(generated.stats.substrateCounts));
    }
    expect(signatures.size).toBeGreaterThanOrEqual(4);
  });
});

describe('Phase 09 seasonal and weather systems', () => {
  it('advances seasons deterministically and rolls over the simulated year', () => {
    const profile = getBiome('temperate_forest').environment;
    const start = positionalSeason(profile, 0);
    expect(start.season.id).toBe('spring');
    const summer = positionalSeason(profile, 31 * 144);
    expect(summer.season.id).toBe('summer');
    const nextYear = positionalSeason(profile, 120 * 144);
    expect(nextYear.year).toBe(2);
    expect(nextYear.season.id).toBe('spring');
    expect(positionalSeason(profile, 4000)).toEqual(positionalSeason(profile, 4000));
  });

  it('selects deterministic autonomous weather with bounded durations and intensities', () => {
    const first = buildWorld('temperate_forest');
    first.simulation = {
      ...first.simulation,
      environment: { ...requireValue(first.simulation.environment), autonomousWeather: true },
    };
    const second = buildWorld('temperate_forest');
    second.simulation = {
      ...second.simulation,
      environment: { ...requireValue(second.simulation.environment), autonomousWeather: true },
    };
    const runA = advance(first.grid, first.simulation, first.rules, 240);
    const runB = advance(second.grid, second.simulation, second.rules, 240);
    expect(runA.weather).toEqual(runB.weather);
    expect(runA.weather.some((weather) => isRainCondition(weather) || weather === 'cloudy')).toBe(
      true,
    );
    expect(requireValue(runA.simulation.environment).weather.remainingTicks).toBeGreaterThanOrEqual(0);
    expect(requireValue(runA.simulation.environment).weather.remainingTicks).toBeLessThanOrEqual(36);
    expect(requireValue(runA.simulation.environment).weather.intensity).toBeGreaterThanOrEqual(0);
    expect(requireValue(runA.simulation.environment).weather.intensity).toBeLessThanOrEqual(1);
  });

  it('honours a manual weather override until its bounded duration expires', () => {
    const built = buildWorld('desert');
    const rules = built.rules;
    let simulation = applySimulationCommand(
      built.simulation,
      {
        type: 'SetWeatherOverride',
        condition: 'heavy_rain',
        intensity: 0.8,
        durationTicks: 4,
      } satisfies SimulationCommand,
      rules,
    );
    expect(requireValue(simulation.environment).weather.condition).toBe('heavy_rain');
    simulation = advance(built.grid, simulation, rules, 5).simulation;
    expect(requireValue(simulation.environment).weather.condition).toBe('clear');
    expect(requireValue(simulation.environment).weather.manualOverride).toBeNull();
  });

  it('provides biome-specific rain and snow eligibility', () => {
    const tundra = buildWorld('frozen_tundra');
    const tundraWeather = requireValue(tundra.simulation.environment).weather.condition;
    expect(isSnowCondition(tundraWeather) || tundraWeather === 'cloudy').toBe(true);
    const desert = buildWorld('desert');
    expect(requireValue(desert.simulation.environment).weather.condition).not.toBe('heavy_snow');
  });
});

describe('Phase 09 snow, ice and resource accounting', () => {
  it('accumulates snow, then melts it without duplicating water', () => {
    const built = buildWorld('temperate_forest');
    let simulation = applySimulationCommand(
      built.simulation,
      { type: 'SetBaselineTemperature', celsius: -8 },
      built.rules,
    );
    simulation = applySimulationCommand(
      simulation,
      {
        type: 'SetWeatherOverride',
        condition: 'heavy_snow',
        intensity: 1,
        durationTicks: 30,
      },
      built.rules,
    );
    const cold = advance(built.grid, simulation, built.rules, 24).simulation;
    const snowTotal = requireValue(cold.environment).snow.reduce((sum, value) => sum + value, 0);
    expect(snowTotal).toBeGreaterThan(0);
    expect(snowTotal).toBeLessThanOrEqual(255 * built.grid.width * built.grid.height);

    simulation = applySimulationCommand(
      cold,
      { type: 'SetBaselineTemperature', celsius: 24 },
      built.rules,
    );
    const warm = advance(built.grid, simulation, built.rules, 120).simulation;
    const laterSnow = requireValue(warm.environment).snow.reduce((sum, value) => sum + value, 0);
    expect(laterSnow).toBeLessThan(snowTotal);
    expect(requireValue(warm.environment).snow.every((value) => value >= 0 && value <= 255)).toBe(true);
  });

  it('freezes and thaws liquid water while preserving bounded quantities', () => {
    const built = buildWorld('temperate_forest');
    const waterTiles = Array.from(built.grid.water).filter((value) => value > 0).length;
    expect(waterTiles).toBeGreaterThan(0);
    let simulation = applySimulationCommand(
      built.simulation,
      { type: 'SetBaselineTemperature', celsius: -18 },
      built.rules,
    );
    const frozen = advance(built.grid, simulation, built.rules, 40).simulation;
    const iceTotal = requireValue(frozen.environment).ice.reduce((sum, value) => sum + value, 0);
    expect(iceTotal).toBeGreaterThan(0);
    expect(requireValue(frozen.environment).ice.every((value) => value >= 0 && value <= 255)).toBe(true);
    expect(requireValue(frozen.environment).snow.every((value) => value >= 0 && value <= 255)).toBe(true);

    simulation = applySimulationCommand(
      frozen,
      { type: 'SetBaselineTemperature', celsius: 22 },
      built.rules,
    );
    const thawed = advance(built.grid, simulation, built.rules, 80).simulation;
    const thawedIce = requireValue(thawed.environment).ice.reduce((sum, value) => sum + value, 0);
    expect(thawedIce).toBeLessThan(iceTotal);
    expect(validateSimulation(thawed, built.rules)).toBeNull();
  });
});

describe('Phase 09 environmental events', () => {
  it('applies and ends bounded manual events with cooldowns', () => {
    const built = buildWorld('temperate_forest');
    let simulation = applySimulationCommand(
      built.simulation,
      {
        type: 'TriggerEnvironmentalEvent',
        eventType: 'drought',
        intensity: 0.8,
        durationTicks: 300,
      },
      built.rules,
    );
    expect(requireValue(simulation.environment).events).toHaveLength(1);
    expect(activeEventModifiers(requireValue(simulation.environment)).rainMultiplier).toBeLessThan(1);
    const eventId = requireValue(requireValue(simulation.environment).events[0]).instanceId;
    simulation = applySimulationCommand(
      simulation,
      { type: 'EndEnvironmentalEvent', instanceId: eventId },
      built.rules,
    );
    expect(requireValue(simulation.environment).events).toHaveLength(0);
    expect(requireValue(simulation.environment).eventCooldowns.drought).toBeGreaterThan(0);
  });

  it('makes sustained rainfall events produce actual precipitation', () => {
    const built = buildWorld('temperate_forest');
    const simulation = applySimulationCommand(
      built.simulation,
      {
        type: 'TriggerEnvironmentalEvent',
        eventType: 'prolonged_rain',
        intensity: 1,
        durationTicks: 300,
      },
      built.rules,
    );
    const after = advance(built.grid, simulation, built.rules, 3).simulation;
    expect(isRainCondition(after.weather)).toBe(true);
    expect(requireValue(after.environment).weather.condition).toBe('moderate_rain');
    expect(after.rainfallIntensity).toBeGreaterThan(0);
  });

  it('rejects conflicting events and unsupported biome events', () => {
    const built = buildWorld('temperate_forest');
    const heat = applySimulationCommand(
      built.simulation,
      {
        type: 'TriggerEnvironmentalEvent',
        eventType: 'heatwave',
        intensity: 1,
        durationTicks: 144,
      },
      built.rules,
    );
    expect(() =>
      applySimulationCommand(
        heat,
        {
          type: 'TriggerEnvironmentalEvent',
          eventType: 'cold_spell',
          intensity: 1,
          durationTicks: 144,
        },
        built.rules,
      ),
    ).toThrow();
    const desert = buildWorld('desert');
    expect(() =>
      applySimulationCommand(
        desert.simulation,
        {
          type: 'TriggerEnvironmentalEvent',
          eventType: 'heavy_snowfall',
          intensity: 1,
          durationTicks: 144,
        },
        desert.rules,
      ),
    ).toThrow();
  });

  it('does not enable autonomous events by default', () => {
    const built = buildWorld('wetland');
    expect(requireValue(built.simulation.environment).eventFrequency).toBe('disabled');
    expect(requireValue(built.simulation.environment).events).toHaveLength(0);
    const result = startEnvironmentalEvent({
      environment: requireValue(built.simulation.environment),
      type: 'flooding',
      intensity: 1,
      durationTicks: 144,
      origin: 'autonomous',
      tick: built.simulation.tick,
      biomeId: 'wetland',
    });
    expect(result.ok).toBe(true);
  });
});

describe('Phase 09 vegetation, organisms and persistence', () => {
  it('seeds biome-compatible species and validates biological state', () => {
    for (const biomeId of BIOME_LIST.map((biome) => biome.id)) {
      const built = buildWorld(biomeId);
      const vegetation = createInitialVegetation({
        grid: built.grid,
        simulation: built.simulation,
        densityPercent: built.world.initialVegetationDensity,
        seed: built.world.seed,
      });
      expect(validateVegetation(vegetation)).toBeNull();
      const compatible = new Set(getBiome(biomeId).environment.compatibleVegetation);
      for (const entity of vegetation.entities) {
        expect(compatible.has(entity.speciesId)).toBe(true);
      }
      const organisms = createInitialOrganisms({
        grid: built.grid,
        vegetation,
        simulation: built.simulation,
        diversity: 'low',
        seed: built.world.seed,
      });
      expect(validateOrganisms(organisms.organisms)).toBeNull();
    }
  });

  it('advances weather, seasons and snow identically during offline catch-up', async () => {
    const built = buildWorld('frozen_tundra');
    const vegetation = createInitialVegetation({
      grid: built.grid,
      simulation: built.simulation,
      densityPercent: built.world.initialVegetationDensity,
      seed: built.world.seed,
    });
    const seeded = createInitialOrganisms({
      grid: built.grid,
      vegetation,
      simulation: built.simulation,
      diversity: 'low',
      seed: built.world.seed,
    });
    const environment = {
      ...requireValue(built.simulation.environment),
      autonomousWeather: true,
    };
    const start: WorldSimulation = { ...built.simulation, environment };
    const ticks = 72;
    const offline = await processCatchUp({
      grid: built.grid,
      simulation: start,
      vegetation: seeded.vegetation,
      organisms: seeded.organisms,
      buffers: createSimulationBuffers(built.grid.width, built.grid.height),
      rules: built.rules,
      requestedTicks: ticks,
      batchSize: 9,
    });
    const buffers = createSimulationBuffers(built.grid.width, built.grid.height);
    let simulation = start;
    let plants = seeded.vegetation;
    let animals = seeded.organisms;
    for (let index = 0; index < ticks; index += 1) {
      simulation = stepSimulation({
        simulation,
        grid: built.grid,
        buffers,
        rules: built.rules,
      }).simulation;
      if (simulation.tick % BIOLOGICAL_INTERVAL_TICKS === 0) {
        plants = stepVegetation(plants, built.grid, simulation).state;
        const ecological = stepOrganisms(animals, plants, built.grid, simulation);
        animals = ecological.organisms;
        plants = ecological.vegetation;
      }
    }
    expect(offline.status).toBe('complete');
    expect(offline.simulation.environment).toEqual(simulation.environment);
    expect(offline.simulation.weather).toBe(simulation.weather);
    expect(offline.simulation.temperature).toBe(simulation.temperature);
    expect(JSON.stringify(offline.vegetation.entities)).toBe(JSON.stringify(plants.entities));
    expect(JSON.stringify(offline.organisms.entities)).toBe(JSON.stringify(animals.entities));
  });

  it('round-trips environmental state through the stored simulation document', () => {
    const built = buildWorld('frozen_tundra');
    const columns = toSimulationColumns(built.simulation);
    const mapped = mapSimulationRow({
      ...columns,
      simulation_schema_version: columns.simulation_schema_version,
      simulation_rules_version: columns.simulation_rules_version,
      simulation_tick: columns.simulation_tick,
      simulation_speed: columns.simulation_speed,
      simulation_status: columns.simulation_status,
      simulation_temperature: columns.simulation_temperature,
      simulation_humidity: columns.simulation_humidity,
      simulation_rainfall: columns.simulation_rainfall,
      simulation_weather: columns.simulation_weather,
      simulation_state: columns.simulation_state,
      simulation_revision: columns.simulation_revision,
      simulation_saved_at: columns.simulation_saved_at,
    });
    expect(mapped.loadState).toBe('ok');
    expect(mapped.simulation?.environment?.seasonId).toBe(
      built.simulation.environment?.seasonId,
    );
    expect(mapped.simulation?.environment?.snow).toEqual(
      built.simulation.environment?.snow,
    );
    expect(mapped.simulation?.environment?.weatherRngState).toBe(
      built.simulation.environment?.weatherRngState,
    );
  });
});
