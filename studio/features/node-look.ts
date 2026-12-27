// How a node, a note or a layer looks wherever it is listed (VeReach, 2026-12-14: one look for each kind, so a node in
// the graph view and its row in the layer list or the properties panel are found by the same mark): an icon per kind,
// and the colour label of what it gives out (a Path teal, a Vector amber, a picture green, particles pink), the colour
// of its box's header in the graph and of its icon in a row. Notes, sections and markers have their own icon and no
// colour. Pure.
import { isEffect, isPath, isPoints } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { outType, type PortType } from './graph-model.ts';

/** The colour label of each type a node gives out: its header in the graph, its wires, its icon in a row. */
/** The colour labels used here: a subset of ui/labels.ts's, named here so this file stays free of the UI (node tests
 * load it). */
type Label = 'teal' | 'amber' | 'green' | 'pink' | 'red';
export const TYPE_LABEL: Record<PortType, Label> = { Path: 'teal', Vector: 'amber', Pixel: 'green', Points: 'pink' };

export const cameraMark = { icon: 'movie-camera', label: 'red', tone: 'label-red' } as const;

const ICON = {
  Layer: 'layers',
  Group: 'folder',
  Note: 'sticky-note',
  Section: 'frame',
  Marker: 'bookmark',
  Rect: 'square',
  Ellipse: 'circle',
  Star: 'star',
  Polygon: 'hexagon',
  Path: 'spline',
  Text: 'type',
  Image: 'image',
  Video: 'video',
  Audio: 'audio-lines',
  Html: 'globe',
  // a camera and a null (docs/decisions/camera.md): every list, menu and tab that shows one takes its icon from here
  Camera: cameraMark.icon,
  Null: 'crosshair',
  Union: 'combine',
  Subtract: 'combine',
  Intersect: 'combine',
  Xor: 'combine',
  Morph: 'spline',
  Repeat: 'copy',
  Row: 'rows-3',
  Column: 'rows-3',
  Draw: 'layers',
  Output: 'monitor',
  Blur: 'droplet',
  Glow: 'sun',
  Shadow: 'moon',
  Grade: 'contrast',
  Displace: 'wand-sparkles',
  Emitter: 'sparkles',
  Solver: 'sparkles',
  Instances: 'sparkles',
  // a sound's effects (docs/decisions/media.md#sound-effects)
  Denoise: 'mic',
  HighPass: 'list-filter',
  LowPass: 'list-filter',
  Eq: 'sliders-horizontal',
  Compressor: 'gauge',
  Gate: 'gauge',
  DeEsser: 'list-filter',
  DeHum: 'list-filter',
  Limiter: 'gauge',
  Reverb: 'music',
  PitchShift: 'arrow-up-narrow-wide',
  RingModulator: 'bot',
  Echo: 'repeat',
  Distortion: 'zap',
} as const satisfies Record<string, string>;

/** A kind's icon: its own, else that of its family (an effect, a path operation), else a box. */
/** An icon's name, as ui/icons.ts names it. */
type IconName = (typeof ICON)[keyof typeof ICON] | 'wand-sparkles' | 'sparkles' | 'combine' | 'box';
export function nodeIcon(e: Pick<TsxEl, 'tag' | 'attrs'>): IconName {
  const own = (ICON as Record<string, IconName>)[e.tag];
  if (own) return own;
  if (isEffect(e as TsxEl)) return 'wand-sparkles';
  if (isPoints(e.tag)) return 'sparkles';
  if (isPath(e.tag)) return 'combine';
  return 'box';
}

/** The colour label a node is marked with, as its box's header has it, or null (Draw and Output, whose headers are
 * plain; a note, a section, a layer). */
export function nodeLabel(e: TsxEl): Label | null {
  if (e.tag === 'Draw' || e.tag === 'Output' || e.tag === 'Layer' || e.tag === 'Group' || e.tag === 'Note' || e.tag === 'Section' || e.tag === 'Marker')
    return null;
  if (e.tag === 'Camera') return cameraMark.label;
  const t = outType(e);
  return t ? TYPE_LABEL[t] : null;
}

/** A box's icon in a layer's graph: its node's, found in the layer. */
export const boxIcon = (layer: TsxEl, b: { id: string; tag: string }): IconName =>
  nodeIcon((b.id === layer.id && b.tag === layer.tag ? layer : layer.children.find((c) => c.id === b.id)) ?? { tag: b.tag, attrs: {} });

/** An icon in the colour of what its node gives out, or quiet (picked, marked, or no type). */
export const iconTone = (out: PortType | null | undefined, quiet = false): 'muted-foreground' | `label-${Label}` =>
  quiet || !out ? 'muted-foreground' : `label-${TYPE_LABEL[out]}`;
