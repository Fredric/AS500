/**
 * A My Things GLB, normalised to a given size and seated on the floor at the
 * origin. Shared by the room and the folder previews. Models are TRELLIS.2
 * output of arbitrary scale and offset, so every instance is measured and
 * fitted rather than trusted.
 */

import { Component, Suspense, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { worldApiUrl } from '../useWorldSocket';

/** The world server's model route, with token and cache-busting version. */
export function meshUrl(recordId: number, version: string | null | undefined): string | null {
  const base = worldApiUrl(`/api/things/${recordId}/mesh`);
  if (!base) return null;
  return version ? `${base}&v=${encodeURIComponent(version)}` : base;
}

function Fitted({ url, size }: { url: string; size: number }) {
  // No Draco: the generator writes plain GLBs, and the decoder would be
  // fetched from a third-party CDN.
  const { scene } = useGLTF(url, false);
  const object = useMemo(() => {
    const model = scene.clone(true);
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const dims = box.getSize(new THREE.Vector3());
    const k = size / Math.max(dims.x, dims.y, dims.z, 1e-6);
    model.scale.multiplyScalar(k);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
    const centre = box.getCenter(new THREE.Vector3());
    model.position.x -= centre.x;
    model.position.z -= centre.z;
    model.position.y -= box.min.y;
    return model;
  }, [scene, size]);
  return <primitive object={object} />;
}

class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode; resetKey: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The model, or `fallback` while it loads and if it cannot be loaded. */
export default function GlbModel({ url, size, fallback }: { url: string; size: number; fallback: ReactNode }) {
  return (
    <ModelBoundary fallback={fallback} resetKey={url}>
      <Suspense fallback={fallback}>
        <Fitted url={url} size={size} />
      </Suspense>
    </ModelBoundary>
  );
}
