// One preview's disposable recording. A drag in a different field must never accept an unreviewed take.
import { holder, type Adapter } from './held-value';
import { tuneAll, untune } from './preview-stage';
import { takeEdit, type Recording } from './take-recording';
import { editTsx, tsxState } from './tsx-open';
import { tsxPick } from './tsx-picked';

export function heldTake(active: () => boolean) {
  const held = holder();
  const preview: Adapter = {
    key: 'take',
    frame: 'tuned',
    doc: () => null,
    draw: (value) => {
      const r = value as Recording;
      const p = r.points.at(-1)!;
      tuneAll({ [r.target.layer]: { x: p.x * r.target.width, y: p.y * r.target.height } });
    },
    write: (value) => {
      const edit = active() && takeEdit(value as Recording, tsxState(), tsxPick());
      return edit ? editTsx(edit) : Promise.resolve(false);
    },
    settle: async (written) => {
      // Apply rewinds to the first sample. Drop the last sample immediately, before the load can
      // carry a constant override over every new keyframe. Keep Apply busy until the write returns.
      void untune();
      await written;
    },
    undraw: () => void untune(),
    drop: () => {},
  };
  return {
    draw: (r: Recording) => held.hold(preview, r),
    apply: () => held.commit(preview.key),
    cancel: () => held.cancel(preview.key),
  };
}
