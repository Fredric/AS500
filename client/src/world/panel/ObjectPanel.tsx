/**
 * The right panel for anything that is not a connected container or a placed
 * thing: workstations, notes, doors, service racks, cabinets without drawers,
 * containers the viewer cannot open, and older containers bound to a list
 * that is not a folder. Each keeps the behaviour it had in the old panel.
 *
 * "Bound to" is shown verbatim: if this and the green screen ever disagree,
 * the model is wrong.
 */

import { useState } from 'react';
import { containerTone, isContainer, type ResolvedThing } from '../types';
import { ContentsTile } from '../components/ContentsTile';

interface Props {
  thing: ResolvedThing;
  /** Rename/remove: owner, admin, or an unowned object (the server re-checks). */
  canEdit: boolean;
  /** Change folder: owner or admin only. */
  canRebind: boolean;
  onRebind: () => void;
  onSelect: (thing: ResolvedThing) => void;
  onSetNote: (thingId: number, body: string, color?: string) => void;
  onEnterDoor: (spaceKey: string) => void;
  onOpenTerminal: () => void;
  onRename: (label: string) => void;
  onRemove: () => void;
}

const NOTE_COLORS = ['yellow', 'pink', 'blue', 'green'];

function describeBinding(thing: ResolvedThing): string {
  const b = thing.binding;
  if (!b || b.kind === 'none') return 'nothing — decoration, or owns its own contents';
  switch (b.kind) {
    case 'crud': {
      const scope = b.scope && Object.keys(b.scope).length
        ? Object.entries(b.scope).map(([k, v]) => `${k}=${String(v)}`).join(', ')
        : 'no scope';
      return `config "${b.configId}" (${scope})`;
    }
    case 'record': return `config "${b.configId}", record ${b.recordId}`;
    case 'service': return `service "${b.serviceKey}"`;
    case 'agent': return `agent user ${b.userId}`;
    case 'door': return `door to "${b.spaceName}"`;
    case 'workstation': return 'a workstation running AS500';
  }
}

export default function ObjectPanel({
  thing, canEdit, canRebind, onRebind, onSelect, onSetNote, onEnterDoor, onOpenTerminal, onRename, onRemove,
}: Props) {
  const tone = isContainer(thing) ? containerTone(thing) : null;
  const locked = tone === 'denied';

  return (
    <div className="detail scroll">
      <div className="panel-head">
        <span className="eyebrow">{thing.type.toUpperCase()}</span>
        {locked && <span className="chip chip--locked">LOCKED</span>}
      </div>
      <h1 className="panel-title">{thing.label}</h1>

      {locked ? (
        <p className="note-text">You don&apos;t have access to this folder. You can see the furniture, not what is in it.</p>
      ) : (
        <dl className="facts facts--wide">
          <div><dt>BOUND TO</dt><dd>{describeBinding(thing)}</dd></div>
          <div>
            <dt>ACCESS</dt>
            <dd className={`access access--${thing.access}`}>
              {thing.access}{thing.reason ? ` — ${thing.reason}` : ''}
            </dd>
          </div>
        </dl>
      )}

      {thing.binding?.kind === 'workstation' && (
        <button type="button" className="btn btn--go btn--lg" onClick={onOpenTerminal}>Open the terminal</button>
      )}

      {thing.service && (
        <p className="note-text">
          <span className={`service service--${thing.service.status}`}>{thing.service.status}</span>
          {thing.service.detail ? ` — ${thing.service.detail}` : ''}
        </p>
      )}

      {thing.door && (
        <section className="section">
          <p className="note-text">Leads to <strong>{thing.door.spaceName}</strong>.</p>
          <button type="button" className="btn btn--go btn--lg" onClick={() => onEnterDoor(thing.door!.spaceKey)}>Go through</button>
        </section>
      )}

      {(thing.type === 'postit' || thing.type === 'board') && thing.access === 'ok' && (
        <NoteEditor key={thing.id} thing={thing} onSetNote={onSetNote} />
      )}

      {!locked && thing.contents && tone !== 'unbound' && (
        <section className="section">
          <div className="eyebrow">CONTENTS · {thing.contents.count}</div>
          {thing.contents.count === 0 ? (
            <p className="note-text">Empty.</p>
          ) : (
            <ul className={thing.contents.preview.some((r) => r.icon || r.image) ? 'contents contents--tiles' : 'contents'}>
              {thing.contents.preview.map((row, i) =>
                row.icon || row.image ? <ContentsTile key={`${row.id ?? i}`} row={row} /> : <li key={`${row.id ?? i}`}>{row.label}</li>,
              )}
              {thing.contents.truncated && <li className="contents__more">… {thing.contents.count - thing.contents.preview.length} more</li>}
            </ul>
          )}
        </section>
      )}

      {thing.children.length > 0 && (
        <section className="section">
          <div className="eyebrow">HOLDS · {thing.children.length}</div>
          {thing.children.map((child) => (
            <button key={child.id} type="button" className="folder-row" onClick={() => onSelect(child)}>
              <span className="folder-row__name">{child.label}</span>
              <span className="folder-row__meta">{child.type}</span>
              <span className="folder-row__chev" aria-hidden="true">›</span>
            </button>
          ))}
        </section>
      )}

      {tone === 'other' && canRebind && (
        <button type="button" className="btn btn--plain" onClick={onRebind}>Change folder</button>
      )}

      {canEdit && <Manage thing={thing} onRename={onRename} onRemove={onRemove} />}
    </div>
  );
}

/** Rename and remove — the office's own editing. In-panel confirmation, never window.confirm. */
export function Manage({ thing, onRename, onRemove }: { thing: ResolvedThing; onRename: (label: string) => void; onRemove: () => void }) {
  const [mode, setMode] = useState<'idle' | 'rename' | 'remove'>('idle');
  const [name, setName] = useState(thing.label);

  if (mode === 'rename') {
    return (
      <form
        className="manage"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onRename(name.trim());
          setMode('idle');
        }}
      >
        <input className="input" type="text" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} aria-label="Name" />
        <button type="submit" className="btn btn--go" disabled={!name.trim() || name.trim() === thing.label}>Save</button>
        <button type="button" className="btn btn--plain" onClick={() => { setName(thing.label); setMode('idle'); }}>Cancel</button>
      </form>
    );
  }
  if (mode === 'remove') {
    return (
      <div className="manage">
        <span className="note-text">Remove <strong>{thing.label}</strong> from the room? Folders and files are not touched.</span>
        <button type="button" className="btn btn--danger" onClick={onRemove}>Remove</button>
        <button type="button" className="btn btn--plain" onClick={() => setMode('idle')}>Cancel</button>
      </div>
    );
  }
  return (
    <div className="manage">
      <button type="button" className="btn btn--link" onClick={() => setMode('rename')}>Rename</button>
      <button type="button" className="btn btn--link btn--link-danger" onClick={() => setMode('remove')}>Remove from room</button>
    </div>
  );
}

function NoteEditor({ thing, onSetNote }: { thing: ResolvedThing; onSetNote: Props['onSetNote'] }) {
  const [body, setBody] = useState(thing.note?.body ?? '');
  const [color, setColor] = useState(thing.note?.color ?? 'yellow');
  const dirty = body !== (thing.note?.body ?? '') || color !== (thing.note?.color ?? 'yellow');
  return (
    <section className="section">
      <div className="eyebrow">NOTE</div>
      <textarea className="input note-editor" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nothing written yet…" />
      <div className="manage">
        <select className="input" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Note colour">
          {NOTE_COLORS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button type="button" className="btn btn--go" disabled={!dirty} onClick={() => onSetNote(thing.id, body, color)}>Save</button>
      </div>
    </section>
  );
}
