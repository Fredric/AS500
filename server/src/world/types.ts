/**
 * World types — the contract shared by the resolver, the :3006 runtime, the
 * Office Layout CRUD screens, and the floorplan client.
 *
 * The client mirrors the wire types in `client/src/world/types.ts`; keep the two
 * in step (same arrangement as `server/src/monitor/types.ts`).
 */

import type { WorldIcon } from '../core/crudtable/types.js';

// ============================================
// Bindings — what an object in the room IS
// ============================================

/**
 * A Thing is, by default, a *view* onto something that already exists in AS500.
 * The world stores the binding; it never stores a copy of the bound data.
 *
 * `crud` is the workhorse: it names a registered `CRUDTableConfig` by id plus
 * the scope its `services.list.params(ctx)` expects. Resolution therefore goes
 * through `getConfig()` and the config's own service — the identical path the
 * terminal, MCP and REST take — so `config.requirePermission` gates the object
 * with no world-specific access-control code.
 */
export type ThingBinding =
  /** A collection: a drawer of documents, a shelf of motorcycles. */
  | { kind: 'crud'; configId: string; scope?: Record<string, unknown> }
  /** One specific record: a single file on the desk. */
  | { kind: 'record'; configId: string; recordId: string | number }
  /** A computer running AS500. Phase 3 streams its screen; Phase 1 shows occupancy. */
  | { kind: 'workstation' }
  /** A machine in the server room, health-probed by the ingest monitor. */
  | { kind: 'service'; serviceKey: string }
  /** An agent's seat. */
  | { kind: 'agent'; userId: number }
  /**
   * A passage to another space. `spaceId`/`spaceName` are resolved once, at
   * write time (`composeBinding`) — the one binding kind that needs to,
   * because its target lives in Postgres, not the in-memory config registry
   * every other kind resolves through, and the terminal's `openUI.mapContext`
   * is synchronous. `spaceId` never goes stale (a space's primary key never
   * changes); `spaceKey` is what the graphical surfaces re-resolve live on
   * every scene resolve, so a renamed target space degrades to `access:
   * 'error'` there, same as any other dangling binding.
   */
  | { kind: 'door'; spaceKey: string; spaceId: number; spaceName: string }
  /** Owns its own payload (post-it, whiteboard). Phase 2. */
  | { kind: 'none' };

export type ThingBindingKind = ThingBinding['kind'];

export const THING_BINDING_KINDS: ThingBindingKind[] = [
  'crud', 'record', 'workstation', 'service', 'agent', 'door', 'none',
];

/** Object types the renderers know how to draw. Additive — unknown types draw as a crate. */
export const THING_TYPES = [
  'desk', 'cabinet', 'drawer', 'shelf', 'bookshelf', 'box', 'workstation',
  'board', 'postit', 'album', 'rack', 'door', 'plant', 'crate',
  /** A My Things object taken out of its folder and placed in the room. */
  'thing',
] as const;

export type ThingType = (typeof THING_TYPES)[number];

/**
 * The configs a box, desk or bookshelf can be connected to as a folder. The
 * value is the config id itself. See `folders.ts`.
 */
export const FOLDER_SOURCES = ['documents', 'my_things'] as const;
export type FolderSource = (typeof FOLDER_SOURCES)[number];

/**
 * Containers: furniture that opens exactly one folder (My Documents or My
 * Things), or is not connected yet. A `cabinet` is not one — it holds drawers,
 * and each drawer is a container of its own.
 */
export const CONTAINER_TYPES = ['desk', 'drawer', 'box', 'bookshelf', 'crate'] as const;
export type ContainerType = (typeof CONTAINER_TYPES)[number];

/** The furniture types the office's "+ Add object" dialog can create. */
export const FOLDER_FURNITURE_TYPES = ['desk', 'cabinet', 'box', 'bookshelf', 'crate'] as const;
export type FolderFurnitureType = (typeof FOLDER_FURNITURE_TYPES)[number];

// ============================================
// Persisted shape
// ============================================

export interface Transform {
  x: number;
  y: number;
  rot?: number;
  scale?: number;
}

export interface WorldSpaceRow {
  id: number;
  key: string;
  name: string;
  kind: string;
  layout: { width?: number; height?: number; grid?: number } | null;
  ownerUserId: number | null;
}

export interface WorldThingRow {
  id: number;
  spaceId: number;
  parentThingId: number | null;
  type: string;
  label: string;
  slot: string | null;
  zone: string | null;
  transform: Transform | null;
  binding: ThingBinding | null;
  ownerUserId: number | null;
  visibility: string;
  sortOrder: number;
}

// ============================================
// Resolved shape — what a renderer receives
// ============================================

/**
 * The outcome of resolving a Thing's binding for one actor.
 *
 * `access` is the important field. A Thing the actor may not open is still
 * returned, marked `denied`, with no contents: **you see the cabinet, you just
 * cannot open it**. Omitting it entirely would leak the absence of the object
 * and make the room's furniture depend on who is looking.
 */
export type ResolvedAccess = 'ok' | 'denied' | 'unbound' | 'error';

export interface ResolvedContents {
  /** Total records behind this object, when the binding resolves to a collection. */
  count: number;
  /** A small display slice — never the whole table. */
  preview: Array<{
    id: string | number | null;
    label: string;
    /** Set by the bound config's `world.item` — see `WorldConfig`. */
    icon?: string;
    /** World-server image path; the client prefixes `/world` and adds the token. */
    image?: string;
    tone?: 'ok' | 'busy' | 'warn';
  }>;
  /** True when `count` exceeds the preview length. */
  truncated: boolean;
}

/**
 * One subfolder of a bookshelf's or desk's bound folder, rendered as a book or
 * a drawer.
 *
 * Never a `world_things` row: derived live from the bound folder on every
 * resolve, exactly like `ResolvedContents.preview` — the furniture is a lens,
 * not a cache. See `folders.ts`.
 */
export interface ResolvedBook {
  id: number;
  label: string;
}

/**
 * The payload of a `type: 'postit'`/`'board'` thing — Phase 2's "objects that
 * own data" class. `null` means the thing has never been written to yet (a
 * blank post-it), not an error.
 */
export interface ResolvedNote {
  body: string;
  color: string;
  updatedAt: string;
}

/** A placed My Things object: what the room needs to draw and describe it. */
export interface ResolvedModel {
  recordId: number;
  name: string;
  hasMesh: boolean;
  /** Changes on every re-mesh; the client appends it to the mesh URL to bust caches. */
  meshVersion: string | null;
  /** GLB size in bytes, when a model exists. */
  meshBytes: number | null;
  folderId: number | null;
  folderTrail: Array<{ id: number; name: string }>;
}

export interface ResolvedThing extends WorldThingRow {
  access: ResolvedAccess;
  /** Human-readable reason when `access` is not `ok`. Safe to show in a UI. */
  reason: string | null;
  /** Populated only when `access === 'ok'` and the binding yields a collection. */
  contents: ResolvedContents | null;
  /** Populated for `kind: 'service'` bindings — health from the ingest monitor probes. */
  service: { status: string; detail: string | null } | null;
  /**
   * Populated only for `type: 'thing'` (a placed My Things object) whose
   * record the viewer can read. `folderTrail` runs from the source root down
   * to the thing's folder — for "Show in its folder".
   */
  model: ResolvedModel | null;
  /**
   * Populated for containers bound to a folder source that resolved `ok`:
   * which folder they open, with its display name (the source's own name for
   * its root).
   */
  folder: { source: FolderSource; folderId: number | null; name: string } | null;
  /** Populated only for `type: 'postit'`/`'board'` things — `null` body means never written. */
  note: ResolvedNote | null;
  /** Populated for `kind: 'door'` bindings whose target space resolved live — not the cached spaceId. */
  door: { spaceKey: string; spaceName: string } | null;
  /**
   * Isometric sprite for a `my_things` record binding whose generation is
   * ready. `url` is a world-server path (`/api/things/:id/image/processed`);
   * the client prefixes `/world` and appends `?token=` via `worldApiUrl`.
   */
  sprite: { url: string; recordId: number } | null;
  /** Child things (the furniture tree), already resolved. */
  children: ResolvedThing[];
}

export interface ResolvedScene {
  space: WorldSpaceRow;
  things: ResolvedThing[];
  /** Server clock, so a client can show staleness. */
  ts: string;
}

// ============================================
// Presence — never persisted
// ============================================

export interface Presence {
  actorId: number;
  username: string;
  kind: 'human' | 'agent' | 'mobile';
  spaceKey: string;
  /** Thing the actor is at or seated at, when any. */
  atThingId: number | null;
  pose: { x: number; y: number; rot: number };
  activity: 'idle' | 'walking' | 'reading' | 'typing';
  /** What a phone is doing (`kind: 'mobile'` only) — reported by the app. */
  status?: 'browsing' | 'capturing' | 'uploading';
  since: string;
}

// ============================================
// Wire protocol (:3006 /ws)
// ============================================

/** One row in the folder browser — a subfolder or an item (document / thing). */
export interface FolderEntry {
  id: number;
  kind: 'folder' | 'item';
  name: string;
  icon?: WorldIcon;
  /** World-server image path (a My Things sprite). */
  image?: string;
  tone?: 'ok' | 'busy' | 'warn';
  /** Short secondary text: file type and size, or a thing's status. */
  detail?: string;
  /** Folders only: direct child counts. Omitted when not counted (very large folders). */
  folders?: number;
  items?: number;
  /** Documents only. */
  fileType?: string;
  sizeBytes?: number | null;
  modifiedAt?: string;
  /** My Things only. */
  hasMesh?: boolean;
  meshVersion?: string | null;
  hasSprite?: boolean;
  status?: string;
}

export type WorldClientMessage =
  | { type: 'ENTER_SPACE'; spaceKey: string }
  | { type: 'LEAVE_SPACE' }
  | { type: 'MOVE'; pose: { x: number; y: number; rot: number }; atThingId?: number | null }
  | { type: 'OPEN_THING'; thingId: number }
  /** One level of a folder, for the folder browser or the folder picker. */
  | { type: 'BROWSE_FOLDER'; source: FolderSource; folderId: number | null; foldersOnly?: boolean }
  /**
   * The "+ Add object" dialog: furniture dropped at (x, y), connected to a
   * folder or (source omitted) not yet. A cabinet is created with `drawers`
   * unconnected drawer children (default 3).
   */
  | {
      type: 'CREATE_THING';
      thingType: FolderFurnitureType;
      label: string;
      source?: FolderSource | null;
      folderId?: number | null;
      drawers?: number;
      x: number;
      y: number;
    }
  /** Take a My Things record out of its folder and put it in the room. */
  | { type: 'PLACE_THING'; recordId: number; x: number; y: number }
  /** Rename and/or reconnect an object. Omitted fields are kept; `source: null` disconnects. */
  | { type: 'UPDATE_THING'; thingId: number; label?: string; source?: FolderSource | null; folderId?: number | null }
  | { type: 'DELETE_THING'; thingId: number }
  /** The graphical client's textarea for a postit/board is not CRUDTable-driven. */
  | { type: 'SET_NOTE'; thingId: number; body: string; color?: string }
  | { type: 'MOVE_THING'; thingId: number; x: number; y: number; rot?: number }
  | { type: 'REFRESH' }
  | { type: 'PING' };

export type WorldServerMessage =
  /** Sent once, after the socket authenticates: who this viewer is. */
  | { type: 'WELCOME'; me: { userId: number; username: string; isAdmin: boolean } }
  /** Full scene. Sent on join and after any structural change. */
  | { type: 'SCENE'; scene: ResolvedScene }
  /** One thing's resolution changed (contents count, service health). */
  | { type: 'THING_CHANGED'; thing: ResolvedThing }
  /** Everyone currently in the space, including the recipient. */
  | { type: 'PRESENCE'; spaceKey: string; actors: Presence[] }
  /** Reply to OPEN_THING — the resolved object on its own. */
  | { type: 'THING_OPENED'; thing: ResolvedThing }
  /** Reply to BROWSE_FOLDER. `foldersOnly` echoes the request so picker and browser never mix replies. */
  | { type: 'FOLDER'; source: FolderSource; folderId: number | null; foldersOnly: boolean; entries: FolderEntry[] }
  /** Reply to DELETE_THING. Other viewers get the change through the next SCENE. */
  | { type: 'THING_REMOVED'; thingId: number }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG' };
