/**
 * The folder each container was last showing — remembered per user, per
 * container, in this browser. View state only, never sent to the server.
 *
 * A trail is the list of folders below the container's own folder. It is
 * stored together with the binding it was taken under, so re-binding a
 * container starts it fresh at its new folder.
 */

import { useCallback, useState } from 'react';

export interface Crumb {
  id: number;
  name: string;
}

interface Stored {
  bind: string;
  trail: Crumb[];
}

const key = (userId: number, thingId: number) => `as500.world.path.${userId}.${thingId}`;

function read(userId: number, thingId: number): Stored | null {
  try {
    const raw = localStorage.getItem(key(userId, thingId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return typeof v?.bind === 'string' && Array.isArray(v.trail) ? v : null;
  } catch {
    return null;
  }
}

export function bindKey(source: string, folderId: number | null): string {
  return `${source}:${folderId ?? 'root'}`;
}

export function useFolderPaths(userId: number | null) {
  // Bumped on every write so readers re-render.
  const [, setVersion] = useState(0);

  const get = useCallback(
    (thingId: number, bind: string): Crumb[] => {
      if (userId == null) return [];
      const v = read(userId, thingId);
      return v && v.bind === bind ? v.trail : [];
    },
    [userId],
  );

  const set = useCallback(
    (thingId: number, bind: string, trail: Crumb[]) => {
      if (userId == null) return;
      try {
        localStorage.setItem(key(userId, thingId), JSON.stringify({ bind, trail } satisfies Stored));
      } catch {
        // Storage full or disabled: the path just won't be remembered.
      }
      setVersion((n) => n + 1);
    },
    [userId],
  );

  return { get, set };
}
