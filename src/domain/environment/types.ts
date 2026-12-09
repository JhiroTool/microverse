/**
 * Phase 09 environmental vocabulary.
 *
 * All of this state belongs to the authoritative simulation. Snow and ice are
 * stored as bounded per-tile quantities (0–255), not as replacement terrain, so
 * melting always reveals the original substrate. `water` remains liquid water;
 * `ice` is a separate frozen quantity. Total water is water + ice.
 */

export const ENVIRONMENT_SCHEMA_VERSION = 1;
export const ENVIRONMENT_RULES_VERSION = 1;

export const SIMULATED_YEAR_DAYS = 120;
export const ENVIRONMENT_EVENT_LIMIT = 2;

export type SeasonId = string;

export type WeatherCondition =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'light_rain'
  | 'moderate_rain'
  | 'heavy_rain'
  | 'fog'
  | 'light_snow'
  | 'heavy_snow';

export interface WeatherState {
  condition: WeatherCondition;
  /** Effective intensity for rain, snow or fog, 0–1. */
  intensity: number;
  /** Intensity the current state is moving toward, 0–1. */
  targetIntensity: number;
  startedTick: number;
  remainingTicks: number;
  /** Manual weather chosen by the user, or null while autonomous/natural. */
  manualOverride: {
    condition: WeatherCondition;
    intensity: number;
    remainingTicks: number;
    startedTick: number;
  } | null;
}

export type EnvironmentalEventType =
  | 'drought'
  | 'heatwave'
  | 'cold_spell'
  | 'prolonged_rain'
  | 'flooding'
  | 'heavy_snowfall';

export type EventFrequency = 'disabled' | 'rare' | 'occasional' | 'frequent';

export interface ActiveEnvironmentalEvent {
  instanceId: string;
  type: EnvironmentalEventType;
  startTick: number;
  endTick: number;
  intensity: number;
  origin: 'manual' | 'autonomous';
  status: 'active';
}

export interface SeasonDefinition {
  id: SeasonId;
  label: string;
  /** Inclusive starting day within the simulated year, zero-based. */
  startDay: number;
  durationDays: number;
  temperatureOffsetC: number;
  humidityOffset: number;
  rainMultiplier: number;
  daylightFactor: number;
  evaporationMultiplier: number;
}

export interface SeasonPosition {
  season: SeasonDefinition;
  seasonIndex: number;
  year: number;
  /** 0–1 through the current season. */
  progress: number;
  upcoming: SeasonDefinition;
  dayOfYear: number;
}

export interface EnvironmentSeasonState {
  seasonsEnabled: boolean;
  /** Persisted derived values for inspection and older-save compatibility. */
  seasonId: SeasonId;
  simulatedYear: number;
  seasonProgress: number;
}

export interface EnvironmentState extends EnvironmentSeasonState {
  schemaVersion: number;
  biomeDefinitionVersion: number;
  weather: WeatherState;
  /** Autonomous weather is off by default for the peaceful sandbox. */
  autonomousWeather: boolean;
  events: ActiveEnvironmentalEvent[];
  eventCooldowns: Partial<Record<EnvironmentalEventType, number>>;
  eventFrequency: EventFrequency;
  /** Dedicated streams so analytics and visuals cannot change these choices. */
  weatherRngState: number;
  eventRngState: number;
  /** Per-tile snow accumulation, 0–255. */
  snow: number[];
  /** Per-tile frozen water depth, 0–255. Liquid water remains in terrain.water. */
  ice: number[];
  revision: number;
}

export const WEATHER_LABELS: Record<WeatherCondition, string> = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  rain: 'Rain',
  light_rain: 'Light rain',
  moderate_rain: 'Moderate rain',
  heavy_rain: 'Heavy rain',
  fog: 'Fog',
  light_snow: 'Light snow',
  heavy_snow: 'Heavy snow',
};

export function isWeatherCondition(value: unknown): value is WeatherCondition {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WEATHER_LABELS, value);
}

export function isRainCondition(condition: WeatherCondition): boolean {
  return (
    condition === 'rain' ||
    condition === 'light_rain' ||
    condition === 'moderate_rain' ||
    condition === 'heavy_rain'
  );
}

export function isSnowCondition(condition: WeatherCondition): boolean {
  return condition === 'light_snow' || condition === 'heavy_snow';
}

export function cloudCoverFor(condition: WeatherCondition, intensity: number): number {
  const bounded = Math.max(0, Math.min(1, intensity));
  switch (condition) {
    case 'clear':
      return 0;
    case 'cloudy':
      return 0.48 + bounded * 0.2;
    case 'fog':
      return 0.7 + bounded * 0.2;
    case 'light_rain':
    case 'moderate_rain':
    case 'heavy_rain':
    case 'rain':
      return 0.55 + bounded * 0.4;
    case 'light_snow':
    case 'heavy_snow':
      return 0.65 + bounded * 0.3;
    default:
      return 0;
  }
}

export function cloneEnvironment(environment: EnvironmentState): EnvironmentState {
  return {
    ...environment,
    weather: {
      ...environment.weather,
      manualOverride: environment.weather.manualOverride
        ? { ...environment.weather.manualOverride }
        : null,
    },
    events: environment.events.map((event) => ({ ...event })),
    eventCooldowns: { ...environment.eventCooldowns },
    snow: environment.snow.slice(),
    ice: environment.ice.slice(),
  };
}
