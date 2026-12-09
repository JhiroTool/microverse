import { useEffect, useState } from 'react';

import { getWorld } from '@/database/repositories/worldsRepository';
import type { World } from '@/domain/world/types';

export type WorldLoadState =
  | { status: 'loading'; world: null }
  | { status: 'ready'; world: World }
  | { status: 'missing'; world: null }
  | { status: 'error'; world: null };

function initialLoadState(worldId: string | undefined): WorldLoadState {
  return worldId === undefined || worldId.length === 0
    ? { status: 'missing', world: null }
    : { status: 'loading', world: null };
}

/**
 * Loads a single world record for the studio. A missing id, an unknown id and a
 * deleted world all resolve to `missing` so the screen can offer a way back
 * instead of rendering an empty shell.
 *
 * Each studio route instance owns one world id, so the initial state is derived
 * from that id and the load resolves asynchronously; no state is set during the
 * effect body.
 */
export function useWorld(worldId: string | undefined): WorldLoadState {
  const [state, setState] = useState<WorldLoadState>(() => initialLoadState(worldId));

  useEffect(() => {
    if (worldId === undefined || worldId.length === 0) {
      return;
    }

    let active = true;

    getWorld(worldId)
      .then((world) => {
        if (!active) {
          return;
        }
        setState(world ? { status: 'ready', world } : { status: 'missing', world: null });
      })
      .catch(() => {
        if (active) {
          setState({ status: 'error', world: null });
        }
      });

    return () => {
      active = false;
    };
  }, [worldId]);

  return state;
}
