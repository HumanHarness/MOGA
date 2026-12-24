// The Studio entry for edits under the hand. See docs/decisions/studio.md#held-values.
import { here, perScope, scoped, scopedLinked } from '../scope';
import { base } from '../api';
import { probe } from '../perf';
import { stageLoads, tsxShown } from './stage-page';
import { heldNow, holder, pictures, type Adapter as Implementation, type PictureEdit, type Overrides } from './held-value';
import { mappingDraft, saveMapping } from './held-mapping';
import { tune, tuneAll, untune } from './preview-stage';

export type { Overrides } from './held-value';
export { cancelHeld } from './held-value';

// Controls receive a key and an opaque adapter. Only the state machine can call its write.
const inner = Symbol();
export type Adapter = { readonly key: string; readonly [inner]: Implementation };
const wrap = (a: Implementation): Adapter => ({ key: a.key, [inner]: a });
probe('held', heldNow);
const shared = perScope(() => holder());
export const held = perScope((w) => {
  const h = shared(w);
  return {
    hold: (a: Adapter, v: unknown) => h.hold(a[inner], v),
    commit: h.commit,
    cancel: h.cancel,
    holding: h.holding,
    landed: h.landed,
  };
});
const stage = perScope((w) =>
  pictures({
    run: (f) => w.run(f),
    show: (change) => (Array.isArray(change) ? tune(...change) : tuneAll(change)),
    release: untune,
  }),
);

export const picture = (edit: PictureEdit) => wrap(stage().picture(edit));

/** Only graph layout and audio levels have no picture to preview. */
export const offstage = (edit: Implementation & { frame: { not: string } }) => wrap(edit);

/** A recording stays pending until Apply, even if a different field is held in the meantime. */
export function recording(edit: PictureEdit) {
  const hand = holder();
  const a = stage().picture(edit, true);
  return {
    draw: (value: unknown) => hand.hold(a, value),
    apply: () => hand.commit(a.key),
    cancel: () => hand.cancel(a.key),
  };
}

/** Removing the keyframe replaces the pending edit with the deletion. */
export function removeHeld(key: string, remove: () => Promise<boolean>) {
  shared().forget(key);
  stage().remove(key, remove());
}

/** A released drawing is no longer editable, but stays on the canvas until its
 * document reaches the stage. Several releases may share the same redraw. */
function releasedDrawings<T>(write: (value: T) => Promise<boolean>) {
  const pending = scopedLinked<T[]>(() => (base(), tsxShown(), []));
  return {
    values: () => pending(),
    async save(value: T) {
      const w = here();
      const remove = () => w.run(() => pending.update((all) => all.filter((d) => d !== value)));
      pending.update((all) => [...all, value]);
      let ok = false;
      try {
        ok = await write(value);
        return ok;
      } finally {
        w.run(() => {
          if (!pending().includes(value)) return;
          if (ok) stageLoads().afterWrite(remove);
          else remove();
        });
      }
    },
  };
}

/** A new path or shape has no element to tune yet. A mapping must remain live across seeks.
 * These previews are drawn from the draft itself and finish explicitly, never on focus change. */
export function overlay<T extends object>(key: 'pen' | 'shape' | 'mapping', write: (value: T) => Promise<boolean>, draft = scoped<T | null>(null)) {
  const session = perScope(() => holder());
  // A mapping stays editable until its source loads. Every other drawing is handed over to the stage.
  const released = key === 'mapping' ? null : releasedDrawings(write);
  function hold(value: T) {
    const a = stage().picture({
      key,
      doc: () => null,
      draw: (v) => {
        draft.set(v as T);
        return null;
      },
      write: (v) => (released ? released.save(v as T) : write(v as T)),
      drop: () => draft.set(null),
      undraw: () => draft.set(null),
    });
    session().hold(a, value);
  }
  return {
    draft: () => draft(),
    released: () => released?.values() ?? [],
    hold,
    commit: () => {
      const pending = session().commit(key);
      if (released) draft.set(null);
      return pending;
    },
    cancel: () => {
      session().cancel(key);
      // A cancelled second drag must not reactivate the first one's pending write.
      if (released) draft.set(null);
    },
  };
}

// The stage reads this draft across seeks. Only the held session can change it.
export const mapping = overlay('mapping', saveMapping, mappingDraft);

/** A field whose draft is the held value, including crop, trim and curve gestures. */
export function heldField<T>(key: string, read: () => T, show: (v: T | null) => void, over: (v: T) => Overrides, save: (v: T) => Promise<boolean>) {
  const w = here();
  const h = held(w);
  const move = (value: T) =>
    w.run(() => {
      const from = read();
      h.hold(
        picture({
          key,
          doc: () => from,
          draw: (v) => {
            show(v as T);
            return over(v as T);
          },
          write: (v) => save(v as T),
          drop: () => show(null),
          undraw: () => show(null),
        }),
        value,
      );
    });
  const commit = () => h.commit(key);
  return {
    move,
    commit,
    end: (v: T) => {
      move(v);
      return commit();
    },
    cancel: () => h.cancel(key),
  };
}
