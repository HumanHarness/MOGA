// What a TSX composition says about itself and nothing draws (docs/decisions/tsx-format.md#kinds): its
// `export const meta = { … }`, written as JSON so it is read without running the file: a title, a colour label and
// icon for the library, and where a copy came from (import_item; update_original writes it back there).
import type { TsxTree } from '../core/tsx-tree.ts';
import type { Origin } from '../core/types.ts';

export type TsxMeta = {
  title?: string;
  label?: string;
  icon?: string;
  description?: string;
  from?: Origin;
} & Record<string, unknown>;

const ID = 'export:meta';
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

/** The tree with its meta changed: each key of `patch` set, or taken away when undefined; no meta left, no line. A meta
 * written as more than JSON is refused rather than lost. */
export function withMeta(t: TsxTree, patch: Partial<TsxMeta>): TsxTree {
  const top = t.tops.find((x) => x.id === ID);
  if (top && !Object.keys(metaOf(t)).length && !/^\s*export\s+const\s+meta\s*=\s*\{\s*\}\s*;?\s*$/.test(top.src))
    throw new Error('its `export const meta` is written as more than JSON: change it in the file');
  const meta = { ...metaOf(t), ...patch };
  for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
  const rest = t.tops.filter((x) => x.id !== ID);
  if (!Object.keys(meta).length) return { ...t, tops: rest };
  return {
    ...t,
    tops: [
      ...rest,
      {
        id: ID,
        src: `export const meta = ${JSON.stringify(meta)};`,
        ...(top?.lead ? { lead: top.lead } : {}),
      },
    ],
  };
}
