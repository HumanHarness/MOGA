// A text's rows on the timeline when it is opened (docs/decisions/text-animators.md §2): its own values, then its
// animator as one group: the group's header (UNITS_HEAD, a row of its own) and its unit values under it, named in words
// and in the catalogue's order (core/text-animator.ts). The header is there while the text is opened with all its
// values (to add the first one) or while one of its unit values is listed. timeline-keys.tsx keyRowsOf lists them.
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

/** A text's key rows opened `how`: its own values as any layer's, its header, then its unit values in words. */
export function textKeyRows(p: ElementParams, all: boolean): KeyParam[] {
  const own = p.params.filter((x) => x.keyable && !isAnimatorAttr(x.name) && (all || x.stops?.length));
  const units = p.params
    .filter((x) => x.keyable && isUnitValue(x.name) && (all || x.stops?.length))
    .sort((a, b) => unitOrder(a.name) - unitOrder(b.name))
    .map((x) => ({
      ...x,
      label: tr(`timeline.unit_${x.name as UnitAttr}`),
      group: 'units',
    }));
  return [...own, ...(all || units.length ? [head()] : []), ...units];
}
