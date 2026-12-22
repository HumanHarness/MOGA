// @moga/panel, what an extension's panel imports (docs/decisions/tool-panels.md). It runs inside the extension's QuickJS,
// never in MOGA's own process: no files, network, timers or project here. A panel returns a description of
// controls and the Studio draws its own. Everything exported from this file is public: version 1 (core/extension-manifest.ts SDK).
import { component, now, slot, type Child, type Element } from './panel-guest.ts';

export type { Child, Element } from './panel-guest.ts';

/** A number the panel needs. The person picks which attribute of the selected element it is. */
export type Param = {
  label: string;
  /** The range the person starts from. They may change it. */
  min: number;
  max: number;
  /** Attributes to suggest, best first: the first the selected element has is bound until the person picks another. */
  attrs?: readonly string[];
  /** Degrees that may go round more than once: not held to min and max. */
  turn?: boolean;
};
export type Range = { min: number; max: number };

export type Target<Name extends string> = {
  /** Every parameter is bound to a number that can be edited. Until then nothing can be previewed. */
  ready: boolean;
  /** What each bound attribute is at the element's start. */
  values: Partial<Record<Name, number>>;
  range: Record<Name, Range>;
  /** What this gesture previewed last. */
  last: Partial<Record<Name, number>>;
  /** An angle in degrees that goes on from the last one without spinning back at 180. While `held` it stays where it is,
   * and on release it goes on from there, so nothing jumps. */
  unwrap(name: Name, degrees: number, held?: boolean): number;
  /** Shows these values on the stage, in memory, and adds them to the take. */
  preview(values: Partial<Record<Name, number>>): void;
  /** Writes the take: one edit, one undo. */
  commit(): void;
  /** Drops the take and the preview. */
  cancel(): void;
  /** Writes plain values at once, with no take. Refused for an attribute that has keyframes. */
  set(values: Partial<Record<Name, number>>): void;
};

/** The numbers this panel works on. Called once in a panel, with the same parameters each time. */
export function useTarget<const P extends Record<string, Param>>(params: P): Target<keyof P & string> {
  type Name = keyof P & string;
  const g = now();
  if (g.needs) throw new Error('useTarget is called once in a panel');
  g.needs = params;
  const t = g.snapshot.target;
  const act = (a: object) => void now().acts.push(a);
  return {
    ready: t.ready,
    values: t.values as Partial<Record<Name, number>>,
    last: t.last as Partial<Record<Name, number>>,
    range: Object.fromEntries(Object.entries(params).map(([k, p]) => [k, t.range[k] ?? { min: p.min, max: p.max }])) as Record<Name, Range>,
    unwrap(name, degrees, held = false) {
      const turns = now().turns;
      const was = turns[name] ?? { raw: t.values[name] ?? 0, out: t.values[name] ?? 0 };
      const step = held ? 0 : ((((degrees - was.raw) % 360) + 540) % 360) - 180;
      return (turns[name] = { raw: degrees, out: was.out + step }).out;
    },
    preview: (values) => act({ do: 'preview', values }),
    commit: () => act({ do: 'commit' }),
    cancel: () => act({ do: 'cancel' }),
    set: (values) => act({ do: 'set', values }),
  };
}

/** The element the person selected, or null: its name and the size and length around it, never the document. */
export const useSelection = () => now().snapshot.selection;
/** Seconds in the composition and on the selected element's own clock. Reading only. */
export function usePlayhead() {
  const g = now();
  g.uses.playhead = true;
  return g.snapshot.playhead;
}
export const useTheme = () => now().snapshot.theme;

/** A value of the panel's own, kept while this version of it runs. A handler sets it and the panel is described again. */
export function useState<T>(first: T): [T, (value: T) => void] {
  const s = slot(first);
  return [s.value as T, (value) => void (s.value = value)];
}

export const definePanel = (panel: () => Element) => panel;

export type PointerInput = {
  /** 0 to 1 from the pad's left and top. */
  x: number;
  y: number;
  shift: boolean;
  alt: boolean;
  /** Milliseconds since the press. */
  ms: number;
  /** The first event of the gesture. */
  first: boolean;
};
type Ends = {
  onEnd?: () => void;
  /** Escape, lost capture, another selection or file, or the end of the extension's access. The preview is gone by then. */
  onCancel?: () => void;
};

/** A pad to steer on. `x` and `y`, 0 to 1, place its dot while nothing is dragged. */
export const Pad = component<{ label: string; x?: number; y?: number; disabled?: boolean; onInput?: (e: PointerInput) => void } & Ends>('pad');
export const Slider = component<
  {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    disabled?: boolean;
    onInput?: (e: { value: number; ms: number; first: boolean }) => void;
  } & Ends
>('slider');
export const Button = component<{ label: string; disabled?: boolean; onPress?: () => void }>('button');
export const Text = component<{ muted?: boolean; children?: Child }>('text');
export const Row = component<{ children?: Child }>('row');
export const Column = component<{ children?: Child }>('column');
