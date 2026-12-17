/**
 * Virtual office — WebSocket client.
 *
 * Connects to the standalone world server (its own process, default :3006)
 * through the page's own origin under /world/* rather than a separate
 * host:port — Vite proxies /world there in dev, Caddy does the same in prod,
 * so no extra port ever needs opening in a firewall. Keeps the current scene
 * and the list of people in the room. Auth reuses the terminal's own access
 * token from the `as500_access_token` cookie: the office is not a separate
 * credential, it is the same user in a different projection.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  FolderEntry,
  FolderFurnitureType,
  FolderSource,
  Me,
  Presence,
  ResolvedScene,
  ResolvedThing,
  WorldClientMessage,
  WorldServerMessage,
} from './types';

/**
 * Cache key for one folder level. The folder picker asks for folders only and
 * the browser for everything, so the two never overwrite each other's level.
 */
export function folderKey(source: FolderSource, folderId: number | null, foldersOnly: boolean): string {
  return `${source}:${folderId ?? 'root'}:${foldersOnly ? 'f' : 'a'}`;
}

const ACCESS_TOKEN_COOKIE = 'as500_access_token';

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? match[2] : null;
}

/** `?token=` in the URL wins, so the page can be opened without the terminal. */
function accessToken(): string | null {
  return new URLSearchParams(window.location.search).get('token') ?? readCookie(ACCESS_TOKEN_COOKIE);
}

function worldWsUrl(): string | null {
  const token = accessToken();
  if (!token) return null;
  // WebSocket() needs a full ws(s):// URL — unlike a fetch path, a relative
  // one won't do — but "full" still means this page's own host, not a
  // separate port: the dev/prod proxy is what turns /world/ws into a
  // connection to the actual world server.
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/world/ws?token=${encodeURIComponent(token)}`;
}

/** `path` is the world server's own route, e.g. '/api/spaces' — this prefixes
 *  it with /world so it resolves same-origin through the dev/prod proxy. */
export function worldApiUrl(path: string): string | null {
  const token = accessToken();
  if (!token) return null;
  return `/world${path}?token=${encodeURIComponent(token)}`;
}

export interface WorldConnection {
  connected: boolean;
  authed: boolean;
  error: string | null;
  scene: ResolvedScene | null;
  actors: Presence[];
  opened: ResolvedThing | null;
  /** Folder levels received so far, by {@link folderKey}. Re-requested on every visit. */
  folders: Record<string, FolderEntry[]>;
  /** Bumped on every ERROR, so a waiting dialog can tell its request failed. */
  errorSeq: number;
  enterSpace: (spaceKey: string) => void;
  openThing: (thingId: number) => void;
  closeThing: () => void;
  /** Ask the server for one folder level (folder browser / folder picker). */
  browseFolder: (source: FolderSource, folderId: number | null, foldersOnly?: boolean) => void;
  /** Who this viewer is, once the socket has authenticated. */
  me: Me | null;
  /** Add furniture at (x, y) — its top-left corner — connected to a folder or (no source) not yet. */
  createThing: (p: {
    thingType: FolderFurnitureType;
    label: string;
    source?: FolderSource | null;
    folderId?: number | null;
    drawers?: number;
    x: number;
    y: number;
  }) => void;
  /** Take a My Things record out of its folder and put it in the room. */
  placeThing: (recordId: number, x: number, y: number) => void;
  /** Rename and/or reconnect an object to another folder; `source: null` disconnects. */
  updateThing: (thingId: number, p: { label?: string; source?: FolderSource | null; folderId?: number | null }) => void;
  removeThing: (thingId: number) => void;
  clearError: () => void;
  /** Write a postit/board's text. Not CRUDTable-driven — see server/src/world/index.ts's SET_NOTE case. */
  setNote: (thingId: number, body: string, color?: string) => void;
  move: (pose: { x: number; y: number; rot: number }) => void;
  /** Save a piece of furniture's floorplan position (its transform x/y). */
  moveThing: (thingId: number, x: number, y: number, rot?: number) => void;
  refresh: () => void;
}

export function useWorldSocket(initialSpaceKey: string | null, enabled = true): WorldConnection {
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scene, setScene] = useState<ResolvedScene | null>(null);
  const [actors, setActors] = useState<Presence[]>([]);
  const [opened, setOpened] = useState<ResolvedThing | null>(null);
  const [folders, setFolders] = useState<Record<string, FolderEntry[]>>({});
  const [errorSeq, setErrorSeq] = useState(0);
  const [me, setMe] = useState<Me | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  // The access-token cookie expires and is renewed behind this page's back (by
  // the terminal), so whether a token exists has to be watched rather than read
  // once at render — otherwise a page loaded in the gap between expiry and
  // renewal would never connect.
  const [hasToken, setHasToken] = useState(() => accessToken() != null);
  useEffect(() => {
    const id = setInterval(() => setHasToken(accessToken() != null), 2000);
    return () => clearInterval(id);
  }, []);
  // `enabled` is false while the login gate is still up: no token has been
  // issued yet, so there is nothing to connect with and no error to show.
  const authed = enabled && hasToken;

  // Held in a ref so the socket's onopen can rejoin the current room after a
  // reconnect without the effect needing to tear the socket down.
  const spaceKeyRef = useRef<string | null>(initialSpaceKey);

  const send = useCallback((msg: WorldClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    if (!authed) {
      if (enabled) setError('No AS500 access token. Sign in to the terminal first, or add ?token=…');
      return;
    }

    let destroyed = false;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (destroyed) return;
      const url = worldWsUrl();
      if (!url) {
        // The token lapsed between retries; a renewed one is on its way.
        timer = setTimeout(connect, 2000);
        return;
      }

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (destroyed) { ws.close(); return; }
        retry = 1000;
        setConnected(true);
        setError(null);
        if (spaceKeyRef.current) {
          ws.send(JSON.stringify({ type: 'ENTER_SPACE', spaceKey: spaceKeyRef.current }));
        }
      };

      ws.onmessage = (event) => {
        if (destroyed) return;
        let msg: WorldServerMessage;
        try {
          msg = JSON.parse(event.data) as WorldServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'WELCOME':
            setMe(msg.me);
            break;
          case 'SCENE':
            setScene(msg.scene);
            setError(null);
            // Keep an open panel in step with the refreshed scene, so a live
            // change (someone filing a document) updates what is on screen.
            setOpened((prev) => (prev ? findThing(msg.scene.things, prev.id) ?? prev : null));
            break;
          case 'PRESENCE':
            setActors(msg.actors);
            break;
          case 'THING_OPENED':
            setOpened(msg.thing);
            break;
          case 'THING_CHANGED':
            setOpened((prev) => (prev && prev.id === msg.thing.id ? msg.thing : prev));
            // A just-created object shows up at once rather than on the next
            // scene rebuild; an existing one is updated in place.
            setScene((prev) => {
              if (!prev || prev.space.id !== msg.thing.spaceId) return prev;
              const changed = msg.thing;
              if (findThing(prev.things, changed.id)) {
                return { ...prev, things: replaceThing(prev.things, changed) };
              }
              return changed.parentThingId === null ? { ...prev, things: [...prev.things, changed] } : prev;
            });
            break;
          case 'FOLDER':
            setFolders((prev) => ({ ...prev, [folderKey(msg.source, msg.folderId, msg.foldersOnly)]: msg.entries }));
            break;
          case 'THING_REMOVED': {
            const removedId = msg.thingId;
            setOpened((prev) => (prev && prev.id === removedId ? null : prev));
            // Drop it right away; the rebuilt SCENE that follows agrees.
            setScene((prev) => (prev ? { ...prev, things: withoutThing(prev.things, removedId) } : prev));
            break;
          }
          case 'ERROR':
            setError(msg.message);
            setErrorSeq((n) => n + 1);
            break;
          case 'PONG':
            break;
        }
      };

      ws.onclose = () => {
        // A socket that has already been torn down must not touch state: React
        // StrictMode mounts the effect twice in dev, and the discarded socket's
        // close would otherwise mark the live one disconnected.
        if (destroyed) return;
        setConnected(false);
        const delay = retry;
        retry = Math.min(retry * 2, 30000);
        timer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // onclose fires next and schedules the retry.
      };
    }

    connect();

    return () => {
      destroyed = true;
      if (timer) clearTimeout(timer);
      const ws = wsRef.current;
      if (ws && ws.readyState !== WebSocket.CONNECTING) ws.close();
    };
  }, [authed]);

  const enterSpace = useCallback((spaceKey: string) => {
    spaceKeyRef.current = spaceKey;
    setOpened(null);
    send({ type: 'ENTER_SPACE', spaceKey });
  }, [send]);

  const openThing = useCallback((thingId: number) => send({ type: 'OPEN_THING', thingId }), [send]);
  const closeThing = useCallback(() => setOpened(null), []);
  const browseFolder = useCallback(
    (source: FolderSource, folderId: number | null, foldersOnly = false) =>
      send({ type: 'BROWSE_FOLDER', source, folderId, foldersOnly }),
    [send],
  );
  const createThing = useCallback<WorldConnection['createThing']>(
    (p) => {
      setError(null);
      send({ type: 'CREATE_THING', ...p });
    },
    [send],
  );
  const placeThing = useCallback(
    (recordId: number, x: number, y: number) => {
      setError(null);
      send({ type: 'PLACE_THING', recordId, x, y });
    },
    [send],
  );
  const updateThing = useCallback<WorldConnection['updateThing']>(
    (thingId, p) => {
      setError(null);
      send({ type: 'UPDATE_THING', thingId, ...p });
    },
    [send],
  );
  const removeThing = useCallback((thingId: number) => {
    setError(null);
    send({ type: 'DELETE_THING', thingId });
  }, [send]);
  const clearError = useCallback(() => setError(null), []);
  const setNote = useCallback(
    (thingId: number, body: string, color?: string) => send({ type: 'SET_NOTE', thingId, body, color }),
    [send],
  );
  const move = useCallback(
    (pose: { x: number; y: number; rot: number }) => send({ type: 'MOVE', pose }),
    [send],
  );
  const moveThing = useCallback(
    (thingId: number, x: number, y: number, rot?: number) => send({ type: 'MOVE_THING', thingId, x, y, rot }),
    [send],
  );
  const refresh = useCallback(() => send({ type: 'REFRESH' }), [send]);

  return {
    connected, authed, error, scene, actors, opened, folders, errorSeq, me,
    enterSpace, openThing, closeThing, browseFolder, createThing, placeThing, updateThing, removeThing, clearError,
    setNote, move, moveThing, refresh,
  };
}

function replaceThing(things: ResolvedThing[], next: ResolvedThing): ResolvedThing[] {
  return things.map((t) =>
    t.id === next.id ? { ...next, children: t.children } : { ...t, children: replaceThing(t.children, next) },
  );
}

function withoutThing(things: ResolvedThing[], id: number): ResolvedThing[] {
  return things
    .filter((t) => t.id !== id)
    .map((t) => ({ ...t, children: withoutThing(t.children, id) }));
}

/** Depth-first lookup through the furniture tree. */
export function findThing(things: ResolvedThing[], id: number): ResolvedThing | null {
  for (const t of things) {
    if (t.id === id) return t;
    const found = findThing(t.children, id);
    if (found) return found;
  }
  return null;
}
