// The exports of the window's project that were cut off, as they are on the disk (ops/export-run.ts): read as the Exports
// panel opens, and again when an export ends (export.tsx) or a person gives one up (export-unfinished.tsx).
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { tellError } from '../store';
import { errorWords } from './error-words';
import type { UnfinishedExport } from '../../core/render-rpc.ts';

export const unfinished = scoped<UnfinishedExport[]>([]);

/** Reads them; `drop` gives that one up first. */
export async function readUnfinished(drop?: string) {
  const w = here();
  try {
    // perf: as the panel opens, and once an export ends or a person gives one up
    const list = await rpc('unfinished_exports', drop ? { drop } : {}, w);
    w.run(() => unfinished.set(list));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}
