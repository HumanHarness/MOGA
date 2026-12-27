// Every element of a composition as search kind element finds it (its id, name, type, the composition it shows, a
// group's own look), read once per version of the project, so an element named anywhere (a tab, a chip, a tool call)
// is drawn as its composition has it even while another composition is the one loaded.
import type { ElementHit } from '../../core/element-search.ts';
import { rpc } from '../api';
import { info, versions } from '../store';
import { here, scoped } from '../scope';

/** Every element of a composition: every element has an id, so a pattern on it finds them all. */
const EVERY = '/^id: /';
const MOST = 500;

/** The elements of each composition asked for ("<project>|<name>"), and the project's version they were asked at: read
 * again after each change to the history. Until those are in, the ones read before stand: what is drawn by them (a
 * call's chips) keeps its names, and its place under a press. */
type Found = { at: string; elements: ElementHit[] | null };
const found = scoped<Record<string, Found>>({});
/** The project's latest version. */
const latest = () => versions()[0]?.id ?? '';
const keyOf = (composition: string) => `${info()?.id ?? ''}|${composition}`;
const isComposition = (name: string) => !!info()?.compositions.some((c) => c.name === name);

/** A composition's elements as last read: none for one that is gone, null while the first are on their way. */
export function elementsIn(composition: string): ElementHit[] | null {
  if (!isComposition(composition)) return [];
  return found()[keyOf(composition)]?.elements ?? null;
}
/** Whether a composition's elements were asked for at the project's latest version, so there is nothing to ask. */
export const asked = (composition: string): boolean => !isComposition(composition) || found()[keyOf(composition)]?.at === latest();
/** Reads a composition's elements, once per version of the project; what was read of another project goes. */
export function ask(composition: string) {
  if (asked(composition)) return;
  const key = keyOf(composition);
  const at = latest();
  const had = found()[key]?.elements ?? null;
  const s = here();
  const project = keyOf('');
  const own = Object.fromEntries(Object.entries(found()).filter(([k]) => k.startsWith(project)));
  found.set({ ...own, [key]: { at, elements: had } });
  const read = (elements: ElementHit[]) => s.run(() => found()[key]?.at === at && found.set({ ...found(), [key]: { at, elements } }));
  void rpc('search', { kind: 'element', q: EVERY, composition, limit: MOST }, s).then(
    (r) => read(r.filter((x) => x.id !== 'meta')),
    () => read(had ?? []),
  );
}
