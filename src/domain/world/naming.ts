import { SEED_MAX } from './constants';

const ADJECTIVES = [
  'Quiet',
  'Amber',
  'Moss',
  'Copper',
  'Hollow',
  'Pale',
  'Slow',
  'Wandering',
  'Little',
  'Fern',
  'Damp',
  'Sheltered',
  'Sunlit',
  'Old',
  'Green',
] as const;

const NOUNS = [
  'Grove',
  'Basin',
  'Terrace',
  'Spring',
  'Meadow',
  'Ridge',
  'Dell',
  'Thicket',
  'Pool',
  'Clearing',
  'Hillside',
  'Hollow',
] as const;

/** A calm name suggestion. Cosmetic only; never used as an identifier. */
export function suggestWorldName(random: () => number = Math.random): string {
  const adjective = ADJECTIVES[Math.floor(random() * ADJECTIVES.length)] ?? 'Quiet';
  const noun = NOUNS[Math.floor(random() * NOUNS.length)] ?? 'Grove';
  return `${adjective} ${noun}`;
}

export function suggestSeed(random: () => number = Math.random): number {
  const value = Math.floor(random() * (SEED_MAX + 1));
  return value > SEED_MAX ? SEED_MAX : value;
}

const COPY_SUFFIX = ' (copy)';

/** Builds a duplicate name that still respects the stored name length limit. */
export function buildCopyName(name: string, maxLength: number): string {
  const characters = Array.from(name);
  const room = Math.max(1, maxLength - COPY_SUFFIX.length);
  const base = characters.slice(0, room).join('').trimEnd();
  return `${base}${COPY_SUFFIX}`;
}
