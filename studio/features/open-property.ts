import { t as tr } from 'nsh/i18n';
import { openTab, playhead, tell } from '../store';
import { open } from '../panels';
import { tsxOpen, whenTsxReady } from './tsx-open';
import { pickTsx } from './tsx-picked';
import { findElement } from '../../core/tsx-attr.ts';
import { instanceAttrs } from '../../core/tsx-inputs.ts';
import { readMap } from '../../core/tsx-mapping.ts';
import { revealMapping } from './tsx-nodes';
import { reveal } from './tsx-opened';
import { focusParam } from './params';
import { showMapping, clearMappingFocus } from './graph-focus';

export function openProperty(composition: string, element: string, attr?: string, t?: number) {
  const name = 'compositions/' + composition + '.tsx';
  openTab({ kind: 'tsx', name });
  whenTsxReady(name, () => {
    const file = tsxOpen();
    if (!file || file.path !== name) return;
    const item = findElement(file.tree, element);
    if ('why' in item || (attr && !Object.hasOwn(instanceAttrs(item.el, file.tree), attr)))
      return tell(tr('place.tab_gone', { name: element + '.' + (attr ?? '') }));
    const path = item.path.slice(1),
      layer = path[0]!,
      node = path.length > 1 ? path.at(-1) : undefined;
    clearMappingFocus();
    if (t !== undefined) playhead.set(t);
    pickTsx(node ? { kind: 'node', layer, node } : { kind: 'layer', layer });
    if (attr) {
      revealMapping(path, attr);
      focusParam(path.join('/') + '/' + attr);
      if (readMap(item.el.attrs[attr] ?? '')) return showMapping(path.join('/'), attr);
    } else reveal(layer, node, true);
    // A Camera or Null has its own property rows. A mapped property already opened its graph above.
    if (item.el.tag !== 'Camera' && item.el.tag !== 'Null') open('graph');
  });
}
