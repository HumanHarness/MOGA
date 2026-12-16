import { scoped, scopedComputed } from '../scope';
import { open } from '../panels';
import { tsxOpen } from './tsx-open';
import { pickTsx } from './tsx-picked';
import { clearMappingFocus } from './graph-focus';
import { graphMapping } from './graph-mapping';

type Selection = { file: string; layer?: string; source?: string; list: boolean };
export const traceSelection = scoped<Selection | null>(null);
export const currentTrace = scopedComputed(() => {
  const s = traceSelection();
  return s && s.file === tsxOpen()?.path ? s : null;
});
export function startTrace(layer?: string, source?: string) {
  const file = tsxOpen();
  if (!file) return;
  graphMapping.set(null);
  traceSelection.set({ file: file.path, layer, source, list: false });
}
export function traceControl(element: string) {
  clearMappingFocus();
  pickTsx({ kind: 'none' });
  startTrace(undefined, element + '/value');
  open('graph');
}
