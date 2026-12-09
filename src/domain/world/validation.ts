import { BIOMES, isBiomeAvailable, isBiomeId, type BiomeId } from '@/domain/biomes';

import {
  INITIAL_HUMIDITY,
  INITIAL_TEMPERATURE,
  INITIAL_VEGETATION_DENSITY,
  INITIAL_WATER_COVERAGE,
  SEED_MAX,
  SEED_MIN,
  WORLD_NAME_MAX_LENGTH,
  WORLD_NAME_MIN_LENGTH,
  findSizePreset,
  type NumericRange,
} from './constants';
import type { WorldConfig } from './types';

export type WorldField =
  | 'name'
  | 'biomeId'
  | 'seed'
  | 'dimensions'
  | 'initialTemperature'
  | 'initialHumidity'
  | 'initialWaterCoverage'
  | 'initialVegetationDensity'
  | 'initialBiodiversity';

export interface FieldIssue {
  field: WorldField;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: FieldIssue[] };

/**
 * Normalizes a user-supplied world name: unicode NFC, no control characters or
 * bidi overrides, collapsed whitespace, trimmed.
 */
export function sanitizeWorldName(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Length in characters, counted by code point rather than UTF-16 units. */
export function worldNameLength(name: string): number {
  return Array.from(name).length;
}

export function validateWorldName(raw: string): ValidationResult<string> {
  const name = sanitizeWorldName(raw);
  const length = worldNameLength(name);

  if (length < WORLD_NAME_MIN_LENGTH) {
    return { ok: false, issues: [{ field: 'name', message: 'Give this world a name.' }] };
  }
  if (length > WORLD_NAME_MAX_LENGTH) {
    return {
      ok: false,
      issues: [
        {
          field: 'name',
          message: `Keep the name to ${WORLD_NAME_MAX_LENGTH} characters or fewer.`,
        },
      ],
    };
  }
  return { ok: true, value: name };
}

/**
 * Parses the seed field. Seeds are decimal unsigned 32-bit integers; the parser
 * rejects anything that would not survive storage as an SQLite INTEGER.
 */
export function parseSeed(raw: string): ValidationResult<number> {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      issues: [{ field: 'seed', message: 'Seeds use digits only.' }],
    };
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < SEED_MIN || value > SEED_MAX) {
    return {
      ok: false,
      issues: [
        {
          field: 'seed',
          message: `Seeds must be between ${SEED_MIN} and ${SEED_MAX}.`,
        },
      ],
    };
  }
  return { ok: true, value };
}

function rangeIssue(field: WorldField, value: number, range: NumericRange, label: string): FieldIssue | null {
  if (!Number.isFinite(value)) {
    return { field, message: `${label} must be a number.` };
  }
  if (value < range.min || value > range.max) {
    return { field, message: `${label} must be between ${range.min} and ${range.max}.` };
  }
  return null;
}

export function validateBiome(value: string): ValidationResult<BiomeId> {
  if (!isBiomeId(value)) {
    return { ok: false, issues: [{ field: 'biomeId', message: 'Unknown biome.' }] };
  }
  if (!isBiomeAvailable(value)) {
    return {
      ok: false,
      issues: [
        {
          field: 'biomeId',
          message: `${BIOMES[value].name} is not available for world creation yet.`,
        },
      ],
    };
  }
  return { ok: true, value };
}

/**
 * Single validation entry point for creating a world. Every screen and the
 * repository funnel through this function so the rules cannot drift.
 */
export function validateWorldConfig(input: WorldConfig): ValidationResult<WorldConfig> {
  const issues: FieldIssue[] = [];

  const name = validateWorldName(input.name);
  if (!name.ok) {
    issues.push(...name.issues);
  }

  const biome = validateBiome(input.biomeId);
  if (!biome.ok) {
    issues.push(...biome.issues);
  }

  if (!Number.isInteger(input.seed) || input.seed < SEED_MIN || input.seed > SEED_MAX) {
    issues.push({ field: 'seed', message: 'Seed must be a whole number in the supported range.' });
  }

  const preset = findSizePreset(input.width, input.height);
  if (!preset) {
    issues.push({
      field: 'dimensions',
      message: 'Choose one of the supported world sizes.',
    });
  }

  const checks: [WorldField, number, NumericRange, string][] = [
    ['initialTemperature', input.initialTemperature, INITIAL_TEMPERATURE, 'Temperature'],
    ['initialHumidity', input.initialHumidity, INITIAL_HUMIDITY, 'Humidity'],
    ['initialWaterCoverage', input.initialWaterCoverage, INITIAL_WATER_COVERAGE, 'Water coverage'],
    [
      'initialVegetationDensity',
      input.initialVegetationDensity,
      INITIAL_VEGETATION_DENSITY,
      'Vegetation density',
    ],
  ];

  for (const [field, value, range, label] of checks) {
    const issue = rangeIssue(field, value, range, label);
    if (issue) {
      issues.push(issue);
    }
  }

  if (
    input.initialBiodiversity !== 'none' &&
    input.initialBiodiversity !== 'low' &&
    input.initialBiodiversity !== 'balanced'
  ) {
    issues.push({
      field: 'initialBiodiversity',
      message: 'Choose a supported starting biodiversity preset.',
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      name: name.ok ? name.value : sanitizeWorldName(input.name),
      biomeId: biome.ok ? biome.value : input.biomeId,
      seed: input.seed,
      width: input.width,
      height: input.height,
      initialTemperature: Math.round(input.initialTemperature),
      initialHumidity: Math.round(input.initialHumidity),
      initialWaterCoverage: Math.round(input.initialWaterCoverage),
      initialVegetationDensity: Math.round(input.initialVegetationDensity),
      initialBiodiversity: input.initialBiodiversity,
    },
  };
}

/** Returns the first issue for a given field, for inline form messaging. */
export function findIssue(issues: readonly FieldIssue[], field: WorldField): string | null {
  return issues.find((issue) => issue.field === field)?.message ?? null;
}

/** Thrown when a world cannot be built from the supplied configuration. */
export class WorldValidationError extends Error {
  readonly issues: readonly FieldIssue[];

  constructor(issues: readonly FieldIssue[]) {
    super(issues[0]?.message ?? 'This world configuration is not valid.');
    this.name = 'WorldValidationError';
    this.issues = issues;
  }
}
