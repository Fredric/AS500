/**
 * The right-hand folder browser for a connected container: breadcrumbs, up,
 * search within the folder, child folders with counts, then documents or
 * things. It starts at the folder the container opens and never climbs above
 * it. The path is remembered per container (see `useFolderPaths`).
 */

import { useEffect, useMemo, useState } from 'react';
import type { Crumb } from '../useFolderPaths';
import { folderKey } from '../useWorldSocket';
import type { FolderEntry, FolderSource, ResolvedThing } from '../types';
import ThingPreview from './ThingPreview';

/** At most this many live 3D previews at once (WebGL contexts are scarce). */
const LIVE_PREVIEWS = 9;

const TYPE_COLOR: Record<string, string> = {
  PDF: '#ff9a8a', MD: '#7cc4ff', TXT: '#c9d4cc', XLSX: '#57e389', CSV: '#57e389', JSON: '#f5b942',
  DOCX: '#7cc4ff', IMAGE: '#c9a0ff', PNG: '#c9a0ff', JPG: '#c9a0ff',
};

function size(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function folderMeta(f: FolderEntry, docs: boolean): string {
  if (f.folders === undefined && f.items === undefined) return '';
  const parts: string[] = [];
  if (f.folders) parts.push(`${f.folders} folder${f.folders === 1 ? '' : 's'}`);
  parts.push(`${f.items ?? 0} ${docs ? 'docs' : 'things'}`);
  return parts.join(' · ');
}

interface Props {
  folder: { source: FolderSource; folderId: number | null; name: string };
  /** Folders below the container's own folder. */
  trail: Crumb[];
  setTrail: (trail: Crumb[]) => void;
  folders: Record<string, FolderEntry[]>;
  errorSeq: number;
  onBrowse: (source: FolderSource, folderId: number | null) => void;
  /** Placed things in this room, by My Things record id. */
  placedByRecord: Map<number, ResolvedThing>;
  onPlace: (recordId: number) => void;
  onShowPlaced: (thing: ResolvedThing) => void;
}

export default function FolderBrowser({
  folder, trail, setTrail, folders, errorSeq, onBrowse, placedByRecord, onPlace, onShowPlaced,
}: Props) {
  const docs = folder.source === 'documents';
  const currentId = trail.length ? trail[trail.length - 1].id : folder.folderId;
  const entries = folders[folderKey(folder.source, currentId, false)];
  const [fq, setFq] = useState('');
  const [startedAt] = useState(errorSeq);

  // Ask for the level on every visit — the cache shows instantly, the reply refreshes it.
  useEffect(() => {
    onBrowse(folder.source, currentId);
  }, [folder.source, currentId, onBrowse]);

  // A remembered folder that can no longer be opened (deleted, moved) falls
  // back to the container's own folder rather than leaving the panel stuck.
  useEffect(() => {
    if (errorSeq !== startedAt && entries === undefined && trail.length > 0) setTrail([]);
  }, [errorSeq, startedAt, entries, trail.length, setTrail]);

  const go = (next: Crumb[]) => {
    setFq('');
    setTrail(next);
  };

  const needle = fq.trim().toLowerCase();
  const match = (n: string) => !needle || n.toLowerCase().includes(needle);
  const subfolders = (entries ?? []).filter((e) => e.kind === 'folder' && match(e.name));
  const items = (entries ?? []).filter((e) => e.kind === 'item' && match(e.name));
  const currentName = trail.length ? trail[trail.length - 1].name : folder.name;
  const crumbs: Array<{ name: string; trail: Crumb[] }> = useMemo(
    () => [{ name: folder.name, trail: [] }, ...trail.map((c, i) => ({ name: c.name, trail: trail.slice(0, i + 1) }))],
    [folder.name, trail],
  );

  return (
    <>
      <div className="browser__path">
        <button type="button" className="tb" aria-label="Up one folder" disabled={trail.length === 0} onClick={() => go(trail.slice(0, -1))}>‹</button>
        <nav className="crumbs" aria-label="Folder path">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <span key={i} className="crumbs__item">
                <button type="button" className={`crumb${last ? ' crumb--current' : ''}`} aria-current={last ? 'page' : undefined} onClick={() => go(c.trail)}>
                  {c.name}
                </button>
                {!last && <span className="crumbs__sep" aria-hidden="true">/</span>}
              </span>
            );
          })}
        </nav>
      </div>

      <div className="browser__body scroll">
        <label className="search search--lg">
          <span className="sr-only">Search this folder</span>
          <span aria-hidden="true" className="search__icon">⌕</span>
          <input value={fq} onChange={(e) => setFq(e.target.value)} placeholder={`Search in ${currentName}`} />
        </label>

        {entries === undefined && <div className="empty">Opening {currentName}…</div>}

        {subfolders.length > 0 && (
          <section className="browser__section">
            <div className="eyebrow">FOLDERS</div>
            {subfolders.map((f) => (
              <button key={f.id} type="button" className="folder-row" onClick={() => go([...trail, { id: f.id, name: f.name }])}>
                <span className={`folder-row__icon folder-row__icon--${docs ? 'docs' : 'things'}`} aria-hidden="true">▰</span>
                <span className="folder-row__name">{f.name}</span>
                <span className="folder-row__meta">{folderMeta(f, docs)}</span>
                <span className="folder-row__chev" aria-hidden="true">›</span>
              </button>
            ))}
          </section>
        )}

        {docs && items.length > 0 && (
          <section className="browser__section">
            <div className="eyebrow">DOCUMENTS</div>
            {items.map((d) => {
              const t = (d.fileType || 'file').toUpperCase();
              return (
                <div key={d.id} className="doc-row">
                  <span className="doc-row__type" style={{ ['--tone' as string]: TYPE_COLOR[t] ?? '#c9d4cc' }}>{t}</span>
                  <span className="doc-row__name">{d.name}</span>
                  <span className="doc-row__meta">{[size(d.sizeBytes), d.modifiedAt].filter(Boolean).join(' · ')}</span>
                </div>
              );
            })}
          </section>
        )}

        {!docs && items.length > 0 && (
          <section className="browser__section">
            <div className="eyebrow">THINGS · 3D</div>
            <div className="thing-grid">
              {items.map((t, i) => {
                const inRoom = placedByRecord.get(t.id) ?? null;
                const ready = Boolean(t.hasMesh || t.hasSprite);
                return (
                  <div key={t.id} className={`thing-card${inRoom ? ' thing-card--in' : ''}`}>
                    <ThingPreview
                      recordId={t.id}
                      hasMesh={Boolean(t.hasMesh)}
                      meshVersion={t.meshVersion ?? null}
                      spriteUrl={t.hasSprite ? `/api/things/${t.id}/image/processed` : null}
                      label={t.name}
                      live={i < LIVE_PREVIEWS}
                    />
                    <div className="thing-card__name">{t.name}</div>
                    <div className="thing-card__meta">{t.hasMesh ? '3D model' : t.hasSprite ? 'Sprite only' : t.status || 'Not ready'}</div>
                    {inRoom ? (
                      <button type="button" className="btn btn--ghost-go" onClick={() => onShowPlaced(inRoom)}>In room · show</button>
                    ) : (
                      <button type="button" className="btn btn--go" disabled={!ready} onClick={() => onPlace(t.id)}>
                        {ready ? 'Place in room' : 'Not ready yet'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {entries !== undefined && subfolders.length === 0 && items.length === 0 && (
          <div className="empty">{needle ? `Nothing in ${currentName} matches “${fq}”.` : `${currentName} is empty.`}</div>
        )}
      </div>
    </>
  );
}
