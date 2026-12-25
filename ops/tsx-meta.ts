import { COMPOSITION_ICONS, isCompositionIcon, isLabel, LABELS } from '../core/labels.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { ID, metaOf, type TsxMeta } from '../core/tsx-meta.ts';
export { metaOf, type TsxMeta };

/** The tree with its meta changed: each key of `patch` set, or taken away when undefined; no meta left, no line. A meta
 * written as more than plain values is refused rather than lost. */
export function withMeta(t: TsxTree, patch: Partial<TsxMeta>): TsxTree {
  const top = t.tops.find((x) => x.id === ID);
  if (top && !Object.keys(metaOf(t)).length && !/^\s*export\s+const\s+meta\s*=\s*\{\s*\}\s*;?\s*$/.test(top.src))
    throw new Error('its `export const meta` is written as more than plain values: change it in the file');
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

/** What lint says of a file's meta: a label or an icon that is not on its list (core/labels.ts), drawn as the default. */
export function labelFindings(t: TsxTree): { rule: string; severity: 'error'; message: string; fix: string }[] {
  const { label, icon } = metaOf(t);
  const say = (message: string, list: readonly string[]) => ({
    rule: 'composition/label',
    severity: 'error' as const,
    message,
    fix: `Use one of ${list.join(', ')}.`,
  });
  return [
    ...(label !== undefined && !isLabel(label) ? [say(`label ${JSON.stringify(label)} is not a colour label`, LABELS)] : []),
    ...(icon !== undefined && !isCompositionIcon(icon) ? [say(`icon ${JSON.stringify(icon)} is not a composition icon`, COMPOSITION_ICONS)] : []),
  ];
}
