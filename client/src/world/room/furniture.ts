/**
 * Furniture as box assemblies, ported from the prototype's part lists.
 *
 * Coordinates are room units in the object's own, unrotated frame: x across
 * its width, z across its depth with the FRONT at z = depth (rot 0 faces
 * south), y up from the floor. `fill` is a palette key ('T' = the container's
 * binding tint) or a literal colour.
 */

import { BOOK_COLORS } from './palette';

export interface Part {
  x: number;
  z: number;
  y: number;
  w: number;
  d: number;
  h: number;
  fill: 'T' | 'neutral' | 'dark' | string;
}

const p = (x: number, z: number, y: number, w: number, d: number, h: number, fill: Part['fill']): Part =>
  ({ x, z, y, w, d, h, fill });

function legs(w: number, d: number, h: number, inset: number, size: number, fill: Part['fill']): Part[] {
  return [
    p(inset, inset, 0, size, size, h, fill),
    p(w - inset - size, inset, 0, size, size, h, fill),
    p(inset, d - inset - size, 0, size, size, h, fill),
    p(w - inset - size, d - inset - size, 0, size, size, h, fill),
  ];
}

/** Parts for a piece of furniture of footprint `w` × `d`. Cabinet drawers are drawn separately. */
export function partsFor(type: string, w: number, d: number): Part[] {
  switch (type) {
    case 'desk':
      return [
        p(0, 0, 0.72, w, d, 0.08, 'T'),
        ...legs(w * 0.7, d, 0.72, 0.06, 0.1, 'neutral'),
        // A drawer pedestal on the right.
        p(w * 0.72, 0.1, 0, w * 0.26, d - 0.2, 0.72, 'T'),
        // Monitor, stand, keyboard.
        p(w * 0.28, 0.25, 0.8, w * 0.34, 0.08, 0.62, 'dark'),
        p(w * 0.43, 0.3, 0.8, 0.12, 0.12, 0.12, 'dark'),
        p(w * 0.3, d * 0.5, 0.8, w * 0.3, 0.32, 0.04, 'neutral'),
      ];

    case 'cabinet':
      return [p(0, 0, 0, w, d * 0.8, 1.9, 'neutral')];

    case 'bookshelf': {
      const parts: Part[] = [
        p(0, 0, 0, 0.1, d, 1.9, 'T'),
        p(w - 0.1, 0, 0, 0.1, d, 1.9, 'T'),
        p(0, 0, 0, w, 0.08, 1.9, 'T'),
      ];
      const shelves = [0, 0.62, 1.24, 1.82];
      for (const y of shelves) parts.push(p(0.1, 0.08, y, w - 0.2, d - 0.08, 0.08, 'T'));
      // Decorative books on the lower three shelves.
      for (let r = 0; r < 3; r++) {
        let x = 0.16;
        for (let k = 0; x < w - 0.35; k++) {
          const bw = 0.14 + ((k + r) % 3) * 0.03;
          const bh = 0.38 + ((k * 7 + r) % 4) * 0.04;
          parts.push(p(x, 0.18, shelves[r] + 0.08, bw, d * 0.6, bh, BOOK_COLORS[(k + r) % BOOK_COLORS.length]));
          x += bw + 0.03;
        }
      }
      return parts;
    }

    case 'box':
      return [p(0.08, 0.08, 0, w - 0.16, d - 0.16, 0.9, 'T'), p(0, 0, 0.9, w, d, 0.12, 'T')];

    case 'crate':
      return [
        p(0, 0, 0, w, d, 0.62, 'T'),
        p(0, d - 0.02, 0.12, w, 0.04, 0.08, 'dark'),
        p(0, d - 0.02, 0.38, w, 0.04, 0.08, 'dark'),
      ];

    case 'workstation':
      return [
        p(0, 0, 0.72, w, d, 0.08, 'neutral'),
        ...legs(w, d, 0.72, 0.06, 0.08, 'neutral'),
        p(w * 0.2, 0.2, 0.8, w * 0.6, 0.08, 0.6, 'dark'),
      ];

    case 'rack':
      return [p(0, 0, 0, w, d, 2.0, 'dark'), p(0.1, d - 0.02, 0.2, w - 0.2, 0.04, 1.6, 'neutral')];

    case 'door':
      return [p(0, d * 0.35, 0, w, d * 0.3, 2.1, 'T')];

    case 'board':
      return [p(0, d * 0.4, 0.6, w, 0.08, 1.2, 'T'), ...legs(w, d, 0.6, 0.1, 0.08, 'neutral').slice(0, 2)];

    case 'postit':
      return [p(0.1, 0.1, 0, w - 0.2, d - 0.2, 0.04, 'T')];

    case 'plant':
      return [p(w * 0.25, d * 0.25, 0, w * 0.5, d * 0.5, 0.45, 'neutral'), p(w * 0.15, d * 0.15, 0.45, w * 0.7, d * 0.7, 0.6, '#3f9b6a')];

    default:
      return [p(0, 0, 0, w, d, heightOf(type), 'T')];
  }
}

const HEIGHT: Record<string, number> = {
  desk: 1.45,
  cabinet: 1.9,
  bookshelf: 1.9,
  box: 1.02,
  crate: 0.62,
  workstation: 1.4,
  rack: 2.0,
  door: 2.1,
  board: 1.8,
  postit: 0.05,
  plant: 1.05,
  shelf: 1.8,
  drawer: 0.9,
  album: 0.3,
  thing: 1.3,
};

/** How tall an object stands — where its label floats. */
export function heightOf(type: string): number {
  return HEIGHT[type] ?? 1;
}

/**
 * Where cabinet drawer `i` of `n` sits on the cabinet's front, in the
 * cabinet's frame. `open` slides it out.
 */
export function drawerPart(i: number, n: number, w: number, d: number, open: boolean, holder = 'cabinet'): Part {
  if (holder === 'desk') {
    // Stacked in the desk's right-hand pedestal (see partsFor('desk')).
    const slot = 0.66 / n;
    const depth = d - 0.3;
    const out = open ? d * 0.5 : 0;
    return p(w * 0.73, 0.12 + out, 0.7 - slot * (i + 1) + 0.02, w * 0.24, depth + 0.04, slot - 0.05, 'T');
  }
  const bodyD = d * 0.8;
  const slot = 1.8 / n;
  const out = open ? d * 0.55 : 0;
  return p(0.08, bodyD - bodyD * 0.85 + out, 1.9 - slot * (i + 1) + 0.05, w - 0.16, bodyD * 0.85 + 0.03, slot - 0.1, 'T');
}
