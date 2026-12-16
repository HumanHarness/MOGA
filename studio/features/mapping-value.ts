import { findElement } from '../../core/tsx-attr.ts';
import { instanceAttrs } from '../../core/tsx-inputs.ts';
import { readMap, mappedValue } from '../../core/tsx-mapping.ts';
import { valueOf, valueAt } from '../../core/tsx-values.ts';
import { playhead } from '../store';
import { byName, params, shown } from './params';
import { tsxOpen } from './tsx-open';

export function mappingInputValue(m: { element: string; attr: string }, seen = new Set<string>()): number {
  const key = m.element + '/' + m.attr;
  const file = tsxOpen();
  if (!file || seen.has(key)) return NaN;
  seen.add(key);
  const found = findElement(file.tree, m.element);
  if ('why' in found) return NaN;
  const raw = instanceAttrs(found.el, file.tree)[m.attr];
  if (!raw) return NaN;
  const map = readMap(raw);
  if (map) return mappedValue(map, mappingInputValue(map, seen));
  const x = byName().get(key),
    p = params();
  if (x && p && Number.isFinite(Number(shown(p, x)))) return Number(shown(p, x));
  const v = valueOf(raw);
  return v.kind === 'number' ? v.n : v.kind === 'keys' && v.numeric ? valueAt(v.stops, playhead()) : NaN;
}
