/**
 * "What should this open?" — connect a container to a folder. Choose My
 * Documents or My Things, then click down to any folder (the top level
 * included) and connect it. Used for unconnected containers, for Change
 * folder, and inside the Add object dialog.
 */

import { useEffect, useState } from 'react';
import { folderKey } from '../useWorldSocket';
import { FOLDER_SOURCE_LABELS, type FolderEntry, type FolderSource } from '../types';
import type { Crumb } from '../useFolderPaths';

interface Props {
  title: string;
  initialSource?: FolderSource | null;
  folders: Record<string, FolderEntry[]>;
  onBrowse: (source: FolderSource, folderId: number | null, foldersOnly?: boolean) => void;
  onConnect: (source: FolderSource, folderId: number | null, name: string) => void;
  /** Shown as "Keep current folder" when the container is already connected. */
  onCancel?: () => void;
  cancelLabel?: string;
  /** Hide the heading block (when embedded in a dialog that has its own). */
  compact?: boolean;
}

const SOURCE_TEXT: Record<FolderSource, string> = {
  documents: 'PDFs, notes, sheets. Opens as a file list.',
  my_things: '3D objects. Preview them, then place them in the room.',
};

export default function FolderConnect({
  title, initialSource = null, folders, onBrowse, onConnect, onCancel, cancelLabel = 'Keep current folder', compact,
}: Props) {
  const [source, setSource] = useState<FolderSource | null>(initialSource);
  const [trail, setTrail] = useState<Crumb[]>([]);
  const currentId = trail.length ? trail[trail.length - 1].id : null;

  useEffect(() => {
    if (source) onBrowse(source, currentId, true);
  }, [source, currentId, onBrowse]);

  const entries = source ? folders[folderKey(source, currentId, true)] : undefined;
  const subfolders = (entries ?? []).filter((e) => e.kind === 'folder');
  const here = source ? (trail.length ? trail[trail.length - 1].name : FOLDER_SOURCE_LABELS[source]) : '';

  return (
    <div className="connect">
      {!compact && (
        <>
          <div className="eyebrow">CONNECT A FOLDER</div>
          <h1 className="panel-title">{title}</h1>
          <p className="connect__lede">
            Each desk, drawer or box opens one folder. It shows that folder&apos;s child folders, so you can browse as deep as you like.
          </p>
        </>
      )}

      <div className="connect__sources">
        {(['documents', 'my_things'] as FolderSource[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={source === s}
            className={`source-card source-card--${s === 'documents' ? 'docs' : 'things'}${source === s ? ' source-card--on' : ''}`}
            onClick={() => { setSource(s); setTrail([]); }}
          >
            <span className="source-card__icon" aria-hidden="true">{s === 'documents' ? '▤' : '◆'}</span>
            <span className="source-card__name">{s === 'documents' ? 'Documents' : 'Things'}</span>
            <span className="source-card__text">{SOURCE_TEXT[s]}</span>
          </button>
        ))}
      </div>

      {source && (
        <>
          <div className="eyebrow connect__pick">PICK A FOLDER</div>
          <div className="browser__path browser__path--flat">
            <button type="button" className="tb" aria-label="Up one folder" disabled={trail.length === 0} onClick={() => setTrail(trail.slice(0, -1))}>‹</button>
            <nav className="crumbs" aria-label="Folder path">
              <button type="button" className={`crumb${trail.length === 0 ? ' crumb--current' : ''}`} onClick={() => setTrail([])}>
                {FOLDER_SOURCE_LABELS[source]}
              </button>
              {trail.map((c, i) => (
                <span key={c.id} className="crumbs__item">
                  <span className="crumbs__sep" aria-hidden="true">/</span>
                  <button type="button" className={`crumb${i === trail.length - 1 ? ' crumb--current' : ''}`} onClick={() => setTrail(trail.slice(0, i + 1))}>
                    {c.name}
                  </button>
                </span>
              ))}
            </nav>
          </div>

          <button type="button" className={`connect-row connect-row--here connect-row--${source === 'documents' ? 'docs' : 'things'}`} onClick={() => onConnect(source, currentId, here)}>
            <span className="connect-row__name">Connect “{here}”</span>
            <span className="connect-row__go">Connect</span>
          </button>

          {entries === undefined && <div className="empty">Loading…</div>}
          {subfolders.map((f) => (
            <div key={f.id} className="connect-row">
              <button type="button" className="connect-row__open" onClick={() => setTrail([...trail, { id: f.id, name: f.name }])}>
                <span className={`folder-row__icon folder-row__icon--${source === 'documents' ? 'docs' : 'things'}`} aria-hidden="true">▰</span>
                <span className="connect-row__text">
                  <span className="connect-row__name">{f.name}</span>
                  <span className="connect-row__meta">
                    {f.folders !== undefined ? `${f.folders} folders · ${f.items ?? 0} ${source === 'documents' ? 'documents' : 'things'}` : 'Open'}
                  </span>
                </span>
              </button>
              <button type="button" className={`connect-row__go connect-row__go--${source === 'documents' ? 'docs' : 'things'}`} onClick={() => onConnect(source, f.id, f.name)}>
                Connect
              </button>
            </div>
          ))}
          {entries !== undefined && subfolders.length === 0 && <div className="empty">No folders inside {here}.</div>}
        </>
      )}

      {onCancel && (
        <button type="button" className="btn btn--plain connect__cancel" onClick={onCancel}>{cancelLabel}</button>
      )}
    </div>
  );
}
