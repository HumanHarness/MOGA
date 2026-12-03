// Colour labels and composition icons, as After Effects labels its layers: every kind of element and asset has a
// fixed colour, and a composition takes one of eight labels and one of sixteen icons (meta.label, meta.icon; an
// inline composition's own label and icon), set by whoever makes it. The Studio colours what shows it: icons, timeline
// bars, tabs, the pick box. The colours are M3 Expressive's seed tokens (studio-theme.ts writes them as `label-*`).

/** The eight labels, in the order a picker shows them (round the colour wheel). */
export const LABELS = ['blue', 'purple', 'pink', 'red', 'clay', 'amber', 'green', 'teal'] as const;
export type Label = (typeof LABELS)[number];

/** The icons a composition can take (Lucide names). */
export const COMPOSITION_ICONS = [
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
export const DEFAULT_ICON: CompositionIcon = 'clapperboard';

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
  composition: DEFAULT_LABEL,
};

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
