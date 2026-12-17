/**
 * The room's colours — the 3D mirror of `world.css`'s tokens. Three has no
 * CSS access, so the meaning-bearing colours live here and in the stylesheet:
 * amber = documents, green = things, dashed grey = not connected.
 */

import type { ContainerTone } from '../types';

export interface Swatch {
  /** Top face / main colour. */
  top: string;
  /** Side faces (a touch darker; used for small parts). */
  side: string;
  edge: string;
  dashed?: boolean;
  /** 0..1 — unconnected containers are a translucent ghost. */
  opacity?: number;
}

export const SWATCH: Record<ContainerTone | 'neutral' | 'dark' | 'selected', Swatch> = {
  docs: { top: '#6b5120', side: '#4a3814', edge: '#f5b942' },
  things: { top: '#1d5c3d', side: '#14432c', edge: '#57e389' },
  unbound: { top: '#8aa092', side: '#8aa092', edge: '#8aa092', dashed: true, opacity: 0.12 },
  denied: { top: '#2f3532', side: '#262b28', edge: '#56645b' },
  other: { top: '#3a423d', side: '#2b322e', edge: '#56645b' },
  neutral: { top: '#3a423d', side: '#2b322e', edge: '#56645b' },
  dark: { top: '#1f2421', side: '#181c1a', edge: '#0a0d0b' },
  selected: { top: '#ffd479', side: '#ffd479', edge: '#ffd479' },
};

/** Edge colour for whatever is selected. */
export const SELECTED_EDGE = '#ffd479';
export const FOOTPRINT_COLOR = '#f5b942';

export const FLOOR = '#0b120e';
export const GRID = '#163222';
export const WALL = '#0f1a14';

export const NOTE_FILL: Record<string, string> = {
  yellow: '#c9a04a',
  pink: '#b4708f',
  blue: '#5c7fb3',
  green: '#3f9b6a',
};

export const BOOK_COLORS = ['#7c8fb3', '#b4553f', '#c9a04a', '#3f9b6a', '#e9dfc7', '#5c6f8f'];

export const ACTOR_COLOR: Record<string, string> = {
  human: '#7cc4ff',
  agent: '#f5b942',
  mobile: '#57e389',
};

/** Label chip text/border colour per tone — matches the left rail's dots. */
export const TONE_TEXT: Record<ContainerTone, string> = {
  docs: '#f5b942',
  things: '#57e389',
  unbound: '#8aa092',
  denied: '#8aa092',
  other: '#a9bdb1',
};
