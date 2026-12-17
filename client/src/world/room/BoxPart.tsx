/**
 * One box of a piece of furniture: a solid with an outline. Unconnected
 * containers get a dashed outline and a see-through body — the 3D version of
 * the prototype's dashed CSS border.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import type { Part } from './furniture';
import type { Swatch } from './palette';

interface Props {
  part: Part;
  swatch: Swatch;
  /** A literal colour overriding the swatch fill (books, plants). */
  color?: string;
  edge: string;
  glow?: boolean;
  thingId: number;
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
}

export default function BoxPart({ part, swatch, color, edge, glow, thingId, onPointerDown, onClick }: Props) {
  const geometry = useMemo(() => new THREE.BoxGeometry(part.w, part.h, part.d), [part.w, part.h, part.d]);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry), [geometry]);
  const lineRef = useRef<THREE.LineSegments>(null);
  const dashed = Boolean(swatch.dashed) && !color;

  // Dashed lines need per-vertex distances.
  useLayoutEffect(() => {
    if (dashed) lineRef.current?.computeLineDistances();
  }, [dashed, edges]);

  useLayoutEffect(() => () => {
    geometry.dispose();
    edges.dispose();
  }, [geometry, edges]);

  const opacity = color ? 1 : swatch.opacity ?? 1;

  return (
    <group position={[part.x + part.w / 2, part.y + part.h / 2, part.z + part.d / 2]}>
      <mesh
        geometry={geometry}
        userData={{ thingId }}
        castShadow={opacity === 1}
        receiveShadow
        onPointerDown={onPointerDown}
        onClick={onClick}
      >
        <meshStandardMaterial
          color={color ?? swatch.top}
          transparent={opacity < 1}
          opacity={opacity}
          depthWrite={opacity === 1}
          roughness={0.85}
          metalness={0.05}
          emissive={glow ? '#f5b942' : '#000000'}
          emissiveIntensity={glow ? 0.18 : 0}
        />
      </mesh>
      <lineSegments ref={lineRef} geometry={edges} raycast={() => null}>
        {dashed ? (
          <lineDashedMaterial color={edge} dashSize={0.12} gapSize={0.08} />
        ) : (
          <lineBasicMaterial color={edge} transparent opacity={color ? 0.35 : 0.9} />
        )}
      </lineSegments>
    </group>
  );
}
