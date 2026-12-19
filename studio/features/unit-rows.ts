// A text's rows on the timeline when it is opened (docs/decisions/text-animators.md §2): its own values, then its
// animator as one group: the group's header (UNITS_HEAD, a row of its own) and its unit values under it, named in words
// and in the catalogue's order (core/text-animator.ts). The header is there while the text is opened with all its
// values (to add the first one) or while one of its unit values is listed. timeline-keys.tsx keyItemsOf lists them; the
// text's values under its row in a composition's tab (param-rows.tsx) are grouped the same way.
import { t as tr } from 'nsh/i18n';
import type { ElementParams } from '../../core/params.ts';
import { isAnimatorAttr, isUnitValue, unitOrder, type UnitAttr } from '../../core/text-animator.ts';

type KeyParam = ElementParams['params'][number];

/** The name of the group's header row among a text's key rows. */
export const UNITS_HEAD = '@units';

/** Whether a key row is the animator group's header. */
export const isUnitsHead = (k: { name: string }) => k.name === UNITS_HEAD;

const head = (): KeyParam => ({
  name: UNITS_HEAD,
  prop: UNITS_HEAD,
  label: tr('timeline.units'),
  type: 'number',
  value: null,
  keyable: false,
  group: 'units',
});

/** The animator's settings its header holds, so they are not rows of their own. */
export const IN_HEAD: readonly string[] = ['split', 'stagger', 'unitMask'];

/** A text's rows as listed (`list`, in the order read): its own values, its header, then its animator's: unit values
 * named in words in the catalogue's order, then any other setting (unitOriginY, glyphs). The header is there while
 * `all` the text's values are listed (to add the first one) or while one of its animator's is. */
export function unitGroup<T extends { name: string; label: string; group?: string }>(list: readonly T[], all: boolean): (T | KeyParam)[] {
  const own = list.filter((x) => !isAnimatorAttr(x.name));
  const rank = (name: string) => (isUnitValue(name) ? unitOrder(name) : Number.MAX_SAFE_INTEGER);
  const units = list
    .filter((x) => isAnimatorAttr(x.name) && !IN_HEAD.includes(x.name))
    .sort((a, b) => rank(a.name) - rank(b.name))
    .map((x) => ({ ...x, ...(isUnitValue(x.name) ? { label: tr(`timeline.unit_${x.name as UnitAttr}`) } : {}), group: 'units' }));
  return [...own, ...(all || units.length ? [head()] : []), ...units];
}

/** A text's key rows opened `how`: its own values as any layer's, its header, then its unit values in words. */
export const textKeyRows = (p: ElementParams, all: boolean): KeyParam[] =>
  unitGroup(
    p.params.filter((x) => x.keyable && (isUnitValue(x.name) || !isAnimatorAttr(x.name)) && (all || x.stops?.length)),
    all,
  );
