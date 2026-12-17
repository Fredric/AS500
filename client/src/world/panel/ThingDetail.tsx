/**
 * A My Things object standing in the room: its turning 3D preview, what it is
 * and where it lives, and the three things you can do with it — turn it, find
 * it in its folder, or put it back.
 */

import { useState } from 'react';
import { quarterTurn } from '../layout';
import type { ResolvedThing } from '../types';
import ThingPreview from './ThingPreview';

const FACING = ['South', 'West', 'North', 'East'];

function size(bytes: number | null): string {
  if (bytes == null) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  thing: ResolvedThing;
  canChange: boolean;
  onTurn: () => void;
  onShowInFolder: () => void;
  onPutBack: () => void;
  /** Set when "Show in its folder" found no container here for that folder. */
  showNote: string | null;
}

export default function ThingDetail({ thing, canChange, onTurn, onShowInFolder, onPutBack, showNote }: Props) {
  const [confirm, setConfirm] = useState(false);
  const m = thing.model;
  const rot = quarterTurn(thing.transform?.rot);
  const livesIn = m ? ['My Things', ...m.folderTrail.map((f) => f.name)].join(' / ') : '—';

  return (
    <div className="detail scroll">
      <div className="panel-head">
        <span className="eyebrow">THING IN ROOM</span>
        <span className="chip chip--things">3D</span>
      </div>
      <h1 className="panel-title">{thing.label}</h1>

      {thing.access !== 'ok' || !m ? (
        <p className="note-text">You can see this object, but it belongs to someone else&apos;s My Things.</p>
      ) : (
        <>
          <ThingPreview
            recordId={m.recordId}
            hasMesh={m.hasMesh}
            meshVersion={m.meshVersion}
            spriteUrl={thing.sprite?.url ?? null}
            label={thing.label}
            live
            className="preview--big"
          />
          <dl className="facts">
            <div><dt>FILE</dt><dd>{m.hasMesh ? 'model.glb' : thing.sprite ? 'sprite.png' : '—'}</dd></div>
            <div><dt>SIZE</dt><dd>{size(m.meshBytes)}</dd></div>
            <div><dt>LIVES IN</dt><dd className="facts--go">{livesIn}</dd></div>
            <div><dt>FACING</dt><dd>{FACING[rot / 90]}</dd></div>
          </dl>
          <div className="actions">
            <button type="button" className="btn btn--go btn--lg" disabled={!canChange} onClick={onTurn}>Turn 90°</button>
            <button type="button" className="btn btn--plain btn--lg" onClick={onShowInFolder}>Show in its folder</button>
            {!confirm ? (
              <button type="button" className="btn btn--plain btn--lg" disabled={!canChange} onClick={() => setConfirm(true)}>Put back</button>
            ) : (
              <span className="confirm">
                Take it out of the room? It stays in its folder.
                <button type="button" className="btn btn--danger" onClick={onPutBack}>Put back</button>
                <button type="button" className="btn btn--plain" onClick={() => setConfirm(false)}>Keep</button>
              </span>
            )}
          </div>
          {showNote && <p className="note-text">{showNote}</p>}
          {!canChange && <p className="note-text">Only its owner or an admin can turn or put back this thing.</p>}
        </>
      )}
    </div>
  );
}
