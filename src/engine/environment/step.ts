import type { BiomeId } from '@/domain/biomes';
import { getBiome } from '@/domain/biomes';
import { blendedSeasonOffset, positionalSeason } from '@/domain/environment/seasons';
import type { EnvironmentState } from '@/domain/environment/types';
import type { SimulationControls, WeatherCondition, WorldSimulation } from '@/domain/simulation/types';
import type { SimulationRules } from '@/domain/simulation/rules';
import type { TerrainGrid } from '@/domain/terrain/types';

import { activeEventModifiers, advanceEnvironmentalEvents } from './events';
import { advanceWeather } from './weather';
import { sunlightForTick } from '@/engine/simulation/sunlight';

export interface EnvironmentStepResult {
  environment: EnvironmentState;
  weather: WeatherCondition;
  rainfallIntensity: number;
  cloudCover: number;
  effectiveSunlight: number;
  seasonalTemperatureOffset: number;
  eventTemperatureOffset: number;
  humidityOffset: number;
  evaporationMultiplier: number;
  snowChanged: boolean;
  iceChanged: boolean;
  averageSnow: number;
  averageIce: number;
  rainTicksRemaining: number | null;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/**
 * Environmental tick, called before the water/moisture loop.
 *
 * Ordering: clock → season → active events → manual/autonomous weather →
 * cloud/sunlight → snow accumulation → melt → freeze/thaw → return state.
 * Rainfall and the shared water loop then run in `stepSimulation`.
 */
export function stepEnvironment(input: {
  simulation: WorldSimulation;
  grid: TerrainGrid;
  rules: SimulationRules;
  biomeId: BiomeId;
  tick: number;
}): EnvironmentStepResult {
  const { grid, rules, tick } = input;
  const biome = getBiome(input.biomeId);
  const profile = biome.environment;
  const base = input.simulation.environment;
  if (!base) {
    throw new Error('Environmental state is missing from this simulation.');
  }

  const position = positionalSeason(
    { yearDays: profile.yearDays, seasons: profile.seasons },
    tick,
    base.seasonsEnabled,
  );
  let environment: EnvironmentState = {
    ...base,
    seasonId: position.season.id,
    simulatedYear: position.year,
    seasonProgress: position.progress,
  };

  // Events expire/start before weather so their modifiers affect this tick.
  environment = advanceEnvironmentalEvents({
    environment,
    biomeId: input.biomeId,
    grid,
    temperature: input.simulation.temperature,
    tick,
  });
  const modifiers = activeEventModifiers(environment);

  const weather = advanceWeather({
    environment,
    biomeId: input.biomeId,
    temperature: input.simulation.temperature,
    controls: input.simulation.controls,
    rainTicksRemaining: input.simulation.rainTicksRemaining,
    tick,
  });
  environment = weather.environment;
  let weatherAdvance = weather.advance;
  // A sustained rainfall/flooding or heavy-snowfall event must produce the
  // precipitation it is named for, even if the previous state was clear. A
  // manual override remains authoritative and is never silently replaced.
  const manualWeather =
    environment.weather.manualOverride !== null || input.simulation.controls.rainActive;
  const eventTypes = new Set(environment.events.map((event) => event.type));
  if (!manualWeather && eventTypes.size > 0) {
    if (
      weatherAdvance.precipitation === 'none' &&
      (eventTypes.has('prolonged_rain') || eventTypes.has('flooding'))
    ) {
      const intensity = eventTypes.has('flooding') ? 0.85 : 0.7;
      environment.weather = {
        ...environment.weather,
        condition: 'moderate_rain',
        intensity,
        targetIntensity: intensity,
        startedTick: tick,
        remainingTicks: 12,
      };
      weatherAdvance = {
        ...weatherAdvance,
        state: environment.weather,
        condition: 'moderate_rain',
        rainIntensity: intensity,
        precipitation: 'rain',
        cloudCover: 0.8,
      };
    } else if (
      weatherAdvance.precipitation === 'none' &&
      eventTypes.has('heavy_snowfall') &&
      input.simulation.temperature <= 3 &&
      profile.climate.snowEligible
    ) {
      const intensity = 0.8;
      environment.weather = {
        ...environment.weather,
        condition: 'light_snow',
        intensity,
        targetIntensity: intensity,
        startedTick: tick,
        remainingTicks: 12,
      };
      weatherAdvance = {
        ...weatherAdvance,
        state: environment.weather,
        condition: 'light_snow',
        rainIntensity: 0,
        precipitation: 'snow',
        cloudCover: 0.8,
      };
    }
  }

  const daylight = sunlightForTick(tick, input.simulation.controls.sunlightModifier, rules);
  const effectiveSunlight = Math.max(
    0,
    Math.min(1, daylight * (1 - weatherAdvance.cloudCover * 0.62) * modifiers.sunlightMultiplier),
  );
  const seasonalOffset =
    blendedSeasonOffset(position) * (environment.seasonsEnabled ? 1 : 0);

  const activeSnow =
    weatherAdvance.precipitation === 'snow' &&
    input.simulation.temperature <= 2.5 &&
    profile.climate.snowEligible;
  const snowInput = activeSnow
    ? weatherAdvance.state.intensity *
      rules.rainDepthPerTick *
      0.65 *
      modifiers.snowfallMultiplier
    : 0;
  const meltRate =
    input.simulation.temperature > 0 ? 0.008 + input.simulation.temperature * 0.007 : 0;
  const freezeRate =
    input.simulation.temperature < 0
      ? Math.min(0.35, 0.05 + (-input.simulation.temperature / 20) * 0.3)
      : 0;
  const thawRate =
    input.simulation.temperature > 0
      ? Math.min(0.3, 0.03 + (input.simulation.temperature / 20) * 0.22)
      : 0;

  let snowChanged = false;
  let iceChanged = false;
  let snowSum = 0;
  let iceSum = 0;
  const total = grid.width * grid.height;
  const water = grid.water;

  for (let index = 0; index < total; index += 1) {
    let snow = environment.snow[index] ?? 0;
    let ice = environment.ice[index] ?? 0;
    let liquid = water[index] ?? 0;

    if (snowInput > 0) {
      const nextSnow = clampByte(snow + snowInput);
      if (nextSnow !== snow) {
        snow = nextSnow;
        snowChanged = true;
      }
    }

    if (snow > 0 && meltRate > 0) {
      // Only melt into available liquid capacity, so a saturated tile cannot
      // silently destroy snow while adding nothing to the water plane.
      const melted = Math.min(snow, 255 - liquid, Math.max(0.05, snow * meltRate));
      if (melted > 0) {
        snow = Math.max(0, snow - melted);
        // Melting is the only snow → liquid path, so the resource is never
        // simultaneously counted as snow and available water.
        liquid = Math.min(255, liquid + melted);
        snowChanged = true;
      }
    }

    if (liquid > 0 && freezeRate > 0) {
      const frozen = Math.min(liquid, 255 - ice, Math.max(0.4, liquid * freezeRate));
      if (frozen > 0) {
        liquid = Math.max(0, liquid - frozen);
        ice = Math.min(255, ice + frozen);
        iceChanged = true;
      }
    } else if (ice > 0 && thawRate > 0) {
      const thawed = Math.min(ice, 255 - liquid, Math.max(0.4, ice * thawRate));
      if (thawed > 0) {
        ice = Math.max(0, ice - thawed);
        liquid = Math.min(255, liquid + thawed);
        iceChanged = true;
      }
    }

    const boundedSnow = clampByte(snow);
    const boundedIce = clampByte(ice);
    const boundedWater = clampByte(liquid);
    if ((environment.snow[index] ?? 0) !== boundedSnow) {
      environment.snow[index] = boundedSnow;
      snowChanged = true;
    }
    if ((environment.ice[index] ?? 0) !== boundedIce) {
      environment.ice[index] = boundedIce;
      iceChanged = true;
    }
    if ((water[index] ?? 0) !== boundedWater) {
      water[index] = boundedWater;
    }
    snowSum += boundedSnow;
    iceSum += boundedIce;
  }

  environment.revision = environment.revision + (snowChanged || iceChanged ? 1 : 0);
  return {
    environment,
    weather: weatherAdvance.condition,
    rainfallIntensity: Math.max(
      0,
      Math.min(1, weatherAdvance.rainIntensity * modifiers.rainMultiplier),
    ),
    cloudCover: weatherAdvance.cloudCover,
    effectiveSunlight,
    seasonalTemperatureOffset: seasonalOffset,
    eventTemperatureOffset: modifiers.temperatureC,
    humidityOffset:
      (environment.seasonsEnabled ? position.season.humidityOffset : 0) +
      modifiers.humidityOffset,
    evaporationMultiplier: modifiers.evaporationMultiplier,
    snowChanged,
    iceChanged,
    averageSnow: total === 0 ? 0 : snowSum / total,
    averageIce: total === 0 ? 0 : iceSum / total,
    rainTicksRemaining: weather.rainTicksRemaining,
  };
}

export function environmentTemperatureTarget(
  controls: SimulationControls,
  seasonalOffset: number,
  eventOffset: number,
): number {
  return controls.baselineTemperature + seasonalOffset + eventOffset;
}
