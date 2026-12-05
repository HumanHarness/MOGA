// What a deleted library item takes with it from the preview: every tab that shows it (a composition's own tab and
// the tabs of its elements, an asset's, a reference video's) closes, and its pin goes, since a pin of something gone
// opens nothing. A delete from the library says what went; one made by an agent (CLI, MCP or this window's
// conversation) is found by asking the project what is left after its files change (live.ts).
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

/** Which tab comes to the front when tabs close: the one in front if it stays, else the next one that stays after
 * where it stood, else the last one left (a browser's way). `-1` when none is left. */
export function frontAfter(count: number, front: number, stays: (j: number) => boolean) {
  const left = Array.from({ length: count }, (_, j) => j).filter(stays);
  if (!left.length) return -1;
  const k = left.findIndex((j) => j >= front);
  return k >= 0 ? k : left.length - 1;
}
