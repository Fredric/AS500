/**
 * A slowly turning 3D preview of one My Things object — its real GLB, or its
 * sprite while it has none. Browsers allow only a handful of WebGL contexts,
 * so a preview mounts its canvas only while it is on screen and only when the
 * parent lets it be `live`; otherwise it shows the sprite as a plain image.
 */

import { useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import GlbModel, { meshUrl } from '../room/GlbModel';
import { SpriteCard } from '../room/PlacedThingMesh';
import { worldApiUrl } from '../useWorldSocket';

interface Props {
  recordId: number;
  hasMesh: boolean;
  meshVersion: string | null;
  /** World-server sprite path, when there is one. */
  spriteUrl: string | null;
  label: string;
  live: boolean;
  className?: string;
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function Turntable({ children }: { children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const still = useRef(reducedMotion());
  useFrame((_, delta) => {
    if (ref.current && !still.current) ref.current.rotation.y += delta * 0.4;
  });
  return <group ref={ref} rotation={[0, Math.PI / 4, 0]}>{children}</group>;
}

export default function ThingPreview({ recordId, hasMesh, meshVersion, spriteUrl, label, live, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const url = hasMesh ? meshUrl(recordId, meshVersion) : null;
  const img = spriteUrl ? worldApiUrl(spriteUrl) : null;

  return (
    <div ref={box} className={`preview ${className ?? ''}`} role="img" aria-label={`3D preview of ${label}`}>
      {live && visible && (url || img) ? (
        <Canvas camera={{ position: [1.7, 1.25, 1.7], fov: 35 }} dpr={[1, 2]} gl={{ alpha: true }}>
          <ambientLight intensity={0.9} />
          <directionalLight position={[3, 5, 2]} intensity={1.2} />
          <group position={[0, -0.5, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
              <ringGeometry args={[0.62, 0.66, 48]} />
              <meshBasicMaterial color="#57e389" transparent opacity={0.4} />
            </mesh>
            <Turntable>
              {url ? (
                <GlbModel url={url} size={1} fallback={<SpriteCard spriteUrl={spriteUrl} size={1} />} />
              ) : (
                <SpriteCard spriteUrl={spriteUrl} size={1} />
              )}
            </Turntable>
          </group>
        </Canvas>
      ) : img ? (
        <img src={img} alt="" className="preview__img" />
      ) : (
        <div className="preview__none">No image yet</div>
      )}
    </div>
  );
}
