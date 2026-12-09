import { WEATHER_LABELS, type WeatherCondition } from '@/domain/environment/types';

/** Presentation labels for simulation values. No thresholds are used for rules. */
export function rainLabelOf(intensity: number): string {
  if (intensity <= 0) {
    return 'No rain';
  }
  if (intensity < 0.33) {
    return 'Light rain';
  }
  if (intensity < 0.66) {
    return 'Moderate rain';
  }
  return 'Heavy rain';
}

export function weatherLabelOf(weather: WeatherCondition): string {
  return WEATHER_LABELS[weather] ?? 'Clear';
}

export function percentLabel(value: number): string {
  return `${Math.round(value * 100)}%`;
}
