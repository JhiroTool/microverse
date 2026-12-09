/**
 * Errors raised by the persistence layer carry a message that is safe to show
 * in the interface. Raw SQLite errors stay in `cause` for local debugging.
 */
export class DatabaseError extends Error {
  /** The underlying driver error, kept for local debugging only. */
  readonly originalError: unknown;

  constructor(message: string, originalError?: unknown) {
    super(message);
    this.name = 'DatabaseError';
    this.originalError = originalError;
  }
}

export function toDatabaseError(cause: unknown, message: string): DatabaseError {
  if (cause instanceof DatabaseError) {
    return cause;
  }
  return new DatabaseError(message, cause);
}

/** Messages used for the few failure paths the user can actually encounter. */
export const DatabaseErrorMessages = {
  open: 'The local database could not be opened.',
  migrate: 'The local database could not be prepared.',
  readWorlds: 'Your worlds could not be read.',
  writeWorld: 'This world could not be saved.',
  deleteWorld: 'This world could not be deleted.',
  readSettings: 'Preferences could not be read.',
  writeSettings: 'Preferences could not be saved.',
} as const;
