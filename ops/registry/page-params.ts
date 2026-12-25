// What an `<Html>` page says of its values (core/page-values.ts), on what `element_params` answers for the element that
// shows it: each under the page's own label, type, range and group, and one the element does not write at the page's
// default, so a panel shows everything the page lets a person tune.
import { pageValuesOf } from '../../core/page-values.ts';
import type { ElementParams } from '../../core/params.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';

/** Gives `params`, what an element's own attributes answered, the looks its page declares, and adds what it leaves out. */
export function withPageParams(tree: TsxTree, el: TsxEl, params: ElementParams['params']) {
  for (const [name, { default: value, ...look }] of Object.entries(pageValuesOf(tree, el) ?? {})) {
    const at = params.findIndex((p) => p.name === name);
    if (at >= 0) params[at] = { ...params[at]!, ...look };
    else params.push({ name, prop: name, keyable: look.type !== 'text', value, ...look });
  }
}
