// Every element of a composition as search kind element finds it (its id, name, type, the composition it shows, a
// group's own look), read once per version of the project, so an element named anywhere (a tab, a chip, a tool call)
// is drawn as its composition has it even while another composition is the one loaded.
import { op } from '../api';
import { info, versions } from '../store';
import { here, scoped } from '../scope';

/** An element as search kind element finds it. */
export type Hit = { id: string; name?: string; type?: string; in?: string; shows?: string; group?: { label?: string; icon?: string } };
/** Every element of a composition: every element has an id, so a pattern on it finds them all. */
const EVERY = '/^id: /';
const MOST = 500;

/** The elements of each composition asked for, by the project as it was when asked ("<project>@<version>|<name>"):
 * read again after each change to the history. */
const found = scoped<Record<string, Hit[] | null>>({});
/** What the project is now: its id and its latest version. */
const now = () => `${info()?.id ?? ''}@${versions()[0]?.id ?? ''}`;
const isComposition = (name: string) => !!info()?.compositions.some((c) => c.name === name);

/** A composition's elements as the project is now: none for one that is gone, null while they are on their way. */
export function elementsIn(composition: string): Hit[] | null {
  if (!isComposition(composition)) return [];
  return found()[`${now()}|${composition}`] ?? null;
}
/** Reads a composition's elements, once per version of the project; what was read for an earlier version goes. */
export function ask(composition: string) {
  const key = `${now()}|${composition}`;
  if (!isComposition(composition) || key in found()) return;
  const s = here();
  const fresh = (all: Record<string, Hit[] | null>) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(`${now()}|`)));
  found.set({ ...fresh(found()), [key]: null });
  void op<Hit[]>('search', { kind: 'element', q: EVERY, composition, limit: MOST }, s).then(
    (r) => s.run(() => key in found() && found.set({ ...found(), [key]: r.filter((x) => x.id !== 'meta') })),
    () => s.run(() => key in found() && found.set({ ...found(), [key]: [] })),
  );
}
