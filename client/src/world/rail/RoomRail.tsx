/**
 * The left rail: everything in the room, as a list. Containers first (drawers
 * indented under their cabinet), then other furniture, then things placed in
 * the room. It shares the room's selection — clicking either highlights both.
 * It is also the keyboard path into the room, since canvas meshes are not
 * focusable.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { drawersOf } from '../room/FurnitureMesh';
import { containerTone, isContainer, type ContainerTone, type ResolvedThing } from '../types';

interface Props {
  things: ResolvedThing[];
  selectedId: number | null;
  onSelect: (thing: ResolvedThing) => void;
}

interface Row {
  thing: ResolvedThing;
  name: string;
  sub: string;
  tone: ContainerTone | 'holder' | 'plain';
  indent: boolean;
  /** Extra text the filter matches (the bound folder's name). */
  match: string;
}

function containerRow(t: ResolvedThing, indent: boolean): Row {
  const tone = containerTone(t);
  let sub: string;
  switch (tone) {
    case 'docs':
    case 'things':
      sub = `${tone} · ${t.folder?.name ?? '…'} · ${t.contents?.count ?? 0}`;
      break;
    case 'unbound':
      sub = 'Not connected · click to set up';
      break;
    case 'denied':
      sub = 'Not yours to open';
      break;
    default:
      sub = `${t.type} · opens another list`;
  }
  return { thing: t, name: t.label, sub, tone, indent, match: t.folder?.name ?? '' };
}

const PLAIN_SUB: Record<string, string> = {
  workstation: 'Workstation · opens the terminal',
  postit: 'Note',
  board: 'Board',
  door: 'Door',
  rack: 'Service rack',
  plant: 'Plant',
};

export default function RoomRail({ things, selectedId, onSelect }: Props) {
  const [q, setQ] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const { containers, others, placed } = useMemo(() => {
    const containers: Row[] = [];
    const others: Row[] = [];
    const placed: Row[] = [];
    for (const t of things) {
      const drawers = drawersOf(t);
      if (t.type === 'thing') {
        placed.push({ thing: t, name: t.label, sub: t.model?.folderTrail.map((f) => f.name).join(' / ') || 'My Things', tone: 'plain', indent: false, match: '' });
      } else if (drawers.length > 0) {
        containers.push({ thing: t, name: t.label, sub: `Holds ${drawers.length} drawer${drawers.length === 1 ? '' : 's'}`, tone: 'holder', indent: false, match: '' });
        for (const d of drawers) containers.push(containerRow(d, true));
      } else if (isContainer(t)) {
        containers.push(containerRow(t, false));
      } else {
        const sub = t.door ? `Door to ${t.door.spaceName}` : t.service ? `${t.service.status}` : PLAIN_SUB[t.type] ?? t.type;
        others.push({ thing: t, name: t.label, sub, tone: 'plain', indent: false, match: '' });
      }
    }
    return { containers, others, placed };
  }, [things]);

  const needle = q.trim().toLowerCase();
  const keep = (r: Row) => !needle || r.name.toLowerCase().includes(needle) || r.match.toLowerCase().includes(needle);
  const shown = { containers: containers.filter(keep), others: others.filter(keep), placed: placed.filter(keep) };
  const empty = shown.containers.length + shown.others.length + shown.placed.length === 0;

  // A selection made in the room scrolls its row into view.
  useEffect(() => {
    if (selectedId == null) return;
    listRef.current?.querySelector<HTMLElement>(`[data-thing-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const row = (r: Row) => {
    const sel = r.thing.id === selectedId;
    return (
      <button
        key={r.thing.id}
        type="button"
        className={`rail-row${sel ? ' rail-row--on' : ''}${r.indent ? ' rail-row--indent' : ''}`}
        data-thing-id={r.thing.id}
        aria-current={sel ? 'true' : undefined}
        onClick={() => onSelect(r.thing)}
      >
        {r.tone === 'plain' && r.thing.type === 'thing' ? (
          <span className="rail-row__cube" aria-hidden="true">◆</span>
        ) : (
          <span className={`rail-dot rail-dot--${r.tone}`} aria-hidden="true" />
        )}
        <span className="rail-row__text">
          <span className="rail-row__name">{r.name}</span>
          <span className={`rail-row__sub rail-row__sub--${r.tone}`}>{r.sub}</span>
        </span>
      </button>
    );
  };

  return (
    <nav className="rail" aria-label="Everything in this room">
      <div className="rail__head">
        <div className="eyebrow">IN THIS ROOM</div>
        <label className="search">
          <span className="sr-only">Filter objects</span>
          <span aria-hidden="true" className="search__icon">⌕</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter objects or folders" />
        </label>
      </div>
      <div className="rail__list scroll" ref={listRef}>
        {shown.containers.map(row)}
        {shown.others.length > 0 && <div className="eyebrow rail__section">OTHER OBJECTS</div>}
        {shown.others.map(row)}
        <div className="eyebrow rail__section">THINGS PLACED IN ROOM</div>
        {shown.placed.map(row)}
        {placed.length === 0 && !needle && <div className="rail__none">None yet — open a Things folder and press Place in room.</div>}
        {empty && needle && <div className="rail__none">Nothing matches that filter.</div>}
      </div>
      <div className="rail__legend">
        <div><span className="rail-dot rail-dot--docs" />DOCUMENTS FOLDER</div>
        <div><span className="rail-dot rail-dot--things" />THINGS FOLDER (3D)</div>
        <div><span className="rail-dot rail-dot--unbound" />NOT CONNECTED YET</div>
      </div>
    </nav>
  );
}
