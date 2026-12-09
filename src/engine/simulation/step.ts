import type { SimulationRules } from '@/domain/simulation/rules';
import type { TerrainGrid } from '@/domain/terrain/types';
import { SimulationError, assertValidSimulation } from '@/domain/simulation/validation';
import type { WeatherCondition, WorldSimulation } from '@/domain/simulation/types';
import { isBiomeId } from '@/domain/biomes';
import { stepEnvironment } from '@/engine/environment/step';

import { evaporationPotential, soilEvaporation, surfaceEvaporation } from './evaporation';
import { humidityTargetFor, stepHumidity } from './humidity';
import { absorbRainfall } from './rainfall';
import { absorbIntoMoisture, drainMoisture } from './soilMoisture';
import { sunlightForTick } from './sunlight';
import { limitSurfaceWater } from './surfaceWater';
import { advanceTemperature, targetTemperatureFor } from './temperature';

/**
 * One fixed environmental simulation step.
 *
 * Update order (every system reads the previous-step value it is documented
 * against):
 * 1. advance the clock
 * 2. rainfall state and intensity
 * 3. sunlight
 * 4. target temperature, then ambient temperature
 * 5. per tile: rain infiltration → evaporation → drainage → saturation →
 *    bounded water — written into scratch planes
 * 6. aggregate water/moisture/evaporation
 * 7. atmospheric humidity (uses the previous humidity for evaporation, then
 *    moves toward the new target)
 * 8. validate the new state
 * 9. publish: swap the terrain planes and return the new simulation state
 *
 * Nothing is written to the world until validation passes: a failed step
 * leaves the previous state intact.
 */

export interface SimulationBuffers {
  waterNext: Uint8Array;
  moistureNext: Uint8Array;
}

export function createSimulationBuffers(width: number, height: number): SimulationBuffers {
  const size = width * height;
  return {
    waterNext: new Uint8Array(size),
    moistureNext: new Uint8Array(size),
  };
}

export interface SimulationStepInput {
  simulation: WorldSimulation;
  grid: TerrainGrid;
  buffers: SimulationBuffers;
  rules: SimulationRules;
}

export interface SimulationStepOutcome {
  simulation: WorldSimulation;
  waterChanged: boolean;
  moistureChanged: boolean;
  wetFraction: number;
  averageMoisture: number;
  averageEvaporation: number;
}

interface RainAdvance {
  rainActive: boolean;
  rainTicksRemaining: number | null;
  rainfallIntensity: number;
  weather: WeatherCondition;
}

function advanceRain(simulation: WorldSimulation): RainAdvance {
  let rainActive = simulation.controls.rainActive;
  let remaining = simulation.rainTicksRemaining;

  if (remaining !== null && remaining <= 0) {
    rainActive = false;
  }

  const intensity = rainActive
    ? Math.max(0, Math.min(1, simulation.controls.rainIntensity))
    : 0;

  if (remaining !== null) {
    remaining = Math.max(0, remaining - 1);
    if (remaining === 0) {
      rainActive = false;
    }
  }

  return {
    rainActive,
    rainTicksRemaining: remaining,
    rainfallIntensity: intensity,
    weather: intensity > 0 ? 'rain' : 'clear',
  };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function stepSimulation(input: SimulationStepInput): SimulationStepOutcome {
  const { simulation, grid, buffers, rules } = input;
  const total = grid.width * grid.height;

  if (
    grid.water.length !== total ||
    grid.moisture.length !== total ||
    buffers.waterNext.length !== total ||
    buffers.moistureNext.length !== total
  ) {
    throw new SimulationError('invalid_state', 'Terrain planes do not match the simulation buffers.');
  }

  const nextTick = simulation.tick + 1;
  // Environmental processes can move water into ice (and back) before the
  // main water loop. Keep a snapshot so a failed validation is atomic.
  const waterBeforeEnvironment = simulation.environment ? grid.water.slice() : null;
  const biomeId = isBiomeId(simulation.biomeId ?? '')
    ? (simulation.biomeId as Parameters<typeof stepEnvironment>[0]['biomeId'])
    : 'temperate_forest';
  const environment =
    simulation.environment && input.grid.width * input.grid.height > 0
      ? stepEnvironment({
          simulation,
          grid,
          rules,
          biomeId,
          tick: nextTick,
        })
      : null;
  const rain = environment
    ? {
        rainActive: environment.rainfallIntensity > 0,
        rainTicksRemaining: environment.rainTicksRemaining,
        rainfallIntensity: environment.rainfallIntensity,
        weather: environment.weather,
      }
    : advanceRain(simulation);
  const sunlight = environment
    ? environment.effectiveSunlight
    : sunlightForTick(nextTick, simulation.controls.sunlightModifier, rules);
  const targetTemperature = targetTemperatureFor(
    simulation.controls.baselineTemperature +
      (environment?.seasonalTemperatureOffset ?? 0) +
      (environment?.eventTemperatureOffset ?? 0),
    sunlight,
    rain.rainfallIntensity,
    rules,
  );
  const temperature = advanceTemperature(simulation.temperature, targetTemperature, rules);
  const potential =
    evaporationPotential(temperature, sunlight, simulation.humidity) *
    (environment?.evaporationMultiplier ?? 1);

  const substrate = grid.substrate;
  const elevationPlane = grid.elevation;
  const currentWater = grid.water;
  const currentMoisture = grid.moisture;
  const nextWater = buffers.waterNext;
  const nextMoisture = buffers.moistureNext;

  const rainDepth = rain.rainfallIntensity * rules.rainDepthPerTick;

  let waterChanged = false;
  let moistureChanged = false;
  let wetCount = 0;
  let moistureSum = 0;
  let evaporationSum = 0;

  for (let index = 0; index < total; index += 1) {
    const rock = substrate[index] ?? 0;
    const elevation = elevationPlane[index] ?? 0;
    const previousWater = currentWater[index] ?? 0;
    const previousMoisture = currentMoisture[index] ?? 0;

    let water = previousWater;
    let moisture = previousMoisture;

    if (rainDepth > 0) {
      if (water > 0) {
        // Rain falls directly onto existing water.
        water += rainDepth;
      } else {
        const absorption = absorbRainfall(
          moisture,
          rainDepth,
          rock,
          elevation,
          rules,
        );
        moisture = absorbIntoMoisture(moisture, absorption.absorbedWater, rules);
        water += absorption.surfaceWater;
      }
    }

    const waterLoss = surfaceEvaporation(potential, water, rules);
    water -= waterLoss;
    // Submerged soil stays saturated; exposed soil dries by evaporation.
    const soilLoss =
      water > 0 ? 0 : soilEvaporation(potential, moisture, rock, rules);
    moisture -= soilLoss;
    evaporationSum += waterLoss + soilLoss;

    const drainage = drainMoisture(moisture, rock, rules);
    moisture = drainage.moisture;

    if (water > 0) {
      moisture = Math.max(moisture, rules.submergedMoisture);
    }

    const limited = limitSurfaceWater(water, rules);
    const boundedWater = Math.max(0, Math.min(255, Math.round(limited.water)));
    const boundedMoisture = Math.max(0, Math.min(255, Math.round(moisture)));

    if (boundedWater > 0) {
      wetCount += 1;
    }
    moistureSum += boundedMoisture;

    if (boundedWater !== previousWater) {
      waterChanged = true;
    }
    if (boundedMoisture !== previousMoisture) {
      moistureChanged = true;
    }

    nextWater[index] = boundedWater;
    nextMoisture[index] = boundedMoisture;
  }

  const wetFraction = total === 0 ? 0 : wetCount / total;
  const averageMoisture = total === 0 ? 0 : moistureSum / total;
  const averageEvaporation = total === 0 ? 0 : evaporationSum / total;

  const targetHumidity = humidityTargetFor(
    {
      ...simulation.controls,
      rainActive: rain.rainActive,
      humidityTarget: Math.max(
        0.05,
        Math.min(0.98, simulation.controls.humidityTarget + (environment?.humidityOffset ?? 0)),
      ),
    },
    rain.rainfallIntensity,
    averageMoisture,
    averageEvaporation,
    rules,
  );
  const humidity = stepHumidity(simulation.humidity, targetHumidity, rules);

  const nextSimulation: WorldSimulation = {
    ...simulation,
    schemaVersion: simulation.schemaVersion,
    rulesVersion: simulation.rulesVersion,
    biomeId: simulation.biomeId,
    tick: nextTick,
    temperature,
    humidity,
    sunlight: roundTo(sunlight, 4),
    rainfallIntensity: rain.rainfallIntensity,
    weather: rain.weather,
    controls: { ...simulation.controls, rainActive: rain.rainActive },
    rainTicksRemaining: rain.rainTicksRemaining,
    revision: simulation.revision + 1,
    savedAt: simulation.savedAt,
    environment: environment?.environment,
  };

  // Validate before publishing: buffers are scratch, so a failure leaves the
  // world's terrain and simulation untouched.
  try {
    assertValidSimulation(nextSimulation, rules);
  } catch {
    if (waterBeforeEnvironment) {
      grid.water = waterBeforeEnvironment;
    }
    throw new SimulationError('failed_step');
  }

  const previousWaterPlane = grid.water;
  const previousMoisturePlane = grid.moisture;
  grid.water = nextWater;
  grid.moisture = nextMoisture;
  buffers.waterNext = previousWaterPlane;
  buffers.moistureNext = previousMoisturePlane;
  // Environment snow/ice state must survive validation; it is published with
  // the simulation object above and no partial state is written on failure.

  return {
    simulation: nextSimulation,
    waterChanged,
    moistureChanged,
    wetFraction,
    averageMoisture,
    averageEvaporation,
  };
}

