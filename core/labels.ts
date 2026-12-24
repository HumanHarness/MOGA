// Colour labels and composition icons, as After Effects labels its layers: every kind of element and asset has a
// fixed colour, and a composition takes a label and an icon (meta.label, meta.icon; an
// inline composition's own label and icon), set by whoever makes it. The Studio colours what shows it: icons, timeline
// bars, tabs, the pick box. The colours are M3 Expressive's seed tokens (studio-theme.ts writes them as `label-*`).

/** The eight labels, in the order a picker shows them (round the colour wheel). */
export const LABELS = ['blue', 'purple', 'pink', 'red', 'clay', 'amber', 'green', 'teal'] as const;
export type Label = (typeof LABELS)[number];

/** The icons a composition can take (Lucide names). */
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
] as const;
export type CompositionIcon = (typeof COMPOSITION_ICONS)[number];

/** A composition's label and icon when none is set. */
export const DEFAULT_LABEL: Label = 'blue';
export const DEFAULT_ICON: CompositionIcon = 'layers';

/**
 * Each kind of element or asset's own colour, fixed. Red belongs to no kind, so it never reads as a bad judgement
 * unless a composition was given it.
 */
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

/**
 * Where each label's colours come from in tokens/m3e.json: a seed and the role whose tones it takes. Its container
 * (a timeline bar) is the calm tonal-spot one; its ink (an icon) is the vibrant variant's, which still reads as its
 * hue at 16 px. Clay's ink is classic-blue fidelity's tertiary: warm-amber's vibrant tertiary turns olive.
 */
export const LABEL_SOURCE: Record<Label, { seed: string; role: 'primary' | 'tertiary' | 'error'; ink?: { seed: string; variant: string } }> = {
  blue: { seed: 'classic-blue', role: 'primary' },
  purple: { seed: 'mist-purple', role: 'primary' },
  pink: { seed: 'mist-purple', role: 'tertiary' },
  red: { seed: 'classic-blue', role: 'error' },
  clay: { seed: 'warm-amber', role: 'tertiary', ink: { seed: 'classic-blue', variant: 'fidelity' } },
  amber: { seed: 'warm-amber', role: 'primary' },
  green: { seed: 'forest-green', role: 'primary' },
  teal: { seed: 'forest-green', role: 'tertiary' },
};

/** The compositions written inline in a document (groups), at any depth: each may carry its own label and icon. */
type Nested = { id: string; label?: unknown; icon?: unknown; elements?: Nested[] };
export function inlineCompositions(doc: { elements?: Nested[] }): Nested[] {
  const out: Nested[] = [];
  const walk = (ls: Nested[] | undefined) => {
    for (const l of ls ?? [])
      if (Array.isArray(l.elements)) {
        out.push(l);
        walk(l.elements);
      }
  };
  walk(doc.elements);
  return out;
}

export const isLabel = (v: unknown): v is Label => typeof v === 'string' && (LABELS as readonly string[]).includes(v);
export const isCompositionIcon = (v: unknown): v is CompositionIcon => typeof v === 'string' && (COMPOSITION_ICONS as readonly string[]).includes(v);

/**
 * What a package holds, by kind, as the market shows it: each kind of bundle item (ops/bundles.ts) its own label and
 * icon, so a pack's chips tell a component from a colour look or a skill at a glance. A bundle itself is blue.
 */
export const ITEM_LOOK = {
  bundle: { label: 'blue', icon: 'box' },
  // a shared layer takes the teal a 0.x component had: it is what the Marketplace shares in its place
  layer: { label: 'teal', icon: 'layers' },
  component: { label: 'teal', icon: 'component' },
  skill: { label: 'purple', icon: 'wand-sparkles' },
  rule: { label: 'pink', icon: 'list-checks' },
  lut: { label: 'clay', icon: 'palette' },
  token: { label: 'amber', icon: 'swatch-book' },
} as const satisfies Record<string, { label: Label; icon: string }>;

/**
 * Each kind of media file as the Marketplace files it (图片, 视频, 音乐, 音效): its element's colour on the timeline (a
 * picture green, a video clay, music pink), and amber for a sound effect so it is told from music at a glance.
 */
export const MEDIA_LOOK = {
  image: { label: 'green', icon: 'image' },
  video: { label: 'clay', icon: 'film' },
  music: { label: 'pink', icon: 'music' },
  sfx: { label: 'amber', icon: 'audio-lines' },
} as const satisfies Record<string, { label: Label; icon: string }>;

/** The icons a component can take: a composition's, or the component mark (its default). */
export const COMPONENT_ICONS = ['component', ...COMPOSITION_ICONS] as const;
export type ComponentIcon = (typeof COMPONENT_ICONS)[number];
export const isComponentIcon = (v: unknown): v is ComponentIcon => typeof v === 'string' && (COMPONENT_ICONS as readonly string[]).includes(v);

/** The labels a component without its own takes in a pack, one after another round the wheel from teal (no red). */
const PACK_ROUND: readonly Label[] = ['teal', 'blue', 'purple', 'pink', 'clay', 'amber', 'green'];

/**
 * A component's label and icon: its schema's own (`x-moga-label`, `x-moga-icon`), else its kind's (teal, the component
 * mark). In a pack (`at`, its place among the pack's components) one with no label of its own takes the next colour
 * round the wheel instead, so a pack of several reads as several things.
 */
export function componentLook(schema: { 'x-moga-label'?: unknown; 'x-moga-icon'?: unknown } | undefined, at?: number): { label: Label; icon: ComponentIcon } {
  const own = schema?.['x-moga-label'];
  return {
    label: isLabel(own) ? own : at === undefined ? ITEM_LOOK.component.label : PACK_ROUND[at % PACK_ROUND.length]!,
    icon: isComponentIcon(schema?.['x-moga-icon']) ? schema['x-moga-icon'] : 'component',
  };
}

/** A composition's meta as it draws: without its label and icon, which only the Studio shows, its sounds, which are
 * heard, and where it was copied from (import_item, update_original), so labelling one, putting a sound under it or
 * writing it back to its original renders nothing again (a frame's key reads a nested composition's meta). */
export function drawnMeta<M extends object>(meta: M): Omit<M, 'label' | 'icon' | 'sounds' | 'from'> {
  const {
    label: _label,
    icon: _icon,
    sounds: _sounds,
    from: _from,
    ...rest
  } = meta as M & { label?: unknown; icon?: unknown; sounds?: unknown; from?: unknown };
  return rest;
}

/** The red a part circled for feedback is drawn in, over a frame or a picture: the same in both themes and every
 * scheme, since it lies on footage, not on the window (the Studio's annotation colour, and the box an agent sees). */
export const ANNOTATION = '#ff3b30';
