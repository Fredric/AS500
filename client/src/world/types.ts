/**
 * Wire types for the virtual office.
 *
 * Mirrors `server/src/world/types.ts` — keep the two in step, same arrangement
 * as `client/src/monitor/types.ts` mirrors `server/src/monitor/types.ts`.
 */

export type ThingBinding =
  | { kind: 'crud'; configId: string; scope?: Record<string, unknown> }
  | { kind: 'record'; configId: string; recordId: string | number }
  | { kind: 'workstation' }
  | { kind: 'service'; serviceKey: string }
  | { kind: 'agent'; userId: number }
  | { kind: 'door'; spaceKey: string; spaceId: number; spaceName: string }
  | { kind: 'none' };

export type ResolvedAccess = 'ok' | 'denied' | 'unbound' | 'error';

export interface Transform {
  x: number;
  y: number;
  rot?: number;
  scale?: number;
}

export interface ResolvedContents {
  count: number;
  preview: Array<{
    id: string | number | null;
    label: string;
    /** 'generic' | 'thing' | 'book' | 'file' | 'folder' | 'bike' — drawn by ContentsTile. */
    icon?: string;
    /** World-server path; resolve with `worldApiUrl`. Wins over `icon`. */
    image?: string;
    tone?: 'ok' | 'busy' | 'warn';
  }>;
  truncated: boolean;
}

/** The payload of a `type: 'postit'`/`'board'` thing. `null` body = never written. */
export interface ResolvedModel {
  recordId: number;
  name: string;
  hasMesh: boolean;
  meshVersion: string | null;
  meshBytes: number | null;
  folderId: number | null;
  folderTrail: Array<{ id: number; name: string }>;
}

export interface ResolvedNote {
  body: string;
  color: string;
  updatedAt: string;
}

export interface ResolvedThing {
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
  access: ResolvedAccess;
  reason: string | null;
  contents: ResolvedContents | null;
  service: { status: string; detail: string | null } | null;
  /** A placed My Things object (`type: 'thing'`) the viewer can read. */
  model: ResolvedModel | null;
  /** Which folder a container opens, with its display name. Only when access is `ok`. */
  folder: { source: FolderSource; folderId: number | null; name: string } | null;
  /** Populated only for `type: 'postit'`/`'board'` things — `null` body means never written. */
  note: ResolvedNote | null;
  /** Populated for `kind: 'door'` bindings whose target space resolved live. */
  door: { spaceKey: string; spaceName: string } | null;
  /** Isometric sprite for a bound My Thing whose generation is ready. */
  sprite: { url: string; recordId: number } | null;
  children: ResolvedThing[];
}

export interface WorldSpace {
  id: number;
  key: string;
  name: string;
  kind: string;
  layout: { width?: number; height?: number; grid?: number } | null;
  ownerUserId: number | null;
}

export interface ResolvedScene {
  space: WorldSpace;
  things: ResolvedThing[];
  ts: string;
}

export interface Presence {
  actorId: number;
  username: string;
  kind: 'human' | 'agent' | 'mobile';
  spaceKey: string;
  atThingId: number | null;
  pose: { x: number; y: number; rot: number };
  activity: 'idle' | 'walking' | 'reading' | 'typing';
  /** What a phone is doing (`kind: 'mobile'` only). */
  status?: 'browsing' | 'capturing' | 'uploading';
  since: string;
}

/** The configs a box, desk or bookshelf can be connected to as a folder. */
export type FolderSource = 'documents' | 'my_things';

export const FOLDER_SOURCE_LABELS: Record<FolderSource, string> = {
  documents: 'My Documents',
  my_things: 'My Things',
};

/** The furniture types the "+ Add object" dialog can create. */
export type FolderFurnitureType = 'desk' | 'cabinet' | 'box' | 'bookshelf' | 'crate';

/** Furniture that opens exactly one folder (or none yet). Mirrors the server. */
export const CONTAINER_TYPES = ['desk', 'drawer', 'box', 'bookshelf', 'crate'];

export function isContainer(thing: ResolvedThing): boolean {
  return CONTAINER_TYPES.includes(thing.type);
}

/**
 * How a container reads in the room: amber documents, green things, dashed
 * unconnected, locked when the viewer may not open it, `other` when it points
 * at something that is not a folder (an older terminal-made binding).
 */
export type ContainerTone = 'docs' | 'things' | 'unbound' | 'denied' | 'other';

export function containerTone(thing: ResolvedThing): ContainerTone {
  const b = thing.binding;
  if (!b || b.kind === 'none') return 'unbound';
  if (b.kind !== 'crud' || (b.configId !== 'documents' && b.configId !== 'my_things')) return 'other';
  if (thing.access === 'denied' || thing.access === 'error') return 'denied';
  return b.configId === 'documents' ? 'docs' : 'things';
}

export interface Me {
  userId: number;
  username: string;
  isAdmin: boolean;
}

/** A folder to open in the browser: where it lives, which one, and what to call it. */
export interface FolderTarget {
  source: FolderSource;
  /** `null` = the root of the source. */
  folderId: number | null;
  label: string;
}

/** One row in the folder browser — a subfolder or an item (document / thing). */
export interface FolderEntry {
  id: number;
  kind: 'folder' | 'item';
  name: string;
  icon?: string;
  /** World-server image path (a My Things sprite); resolve with `worldApiUrl`. */
  image?: string;
  tone?: 'ok' | 'busy' | 'warn';
  detail?: string;
  folders?: number;
  items?: number;
  fileType?: string;
  sizeBytes?: number | null;
  modifiedAt?: string;
  hasMesh?: boolean;
  meshVersion?: string | null;
  hasSprite?: boolean;
  status?: string;
}

/** The folder a thing is connected to, if it is a folder object. */
export function folderOf(thing: ResolvedThing): FolderTarget | null {
  const b = thing.binding;
  if (!b || b.kind !== 'crud') return null;
  if (b.configId !== 'documents' && b.configId !== 'my_things') return null;
  const raw = b.scope?.folderId;
  const n = raw === null || raw === undefined || raw === '' ? null : Number(raw);
  return {
    source: b.configId,
    folderId: n !== null && Number.isInteger(n) ? n : null,
    label: thing.label,
  };
}

export type WorldClientMessage =
  | { type: 'ENTER_SPACE'; spaceKey: string }
  | { type: 'LEAVE_SPACE' }
  | { type: 'MOVE'; pose: { x: number; y: number; rot: number }; atThingId?: number | null }
  | { type: 'OPEN_THING'; thingId: number }
  | { type: 'BROWSE_FOLDER'; source: FolderSource; folderId: number | null; foldersOnly?: boolean }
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
  | { type: 'PLACE_THING'; recordId: number; x: number; y: number }
  | { type: 'UPDATE_THING'; thingId: number; label?: string; source?: FolderSource | null; folderId?: number | null }
  | { type: 'DELETE_THING'; thingId: number }
  | { type: 'SET_NOTE'; thingId: number; body: string; color?: string }
  | { type: 'MOVE_THING'; thingId: number; x: number; y: number; rot?: number }
  | { type: 'REFRESH' }
  | { type: 'PING' };

export type WorldServerMessage =
  | { type: 'WELCOME'; me: Me }
  | { type: 'SCENE'; scene: ResolvedScene }
  | { type: 'THING_CHANGED'; thing: ResolvedThing }
  | { type: 'PRESENCE'; spaceKey: string; actors: Presence[] }
  | { type: 'THING_OPENED'; thing: ResolvedThing }
  | { type: 'FOLDER'; source: FolderSource; folderId: number | null; foldersOnly: boolean; entries: FolderEntry[] }
  | { type: 'THING_REMOVED'; thingId: number }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG' };
