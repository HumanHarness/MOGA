// What a history step writes into the files as they are now (restore of one element, revert, review_change's rollback,
// edit_change) is held to what an edit is held to (ops/registry/editing.ts mutateComposition): every composition it
// writes still compiles, with the assets as they will be, and no two of its elements share an id. A step that would
// break one is refused and writes nothing.
import type { Asset, Doc } from '../core/types.ts';
import { MG, type Project } from './project.ts';

/** Throws the first reason a composition the step would write is broken. next: the files by path (undefined: removed). */
export function compiles(p: Project, next: Map<string, unknown>) {
  const assets = { ...p.assets() };
  for (const [f, v] of next) {
    const a = /^assets\/(.+)\.json$/.exec(f)?.[1];
    if (a) {
      if (v === undefined) delete assets[a];
      else assets[a] = v as Asset;
    }
  }
  for (const [f, v] of next) {
    // a composition written in TSX is checked by the engine where it is read (ops/tsx-parse.ts), not as a JSON document
    if (!/^compositions\/.+\.json$/.test(f) || v === undefined) continue;
    const ids = MG.elementIds(v as Doc);
    const twice = ids.find((x, k) => ids.indexOf(x) !== k);
    if (twice !== undefined) throw new Error(`two elements have the id "${twice}" in ${f}: element ids are unique in a composition`);
    MG.compile({ ...(v as Doc), assets: { ...assets, ...(v as Doc).assets } }, p.tokens());
  }
}
