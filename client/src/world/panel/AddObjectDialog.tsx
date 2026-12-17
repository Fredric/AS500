/**
 * "+ Add object": pick a kind of furniture, name it, optionally connect it to
 * a folder, then click the floor to put it down. A cabinet comes with its
 * drawers (each connected later, one by one).
 */

import { useState } from 'react';
import type { FolderEntry, FolderFurnitureType, FolderSource } from '../types';
import FolderConnect from './FolderConnect';

export interface NewObject {
  thingType: FolderFurnitureType;
  label: string;
  source: FolderSource | null;
  folderId: number | null;
  drawers?: number;
}

const KINDS: Array<{ type: FolderFurnitureType; name: string; text: string }> = [
  { type: 'desk', name: 'Desk', text: 'Opens one folder' },
  { type: 'cabinet', name: 'Cabinet', text: 'Drawers, each its own folder' },
  { type: 'box', name: 'Box', text: 'Opens one folder' },
  { type: 'bookshelf', name: 'Bookshelf', text: 'Opens one folder' },
  { type: 'crate', name: 'Crate', text: 'Opens one folder' },
];

interface Props {
  folders: Record<string, FolderEntry[]>;
  onBrowse: (source: FolderSource, folderId: number | null, foldersOnly?: boolean) => void;
  onPlace: (obj: NewObject) => void;
  onCancel: () => void;
}

export default function AddObjectDialog({ folders, onBrowse, onPlace, onCancel }: Props) {
  const [type, setType] = useState<FolderFurnitureType>('box');
  const [label, setLabel] = useState('');
  const [drawers, setDrawers] = useState(3);
  const [folder, setFolder] = useState<{ source: FolderSource; folderId: number | null; name: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const kind = KINDS.find((k) => k.type === type)!;
  const name = label.trim() || (folder && type !== 'cabinet' ? folder.name : kind.name);

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="add-title">
        <div className="eyebrow">ADD TO THIS ROOM</div>
        <h1 id="add-title" className="panel-title">Add an object</h1>

        <div className="kind-grid" role="radiogroup" aria-label="Kind">
          {KINDS.map((k) => (
            <button
              key={k.type}
              type="button"
              role="radio"
              aria-checked={type === k.type}
              className={`kind${type === k.type ? ' kind--on' : ''}`}
              onClick={() => setType(k.type)}
            >
              <span className="kind__name">{k.name}</span>
              <span className="kind__text">{k.text}</span>
            </button>
          ))}
        </div>

        <label className="field">
          <span className="eyebrow">NAME</span>
          <input className="input" value={label} maxLength={60} placeholder={name} onChange={(e) => setLabel(e.target.value)} />
        </label>

        {type === 'cabinet' ? (
          <label className="field">
            <span className="eyebrow">DRAWERS</span>
            <select className="input" value={drawers} onChange={(e) => setDrawers(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        ) : picking ? (
          <FolderConnect
            compact
            title=""
            initialSource={folder?.source ?? null}
            folders={folders}
            onBrowse={onBrowse}
            onConnect={(source, folderId, fname) => { setFolder({ source, folderId, name: fname }); setPicking(false); }}
            onCancel={() => setPicking(false)}
            cancelLabel="Back"
          />
        ) : (
          <div className="field">
            <span className="eyebrow">OPENS</span>
            <div className="manage">
              <span className={`opens opens--${folder ? (folder.source === 'documents' ? 'docs' : 'things') : 'unbound'}`}>
                {folder ? `${folder.source === 'documents' ? 'docs' : 'things'} · ${folder.name}` : 'Not connected yet'}
              </span>
              <button type="button" className="btn btn--plain" onClick={() => setPicking(true)}>{folder ? 'Change' : 'Choose a folder'}</button>
              {folder && <button type="button" className="btn btn--link" onClick={() => setFolder(null)}>Leave unconnected</button>}
            </div>
          </div>
        )}

        {!picking && (
          <div className="dialog__actions">
            <button type="button" className="btn btn--plain" onClick={onCancel}>Cancel</button>
            <button
              type="button"
              className="btn btn--go"
              onClick={() =>
                onPlace({
                  thingType: type,
                  label: name,
                  source: type === 'cabinet' ? null : folder?.source ?? null,
                  folderId: type === 'cabinet' ? null : folder?.folderId ?? null,
                  ...(type === 'cabinet' ? { drawers } : {}),
                })
              }
            >
              Put it in the room
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
