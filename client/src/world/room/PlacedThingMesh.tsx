/**
 * A My Things object standing in the room: its real GLB when one has been
 * generated, its sprite on an upright card while there is none (or the model
 * cannot be loaded), and a plain block when the viewer may not see it — the
 * room's "visible but closed" rule.
 */

import { Suspense } from 'react';
import { Billboard, useTexture } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import type { Placed } from '../layout';
import type { ResolvedThing } from '../types';
import { worldApiUrl } from '../useWorldSocket';
import GlbModel, { meshUrl } from './GlbModel';
import { SELECTED_EDGE, SWATCH } from './palette';

interface Props {
  placed: Placed;
  selected: boolean;
  onPick: (thing: ResolvedThing, e: ThreeEvent<MouseEvent>) => void;
  onGrab: (thing: ResolvedThing, e: ThreeEvent<PointerEvent>) => void;
}

/** How big a thing stands in the room, in room units. */
export const THING_SIZE = 1.25;

export function Block({ size, selected = false }: { size: number; selected?: boolean }) {
  return (
    <mesh position={[0, size * 0.3, 0]} castShadow>
      <boxGeometry args={[size * 0.6, size * 0.6, size * 0.6]} />
      <meshStandardMaterial color={selected ? SELECTED_EDGE : SWATCH.denied.top} roughness={0.9} />
    </mesh>
  );
}

function SpriteImage({ url, size }: { url: string; size: number }) {
  const texture = useTexture(url);
  const aspect = texture.image && texture.image.height ? texture.image.width / texture.image.height : 1;
  const h = size;
  const w = Math.min(size * 1.4, h * aspect);
  return (
    <Billboard position={[0, h / 2, 0]}>
      <mesh>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={texture} transparent alphaTest={0.05} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

/** A thing's sprite on an upright card, falling back to a block. */
export function SpriteCard({ spriteUrl, size }: { spriteUrl: string | null; size: number }) {
  const url = spriteUrl ? worldApiUrl(spriteUrl) : null;
  if (!url) return <Block size={size} />;
  return (
    <Suspense fallback={<Block size={size} />}>
      <SpriteImage url={url} size={size} />
    </Suspense>
  );
}

export default function PlacedThingMesh({ placed, selected, onPick, onGrab }: Props) {
  const { thing, x, y, w, h, rot } = placed;
  const model = thing.model;
  const url = model?.hasMesh ? meshUrl(model.recordId, model.meshVersion) : null;
  const card = <SpriteCard spriteUrl={thing.sprite?.url ?? null} size={THING_SIZE} />;

  return (
    <group
      position={[x + w / 2, 0, y + h / 2]}
      rotation={[0, (-rot * Math.PI) / 180, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onPick(thing, e);
      }}
      onPointerDown={(e) => onGrab(thing, e)}
    >
      {/* An invisible footprint so a sparse model is still easy to click. */}
      <mesh position={[0, 0.4, 0]}>
        <boxGeometry args={[w * 0.9, 0.8, h * 0.9]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {thing.access !== 'ok' ? (
        <Block size={THING_SIZE} selected={selected} />
      ) : url ? (
        <GlbModel url={url} size={THING_SIZE} fallback={card} />
      ) : (
        card
      )}
    </group>
  );
}
