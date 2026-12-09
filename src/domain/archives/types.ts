/** Portable, local-only Microverse archives. */

export const ARCHIVE_FORMAT = 'microverse-world';
export const ARCHIVE_FORMAT_VERSION = 2;
/** Version 1 archives remain readable; version 2 adds environmental metadata. */
export const MIN_ARCHIVE_FORMAT_VERSION = 1;
export const APPLICATION_VERSION = '1.0.0';
export const ARCHIVE_EXTENSION = '.microverse';
export const MAX_ARCHIVE_CHARS = 48 * 1024 * 1024;
export const MAX_ARCHIVE_WORLDS = 100;

export type ArchiveType = 'world' | 'snapshot' | 'library';

export interface ArchiveManifest {
  format: typeof ARCHIVE_FORMAT;
  formatVersion: number;
  archiveType: ArchiveType;
  applicationVersion: string;
  exportedAt: number;
  worldName: string;
  biomeId: string;
  worldWidth: number;
  worldHeight: number;
  simulatedTick: number;
  speciesDefinitionVersions: Record<string, number>;
  simulationRulesVersions: Record<string, number>;
  payloadSize: number;
  integrityDigest: string;
  environment?: {
    schemaVersion: number;
    biomeDefinitionVersion: number;
    seasonId: string;
    simulatedYear: number;
    weather: string;
    activeEvents: number;
    snowTiles: number;
    iceTiles: number;
  };
}

export interface ArchivedTerrain {
  width: number;
  height: number;
  substrate: string;
  elevation: string;
  water: string;
  moisture: string;
  fertility: string;
  vegetation: string;
}

export interface ArchivedWorldConfig {
  name: string;
  biomeId: string;
  seed: number;
  width: number;
  height: number;
  initialTemperature: number;
  initialHumidity: number;
  initialWaterCoverage: number;
  initialVegetationDensity: number;
  initialBiodiversity: string;
}

export interface ArchivedWorldPayload {
  world: ArchivedWorldConfig;
  schemaVersions: {
    world: number;
    simulation: number;
    vegetation: number;
    organism: number;
  };
  rulesVersions: {
    simulation: number;
    vegetation: number;
    organism: number;
  };
  generation: {
    generationVersion: number;
    terrainRevision: number;
    preview: string | null;
    previewRevision: number;
    generatedAt: number | null;
  };
  simulation: unknown;
  terrain: ArchivedTerrain;
  vegetation: {
    schemaVersion: number;
    rulesVersion: number;
    revision: number;
    bytes: string;
  };
  organisms: {
    schemaVersion: number;
    rulesVersion: number;
    revision: number;
    document: string;
  };
}

export interface WorldArchiveDocument {
  manifest: ArchiveManifest;
  payload: ArchivedWorldPayload;
}

export interface LibraryArchiveDocument {
  manifest: ArchiveManifest;
  worlds: WorldArchiveDocument[];
  /** Number of worlds that could not be exported; included in the digest. */
  failed?: number;
}

export type MicroverseArchive = WorldArchiveDocument | LibraryArchiveDocument;

export function isLibraryArchive(value: MicroverseArchive): value is LibraryArchiveDocument {
  return value.manifest.archiveType === 'library';
}

export function isWorldArchive(value: MicroverseArchive): value is WorldArchiveDocument {
  return value.manifest.archiveType === 'world' || value.manifest.archiveType === 'snapshot';
}

/** Non-cryptographic integrity digest. Detects accidental corruption only. */
export function integrityDigest(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  const second = Math.imul(hash ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return `${(hash >>> 0).toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
}

export function archiveFileName(name: string): string {
  const safe = name
    .trim()
    .replace(/[^a-z0-9 _-]/gi, '')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return `${safe.length > 0 ? safe : 'microverse-world'}${ARCHIVE_EXTENSION}`;
}

export function isSupportedArchiveType(value: unknown): value is ArchiveType {
  return value === 'world' || value === 'snapshot' || value === 'library';
}
