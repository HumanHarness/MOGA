import { findElement } from '../../core/tsx-attr.ts';
import { instanceAttrs } from '../../core/tsx-inputs.ts';
import { readMap, mappedValue } from '../../core/tsx-mapping.ts';
import { valueOf, valueAt } from '../../core/tsx-values.ts';
import { scoped } from '../scope';
import { playhead } from '../store';
import { byName, params, shown } from './params';
import { tsxFps, tsxOpen } from './tsx-open';

// The uncommitted control sample shown by the stage. Keep it local to the window and file.
export const controlSample = scoped<{ file: string; element: string; value: number; owner: object } | null>(null);
export function mappingInputValue(m: { element: string; attr: string }, seen = new Set<string>()): number {
  const key = m.element + '/' + m.attr;
  const file = tsxOpen();
  if (!file || seen.has(key)) return NaN;
  seen.add(key);
  const sample = controlSample();
  if (sample && sample.file === file.path && sample.element === m.element && m.attr === 'value') return sample.value;
  const found = findElement(file.tree, m.element);
  if ('why' in found) return NaN;
  const raw = instanceAttrs(found.el, file.tree)[m.attr];
  if (!raw) return NaN;
  const map = readMap(raw);
  if (map) return mappedValue(map, mappingInputValue(map, seen));
  const x = byName().get(key),
    p = params();
  if (x && p && Number.isFinite(Number(shown(p, x)))) return Number(shown(p, x));
  const v = valueOf(raw, tsxFps());
  return v.kind === 'number' ? v.n : v.kind === 'keys' && v.numeric ? valueAt(v.stops, playhead()) : NaN;
}
