import type { Adapter } from './held-value';
import { previewTargets, type PadTarget, type Sample } from '../../core/tool-panel.ts';
import { tuneAll, untune } from './preview-stage';

export function toolHeld(key: string, element: string, at: PadTarget, show: (p: Sample) => void, reset: () => void, write: () => Promise<boolean>): Adapter {
  return {
    key,
    doc: () => null,
    draw: (value) => {
      const p = value as Sample;
      show(p);
      tuneAll(previewTargets(at, element, p));
    },
    write,
    settle: (written) => untune(written),
    drop: reset,
    undraw: () => {
      reset();
      void untune();
    },
  };
}
