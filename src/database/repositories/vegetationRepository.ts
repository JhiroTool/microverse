import { getDatabase } from '@/database/client';
import { toDatabaseError } from '@/database/errors';
import {
  VEGETATION_RULES_VERSION,
  VEGETATION_SCHEMA_VERSION,
} from '@/domain/vegetation/types';
import type { VegetationState } from '@/domain/vegetation/types';
import { VegetationError } from '@/domain/vegetation/validation';
import type { World } from '@/domain/world/types';
import { decodeVegetation } from '@/engine/vegetation/codec';

/**
 * Vegetation persistence.
 *
 * One BLOB per world holds the compact entity list plus nutrient and
 * organic-matter planes. The BLOB is written in the same transaction as terrain
 * and simulation state by `saveWorldSnapshot`, so revisions can never mix.
 */

export const VegetationErrorMessages = {
  read: 'This world’s vegetation could not be read from local storage.',
  corrupt:
    'This world’s vegetation is damaged. Its terrain is unchanged, and the simulation was not started.',
  unsupported:
    'This world’s vegetation was saved by an unsupported version. Its terrain is unchanged.',
  write: 'Your vegetation changes could not be saved.',
} as const;

export class VegetationLoadError extends Error {
  readonly kind: 'corrupt' | 'unsupported';

  constructor(kind: 'corrupt' | 'unsupported', message: string) {
    super(message);
    this.name = 'VegetationLoadError';
    this.kind = kind;
  }
}

export interface StoredVegetation {
  state: VegetationState;
  revision: number;
}

interface VegetationRow {
  vegetation_schema_version: number;
  vegetation_rules_version: number;
  vegetation_revision: number;
  vegetation_initialized: number;
  vegetation_state: Uint8Array | ArrayBuffer | null;
}

function toBytes(value: VegetationRow['vegetation_state']): Uint8Array | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  return null;
}

/**
 * Returns the stored vegetation, or null when this world has never been
 * initialized. An initialized world with a missing or corrupt BLOB raises.
 */
export async function loadWorldVegetation(world: World): Promise<StoredVegetation | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<VegetationRow>(
      `SELECT vegetation_schema_version, vegetation_rules_version,
              vegetation_revision, vegetation_initialized, vegetation_state
       FROM worlds WHERE id = ?;`,
      [world.id],
    );
    if (!row) {
      throw new VegetationLoadError('corrupt', VegetationErrorMessages.corrupt);
    }
    const bytes = toBytes(row.vegetation_state);
    if (row.vegetation_initialized === 0 && bytes === null) {
      return null;
    }
    if (bytes === null) {
      throw new VegetationLoadError('corrupt', VegetationErrorMessages.corrupt);
    }
    if (
      row.vegetation_schema_version !== VEGETATION_SCHEMA_VERSION ||
      row.vegetation_rules_version !== VEGETATION_RULES_VERSION
    ) {
      throw new VegetationLoadError('unsupported', VegetationErrorMessages.unsupported);
    }

    let state;
    try {
      state = decodeVegetation(bytes, world.width, world.height);
    } catch (error) {
      if (error instanceof VegetationError) {
        throw new VegetationLoadError(error.code === 'unsupported' ? 'unsupported' : 'corrupt', error.message);
      }
      throw new VegetationLoadError('corrupt', VegetationErrorMessages.corrupt);
    }

    if (state.revision !== row.vegetation_revision || !state.initialized) {
      throw new VegetationLoadError('corrupt', VegetationErrorMessages.corrupt);
    }
    return { state, revision: state.revision };
  } catch (error) {
    if (error instanceof VegetationLoadError) {
      throw error;
    }
    throw toDatabaseError(error, VegetationErrorMessages.read);
  }
}

/**
 * Copies vegetation columns and BLOB to a duplicated world. The BLOB is copied
 * by value; the duplicate gets its own row and independent mutable state.
 */
export async function copyVegetationState(
  targetWorldId: string,
  sourceWorldId: string,
): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync(
      `UPDATE worlds SET
         vegetation_schema_version = (SELECT vegetation_schema_version FROM worlds WHERE id = ?),
         vegetation_rules_version = (SELECT vegetation_rules_version FROM worlds WHERE id = ?),
         vegetation_revision = (SELECT vegetation_revision FROM worlds WHERE id = ?),
         vegetation_initialized = (SELECT vegetation_initialized FROM worlds WHERE id = ?),
         vegetation_population = (SELECT vegetation_population FROM worlds WHERE id = ?),
         vegetation_state = (SELECT vegetation_state FROM worlds WHERE id = ?)
       WHERE id = ?;`,
      [
        sourceWorldId,
        sourceWorldId,
        sourceWorldId,
        sourceWorldId,
        sourceWorldId,
        sourceWorldId,
        targetWorldId,
      ],
    );
    return result.changes;
  } catch (error) {
    throw toDatabaseError(error, VegetationErrorMessages.write);
  }
}
