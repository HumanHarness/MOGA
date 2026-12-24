import { picture, type Adapter, type Overrides } from './held-stage';
import { previewTargets, type PadTarget, type Sample } from '../../core/tool-panel.ts';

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

export function heldInputs<T>(key: string, draw: (value: T) => Overrides, reset: () => void, write: () => Promise<boolean>): Adapter {
  return picture({
    key,
    doc: () => null,
    draw: (value) => draw(value as T),
    write,
    drop: reset,
    undraw: () => {
      reset();
    },
  });
}
