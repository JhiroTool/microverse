/** Immutable world restoration points (Phase 06). */

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const MAX_MANUAL_SNAPSHOTS = 10;
export const MAX_SAFETY_SNAPSHOTS = 3;
export const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;
export const SNAPSHOT_NAME_MAX_LENGTH = 60;
export const SNAPSHOT_DESCRIPTION_MAX_LENGTH = 240;

export type SnapshotType =
  | 'manual'
  | 'safety'
  | 'pre_destructive'
  | 'recovery'
  | 'experiment';

export interface SnapshotMetadata {
  id: string;
  worldId: string;
  name: string;
  description: string;
  type: SnapshotType;
  createdAt: number;
  simulatedTick: number;
  snapshotSchemaVersion: number;
  simulationRulesVersion: number;
  terrainRevision: number;
  simulationRevision: number;
  vegetationRevision: number;
  organismRevision: number;
  byteSize: number;
  preview: string | null;
  previewRevision: number;
}

export interface SnapshotUsage {
  manualCount: number;
  safetyCount: number;
  totalBytes: number;
  manualLimit: number;
  safetyLimit: number;
  byteLimit: number;
}

export function isSnapshotType(value: unknown): value is SnapshotType {
  return (
    value === 'manual' ||
    value === 'safety' ||
    value === 'pre_destructive' ||
    value === 'recovery' ||
    value === 'experiment'
  );
}

export function validateSnapshotName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return 'Give this snapshot a name.';
  }
  if (trimmed.length > SNAPSHOT_NAME_MAX_LENGTH) {
    return `Snapshot names are limited to ${SNAPSHOT_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}
