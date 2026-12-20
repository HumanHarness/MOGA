// The part of the panel SDK that runs a panel inside QuickJS (core/panel-sdk.ts is what its author sees): it draws the panel
// into a plain description, keeps its handlers, and answers MOGA with text. The host believes none of it
// (core/panel-view.ts reads each answer). Nothing here may reach outside the language itself.

export type Child = Element | string | number | boolean | null | undefined | readonly Child[];
export type Element = { type: string | ((props: any) => Child); props: Record<string, unknown> };

/** What MOGA tells the guest before each call. */
export type Snapshot = {
  target: {
    ready: boolean;
    values: Record<string, number>;
    last: Record<string, number>;
    range: Record<string, { min: number; max: number }>;
  };
  selection: { element: string; tag: string; width: number; height: number; duration: number } | null;
  playhead: { composition: number; element: number };
  theme: 'light' | 'dark';
};

type Run = {
  snapshot: Snapshot;
  acts: object[];
  needs: object | null;
  uses: { playhead: boolean };
  turns: Record<string, { raw: number; out: number }>;
};
let run: Run | undefined;
export function now(): Run {
  if (!run) throw new Error('call this inside the panel');
  return run;
}

const slots: { value: unknown }[] = [];
let next = 0;
export function slot(first: unknown) {
  now();
  return (slots[next++] ??= { value: first });
}

export const component =
  <P extends object>(type: string) =>
  (props: P): Element => ({ type, props: props as Record<string, unknown> });

export const jsx = (type: Element['type'], props: Record<string, unknown>): Element =>
  typeof type === 'function' ? (type(props) as Element) : { type, props };
export const jsxs = jsx;
export const Fragment = ({ children }: { children?: Child }): Element => ({ type: 'column', props: { children } });

/** Each control's place in the description names it, so a handler is found again after a redraw. */
let handlers: Record<string, Record<string, unknown>> = {};

function describe(e: Element, id: string): object {
  const { children, ...props } = e.props;
  const out: Record<string, unknown> = { type: e.type };
  if (e.type === 'text') out.text = flat(children).join('');
  else if (children !== undefined)
    out.children = flat(children).map((c, k) => (typeof c === 'object' ? describe(c, `${id}.${k}`) : { type: 'text', text: String(c) }));
  for (const [k, v] of Object.entries(props)) if (typeof v !== 'function' && v !== undefined) out[k] = v;
  if (Object.values(props).some((v) => typeof v === 'function') || e.type === 'pad' || e.type === 'slider' || e.type === 'button') {
    out.id = id;
    handlers[id] = props;
  }
  return out;
}
const flat = (c: unknown): (Element | string | number)[] =>
  Array.isArray(c) ? c.flatMap(flat) : c === null || c === undefined || typeof c === 'boolean' ? [] : [c as Element | string | number];

/** What MOGA calls: `render` draws, `call` runs one handler and draws again. Both take and answer JSON. */
export function start(panel: () => Element) {
  if (typeof panel !== 'function') throw new Error('the panel file must export default definePanel(…)');
  const turns: Run['turns'] = {};
  const draw = (snapshot: Snapshot, acts: object[]) => {
    run = { snapshot, acts, needs: null, uses: { playhead: false }, turns };
    next = 0;
    handlers = {};
    const view = describe(panel(), '0');
    return JSON.stringify({ view, needs: run.needs, uses: run.uses, acts });
  };
  return {
    render: (snapshot: string) => draw(JSON.parse(snapshot) as Snapshot, []),
    call(snapshot: string, id: string, name: string, event: string) {
      const s = JSON.parse(snapshot) as Snapshot;
      const e = JSON.parse(event) as { first?: boolean } | null;
      if (e?.first) for (const k of Object.keys(turns)) delete turns[k];
      // drawn first: the handler must see the values of now, not those of the last answer
      draw(s, []);
      const acts = run!.acts;
      const f = handlers[id]?.[name];
      if (typeof f === 'function') f(e);
      return draw(s, acts);
    },
  };
}
