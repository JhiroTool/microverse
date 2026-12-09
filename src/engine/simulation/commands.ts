import {
  BASELINE_TEMPERATURE_RANGE,
  HUMIDITY_TARGET_RANGE,
  RAIN_INTENSITY_RANGE,
  SUNLIGHT_MODIFIER_RANGE,
} from '@/domain/simulation/constants';
import type { SimulationRules } from '@/domain/simulation/rules';
import type { WorldSimulation } from '@/domain/simulation/types';
import { SimulationError, isSupportedSpeed } from '@/domain/simulation/validation';
import { getBiome, isBiomeId } from '@/domain/biomes';
import {
  isWeatherCondition,
  type EnvironmentalEventType,
  type EventFrequency,
  type WeatherCondition,
} from '@/domain/environment/types';
import {
  endEnvironmentalEvent,
  setEventFrequency,
  startEnvironmentalEvent,
} from '@/engine/environment/events';
import { clearManualWeather, setManualWeather } from '@/engine/environment/weather';

import { sunlightForTick } from './sunlight';

/**
 * Typed simulation commands.
 *
 * Commands are applied synchronously between simulation ticks; the runtime
 * never applies one while a step is running, so terrain edits and ticks cannot
 * interleave. Commands never touch simulated time, terrain or accumulated
 * water — except `ResetControls`, which stops rain but leaves water in place.
 */
export type SimulationCommand =
  | { type: 'SetSpeed'; speed: number }
  | { type: 'Pause' }
  | { type: 'Resume' }
  | { type: 'SetBaselineTemperature'; celsius: number }
  | { type: 'SetHumidityTarget'; value: number }
  | { type: 'SetRainIntensity'; value: number }
  | { type: 'StartRain'; intensity?: number; durationTicks?: number | null }
  | { type: 'StopRain' }
  | { type: 'SetSunlightModifier'; value: number }
  | {
      type: 'ResetControls';
      baselineTemperature: number;
      humidityTarget: number;
    }
  | { type: 'SetAutonomousWeather'; enabled: boolean }
  | { type: 'SetSeasonsEnabled'; enabled: boolean }
  | {
      type: 'SetWeatherOverride';
      condition: WeatherCondition;
      intensity: number;
      durationTicks: number;
    }
  | { type: 'ClearWeatherOverride' }
  | { type: 'SetEventFrequency'; frequency: EventFrequency }
  | {
      type: 'TriggerEnvironmentalEvent';
      eventType: EnvironmentalEventType;
      intensity: number;
      durationTicks: number;
    }
  | { type: 'EndEnvironmentalEvent'; instanceId: string };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function requireNumber(value: number, code: 'invalid_command' = 'invalid_command'): number {
  if (!Number.isFinite(value)) {
    throw new SimulationError(code);
  }
  return value;
}

function applyControlsChange(
  simulation: WorldSimulation,
  controls: WorldSimulation['controls'],
  rules: SimulationRules,
): WorldSimulation {
  const sunlight = sunlightForTick(
    simulation.tick,
    controls.sunlightModifier,
    rules,
  );
  const rainfallIntensity = controls.rainActive
    ? clamp(controls.rainIntensity, 0, 1)
    : 0;

  return {
    ...simulation,
    controls,
    sunlight,
    rainfallIntensity,
    weather: simulation.environment?.weather.condition ?? (rainfallIntensity > 0 ? 'rain' : 'clear'),
  };
}

export function applySimulationCommand(
  simulation: WorldSimulation,
  command: SimulationCommand,
  rules: SimulationRules,
): WorldSimulation {
  switch (command.type) {
    case 'SetSpeed': {
      const speed = requireNumber(command.speed);
      if (!isSupportedSpeed(speed)) {
        throw new SimulationError('invalid_command', 'That simulation speed is not supported.');
      }
      return { ...simulation, speed };
    }

    case 'Pause':
      return { ...simulation, status: 'paused' };

    case 'Resume':
      return { ...simulation, status: 'running' };

    case 'SetBaselineTemperature': {
      const celsius = requireNumber(command.celsius);
      if (
        celsius < BASELINE_TEMPERATURE_RANGE.min ||
        celsius > BASELINE_TEMPERATURE_RANGE.max
      ) {
        throw new SimulationError(
          'invalid_command',
          `Baseline temperature must be between ${BASELINE_TEMPERATURE_RANGE.min} and ${BASELINE_TEMPERATURE_RANGE.max} °C.`,
        );
      }
      return applyControlsChange(
        simulation,
        { ...simulation.controls, baselineTemperature: Math.round(celsius) },
        rules,
      );
    }

    case 'SetHumidityTarget': {
      const value = requireNumber(command.value);
      if (value < HUMIDITY_TARGET_RANGE.min || value > HUMIDITY_TARGET_RANGE.max) {
        throw new SimulationError('invalid_command', 'Humidity target must be between 0 and 1.');
      }
      return applyControlsChange(
        simulation,
        { ...simulation.controls, humidityTarget: value },
        rules,
      );
    }

    case 'SetRainIntensity': {
      const value = requireNumber(command.value);
      if (value < RAIN_INTENSITY_RANGE.min || value > RAIN_INTENSITY_RANGE.max) {
        throw new SimulationError('invalid_command', 'Rain intensity must be between 0 and 1.');
      }
      return applyControlsChange(
        simulation,
        { ...simulation.controls, rainIntensity: value },
        rules,
      );
    }

    case 'StartRain': {
      const intensity =
        command.intensity === undefined
          ? simulation.controls.rainIntensity
          : requireNumber(command.intensity);
      if (intensity < 0 || intensity > 1) {
        throw new SimulationError('invalid_command', 'Rain intensity must be between 0 and 1.');
      }
      const duration =
        command.durationTicks === undefined || command.durationTicks === null
          ? null
          : Math.max(1, Math.round(requireNumber(command.durationTicks)));
      const rainIntensity = intensity === 0 ? 0.4 : intensity;

      return {
        ...applyControlsChange(
          simulation,
          {
            ...simulation.controls,
            rainActive: true,
            rainIntensity,
          },
          rules,
        ),
        weather: 'rain',
        rainTicksRemaining: duration,
      };
    }

    case 'StopRain':
      return {
        ...applyControlsChange(
          simulation,
          { ...simulation.controls, rainActive: false, rainIntensity: 0 },
          rules,
        ),
        weather: simulation.environment ? simulation.environment.weather.condition : 'clear',
        rainfallIntensity: 0,
        rainTicksRemaining: null,
      };

    case 'SetSunlightModifier': {
      const value = requireNumber(command.value);
      if (
        value < SUNLIGHT_MODIFIER_RANGE.min ||
        value > SUNLIGHT_MODIFIER_RANGE.max
      ) {
        throw new SimulationError(
          'invalid_command',
          `Sunlight modifier must be between ${SUNLIGHT_MODIFIER_RANGE.min} and ${SUNLIGHT_MODIFIER_RANGE.max}.`,
        );
      }
      return applyControlsChange(
        simulation,
        { ...simulation.controls, sunlightModifier: value },
        rules,
      );
    }

    case 'ResetControls': {
      const baseline = clamp(
        requireNumber(command.baselineTemperature),
        BASELINE_TEMPERATURE_RANGE.min,
        BASELINE_TEMPERATURE_RANGE.max,
      );
      const humidity = clamp(
        requireNumber(command.humidityTarget),
        HUMIDITY_TARGET_RANGE.min,
        HUMIDITY_TARGET_RANGE.max,
      );
      return {
        ...applyControlsChange(
          simulation,
          {
            baselineTemperature: Math.round(baseline),
            humidityTarget: humidity,
            rainIntensity: 0,
            rainActive: false,
            sunlightModifier: 1,
          },
          rules,
        ),
        rainTicksRemaining: null,
      };
    }

    case 'SetAutonomousWeather': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      return {
        ...simulation,
        environment: { ...simulation.environment, autonomousWeather: command.enabled },
      };
    }

    case 'SetSeasonsEnabled': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      return {
        ...simulation,
        environment: { ...simulation.environment, seasonsEnabled: command.enabled },
      };
    }

    case 'SetWeatherOverride': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      if (!isWeatherCondition(command.condition)) {
        throw new SimulationError('invalid_command', 'That weather condition is not supported.');
      }
      const weatherBiome = isBiomeId(simulation.biomeId ?? '')
        ? getBiome(simulation.biomeId as Parameters<typeof getBiome>[0])
        : getBiome('temperate_forest');
      if (
        (command.condition === 'light_snow' || command.condition === 'heavy_snow') &&
        (!weatherBiome.environment.climate.snowEligible ||
          (simulation.temperature > 4 && simulation.controls.baselineTemperature > 4))
      ) {
        throw new SimulationError(
          'invalid_command',
          'Snow is not supported in this biome or at the current temperature.',
        );
      }
      const intensity = requireNumber(command.intensity);
      if (intensity < 0 || intensity > 1) {
        throw new SimulationError('invalid_command', 'Weather intensity must be between 0 and 1.');
      }
      const environment = setManualWeather(
        simulation.environment,
        command.condition,
        intensity,
        command.durationTicks,
        simulation.tick,
      );
      const raining =
        command.condition === 'rain' ||
        command.condition === 'light_rain' ||
        command.condition === 'moderate_rain' ||
        command.condition === 'heavy_rain';
      return {
        ...simulation,
        environment,
        weather: command.condition,
        rainfallIntensity: raining ? intensity : 0,
        // A manual override is authoritative; the legacy manual-rain flag is
        // cleared so two weather controllers cannot fight each other.
        controls: { ...simulation.controls, rainActive: false, rainIntensity: 0 },
        rainTicksRemaining: null,
      };
    }

    case 'ClearWeatherOverride': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      return {
        ...simulation,
        environment: clearManualWeather(simulation.environment, simulation.tick),
        weather: 'clear',
        rainfallIntensity: 0,
        controls: { ...simulation.controls, rainActive: false, rainIntensity: 0 },
        rainTicksRemaining: null,
      };
    }

    case 'SetEventFrequency': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      const frequency = command.frequency;
      if (
        frequency !== 'disabled' &&
        frequency !== 'rare' &&
        frequency !== 'occasional' &&
        frequency !== 'frequent'
      ) {
        throw new SimulationError('invalid_command', 'That event frequency is not supported.');
      }
      return {
        ...simulation,
        environment: setEventFrequency(simulation.environment, frequency),
      };
    }

    case 'TriggerEnvironmentalEvent': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      const biomeId = isBiomeId(simulation.biomeId ?? '')
        ? (simulation.biomeId as Parameters<typeof startEnvironmentalEvent>[0]['biomeId'])
        : 'temperate_forest';
      const result = startEnvironmentalEvent({
        environment: simulation.environment,
        type: command.eventType,
        intensity: requireNumber(command.intensity),
        durationTicks: requireNumber(command.durationTicks),
        origin: 'manual',
        tick: simulation.tick,
        biomeId,
      });
      if (!result.ok) {
        throw new SimulationError('invalid_command', result.reason);
      }
      return { ...simulation, environment: result.environment };
    }

    case 'EndEnvironmentalEvent': {
      if (!simulation.environment) {
        throw new SimulationError('invalid_command', 'This world has no environmental state.');
      }
      return {
        ...simulation,
        environment: endEnvironmentalEvent(
          simulation.environment,
          command.instanceId,
          simulation.tick,
        ),
      };
    }

    default:
      throw new SimulationError('invalid_command');
  }
}
