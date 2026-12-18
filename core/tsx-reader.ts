// The engine's reader of the TSX format, for the layers that read a composition's file but do not depend on live sync,
// where the reader lives (ops/tsx-parse.ts hands it over when it loads). Kept apart from ops/tsx-where.ts so the
// browser bundles that load the reader take no Node module with it.
import type { TsxLines, TsxTree } from './tsx-tree.ts';

export type TsxReader = { tree: (text: string) => TsxTree; lines: (text: string, focused?: Uint32Array) => TsxLines[] };
let reader: TsxReader | null = null;
export function useTsxReader(r: TsxReader | null) {
  reader = r;
}
/** The reader; throws when ops/tsx-parse.ts has not loaded in this process. */
export function tsxReader(): TsxReader {
  if (!reader) throw new Error('the TSX reader is not loaded (ops/tsx-parse.ts)');
  return reader;
}
