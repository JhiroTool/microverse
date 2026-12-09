import { getBiome, type BiomeEnvironmentProfile, type BiomeId } from '@/domain/biomes';
import { positionalSeason } from '@/domain/environment/seasons';
import {
  isRainCondition,
  isSnowCondition,
  isWeatherCondition,
  type EnvironmentState,
  type WeatherCondition,
  type WeatherState,
} from '@/domain/environment/types';
import type { SimulationControls } from '@/domain/simulation/types';

/** Deterministic weather selection. The stream lives in the environment state. */
function nextRandom(holder: { weatherRngState: number }): number {
  let state = (holder.weatherRngState + 0x6d2b79f5) >>> 0;
  holder.weatherRngState = state;
  state = Math.imul(state ^ (state >>> 15), state | 1) >>> 0;
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  return ((state ^ (state >>> 14)) >>> 0) / 4_294_967_296;
}

const MIN_WEATHER_TICKS = 6;
const MAX_WEATHER_TICKS = 36;
const INTENSITY_STEP = 0.06;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function eligible(
  condition: WeatherCondition,
  temperature: number,
  profile: BiomeEnvironmentProfile,
): boolean {
  if (isSnowCondition(condition)) {
    return profile.climate.snowEligible && temperature <= 2;
  }
  if (condition === 'fog') {
    return !profile.climate.snowEligible || temperature > -2;
  }
  if (isRainCondition(condition)) {
    return temperature > 0.5;
  }
  return true;
}

function pickWeather(
  environment: EnvironmentState,
  biome: BiomeId,
  temperature: number,
  tick: number,
): WeatherState {
  const profile = getBiome(biome).environment;
  const position = positionalSeason(
    { yearDays: profile.yearDays, seasons: profile.seasons },
    tick,
    environment.seasonsEnabled,
  );
  const entries = profile.weatherBySeason[position.season.id] ?? [];
  const usable = entries.filter((entry) => eligible(entry.condition, temperature, profile));
  let total = 0;
  for (const entry of usable) {
    total += Math.max(0, entry.weight);
  }
  if (total <= 0) {
    return {
      condition: 'clear',
      intensity: 0,
      targetIntensity: 0,
      startedTick: tick,
      remainingTicks: 12,
      manualOverride: null,
    };
  }
  let cursor = nextRandom(environment) * total;
  let chosen = usable[0];
  if (!chosen) {
    return {
      condition: 'clear',
      intensity: 0,
      targetIntensity: 0,
      startedTick: tick,
      remainingTicks: 12,
      manualOverride: null,
    };
  }
  for (const entry of usable) {
    cursor -= Math.max(0, entry.weight);
    if (cursor <= 0) {
      chosen = entry;
      break;
    }
  }
  const span = Math.max(1, MAX_WEATHER_TICKS - MIN_WEATHER_TICKS);
  const duration = MIN_WEATHER_TICKS + Math.floor(nextRandom(environment) * span);
  const intensity =
    chosen.minIntensity + nextRandom(environment) * (chosen.maxIntensity - chosen.minIntensity);
  return {
    condition: chosen.condition,
    intensity:
      chosen.condition === 'clear' || chosen.condition === 'cloudy'
        ? chosen.condition === 'cloudy'
          ? clamp01(0.35 + intensity * 0.35)
          : 0
        : clamp01(intensity),
    targetIntensity:
      chosen.condition === 'clear'
        ? 0
        : clamp01(
            chosen.minIntensity + nextRandom(environment) * (chosen.maxIntensity - chosen.minIntensity),
          ),
    startedTick: tick,
    remainingTicks: duration,
    manualOverride: null,
  };
}

export interface WeatherAdvance {
  state: WeatherState;
  rainIntensity: number;
  precipitation: 'none' | 'rain' | 'snow';
  cloudCover: number;
  condition: WeatherCondition;
}

/**
 * Advances one simulation tick of weather. Paused worlds never call this.
 * Manual rain controls remain authoritative while rain is active; a selected
 * manual weather override is authoritative until its bounded duration expires.
 */
export function advanceWeather(input: {
  environment: EnvironmentState;
  biomeId: BiomeId;
  temperature: number;
  controls: SimulationControls;
  rainTicksRemaining: number | null;
  tick: number;
}): { environment: EnvironmentState; advance: WeatherAdvance; rainTicksRemaining: number | null } {
  const environment: EnvironmentState = {
    ...input.environment,
    weather: {
      ...input.environment.weather,
      manualOverride: input.environment.weather.manualOverride
        ? { ...input.environment.weather.manualOverride }
        : null,
    },
  };
  let rainTicksRemaining = input.rainTicksRemaining;
  let state = environment.weather;

  if (input.controls.rainActive) {
    const intensity = clamp01(input.controls.rainIntensity);
    state = {
      ...state,
      condition: 'rain',
      intensity,
      targetIntensity: intensity,
      startedTick: state.condition === 'rain' ? state.startedTick : input.tick,
      remainingTicks: rainTicksRemaining ?? 12,
      manualOverride: null,
    };
    if (rainTicksRemaining !== null) {
      rainTicksRemaining = Math.max(0, rainTicksRemaining - 1);
    }
  } else if (state.manualOverride) {
    const override = state.manualOverride;
    const remaining = Math.max(0, override.remainingTicks - 1);
    state = {
      ...state,
      condition: override.condition,
      intensity: clamp01(override.intensity),
      targetIntensity: clamp01(override.intensity),
      startedTick: override.startedTick,
      remainingTicks: remaining,
      manualOverride:
        remaining <= 0
          ? null
          : {
              ...override,
              remainingTicks: remaining,
            },
    };
  } else if (environment.autonomousWeather) {
    if (state.remainingTicks <= 0 || !isWeatherCondition(state.condition)) {
      state = pickWeather(environment, input.biomeId, input.temperature, input.tick);
    } else {
      state = {
        ...state,
        remainingTicks: Math.max(0, state.remainingTicks - 1),
        intensity:
          state.intensity +
          Math.max(-INTENSITY_STEP, Math.min(INTENSITY_STEP, state.targetIntensity - state.intensity)),
      };
    }
  } else {
    state = {
      ...state,
      condition: 'clear',
      intensity: Math.max(0, state.intensity - INTENSITY_STEP),
      targetIntensity: 0,
      startedTick: state.condition === 'clear' ? state.startedTick : input.tick,
      remainingTicks: Math.max(1, state.remainingTicks),
      manualOverride: null,
    };
    if (state.intensity <= 0.001) {
      state.intensity = 0;
    }
  }

  environment.weather = state;
  const rainIntensity = isRainCondition(state.condition) ? clamp01(state.intensity) : 0;
  const precipitation =
    isSnowCondition(state.condition)
      ? 'snow'
      : rainIntensity > 0
        ? 'rain'
        : 'none';
  const cloudCover =
    state.condition === 'clear'
      ? 0
      : state.condition === 'cloudy'
        ? clamp01(0.35 + state.intensity * 0.4)
        : state.condition === 'fog'
          ? 0.65
          : isSnowCondition(state.condition)
            ? 0.65 + state.intensity * 0.25
            : 0.6 + state.intensity * 0.35;

  return {
    environment,
    advance: {
      state,
      rainIntensity,
      precipitation,
      cloudCover,
      condition: state.condition,
    },
    rainTicksRemaining,
  };
}

export function setManualWeather(
  environment: EnvironmentState,
  condition: WeatherCondition,
  intensity: number,
  durationTicks: number,
  tick: number,
): EnvironmentState {
  const safeIntensity = clamp01(intensity);
  const duration = Math.max(1, Math.min(24 * 30, Math.round(durationTicks)));
  return {
    ...environment,
    weather: {
      ...environment.weather,
      condition,
      intensity: safeIntensity,
      targetIntensity: safeIntensity,
      startedTick: tick,
      remainingTicks: duration,
      manualOverride: {
        condition,
        intensity: safeIntensity,
        remainingTicks: duration,
        startedTick: tick,
      },
    },
  };
}

export function clearManualWeather(
  environment: EnvironmentState,
  tick: number,
): EnvironmentState {
  return {
    ...environment,
    weather: {
      ...environment.weather,
      condition: environment.autonomousWeather ? 'clear' : 'clear',
      intensity: 0,
      targetIntensity: 0,
      startedTick: tick,
      remainingTicks: 0,
      manualOverride: null,
    },
  };
}
