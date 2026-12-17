/**
 * The right-hand panel. What it shows follows the one selection the room and
 * the rail share:
 *   picking a folder        → FolderConnect
 *   connected container     → its header + FolderBrowser
 *   unconnected container   → FolderConnect (owner/admin), else a note
 * A drawer's rename/remove footer manages its cabinet, never the drawer alone.
 *   placed thing            → ThingDetail
 *   anything else           → ObjectPanel
 *   nothing                 → a hint
 */

import type { ReactNode } from 'react';
import { drawersOf } from '../room/FurnitureMesh';
import { containerTone, FOLDER_SOURCE_LABELS, isContainer, type ResolvedThing } from '../types';
import { Manage } from './ObjectPanel';

interface Props {
  selected: ResolvedThing | null;
  /** The cabinet the selected drawer sits in, when it is one. */
  holder: ResolvedThing | null;
  picking: boolean;
  canRebind: boolean;
  /** May rename/remove the managed object (the cabinet, for a drawer). */
  canEdit: boolean;
  onRebind: () => void;
  onSelect: (thing: ResolvedThing) => void;
  onRename: (label: string) => void;
  onRemove: () => void;
  /** The panels the app composes for each case. */
  connect: ReactNode;
  browser: ReactNode;
  detail: ReactNode;
  object: ReactNode;
}

export default function RightPanel({
  selected, holder, picking, canRebind, canEdit, onRebind, onSelect, onRename, onRemove, connect, browser, detail, object,
}: Props) {
  // Rename/remove act on the whole object: for a drawer that is its cabinet.
  const managed = holder ?? selected;
  const foot = canEdit && managed && (
    <div className="browser__foot">
      <Manage key={managed.id} thing={managed} onRename={onRename} onRemove={onRemove} />
    </div>
  );

  let body: ReactNode;
  if (!selected) {
    body = (
      <div className="detail">
        <div className="eyebrow">NOTHING SELECTED</div>
        <h1 className="panel-title">Click any desk, drawer or box</h1>
        <p className="note-text">Each one opens a folder from My Documents or My Things. You can also pick from the list on the left.</p>
      </div>
    );
  } else if (picking) {
    body = connect;
  } else if (selected.type === 'thing') {
    body = detail;
  } else if (isContainer(selected)) {
    const tone = containerTone(selected);
    if (tone === 'unbound') {
      body = (
        <>
          {holder && <DrawerTabs holder={holder} selected={selected} onSelect={onSelect} />}
          {canRebind ? connect : (
            <div className="detail">
              <div className="eyebrow">{selected.type.toUpperCase()}</div>
              <h1 className="panel-title">{selected.label}</h1>
              <p className="note-text">Not connected to a folder yet. Only its owner or an admin can connect it.</p>
            </div>
          )}
          {foot}
        </>
      );
    } else if ((tone === 'docs' || tone === 'things') && selected.folder) {
      const docs = tone === 'docs';
      const drawers = holder ? drawersOf(holder) : [];
      const index = drawers.findIndex((d) => d.id === selected.id);
      const f = selected.folder;
      const bindPath = `${docs ? 'docs' : 'things'}://${FOLDER_SOURCE_LABELS[f.source].replace(/ /g, '_')}${f.folderId === null ? '' : `/${f.name.replace(/ /g, '_')}`}`;
      body = (
        <>
          <div className="browser__head">
            <div className="panel-head">
              <span className="eyebrow">
                {holder ? `DRAWER ${index + 1} OF ${drawers.length} · ${holder.label.toUpperCase()}` : selected.type.toUpperCase()}
              </span>
              <span className={`chip chip--${docs ? 'docs' : 'things'}`}>{docs ? 'DOCUMENTS' : 'THINGS'}</span>
            </div>
            <div className="browser__title">
              <h1 className="panel-title">{holder ? f.name : selected.label}</h1>
              {canRebind && (
                <button type="button" className="btn btn--plain" onClick={onRebind}>⛓ Change folder</button>
              )}
            </div>
            <div className={`bind-path bind-path--${docs ? 'docs' : 'things'}`}>{bindPath}</div>
            {holder && <DrawerTabs holder={holder} selected={selected} onSelect={onSelect} />}
          </div>
          {browser}
          {foot}
        </>
      );
    } else {
      body = object;
    }
  } else {
    body = object;
  }

  return (
    <aside className="side" aria-label="Folder browser">
      {body}
    </aside>
  );
}

function DrawerTabs({ holder, selected, onSelect }: { holder: ResolvedThing; selected: ResolvedThing; onSelect: (thing: ResolvedThing) => void }) {
  return (
    <div className="drawer-tabs" role="group" aria-label={`Drawers in ${holder.label}`}>
      {drawersOf(holder).map((d, i) => {
        const t = containerTone(d);
        return (
          <button key={d.id} type="button" aria-pressed={d.id === selected.id} className={`drawer-tab${d.id === selected.id ? ' drawer-tab--on' : ''}`} onClick={() => onSelect(d)}>
            <span className={`rail-dot rail-dot--${t}`} aria-hidden="true" />
            {i + 1} · {t === 'docs' || t === 'things' ? d.folder?.name ?? d.label : t === 'unbound' ? 'Empty' : d.label}
          </button>
        );
      })}
    </div>
  );
}
