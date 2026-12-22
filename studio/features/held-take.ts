// One preview's disposable recording. A drag in a different field must never accept an unreviewed take.
import { recording } from './held-stage';
import { takeEdit, type Recording } from './take-recording';
import { editTsx, tsxState } from './tsx-open';
import { tsxPick } from './tsx-picked';

export function heldTake(active: () => boolean) {
  return recording({
    key: 'take',
    doc: () => null,
    draw: (value) => {
      const r = value as Recording;
      const p = r.points.at(-1)!;
      return { [r.target.layer]: { x: p.x * r.target.width, y: p.y * r.target.height } };
    },
    write: (value) => {
      const edit = active() && takeEdit(value as Recording, tsxState(), tsxPick());
      return edit ? editTsx(edit) : Promise.resolve(false);
    },
    undraw: () => {},
    drop: () => {},
  });
}
