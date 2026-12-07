// What a deleted library item takes with it from the preview: every tab that shows it (a composition's own tab and
// the tabs of its elements, an asset's, a reference video's) closes, and its pin goes, since a pin of something gone
// opens nothing. A delete from the library says what went; one made by an agent (CLI, MCP or this window's
// conversation) or another device is found by asking the project what is left after its files change (live.ts). A
// renamed one is not gone: its tabs and pin follow its new name, found in the history's last commits.
/** A tab or a pin: what kind of thing it opens, and which (store.ts Tab). */
type Item = { kind: string; name: string };

/** Something the project no longer has. */
export type Gone = { kind: 'composition' | 'asset' | 'reference'; name: string };

/** Whether tab (or pin) `t` shows `g`: a composition's tab, a tab of one of its elements, an asset's or a reference's. */
export function shows(t: Item, g: Gone) {
  if (t.kind === g.kind) return t.name === g.name;
  return g.kind === 'composition' && t.kind === 'doc' && t.name.startsWith(`layer:${g.name}#`);
}
export const showsAny = (t: Item, gone: Gone[]) => gone.some((g) => shows(t, g));

/** The compositions and assets the open tabs (or pins) show that the project no longer lists. */
export function missing(open: Item[], has: { compositions: { name: string }[]; assets: string[] }): Gone[] {
  const comps = new Set(has.compositions.map((c) => c.name));
  const assets = new Set(has.assets);
  const out = new Map<string, Gone>();
  for (const t of open) {
    const comp = t.kind === 'composition' ? t.name : t.kind === 'doc' ? /^layer:([^#]+)#/.exec(t.name)?.[1] : undefined;
    if (comp !== undefined && !comps.has(comp)) out.set(`composition:${comp}`, { kind: 'composition', name: comp });
    if (t.kind === 'asset' && !assets.has(t.name)) out.set(`asset:${t.name}`, { kind: 'asset', name: t.name });
  }
  return [...out.values()];
}

/** A commit as `history` lists it, newest first: the files it changed, each by its content's hash before and after. */
export type Commit = { changes?: { path: string; before: string | null; after: string | null }[] };
const fileOf = (g: Gone) => (g.kind === 'composition' ? `compositions/${g.name}.json` : g.kind === 'asset' ? `assets/${g.name}.json` : '');
const nameOf = (file: string, kind: Gone['kind']) => (kind === 'composition' ? /^compositions\/(.+)\.json$/ : /^assets\/(.+)\.json$/).exec(file)?.[1];

/** Where `g` went if it was renamed, not deleted: the last commit that removed its file wrote the same content at
 * another name in the same change (`rename` moves the file unchanged, on this device or another), followed through
 * later renames, and that name is still there. undefined when it was deleted. */
export function renamedTo(g: Gone, commits: Commit[], has: { compositions: { name: string }[]; assets: string[] }): string | undefined {
  let file = fileOf(g);
  let upto = commits.length;
  for (;;) {
    const i = commits.slice(0, upto).findIndex((c) => c.changes?.some((x) => x.path === file && x.after === null));
    if (i < 0) break;
    const was = commits[i]!.changes!.find((x) => x.path === file && x.after === null)!.before;
    const to = commits[i]!.changes!.find((x) => x.before === null && x.after === was && nameOf(x.path, g.kind) !== undefined);
    if (!was || !to) return undefined;
    file = to.path;
    upto = i;
  }
  const name = nameOf(file, g.kind);
  if (name === undefined || name === g.name) return undefined;
  const there = g.kind === 'composition' ? has.compositions.some((c) => c.name === name) : has.assets.includes(name);
  return there ? name : undefined;
}

/** Tab (or pin) `t` pointed at what a rename (`from` → `to`) now calls it; itself when it shows something else. */
export function renamedTab<T extends Item>(t: T, kind: Gone['kind'], from: string, to: string): T {
  if (t.kind === kind && t.name === from) return { ...t, name: to };
  if (kind === 'composition' && t.kind === 'doc' && t.name.startsWith(`layer:${from}#`))
    return { ...t, name: `layer:${to}#${t.name.slice(`layer:${from}#`.length)}` };
  return t;
}

/** Which tab comes to the front when tabs close: the one in front if it stays, else the next one that stays after
 * where it stood, else the last one left (a browser's way). `-1` when none is left. */
export function frontAfter(count: number, front: number, stays: (j: number) => boolean) {
  const left = Array.from({ length: count }, (_, j) => j).filter(stays);
  if (!left.length) return -1;
  const k = left.findIndex((j) => j >= front);
  return k >= 0 ? k : left.length - 1;
}
