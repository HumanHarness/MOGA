// What a TSX composition says about itself and nothing draws (docs/decisions/tsx-format.md#kinds): its
// `export const meta = { … }`, written as JSON so it is read without running the file: a title, a colour label and
// icon for the library, and where a copy came from (import_item; update_original writes it back there).
import type { TsxTree } from './tsx-tree.ts';
import type { Origin } from './types.ts';

export type TsxMeta = {
  title?: string;
  label?: string;
  icon?: string;
  description?: string;
  from?: Origin;
} & Record<string, unknown>;

export const ID = 'export:meta';
const HEAD = /^\s*export\s+const\s+meta\s*=\s*/;

/** The file's meta, or {} when it has none or writes it as more than JSON (then nothing here reads or writes it). */
export function metaOf(t: TsxTree): TsxMeta {
  const top = t.tops.find((x) => x.id === ID);
  if (!top) return {};
  try {
    const v = JSON.parse(top.src.replace(HEAD, '').replace(/;\s*$/, ''));
    return typeof v === 'object' && v && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
