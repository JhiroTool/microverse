import { getDatabase } from '@/database/client';
import { toDatabaseError } from '@/database/errors';
import {
  ORGANISM_RULES_VERSION,
  ORGANISM_SCHEMA_VERSION,
  type OrganismState,
} from '@/domain/organisms/types';
import { OrganismError } from '@/domain/organisms/validation';
import type { World } from '@/domain/world/types';
import { decodeOrganisms } from '@/engine/organisms/codec';

/**
 * Organism persistence.
 *
 * The JSON document is written by `saveWorldSnapshot` in the same transaction
 * as terrain, simulation and vegetation; this repository only reads it and
 * copies it during world duplication.
 */

export const OrganismErrorMessages = {
  read: 'This world’s organisms could not be read from local storage.',
  corrupt:
    'This world’s organism state is damaged. Terrain and vegetation were not replaced.',
  unsupported:
    'This world’s organisms were saved by an unsupported version. Terrain and vegetation were not replaced.',
  write: 'Your organism changes could not be saved.',
} as const;

export class OrganismLoadError extends Error {
  readonly kind: 'corrupt' | 'unsupported';

  constructor(kind: 'corrupt' | 'unsupported', message: string) {
    super(message);
    this.name = 'OrganismLoadError';
    this.kind = kind;
  }
}

export interface StoredOrganisms {
  state: OrganismState;
  revision: number;
}

interface OrganismRow {
  organism_schema_version: number;
  organism_rules_version: number;
  organism_revision: number;
  organism_initialized: number;
  organism_state: string | null;
}

export async function loadWorldOrganisms(world: World): Promise<StoredOrganisms | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<OrganismRow>(
      `SELECT organism_schema_version, organism_rules_version,
              organism_revision, organism_initialized, organism_state
       FROM worlds WHERE id = ?;`,
      [world.id],
    );
    if (!row) {
      throw new OrganismLoadError('corrupt', OrganismErrorMessages.corrupt);
    }
    if (row.organism_initialized === 0 && (row.organism_state === null || row.organism_state === '')) {
      return null;
    }
    if (row.organism_state === null || row.organism_state === '') {
      throw new OrganismLoadError('corrupt', OrganismErrorMessages.corrupt);
    }
    if (
      row.organism_schema_version !== ORGANISM_SCHEMA_VERSION ||
      row.organism_rules_version !== ORGANISM_RULES_VERSION
    ) {
      throw new OrganismLoadError('unsupported', OrganismErrorMessages.unsupported);
    }

    let state: OrganismState | null;
    try {
      state = decodeOrganisms(row.organism_state, world.width, world.height);
    } catch (error) {
      if (error instanceof OrganismError) {
        throw new OrganismLoadError(
          error.code === 'unsupported' ? 'unsupported' : 'corrupt',
          error.message,
        );
      }
      throw new OrganismLoadError('corrupt', OrganismErrorMessages.corrupt);
    }
    if (!state || state.revision !== row.organism_revision || !state.initialized) {
      throw new OrganismLoadError('corrupt', OrganismErrorMessages.corrupt);
    }
    return { state, revision: state.revision };
  } catch (error) {
    if (error instanceof OrganismLoadError) {
      throw error;
    }
    throw toDatabaseError(error, OrganismErrorMessages.read);
  }
}

export async function copyOrganismState(
  targetWorldId: string,
  sourceWorldId: string,
): Promise<number> {
  try {
    const database = await getDatabase();
    const result = await database.runAsync(
      `UPDATE worlds SET
         organism_schema_version = (SELECT organism_schema_version FROM worlds WHERE id = ?),
         organism_rules_version = (SELECT organism_rules_version FROM worlds WHERE id = ?),
         organism_revision = (SELECT organism_revision FROM worlds WHERE id = ?),
         organism_initialized = (SELECT organism_initialized FROM worlds WHERE id = ?),
         organism_population = (SELECT organism_population FROM worlds WHERE id = ?),
         organism_state = (SELECT organism_state FROM worlds WHERE id = ?)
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
    throw toDatabaseError(error, OrganismErrorMessages.write);
  }
}
