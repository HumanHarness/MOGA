import type { Adapter } from './held-value';
import { previewTargets, type PadTarget, type Sample } from '../../core/tool-panel.ts';
import { tuneAll, untune } from './preview-stage';

export function toolHeld(key: string, element: string, at: PadTarget, show: (p: Sample) => void, reset: () => void, write: () => Promise<boolean>): Adapter {
  return heldInputs<Sample>(
    key,
    (p) => {
      show(p);
      return previewTargets(at, element, p);
    },
    reset,
    write,
  );
}

export function heldInputs<T>(key: string, draw: (value: T) => Parameters<typeof tuneAll>[0], reset: () => void, write: () => Promise<boolean>): Adapter {
  return {
    key,
    frame: 'tuned',
    doc: () => null,
    draw: (value) => tuneAll(draw(value as T)),
    write,
    settle: (written) => untune(written),
    drop: reset,
    undraw: () => {
      reset();
      void untune();
    },
  };
}
