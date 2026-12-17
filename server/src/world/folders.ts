/**
 * Folder furniture — objects bound to a My Documents or My Things folder.
 *
 * A bookshelf shows one book per subfolder, a desk one drawer per subfolder,
 * and a box, a drawer or a book opens a browser that can descend to any depth.
 * All of it is derived live from the bound config's own `services.list` on
 * every request — never stored as `world_things` rows. A folder object is a
 * lens onto the folder tree, not a cache of it.
 *
 * Both sources list folders and items together with a `kind` column
 * (`'parent' | 'folder' | 'file'` for documents, `'parent' | 'folder' | 'thing'`
 * for My Things), so one module serves both. Every call goes through
 * `getConfig(source)` and its own `services.list`, the identical path
 * `resolveCrudBinding` takes, so RBAC is enforced with no world-specific
 * access control here either.
 *
 * `source` is only ever one of {@link FOLDER_SOURCES} — a client can never
 * point this at an arbitrary config.
 */

import { getConfig } from '../core/crudtable/registry.js';
import { actorHasPermission, synthesizeWorldContext, type WorldActor } from './resolver.js';
import { FOLDER_SOURCES, type FolderEntry, type FolderSource, type ResolvedBook } from './types.js';

export function isFolderSource(value: unknown): value is FolderSource {
  return typeof value === 'string' && (FOLDER_SOURCES as readonly string[]).includes(value);
}

async function listFolder(
  actor: WorldActor,
  source: FolderSource,
  folderId: number | null,
): Promise<Record<string, unknown>[]> {
  if (!isFolderSource(source)) throw new Error(`Unknown folder source '${String(source)}'`);
  const config = getConfig(source);
  if (!config) throw new Error(`No registered config '${source}'`);
  if (!actorHasPermission(actor, config.requirePermission)) {
    throw new Error(`Access denied: requires ${config.requirePermission}`);
  }
  if (!actorHasPermission(actor, config.services.list?.requirePermission)) {
    throw new Error(`Access denied: requires ${config.services.list?.requirePermission}`);
  }

  const ctx = synthesizeWorldContext(actor, { folderId });
  const call = config.services.list;
  const fn = call.service[call.method];
  if (typeof fn !== 'function') throw new Error(`Service method '${call.method}' not found`);

  const params = call.params ? await call.params(ctx) : undefined;
  const result = params !== undefined ? await fn(params) : await fn();
  return Array.isArray(result) ? (result as Record<string, unknown>[]) : [];
}

export const FOLDER_SOURCE_NAMES: Record<FolderSource, string> = {
  documents: 'My Documents',
  my_things: 'My Things',
};

/**
 * The display name of a bound folder (the source's own name for its root),
 * read through the config's `services.read` — the same path a record binding
 * takes. `null` when it cannot be read (deleted, or not the viewer's).
 */
export async function folderName(
  actor: WorldActor,
  source: FolderSource,
  folderId: number | null,
): Promise<string | null> {
  if (folderId === null) return FOLDER_SOURCE_NAMES[source];
  const config = getConfig(source);
  const call = config?.services.read;
  if (!config || !call) return null;
  const fn = call.service[call.method];
  if (typeof fn !== 'function') return null;
  const ctx = synthesizeWorldContext(actor, { id: folderId, kind: 'folder' });
  ctx.editRecord = { id: folderId, kind: 'folder' };
  try {
    const params = call.params ? await call.params(ctx) : undefined;
    const row = (params !== undefined ? await fn(params) : await fn()) as Record<string, unknown> | null;
    return row && typeof row.name === 'string' ? row.name : null;
  } catch {
    return null;
  }
}

/** One entry per direct subfolder of `folderId` (or of the root when `null`). */
export async function listSubfolders(
  actor: WorldActor,
  source: FolderSource,
  folderId: number | null,
): Promise<ResolvedBook[]> {
  const rows = await listFolder(actor, source, folderId);
  return rows
    .filter((r) => r.kind === 'folder' && typeof r.id === 'number')
    .map((r) => ({ id: r.id as number, label: String(r.name ?? '') }));
}

function formatSize(bytes: unknown): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Subfolders beyond this are listed without child counts — one service call each is fine for a room, not for a dump. */
const MAX_COUNTED_SUBFOLDERS = 50;

/**
 * One level of the folder browser: folders first, then items. The synthetic
 * `..` row the terminal uses for up-navigation is dropped — the browser keeps
 * its own breadcrumb and never goes above the folder it was opened at.
 *
 * Each subfolder carries its direct child counts (folders · items), read
 * through the same `services.list` path, in parallel.
 */
export async function browseFolder(
  actor: WorldActor,
  source: FolderSource,
  folderId: number | null,
  foldersOnly = false,
): Promise<FolderEntry[]> {
  const rows = await listFolder(actor, source, folderId);
  const world = getConfig(source)?.world;

  const folders: FolderEntry[] = [];
  const items: FolderEntry[] = [];
  for (const r of rows) {
    if (r.kind === 'parent' || typeof r.id !== 'number') continue;
    const name = String(r.name ?? '');
    if (r.kind === 'folder') {
      folders.push({ id: r.id, kind: 'folder', name, icon: 'folder' });
      continue;
    }
    if (foldersOnly) continue;

    const view = world?.item(r) ?? null;
    const detail =
      source === 'documents'
        ? [String(r.fileType ?? '').toUpperCase(), formatSize(r.sizeBytes)].filter(Boolean).join(' · ')
        : String(r.status ?? '');
    const entry: FolderEntry = {
      id: r.id,
      kind: 'item',
      name: view?.label ?? name,
      icon: view?.icon ?? (source === 'documents' ? 'file' : 'thing'),
      ...(view?.image ? { image: view.image } : {}),
      ...(view?.tone ? { tone: view.tone } : {}),
      ...(detail ? { detail } : {}),
    };
    if (source === 'documents') {
      entry.fileType = String(r.fileType ?? '');
      entry.sizeBytes = typeof r.sizeBytes === 'number' ? r.sizeBytes : null;
      if (typeof r.modifiedAt === 'string') entry.modifiedAt = r.modifiedAt;
    } else {
      entry.hasMesh = r.hasMesh === true;
      entry.meshVersion = typeof r.meshVersion === 'string' ? r.meshVersion : null;
      entry.hasSprite = r.hasProcessed === true;
      entry.status = String(r.status ?? '');
    }
    items.push(entry);
  }

  if (folders.length <= MAX_COUNTED_SUBFOLDERS) {
    await Promise.all(
      folders.map(async (f) => {
        const sub = await listFolder(actor, source, f.id).catch(() => null);
        if (!sub) return;
        f.folders = sub.filter((r) => r.kind === 'folder').length;
        f.items = sub.filter((r) => r.kind !== 'folder' && r.kind !== 'parent').length;
      }),
    );
  }
  return [...folders, ...items];
}
