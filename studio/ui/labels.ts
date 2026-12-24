// Colour labels and composition icons (core/labels.ts, which the server checks; test/labels.test.ts keeps this copy
// the same): every kind of element and asset has a fixed colour, and a composition the label and icon it was given.
// The colours are theme tokens (`label-*`, scripts/studio-theme.ts), so each reads in light and dark.
import type { IconName } from './icons';

export const LABELS = ['blue', 'purple', 'pink', 'red', 'clay', 'amber', 'green', 'teal'] as const;
export type Label = (typeof LABELS)[number];
export const COMPOSITION_ICONS = [
  'layers',
  'clapperboard',
  'film',
  'sparkles',
  'rocket',
  'megaphone',
  'presentation',
  'smartphone',
  'users',
  'mouse-pointer-click',
  'party-popper',
  'star',
  'heart',
  'zap',
  'gift',
  'trophy',
  'lightbulb',
] as const satisfies readonly IconName[];
export type CompositionIcon = (typeof COMPOSITION_ICONS)[number];
export const DEFAULT_LABEL: Label = 'blue';
export const DEFAULT_ICON: CompositionIcon = 'layers';
/** Each kind of element or asset's own colour. */
export const KIND_LABEL: Record<string, Label> = {
  text: 'purple',
  rect: 'amber',
  shape: 'amber',
  component: 'teal',
  code: 'teal',
  html: 'teal',
  motion: 'teal',
  image: 'green',
  video: 'clay',
  audio: 'pink',
  // a colour grade, as the Marketplace's 调色风格 (ITEM_LOOK lut)
  adjustment: 'clay',
  camera: 'red',
  composition: DEFAULT_LABEL,
};

/**
 * A composition in TSX names its elements' kinds by tag (timeline_rows' `tsx.tag`); the kind of KIND_LABEL each
 * built-in tag takes its colour from. A tag not listed here or in NEUTRAL_TAGS is an imported composition or
 * component, which is a composition.
 */
export const TAG_KIND: Record<string, string> = {
  Text: 'text',
  Layer: 'shape',
  Rect: 'shape',
  Ellipse: 'shape',
  Polygon: 'shape',
  Star: 'shape',
  Path: 'shape',
  Morph: 'shape',
  Union: 'shape',
  Intersect: 'shape',
  Subtract: 'shape',
  Xor: 'shape',
  Repeat: 'shape',
  Row: 'shape',
  Column: 'shape',
  Image: 'image',
  Video: 'video',
  Audio: 'audio',
  Html: 'html',
  Shader: 'code',
  Noise: 'code',
  Step: 'code',
  Emitter: 'motion',
  Solver: 'motion',
  Instances: 'motion',
  Grade: 'adjustment',
  Blur: 'adjustment',
  Glow: 'adjustment',
  Shadow: 'adjustment',
  Displace: 'adjustment',
  Composition: 'composition',
};
/** Tags with no colour of their own, drawn neutral: a group (a folder of rows that draws nothing), a camera and a null
 * (helpers that are never drawn), and a layer's Draw and Output nodes. An element's own label
 * still colours it. */
export const NEUTRAL_TAGS = ['Group', 'Camera', 'Null', 'Draw', 'Output'] as const;

/** Each kind of item a package holds, as the Marketplace shows it (core/labels.ts ITEM_LOOK; a bundle is blue). */
export const ITEM_LOOK = {
  bundle: { label: 'blue', icon: 'box' },
  layer: { label: 'teal', icon: 'layers' },
  component: { label: 'teal', icon: 'component' },
  skill: { label: 'purple', icon: 'wand-sparkles' },
  rule: { label: 'pink', icon: 'list-checks' },
  lut: { label: 'clay', icon: 'palette' },
  token: { label: 'amber', icon: 'swatch-book' },
} as const satisfies Record<string, { label: Label; icon: IconName }>;
/** Each kind of media file (图片, 视频, 音乐, 音效): its label and icon (core/labels.ts MEDIA_LOOK). */
export const MEDIA_LOOK = {
  image: { label: 'green', icon: 'image' },
  video: { label: 'clay', icon: 'film' },
  music: { label: 'pink', icon: 'music' },
  sfx: { label: 'amber', icon: 'audio-lines' },
} as const satisfies Record<string, { label: Label; icon: IconName }>;

/**
 * A label as it is drawn: its ink (an icon) and the words on its container as tones; as classes, its container (a
 * bar, a tile, a pick box's name tab), the words on it, a wash of it behind words in the foreground colour, and its ink
 * thinly over a picture (a pick box: picked, or only under the pointer).
 */
export type Look = {
  ink: `label-${Label}` | 'muted-foreground';
  onTone: `on-label-${Label}-container` | 'on-secondary-container';
  fill: string;
  fillSoft: string;
  on: string;
  wash: string;
  box: string;
  boxSoft: string;
  /** the label's own colour, solid: what is drawn in it (a sound's waveform as far as it has played) */
  solid: string;
  /** under the pointer, its container (a timeline row header's name) */
  hover: string;
  /** palest: the part of a nested composition a clip does not show */
  pale: string;
};
export const LOOK: Record<Label, Look> = {
  blue: {
    ink: 'label-blue',
    onTone: 'on-label-blue-container',
    fill: 'bg-label-blue-container',
    fillSoft: 'bg-label-blue-container/70',
    on: 'text-on-label-blue-container',
    wash: 'bg-label-blue-container/40',
    box: 'bg-label-blue/25',
    boxSoft: 'bg-label-blue/12',
    solid: 'bg-label-blue',
    hover: 'hover:bg-label-blue-container/70',
    pale: 'bg-label-blue-container/30',
  },
  purple: {
    ink: 'label-purple',
    onTone: 'on-label-purple-container',
    fill: 'bg-label-purple-container',
    fillSoft: 'bg-label-purple-container/70',
    on: 'text-on-label-purple-container',
    wash: 'bg-label-purple-container/40',
    box: 'bg-label-purple/25',
    boxSoft: 'bg-label-purple/12',
    solid: 'bg-label-purple',
    hover: 'hover:bg-label-purple-container/70',
    pale: 'bg-label-purple-container/30',
  },
  pink: {
    ink: 'label-pink',
    onTone: 'on-label-pink-container',
    fill: 'bg-label-pink-container',
    fillSoft: 'bg-label-pink-container/70',
    on: 'text-on-label-pink-container',
    wash: 'bg-label-pink-container/40',
    box: 'bg-label-pink/25',
    boxSoft: 'bg-label-pink/12',
    solid: 'bg-label-pink',
    hover: 'hover:bg-label-pink-container/70',
    pale: 'bg-label-pink-container/30',
  },
  red: {
    ink: 'label-red',
    onTone: 'on-label-red-container',
    fill: 'bg-label-red-container',
    fillSoft: 'bg-label-red-container/70',
    on: 'text-on-label-red-container',
    wash: 'bg-label-red-container/40',
    box: 'bg-label-red/25',
    boxSoft: 'bg-label-red/12',
    solid: 'bg-label-red',
    hover: 'hover:bg-label-red-container/70',
    pale: 'bg-label-red-container/30',
  },
  clay: {
    ink: 'label-clay',
    onTone: 'on-label-clay-container',
    fill: 'bg-label-clay-container',
    fillSoft: 'bg-label-clay-container/70',
    on: 'text-on-label-clay-container',
    wash: 'bg-label-clay-container/40',
    box: 'bg-label-clay/25',
    boxSoft: 'bg-label-clay/12',
    solid: 'bg-label-clay',
    hover: 'hover:bg-label-clay-container/70',
    pale: 'bg-label-clay-container/30',
  },
  amber: {
    ink: 'label-amber',
    onTone: 'on-label-amber-container',
    fill: 'bg-label-amber-container',
    fillSoft: 'bg-label-amber-container/70',
    on: 'text-on-label-amber-container',
    wash: 'bg-label-amber-container/40',
    box: 'bg-label-amber/25',
    boxSoft: 'bg-label-amber/12',
    solid: 'bg-label-amber',
    hover: 'hover:bg-label-amber-container/70',
    pale: 'bg-label-amber-container/30',
  },
  green: {
    ink: 'label-green',
    onTone: 'on-label-green-container',
    fill: 'bg-label-green-container',
    fillSoft: 'bg-label-green-container/70',
    on: 'text-on-label-green-container',
    wash: 'bg-label-green-container/40',
    box: 'bg-label-green/25',
    boxSoft: 'bg-label-green/12',
    solid: 'bg-label-green',
    hover: 'hover:bg-label-green-container/70',
    pale: 'bg-label-green-container/30',
  },
  teal: {
    ink: 'label-teal',
    onTone: 'on-label-teal-container',
    fill: 'bg-label-teal-container',
    fillSoft: 'bg-label-teal-container/70',
    on: 'text-on-label-teal-container',
    wash: 'bg-label-teal-container/40',
    box: 'bg-label-teal/25',
    boxSoft: 'bg-label-teal/12',
    solid: 'bg-label-teal',
    hover: 'hover:bg-label-teal-container/70',
    pale: 'bg-label-teal-container/30',
  },
};

/** What has no colour of its own (NEUTRAL_TAGS: a group, a camera, a null) as it is drawn: the secondary container,
 * so it reads apart from all eight labels in light and dark. */
export const NEUTRAL_LOOK: Look = {
  ink: 'muted-foreground',
  onTone: 'on-secondary-container',
  fill: 'bg-secondary-container',
  fillSoft: 'bg-secondary-container/70',
  on: 'text-on-secondary-container',
  wash: 'bg-secondary-container/40',
  box: 'bg-muted-foreground/25',
  boxSoft: 'bg-muted-foreground/12',
  solid: 'bg-muted-foreground',
  hover: 'hover:bg-secondary-container/70',
  pale: 'bg-secondary-container/30',
};

const isLabel = (v: unknown): v is Label => typeof v === 'string' && (LABELS as readonly string[]).includes(v);
const isIcon = (v: unknown): v is CompositionIcon => typeof v === 'string' && (COMPOSITION_ICONS as readonly string[]).includes(v);
/** A composition's label and icon as the server gave them, or the defaults. */
export const labelOf = (v: unknown): Label => (isLabel(v) ? v : DEFAULT_LABEL);
// The track default is a display icon. It never needs to be saved as a custom project icon.
export const iconOfComposition = (v: unknown) => (v === 'track-composition' || isIcon(v) ? v : DEFAULT_ICON);
/** A component's own icon (its schema's x-moga-icon, core/labels.ts COMPONENT_ICONS): the component mark or a composition's. */
export const isComponentIcon = (v: unknown): v is 'component' | CompositionIcon => v === 'component' || isIcon(v);
/** A kind of element or asset's colour, by its kind or its TSX tag (undefined: one with no colour of its own, drawn as
 * before). */
export const kindLabel = (kind: string | undefined): Label | undefined => (kind ? (KIND_LABEL[kind] ?? KIND_LABEL[TAG_KIND[kind] ?? '']) : undefined);
/** A TSX element's kind by its tag, for its colour (TAG_KIND): null for a tag drawn neutral (NEUTRAL_TAGS), a
 * composition for an imported one. */
export const tagKind = (tag: string): string | null => TAG_KIND[tag] ?? ((NEUTRAL_TAGS as readonly string[]).includes(tag) ? null : 'composition');
