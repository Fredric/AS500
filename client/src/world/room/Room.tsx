/**
 * The room — one scene, seen through the 3D or the Plan camera.
 *
 * Everything clickable here selects through `onSelect`, the same callback the
 * left rail uses, so the two always agree. Arranging (drag to move, ↻ to
 * turn) only exists in Plan with Arrange on, where the floor is flat under the
 * pointer and a drag means exactly one thing.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { Html, OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { footprint, layoutThings, quarterTurn, quarterTurnAbout, ROOM_H, ROOM_W, type Placed } from '../layout';
import { containerTone, isContainer, type Me, type Presence, type ResolvedThing } from '../types';
import CameraRig, { type CameraTarget } from './CameraRig';
import FurnitureMesh, { drawersOf } from './FurnitureMesh';
import PlacedThingMesh from './PlacedThingMesh';
import { heightOf } from './furniture';
import { ACTOR_COLOR, FLOOR, FOOTPRINT_COLOR, GRID, TONE_TEXT, WALL } from './palette';

/** Pointer travel (room units) before a press becomes a drag rather than a click. */
const DRAG_THRESHOLD = 0.15;
/** How long an optimistic position is kept if the server never confirms it. */
const PENDING_MS = 2500;
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 1.6;

interface Override { x: number; y: number; rot?: number; w?: number; h?: number }

export interface PlacingObject { type: string; label: string }

interface Props {
  title: string;
  things: ResolvedThing[];
  actors: Presence[];
  me: Me | null;
  selectedId: number | null;
  onSelect: (thing: ResolvedThing | null) => void;
  onMoveThing: (thingId: number, x: number, y: number, rot?: number) => void;
  /** Whether this viewer may move/turn an object (server re-checks). */
  canMove: (thing: ResolvedThing) => boolean;
  /** An object waiting to be dropped by a click on the floor. */
  placing: PlacingObject | null;
  onPlace: (x: number, y: number) => void;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
const tenth = (v: number) => Math.round(v * 10) / 10;

export default function Room({
  title, things, actors, me, selectedId, onSelect, onMoveThing, canMove, placing, onPlace,
}: Props) {
  const [camera, setCamera] = useState<CameraTarget>({ plan: false, orbit: 0, zoom: 1 });
  const [arrange, setArrange] = useState(false);
  const [override, setOverride] = useState<Map<number, Override>>(new Map());
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: number; offX: number; offY: number; startX: number; startY: number; w: number; h: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  // The latest drag position, readable from the window's pointerup listener.
  const dragPos = useRef<{ x: number; y: number } | null>(null);

  const arranging = arrange && camera.plan;
  useEffect(() => { if (!placing) setGhost(null); }, [placing]);

  const placed = useMemo(
    () =>
      layoutThings(things).map((p) => {
        const o = override.get(p.thing.id);
        return o
          ? { ...p, x: o.x, y: o.y, rot: o.rot !== undefined ? quarterTurn(o.rot) : p.rot, w: o.w ?? p.w, h: o.h ?? p.h }
          : p;
      }),
    [things, override],
  );

  // Drop an optimistic position once the scene agrees with it.
  useEffect(() => {
    setOverride((prev) => {
      if (prev.size === 0) return prev;
      const next = new Map(prev);
      for (const [id, pos] of prev) {
        const t = things.find((th) => th.id === id);
        if (
          t?.transform &&
          Math.abs(t.transform.x - pos.x) < 0.05 &&
          Math.abs(t.transform.y - pos.y) < 0.05 &&
          (pos.rot === undefined || quarterTurn(t.transform.rot) === quarterTurn(pos.rot))
        ) {
          next.delete(id);
        }
      }
      return next.size === prev.size ? prev : next;
    });
  }, [things]);

  function pin(id: number, o: Override) {
    setOverride((prev) => new Map(prev).set(id, o));
    // If the server refuses, the scene never changes: fall back to where it really is.
    setTimeout(() => {
      setOverride((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    }, PENDING_MS);
  }

  function handleGrab(thing: ResolvedThing, e: ThreeEvent<PointerEvent>) {
    if (!arranging || placing || e.button !== 0) return;
    // Drawers move with their cabinet.
    const top = placed.find((p) => p.thing.id === thing.id) ?? placed.find((p) => p.thing.children.some((c) => c.id === thing.id));
    if (!top || !canMove(top.thing)) return;
    e.stopPropagation();
    drag.current = {
      id: top.thing.id, offX: e.point.x - top.x, offY: e.point.z - top.y,
      startX: e.point.x, startY: e.point.z, w: top.w, h: top.h, moved: false,
    };
  }

  function handleFloorMove(e: ThreeEvent<PointerEvent>) {
    if (placing) {
      const [w, h] = footprint(placing.type);
      setGhost({ x: tenth(clamp(e.point.x - w / 2, 0, ROOM_W - w)), y: tenth(clamp(e.point.z - h / 2, 0, ROOM_H - h)) });
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.hypot(e.point.x - d.startX, e.point.z - d.startY) < DRAG_THRESHOLD) return;
      d.moved = true;
    }
    const x = clamp(e.point.x - d.offX, 0, ROOM_W - d.w);
    const y = clamp(e.point.z - d.offY, 0, ROOM_H - d.h);
    dragPos.current = { x, y };
    setOverride((prev) => new Map(prev).set(d.id, { x, y }));
  }

  // Ending a drag anywhere — even off the canvas — saves it.
  useEffect(() => {
    function up() {
      const d = drag.current;
      const pos = dragPos.current;
      drag.current = null;
      dragPos.current = null;
      if (!d || !d.moved || !pos) return;
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 0);
      const cur = placed.find((q) => q.thing.id === d.id);
      const x = tenth(pos.x);
      const y = tenth(pos.y);
      pin(d.id, { x, y, rot: cur?.rot });
      onMoveThing(d.id, x, y, cur?.rot);
    }
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  });

  // Quarter-turn clockwise about the centre, then save x/y/rot together.
  function rotate(p: Placed) {
    const t = quarterTurnAbout(p);
    pin(p.thing.id, t);
    onMoveThing(p.thing.id, t.x, t.y, t.rot);
  }

  function pick(thing: ResolvedThing) {
    if (justDragged.current || placing) return;
    onSelect(thing);
  }

  function floorClick(e: ThreeEvent<MouseEvent>) {
    if (justDragged.current) return;
    if (placing) {
      const [w, h] = footprint(placing.type);
      onPlace(tenth(clamp(e.point.x - w / 2, 0, ROOM_W - w)), tenth(clamp(e.point.z - h / 2, 0, ROOM_H - h)));
      return;
    }
    onSelect(null);
  }

  const selectedPlaced =
    placed.find((p) => p.thing.id === selectedId) ??
    placed.find((p) => p.thing.children.some((c) => c.id === selectedId)) ??
    null;

  const connected = countConnected(things);
  const out = things.filter((t) => t.type === 'thing').length;

  return (
    <main className="room">
      <div className="room__bar">
        <div className="room__title">{title}</div>
        <div className="room__stats">{connected} CONNECTED · {out} THINGS OUT</div>
        <div className="room__spacer" />
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={!camera.plan} className="seg__opt" onClick={() => setCamera((c) => ({ ...c, plan: false }))}>3D</button>
          <button type="button" aria-pressed={camera.plan} className="seg__opt" onClick={() => setCamera((c) => ({ ...c, plan: true }))}>PLAN</button>
        </div>
        {camera.plan ? (
          <button type="button" className={`tb tb--text${arrange ? ' tb--on' : ''}`} aria-pressed={arrange} onClick={() => setArrange((a) => !a)}>
            Arrange
          </button>
        ) : (
          <>
            <button type="button" className="tb" aria-label="Orbit left" onClick={() => setCamera((c) => ({ ...c, orbit: c.orbit - 1 }))}>⟲</button>
            <button type="button" className="tb" aria-label="Orbit right" onClick={() => setCamera((c) => ({ ...c, orbit: c.orbit + 1 }))}>⟳</button>
          </>
        )}
        <button type="button" className="tb" aria-label="Zoom out" disabled={camera.zoom <= ZOOM_MIN} onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(ZOOM_MIN, +(c.zoom - 0.15).toFixed(2)) }))}>−</button>
        <button type="button" className="tb" aria-label="Zoom in" disabled={camera.zoom >= ZOOM_MAX} onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(ZOOM_MAX, +(c.zoom + 0.15).toFixed(2)) }))}>+</button>
      </div>

      <div className={`room__canvas${arranging ? ' room__canvas--arrange' : ''}${placing ? ' room__canvas--placing' : ''}`}>
        <Canvas shadows dpr={[1, 2]} onPointerMissed={() => !placing && onSelect(null)}>
          <OrthographicCamera makeDefault near={0.1} far={200} />
          <CameraRig target={camera} />
          <ambientLight intensity={0.85} />
          <hemisphereLight args={['#d7f5e2', '#0b120e', 0.35]} />
          <directionalLight
            position={[ROOM_W * 0.2, 30, ROOM_H * 0.1]}
            intensity={1.1}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-camera-left={-20}
            shadow-camera-right={20}
            shadow-camera-top={20}
            shadow-camera-bottom={-20}
          />

          <Floor onMove={handleFloorMove} onClick={floorClick} />

          {placed.map((p) =>
            p.thing.type === 'thing' ? (
              <PlacedThingMesh key={p.thing.id} placed={p} selected={p.thing.id === selectedId} onPick={pick} onGrab={handleGrab} />
            ) : (
              <FurnitureMesh key={p.thing.id} placed={p} selectedId={selectedId} onPick={pick} onGrab={handleGrab} />
            ),
          )}

          {selectedPlaced && <FootprintOutline p={selectedPlaced} />}

          {placed.map((p) => (
            <Label key={`l${p.thing.id}`} p={p} selectedId={selectedId} onSelect={pick} />
          ))}

          {arranging && selectedPlaced && canMove(selectedPlaced.thing) && (
            <Html position={[selectedPlaced.x + selectedPlaced.w, 0.1, selectedPlaced.y]} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
              <button
                type="button"
                className="rotate-handle"
                aria-label={`Turn ${selectedPlaced.thing.label} 90°`}
                style={{ pointerEvents: 'auto' }}
                onClick={() => rotate(selectedPlaced)}
              >
                ↻
              </button>
            </Html>
          )}

          {ghost && placing && <Ghost x={ghost.x} y={ghost.y} type={placing.type} />}

          <Actors actors={actors} me={me} placed={placed} />
        </Canvas>
      </div>

      <div className="room__hint">
        {placing ? (
          <span>CLICK THE FLOOR TO PUT DOWN {placing.label.toUpperCase()} · ESC TO CANCEL</span>
        ) : arranging ? (
          selectedPlaced ? (
            <span className="room__readout">
              {selectedPlaced.thing.label.toUpperCase()} · X {selectedPlaced.x.toFixed(1)} · Y {selectedPlaced.y.toFixed(1)} · ROT {selectedPlaced.rot}°
              {!canMove(selectedPlaced.thing) && ' · NOT YOURS TO MOVE'}
            </span>
          ) : (
            <span>DRAG TO MOVE · SELECT, THEN ↻ TO TURN</span>
          )
        ) : (
          <>
            <span>CLICK ANY DESK, DRAWER OR BOX TO OPEN IT</span>
            <span className="room__dot">·</span>
            <span>THINGS YOU PLACE APPEAR HERE IN 3D</span>
          </>
        )}
      </div>
    </main>
  );
}

function countConnected(things: ResolvedThing[]): number {
  let n = 0;
  const walk = (list: ResolvedThing[]) => {
    for (const t of list) {
      if (isContainer(t) && t.binding?.kind === 'crud') n += 1;
      walk(t.children);
    }
  };
  walk(things);
  return n;
}

function Floor({ onMove, onClick }: { onMove: (e: ThreeEvent<PointerEvent>) => void; onClick: (e: ThreeEvent<MouseEvent>) => void }) {
  const lines = useMemo(() => {
    const pts: number[] = [];
    for (let x = 0; x <= ROOM_W; x += 1) pts.push(x, 0.002, 0, x, 0.002, ROOM_H);
    for (let z = 0; z <= ROOM_H; z += 1) pts.push(0, 0.002, z, ROOM_W, 0.002, z);
    return new Float32Array(pts);
  }, []);
  return (
    <group>
      {/* A generous catch plane, so dragging past the wall still tracks. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROOM_W / 2, -0.01, ROOM_H / 2]} onPointerMove={onMove}>
        <planeGeometry args={[ROOM_W * 4, ROOM_H * 4]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[ROOM_W / 2, 0, ROOM_H / 2]} receiveShadow onClick={onClick}>
        <planeGeometry args={[ROOM_W, ROOM_H]} />
        <meshStandardMaterial color={FLOOR} roughness={1} />
      </mesh>
      <lineSegments raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={GRID} />
      </lineSegments>
      {/* Low walls along the room's edge. */}
      {[
        [ROOM_W / 2, -0.05, ROOM_W + 0.1, 0.1],
        [ROOM_W / 2, ROOM_H + 0.05, ROOM_W + 0.1, 0.1],
        [-0.05, ROOM_H / 2, 0.1, ROOM_H],
        [ROOM_W + 0.05, ROOM_H / 2, 0.1, ROOM_H],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.15, z]} raycast={() => null}>
          <boxGeometry args={[w, 0.3, d]} />
          <meshStandardMaterial color={WALL} emissive="#57e389" emissiveIntensity={0.08} />
        </mesh>
      ))}
    </group>
  );
}

function FootprintOutline({ p }: { p: Placed }) {
  const line = useMemo(() => {
    const m = 0.12;
    const [x0, z0, x1, z1] = [p.x - m, p.y - m, p.x + p.w + m, p.y + p.h + m];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([x0, 0.02, z0, x1, 0.02, z0, x1, 0.02, z1, x0, 0.02, z1, x0, 0.02, z0]), 3),
    );
    const l = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: FOOTPRINT_COLOR }));
    l.raycast = () => {};
    return l;
  }, [p.x, p.y, p.w, p.h]);
  useEffect(() => () => {
    line.geometry.dispose();
    (line.material as THREE.Material).dispose();
  }, [line]);
  return <primitive object={line} />;
}

function Ghost({ x, y, type }: { x: number; y: number; type: string }) {
  const [w, h] = footprint(type);
  return (
    <mesh position={[x + w / 2, 0.3, y + h / 2]} raycast={() => null}>
      <boxGeometry args={[w, 0.6, h]} />
      <meshBasicMaterial color={FOOTPRINT_COLOR} transparent opacity={0.25} depthWrite={false} />
    </mesh>
  );
}

/** A floating name tag: containers and cabinets always, anything else when selected. */
function Label({ p, selectedId, onSelect }: { p: Placed; selectedId: number | null; onSelect: (t: ResolvedThing) => void }) {
  const t = p.thing;
  const drawers = drawersOf(t);
  const openDrawer = drawers.find((d) => d.id === selectedId) ?? null;
  const selected = t.id === selectedId || openDrawer !== null;
  const container = isContainer(t);
  const holder = drawers.length > 0;
  if (!container && !holder && !selected) return null;

  let count: string | null = null;
  let tone = 'other';
  let dashed = false;
  if (holder) {
    count = String(drawers.length);
  } else if (container) {
    const ct = containerTone(t);
    tone = ct;
    if (ct === 'unbound') { count = '+ connect'; dashed = true; }
    else if (ct === 'docs' || ct === 'things') count = String(t.contents?.count ?? 0);
  } else if (t.type === 'thing') {
    count = '3D';
  }

  const name = openDrawer ? `${t.label} › ${openDrawer.label}` : t.label;
  const color = TONE_TEXT[tone as keyof typeof TONE_TEXT] ?? TONE_TEXT.other;

  return (
    <Html
      position={[p.x + p.w / 2, heightOf(t.type) + 0.35, p.y + p.h / 2]}
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <button
        type="button"
        className={`tag${selected ? ' tag--on' : ''}${dashed ? ' tag--dashed' : ''}`}
        style={{ ['--tone' as string]: color, pointerEvents: 'auto' }}
        onClick={() => onSelect(openDrawer ?? t)}
      >
        {name}
        {count !== null && <span className="tag__count">{count}</span>}
      </button>
    </Html>
  );
}

/** Other people: a disc where they are working (at the object they opened), else where they stand. */
function Actors({ actors, me, placed }: { actors: Presence[]; me: Me | null; placed: Placed[] }) {
  const others = actors.filter((a) => !(me && a.kind === 'human' && a.actorId === me.userId));
  return (
    <>
      {others.map((a, i) => {
        const at = a.atThingId != null
          ? placed.find((p) => p.thing.id === a.atThingId || p.thing.children.some((c) => c.id === a.atThingId))
          : null;
        const x = at ? at.x + at.w / 2 + 0.6 * ((i % 3) - 1) : a.pose.x;
        const z = at ? at.y + at.h + 0.6 : a.pose.y;
        const color = ACTOR_COLOR[a.kind] ?? ACTOR_COLOR.human;
        return (
          <group key={`${a.kind}-${a.actorId}-${a.since}`} position={[clamp(x, 0.3, ROOM_W - 0.3), 0, clamp(z, 0.3, ROOM_H - 0.3)]}>
            <mesh position={[0, 0.06, 0]} raycast={() => null}>
              <cylinderGeometry args={[0.32, 0.32, 0.12, 24]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
            </mesh>
            <Html position={[0, 0.5, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
              <span className="actor-tag" style={{ ['--tone' as string]: color }}>{a.username}</span>
            </Html>
          </group>
        );
      })}
    </>
  );
}
