/**
 * Virtual office — the single page of AS500.
 *
 * One room, two camera views (3D and Plan), between a left rail that lists
 * everything in the room and a right panel that browses whatever is
 * selected. The room, the rail and the panel share ONE selection, held here.
 *
 * The green-screen terminal is mounted inside the world in two roles:
 *   1. the login gate — full screen until the user is authenticated;
 *   2. the workstation modal — opened by a workstation or the Terminal button.
 * It is mounted once and never unmounted, so its WebSocket session and current
 * screen survive being hidden and reshown.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Terminal from '../components/Terminal';
import Room, { type PlacingObject } from './room/Room';
import { drawersOf } from './room/FurnitureMesh';
import RoomRail from './rail/RoomRail';
import RightPanel from './panel/RightPanel';
import FolderBrowser from './panel/FolderBrowser';
import FolderConnect from './panel/FolderConnect';
import ThingDetail from './panel/ThingDetail';
import ObjectPanel from './panel/ObjectPanel';
import AddObjectDialog, { type NewObject } from './panel/AddObjectDialog';
import { findThing, useWorldSocket, worldApiUrl } from './useWorldSocket';
import { bindKey, useFolderPaths, type Crumb } from './useFolderPaths';
import { freeSpot, layoutThings, quarterTurnAbout } from './layout';
import { isContainer, type ResolvedThing, type WorldSpace } from './types';

/** `?space=main_office` overrides; otherwise the first space is entered. */
function requestedSpace(): string | null {
  return new URLSearchParams(window.location.search).get('space');
}

interface TerminalStatus {
  authenticated: boolean;
  screenId: string;
  connected: boolean;
}

/** Every thing in the room, drawers included. */
function flatten(things: ResolvedThing[]): ResolvedThing[] {
  return things.flatMap((t) => [t, ...flatten(t.children)]);
}

export default function App() {
  const [spaces, setSpaces] = useState<WorldSpace[]>([]);
  const [spacesError, setSpacesError] = useState<string | null>(null);
  const [spacesLoaded, setSpacesLoaded] = useState(false);

  // Auth state is driven entirely by the embedded terminal, which resumes any
  // existing session from its cookie on mount.
  const [term, setTerm] = useState<TerminalStatus>({ authenticated: false, screenId: '', connected: false });
  const authed = term.authenticated;
  const [terminalOpen, setTerminalOpen] = useState(false);
  const handleStatus = useCallback((s: TerminalStatus) => setTerm(s), []);

  const world = useWorldSocket(requestedSpace(), authed);
  const {
    connected, error, scene, actors, folders, errorSeq, me,
    enterSpace, openThing, browseFolder, createThing, placeThing, updateThing, removeThing, clearError,
    setNote, moveThing,
  } = world;
  const paths = useFolderPaths(me?.userId ?? null);

  // The one selection. A cabinet is never selected itself: selecting it opens
  // the drawer that was open last (or the first).
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [lastDrawer, setLastDrawer] = useState<Map<number, number>>(new Map());
  const [adding, setAdding] = useState(false);
  const [placing, setPlacing] = useState<NewObject | null>(null);
  const [showNote, setShowNote] = useState<string | null>(null);

  useEffect(() => { if (!authed) setTerminalOpen(false); }, [authed]);
  useEffect(() => { if (terminalOpen) window.dispatchEvent(new Event('resize')); }, [terminalOpen]);

  // Esc minimises the workstation modal — only at the main menu / login,
  // where the terminal has nothing to back out of. Capture phase so we see it
  // before the terminal's own key handler.
  useEffect(() => {
    if (!terminalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (term.screenId === 'MAIN_MENU' || term.screenId === 'LOGIN' || term.screenId === '') {
        e.stopPropagation();
        e.preventDefault();
        setTerminalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [terminalOpen, term.screenId]);

  // Esc in the office: cancel placing, then the folder picker, then the selection.
  useEffect(() => {
    if (terminalOpen || adding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      if (placing) setPlacing(null);
      else if (picking) setPicking(false);
      else setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [terminalOpen, adding, placing, picking]);

  // The space list comes over HTTP: it is needed to pick a room before
  // entering one. Retries until it succeeds, and waits for a token.
  useEffect(() => {
    if (!authed || !world.authed) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    function load() {
      const url = worldApiUrl('/api/spaces');
      if (!url) {
        retry = setTimeout(load, 2000);
        return;
      }
      fetch(url)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((body: { spaces: WorldSpace[] }) => {
          if (cancelled) return;
          setSpaces(body.spaces);
          setSpacesLoaded(true);
          setSpacesError(null);
          if (!requestedSpace() && body.spaces.length > 0) enterSpace(body.spaces[0].key);
        })
        .catch((err: Error) => {
          if (cancelled) return;
          setSpacesError(err.message);
          retry = setTimeout(load, 5000);
        });
    }
    load();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [authed, world.authed, enterSpace]);

  const things = useMemo(() => scene?.things ?? [], [scene]);
  const all = useMemo(() => flatten(things), [things]);
  const selected = selectedId != null ? findThing(things, selectedId) : null;
  const holder = selected?.parentThingId != null && selected.type === 'drawer'
    ? all.find((t) => t.id === selected.parentThingId) ?? null
    : null;
  // What the panel's rename/remove act on: a drawer is managed through its cabinet.
  const managed = holder ?? selected;

  // An object removed under us (by anyone) clears the selection.
  useEffect(() => {
    if (selectedId != null && scene && !findThing(scene.things, selectedId)) setSelectedId(null);
  }, [scene, selectedId]);

  const placedByRecord = useMemo(() => {
    const m = new Map<number, ResolvedThing>();
    for (const t of things) {
      if (t.type === 'thing' && t.binding?.kind === 'record' && t.binding.configId === 'my_things') {
        m.set(Number(t.binding.recordId), t);
      }
    }
    return m;
  }, [things]);

  const canMove = useCallback(
    (t: ResolvedThing) => Boolean(me && (me.isAdmin || t.ownerUserId === null || t.ownerUserId === me.userId)),
    [me],
  );
  const canRebind = (t: ResolvedThing) => Boolean(me && (me.isAdmin || t.ownerUserId === me.userId));

  const select = useCallback((thing: ResolvedThing | null) => {
    setPicking(false);
    setShowNote(null);
    clearError();
    if (!thing) {
      setSelectedId(null);
      return;
    }
    if (thing.binding?.kind === 'workstation') setTerminalOpen(true);
    const drawers = drawersOf(thing);
    let target = thing;
    if (drawers.length > 0) {
      const remembered = drawers.find((d) => d.id === lastDrawer.get(thing.id));
      target = remembered ?? drawers[0];
    }
    if (target.type === 'drawer' && target.parentThingId != null) {
      const parent = target.parentThingId;
      setLastDrawer((prev) => (prev.get(parent) === target.id ? prev : new Map(prev).set(parent, target.id)));
    }
    setSelectedId(target.id);
    // Tells everyone else in the room where this viewer is working.
    openThing(target.id);
  }, [lastDrawer, openThing, clearError]);

  function enterDoor(spaceKey: string) {
    setSelectedId(null);
    setPlacing(null);
    enterSpace(spaceKey);
  }

  function place(x: number, y: number) {
    if (!placing) return;
    createThing({ ...placing, x, y });
    setPlacing(null);
  }

  function placeRecord(recordId: number) {
    const spot = freeSpot('thing', layoutThings(things));
    placeThing(recordId, spot.x, spot.y);
  }

  function turn(thing: ResolvedThing) {
    const p = layoutThings(things).find((q) => q.thing.id === thing.id);
    if (!p) return;
    const t = quarterTurnAbout(p);
    moveThing(thing.id, t.x, t.y, t.rot);
  }

  // "Show in its folder": the container in this room that opens the thing's
  // folder or the nearest folder above it, opened at the thing's folder.
  function showInFolder(thing: ResolvedThing) {
    const m = thing.model;
    if (!m) return;
    const trailIds = m.folderTrail.map((f) => f.id);
    let best: { c: ResolvedThing; depth: number } | null = null;
    for (const c of all) {
      if (!isContainer(c) || c.folder?.source !== 'my_things') continue;
      const depth = c.folder.folderId === null ? 0 : trailIds.indexOf(c.folder.folderId) + 1;
      if (c.folder.folderId !== null && depth === 0) continue;
      if (!best || depth > best.depth) best = { c, depth };
    }
    if (!best) {
      setShowNote(`No container in this room opens ${m.folderTrail[m.folderTrail.length - 1]?.name ?? 'My Things'}.`);
      return;
    }
    const below: Crumb[] = m.folderTrail.slice(best.depth);
    paths.set(best.c.id, bindKey('my_things', best.c.folder!.folderId), below);
    select(best.c);
  }

  // Terminal layer — always mounted.
  const terminalLayer = (
    <div className={!authed ? 'term-layer term-layer--full' : 'term-layer term-layer--modal'} hidden={authed && !terminalOpen}>
      {authed && terminalOpen && (
        <div className="term-layer__bar">
          <span>AS500 terminal — workstation</span>
          <button type="button" onClick={() => setTerminalOpen(false)}>✕ Close (Esc at menu)</button>
        </div>
      )}
      <div className="app">
        <Terminal onStatus={handleStatus} visible={!authed || terminalOpen} />
      </div>
    </div>
  );

  const folder = selected?.folder ?? null;
  const trailKey = folder ? bindKey(folder.source, folder.folderId) : '';
  const trail = selected && folder ? paths.get(selected.id, trailKey) : [];
  const setTrail = useCallback(
    (next: Crumb[]) => { if (selected && folder) paths.set(selected.id, trailKey, next); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected?.id, trailKey, paths.set],
  );

  const placingObject: PlacingObject | null = placing ? { type: placing.thingType, label: placing.label } : null;
  const banner = error ?? spacesError;

  return (
    <>
      {authed && (
        <div className="shell">
          <header className="topbar">
            <div className="brand">
              <span className="brand__mark" aria-hidden="true">⬡</span>
              <span className="brand__name">AS500</span>
              <span className="brand__sub">VIRTUAL OFFICE</span>
            </div>
            <label className="space-pick">
              <span className="sr-only">Space</span>
              <select value={scene?.space.key ?? ''} onChange={(e) => enterSpace(e.target.value)} disabled={spaces.length === 0}>
                {spaces.length === 0 && <option value="">(no spaces yet)</option>}
                {spaces.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
              </select>
            </label>
            <div className="topbar__spacer" />
            <button type="button" className="btn btn--plain" onClick={() => { clearError(); setAdding(true); }} disabled={!scene}>+ Add object</button>
            <button type="button" className="btn btn--plain" onClick={() => setTerminalOpen(true)}>Terminal</button>
            <div className={`live${connected ? '' : ' live--off'}`} title={actors.map((a) => a.username).join(', ')}>
              <span className="live__dot" />
              {connected ? `LIVE · ${actors.length} HERE` : 'RECONNECTING'}
            </div>
            <div className="avatar" role="img" aria-label={me?.username ?? 'You'}>{(me?.username ?? '?').charAt(0)}</div>
          </header>

          {banner && (
            <div className="toast" role="alert">
              <span>{banner}</span>
              {error && <button type="button" onClick={clearError} aria-label="Dismiss">×</button>}
            </div>
          )}
          {spacesLoaded && spaces.length === 0 && (
            <div className="toast toast--hint">
              No spaces yet. In the terminal: MAIN MENU → Virtual Office → Spaces, press F6 to create one.
            </div>
          )}

          <div className="columns">
            <RoomRail things={things} selectedId={selectedId} onSelect={select} />

            {scene ? (
              <Room
                title={scene.space.name}
                things={things}
                actors={actors}
                me={me}
                selectedId={selectedId}
                onSelect={select}
                onMoveThing={moveThing}
                canMove={canMove}
                placing={placingObject}
                onPlace={place}
              />
            ) : (
              <main className="room room--empty"><p>Entering…</p></main>
            )}

            <RightPanel
              selected={selected}
              holder={holder}
              picking={picking}
              canRebind={selected ? canRebind(selected) : false}
              canEdit={managed ? canMove(managed) : false}
              onRebind={() => setPicking(true)}
              onSelect={select}
              onRename={(label) => managed && updateThing(managed.id, { label })}
              onRemove={() => { if (managed) { removeThing(managed.id); setSelectedId(null); } }}
              connect={selected && (
                <div className="detail scroll">
                  <FolderConnect
                    key={selected.id}
                    title={`What should ${selected.type === 'drawer' ? selected.label.toLowerCase() : selected.label} open?`}
                    initialSource={selected.folder?.source ?? null}
                    folders={folders}
                    onBrowse={browseFolder}
                    onConnect={(source, folderId) => { updateThing(selected.id, { source, folderId }); setPicking(false); }}
                    onCancel={picking ? () => setPicking(false) : undefined}
                  />
                </div>
              )}
              browser={selected && folder && (
                <FolderBrowser
                  key={`${selected.id}:${trailKey}`}
                  folder={folder}
                  trail={trail}
                  setTrail={setTrail}
                  folders={folders}
                  errorSeq={errorSeq}
                  onBrowse={browseFolder}
                  placedByRecord={placedByRecord}
                  onPlace={placeRecord}
                  onShowPlaced={select}
                />
              )}
              detail={selected && (
                <ThingDetail
                  key={selected.id}
                  thing={selected}
                  canChange={canMove(selected)}
                  onTurn={() => turn(selected)}
                  onShowInFolder={() => showInFolder(selected)}
                  onPutBack={() => { removeThing(selected.id); setSelectedId(null); }}
                  showNote={showNote}
                />
              )}
              object={selected && (
                <ObjectPanel
                  key={selected.id}
                  thing={selected}
                  canEdit={canMove(selected)}
                  canRebind={canRebind(selected)}
                  onRebind={() => setPicking(true)}
                  onSelect={select}
                  onSetNote={setNote}
                  onEnterDoor={enterDoor}
                  onOpenTerminal={() => setTerminalOpen(true)}
                  onRename={(label) => updateThing(selected.id, { label })}
                  onRemove={() => { removeThing(selected.id); setSelectedId(null); }}
                />
              )}
            />
          </div>

          {adding && (
            <AddObjectDialog
              folders={folders}
              onBrowse={browseFolder}
              onPlace={(obj) => { setAdding(false); setPlacing(obj); }}
              onCancel={() => { setAdding(false); clearError(); }}
            />
          )}
        </div>
      )}

      {terminalLayer}
    </>
  );
}
