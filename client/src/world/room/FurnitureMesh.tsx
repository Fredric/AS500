/**
 * One piece of furniture in the room, drawn the same way for the 3D and the
 * Plan camera. Containers are tinted by what they open; a cabinet draws each
 * of its drawers as its own clickable container, and the selected drawer
 * slides out.
 */

import type { ThreeEvent } from '@react-three/fiber';
import type { Placed } from '../layout';
import { containerTone, isContainer, type ResolvedThing } from '../types';
import BoxPart from './BoxPart';
import { drawerPart, partsFor, type Part } from './furniture';
import { NOTE_FILL, SELECTED_EDGE, SWATCH, type Swatch } from './palette';

interface Props {
  placed: Placed;
  selectedId: number | null;
  onPick: (thing: ResolvedThing, e: ThreeEvent<MouseEvent>) => void;
  onGrab: (thing: ResolvedThing, e: ThreeEvent<PointerEvent>) => void;
}

/** The swatch a thing's tinted ('T') parts use. */
export function swatchFor(thing: ResolvedThing): Swatch {
  // Furniture that holds drawers is a cabinet in all but name: its drawers
  // carry the colour, the body stays neutral.
  if (thing.children.some((c) => c.type === 'drawer')) return SWATCH.neutral;
  if (isContainer(thing)) return SWATCH[containerTone(thing)];
  if (thing.type === 'postit' || thing.type === 'board') {
    const fill = NOTE_FILL[thing.note?.color ?? 'yellow'] ?? NOTE_FILL.yellow;
    return { top: fill, side: fill, edge: '#e9dfc7' };
  }
  if (thing.type === 'door') return { ...SWATCH.neutral, edge: '#57e389' };
  return SWATCH.neutral;
}

/** Cabinets — and older desks that hold real drawer objects — show their drawers. */
export function drawersOf(thing: ResolvedThing): ResolvedThing[] {
  return thing.children
    .filter((c) => c.type === 'drawer')
    .sort((a, b) => (a.slot ?? '').localeCompare(b.slot ?? '', undefined, { numeric: true }) || a.id - b.id);
}

export default function FurnitureMesh({ placed, selectedId, onPick, onGrab }: Props) {
  const { thing, x, y, w, h, rot } = placed;
  // The unrotated footprint: a quarter turn swapped w and h in the layout.
  const [fw, fd] = rot === 90 || rot === 270 ? [h, w] : [w, h];
  const own = swatchFor(thing);
  const selected = thing.id === selectedId;
  const drawers = drawersOf(thing);

  const pick = (t: ResolvedThing) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onPick(t, e);
  };
  const grab = (e: ThreeEvent<PointerEvent>) => onGrab(thing, e);

  const render = (part: Part, key: string | number, t: ResolvedThing, sw: Swatch, sel: boolean) => {
    const literal = part.fill !== 'T' && part.fill !== 'neutral' && part.fill !== 'dark' ? part.fill : undefined;
    const swatch = part.fill === 'T' ? sw : part.fill === 'dark' ? SWATCH.dark : SWATCH.neutral;
    return (
      <BoxPart
        key={key}
        part={part}
        swatch={swatch}
        color={literal}
        edge={sel ? SELECTED_EDGE : swatch.edge}
        glow={sel && part.fill === 'T'}
        thingId={t.id}
        onPointerDown={grab}
        onClick={pick(t)}
      />
    );
  };

  return (
    <group position={[x + w / 2, 0, y + h / 2]} rotation={[0, (-rot * Math.PI) / 180, 0]}>
      <group position={[-fw / 2, 0, -fd / 2]}>
        {partsFor(thing.type, fw, fd).map((part, i) => render(part, i, thing, own, selected))}
        {drawers.map((drawer, i) => {
          const open = drawer.id === selectedId;
          return render(drawerPart(i, drawers.length, fw, fd, open, thing.type), `d${drawer.id}`, drawer, swatchFor(drawer), open);
        })}
      </group>
    </group>
  );
}
