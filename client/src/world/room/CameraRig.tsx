/**
 * One orthographic camera, two poses. 3D tilts it and turns it in quarter
 * steps around the room; Plan points it straight down, north up. Every change
 * eases toward its target, so switching view is a camera move, never a
 * different scene.
 */

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ROOM_H, ROOM_W } from '../layout';

export interface CameraTarget {
  plan: boolean;
  /** Quarter turns from the starting diagonal. */
  orbit: number;
  zoom: number;
}

const TILT_3D = (58 * Math.PI) / 180;
/** A hair off vertical so lookAt keeps north up in Plan. */
const TILT_PLAN = 0.0001;
const DISTANCE = 60;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function CameraRig({ target }: { target: CameraTarget }) {
  const { camera, size } = useThree();
  const current = useRef({ tilt: TILT_3D, yaw: Math.PI / 4, zoom: 1, ready: false });
  const reduced = useRef(prefersReducedMotion());

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => { reduced.current = mq.matches; };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useFrame((_, delta) => {
    const goal = {
      tilt: target.plan ? TILT_PLAN : TILT_3D,
      yaw: target.plan ? 0 : Math.PI / 4 + (target.orbit * Math.PI) / 2,
      zoom: target.zoom,
    };
    const c = current.current;
    if (!c.ready || reduced.current) {
      Object.assign(c, goal, { ready: true });
    } else {
      // Critically damped-ish ease, frame-rate independent (~0.7 s to settle).
      const k = 1 - Math.exp(-delta * 7);
      c.tilt += (goal.tilt - c.tilt) * k;
      c.yaw += (goal.yaw - c.yaw) * k;
      c.zoom += (goal.zoom - c.zoom) * k;
    }

    const centre = new THREE.Vector3(ROOM_W / 2, 0, ROOM_H / 2);
    camera.position.set(
      centre.x + DISTANCE * Math.sin(c.tilt) * Math.sin(c.yaw),
      DISTANCE * Math.cos(c.tilt),
      centre.z + DISTANCE * Math.sin(c.tilt) * Math.cos(c.yaw),
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(centre);

    // Fit the room: flat in Plan, its rotated diagonal (and height) in 3D.
    const t = c.tilt / TILT_3D;
    // A 45°-turned 24×16 room projects ~28 units wide and ~17 deep at 58°.
    const spanW = ROOM_W + 1.5 + t * 5;
    const spanH = ROOM_H + 1.5 + t * 2;
    const fit = Math.min(size.width / spanW, size.height / spanH);
    const ortho = camera as THREE.OrthographicCamera;
    ortho.zoom = fit * c.zoom;
    ortho.updateProjectionMatrix();
  });

  return null;
}
