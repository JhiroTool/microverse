import {
  SIMULATED_YEAR_DAYS,
  type SeasonDefinition,
  type SeasonPosition,
} from './types';

/** Seasons are derived from simulated time; no real-world calendar is used. */
export function validateSeasonCalendar(
  seasons: readonly SeasonDefinition[],
  yearDays: number = SIMULATED_YEAR_DAYS,
): string[] {
  const issues: string[] = [];
  if (seasons.length === 0) {
    issues.push('A biome must define at least one season.');
  }
  if (!Number.isInteger(yearDays) || yearDays < 1 || yearDays > 100_000) {
    issues.push('Simulated year length is outside its supported range.');
  }
  const ids = new Set<string>();
  let expectedStart = 0;
  for (const season of seasons) {
    if (!season.id || ids.has(season.id)) {
      issues.push(`Duplicate or empty season id: ${season.id}`);
    }
    ids.add(season.id);
    if (!Number.isInteger(season.startDay) || season.startDay !== expectedStart) {
      issues.push(`${season.id} is not contiguous in the calendar.`);
    }
    if (!Number.isInteger(season.durationDays) || season.durationDays < 1) {
      issues.push(`${season.id} has an invalid duration.`);
    }
    expectedStart += season.durationDays;
    if (!Number.isFinite(season.daylightFactor) || season.daylightFactor <= 0 || season.daylightFactor > 1.2) {
      issues.push(`${season.id} daylight factor is invalid.`);
    }
  }
  if (expectedStart !== yearDays) {
    issues.push(`Season durations total ${expectedStart} days, expected ${yearDays}.`);
  }
  return issues;
}

export function positionalSeason(
  profile: { yearDays: number; seasons: readonly SeasonDefinition[] },
  tick: number,
  enabled = true,
): SeasonPosition {
  if (!enabled || profile.seasons.length === 0) {
    const fallback: SeasonDefinition =
      profile.seasons[0] ?? {
        id: 'temperate',
        label: 'Temperate',
        startDay: 0,
        durationDays: Math.max(1, profile.yearDays),
        temperatureOffsetC: 0,
        humidityOffset: 0,
        rainMultiplier: 1,
        daylightFactor: 1,
        evaporationMultiplier: 1,
      };
    return {
      season: fallback,
      seasonIndex: 0,
      year: Math.max(1, Math.floor(tick / (profile.yearDays * 144)) + 1),
      progress: 0,
      upcoming: fallback,
      dayOfYear: 0,
    };
  }

  const day = Math.max(0, tick) / 144;
  const year = Math.floor(day / profile.yearDays) + 1;
  const dayOfYear = day % profile.yearDays;
  let index = 0;
  for (let cursor = 0; cursor < profile.seasons.length; cursor += 1) {
    const season = profile.seasons[cursor];
    if (season && dayOfYear >= season.startDay && dayOfYear < season.startDay + season.durationDays) {
      index = cursor;
      break;
    }
  }
  const season = profile.seasons[index] ?? (profile.seasons[0] as SeasonDefinition);
  const upcoming = profile.seasons[(index + 1) % profile.seasons.length] ?? season;
  return {
    season,
    seasonIndex: index,
    year,
    progress: Math.max(0, Math.min(1, (dayOfYear - season.startDay) / season.durationDays)),
    upcoming,
    dayOfYear,
  };
}

export function seasonById(
  profile: { seasons: readonly SeasonDefinition[] },
  id: string,
): SeasonDefinition | null {
  return profile.seasons.find((season) => season.id === id) ?? null;
}

/** Smooth transition across a season boundary instead of a one-tick jump. */
export function blendedSeasonOffset(position: SeasonPosition): number {
  const current = position.season.temperatureOffsetC;
  const next = position.upcoming.temperatureOffsetC;
  const blend = Math.max(0, Math.min(1, (position.progress - 0.82) / 0.18));
  return current + (next - current) * blend * 0.5;
}
