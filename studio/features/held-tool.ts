import type { Adapter } from './held-value';
import { preview, type PadTarget, type Sample } from '../../core/tool-panel.ts';
import { tuneAll, untune } from './preview-stage';

export function toolHeld(key: string, element: string, at: PadTarget, show: (p: Sample) => void, reset: () => void, write: () => Promise<boolean>): Adapter {
  return {
    key,
    doc: () => null,
    draw: (value) => {
      const p = value as Sample;
      show(p);
      tuneAll({ [at.binding?.tune ?? element]: preview(at, p) });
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
