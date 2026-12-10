// The project's own components on the stage (doc.components, ops/components.ts): their modules defined as custom
// elements, what the loaded document uses of them, and their elements kept from one load to the next. Split from
// runtime.ts.
import { layersOf } from '../core/core.ts';
import type { Compiled, StageComponent } from '../core/types.ts';

// The project's own components (doc.components): each version of a module is imported once and defined under its
// tag (a later version of it, edited while the page is open, under <tag>-v<version>: a name cannot be defined twice).
// `own` holds what the loaded document uses: the element name to create and each prop's type and default.
export type Own = { name: string; props: StageComponent['props']; defaults: Record<string, unknown> };
const defined = new Map<string, Promise<string | null>>();
export const own = new Map<string, Own>();
const failed = new Set<string>();
// a component's script error fails it loudly (a page error, which lint reports as runtime/error) without stopping the frame
export function componentError(tag: string, e: unknown) {
  const msg = `<${tag}>: ${(e as Error)?.message ?? e}`;
  if (failed.has(msg)) return;
  failed.add(msg);
  setTimeout(() => {
    throw new Error(msg);
  });
}
function define(tag: string, c: StageComponent): Promise<string | null> {
  const key = tag + '@' + c.v;
  if (!defined.has(key))
    defined.set(
      key,
      (async () => {
        const url = URL.createObjectURL(new Blob([c.code], { type: 'text/javascript' }));
        try {
          const m = await import(/* @vite-ignore */ url);
          if (typeof m.default !== 'function') throw new Error('component.js must export default its element class');
          const name = customElements.get(tag) ? `${tag}-v${c.v}` : tag;
          customElements.define(name, m.default);
          return name;
        } catch (e) {
          componentError(tag, e);
          return null;
        } finally {
          URL.revokeObjectURL(url);
        }
      })(),
    );
  return defined.get(key)!;
}
export async function loadComponents(C: Compiled) {
  const prepared = new Map<string, Own>();
  const used = new Set(
    [C, ...Object.values(C.nested || {})].flatMap((c) =>
      layersOf(c)
        .filter((l) => l.type === 'component')
        .map((l) => String(l.props.tag)),
    ),
  );
  await Promise.all(
    Object.entries(C.doc.components || {})
      .filter(([tag]) => used.has(tag))
      .map(async ([tag, c]) => {
        const name = await define(tag, c);
        const defaults = Object.fromEntries(Object.entries(c.props).map(([k, p]) => [k, p.default]));
        if (name) prepared.set(tag, { name, props: c.props, defaults });
      }),
  );
  return prepared;
}

// A project component's elements carried from the view a load replaces to the one it builds, by layer and element
// name (its tag at its version): a component draws from t and props alone, so the one already built (a WebGL scene,
// its compiled shaders, a decoded picture) paints the new document as a new one would, without being built again.
let spare: Map<string, HTMLElement[]> | null = null;
/** Keeps the components under a root about to be built again; false when an outer build already keeps them. */
export function keepComponents(root: HTMLElement): boolean {
  if (spare) return false;
  spare = new Map();
  for (const el of root.querySelectorAll<HTMLElement>('[data-own]'))
    (spare.get(el.dataset.own!) ?? spare.set(el.dataset.own!, []).get(el.dataset.own!)!).push(el);
  return true;
}
/** A kept element for this layer and element name, marked as such, or a new one, filling the layer's box. Only its
 * size is set: a kept one styled itself when it first drew (a centred line: display flex) and builds only once, so its
 * whole style written over drew it wrong after every load (a theme, a look such as the preview's half size, an edit). */
export function componentElement(key: string, name: string): HTMLElement {
  const e = spare?.get(key)?.pop() ?? document.createElement(name);
  e.dataset.own = key;
  e.style.width = '100%';
  e.style.height = '100%';
  return e;
}
/** The build is done: what was kept and not used again goes. */
export const dropKept = () => void (spare = null);
