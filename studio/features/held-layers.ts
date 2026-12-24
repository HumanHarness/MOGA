// One value shared by several picked layers (a number; a colour, switch or word, #2438), held under the hand in the tab column's header
// (tsx-layers-header.tsx; issue 1243): the `layers` adapter of held-value.ts. A drag holds the amount added to each
// layer, a number typed the number each is set to; drawn in the row and tuned on the stage for every layer at once,
// written once as one set_tsx_attrs, and tuned on the stage until the stage has loaded what was written.
import { scoped } from '../scope';
import { held, picture, type Adapter } from './held-stage';
import { editTsx } from './tsx-open';
import { addedTo, addSets, fixedSets, layersDraft, setSets, type Fixed, type LayersDraft, type Shared } from './tsx-layers';

/** What is held on each shared value, by attribute: an amount added (a drag) or a number set (typed). */
export const layersDrafts = scoped<Record<string, LayersDraft>>({});

function layersHeld(s: () => Shared, mode: 'add' | 'set'): Adapter {
  const attr = s().attr;
  const forget = () =>
    layersDrafts.update((x) => {
      const { [attr]: _, ...rest } = x;
      return rest;
    });
  const each = (v: number) => (mode === 'add' ? addedTo(s(), v) : s().values.map((x) => ({ layer: x.layer, n: v })));
  return picture({
    key: `layers:${mode}:${attr}`,
    // nothing added, or every layer at the number already: letting go there writes nothing
    doc: () => (mode === 'add' ? 0 : s().same ? s().values[0]!.n : Number.NaN),
    draw: (v) => {
      layersDrafts.update((d) => ({ ...d, [attr]: layersDraft(s(), mode, v as number) }));
      return Object.fromEntries(each(v as number).map((x) => [x.layer, { [attr]: x.n }]));
    },
    write: (v) => {
      const sets = mode === 'add' ? addSets(s(), v as number) : setSets(s(), v as number);
      return sets.length ? editTsx({ sets }) : Promise.resolve(true);
    },
    drop: (v) => {
      if (layersDrafts()[attr]?.v === v) forget();
    },
    undraw: () => {
      forget();
    },
  });
}

/** The amount a drag has added so far: drawn, nothing written. */
export const holdLayers = (s: () => Shared, by: number) => held().hold(layersHeld(s, 'add'), by);
/** The drag let go at `by`: written once, when it moved. */
export function addLayers(s: () => Shared, by: number) {
  holdLayers(s, by);
  return held().commit(layersHeld(s, 'add').key);
}
/** A number typed: each layer set to it, written once. */
export function setLayers(s: () => Shared, n: number) {
  held().hold(layersHeld(s, 'set'), n);
  return held().commit(layersHeld(s, 'set').key);
}

/** A colour, switch or word held on several layers at once (tsx-layers-fixed.tsx, #2438), by attribute. */
export const fixedDrafts = scoped<Record<string, string | boolean>>({});

function fixedHeld(f: () => Fixed): Adapter {
  const attr = f().attr;
  const forget = () =>
    fixedDrafts.update((x) => {
      const { [attr]: _, ...rest } = x;
      return rest;
    });
  return picture({
    key: `layers:fixed:${attr}`,
    // every layer at it already: letting go there writes nothing; 混合 is no value of its own
    doc: () => (f().same ? f().values[0]!.v : null),
    draw: (v) => {
      fixedDrafts.update((d) => ({ ...d, [attr]: v as string | boolean }));
      return Object.fromEntries(f().values.map((x) => [x.layer, { [attr]: v }]));
    },
    write: (v) => {
      const sets = fixedSets(f(), v as string | boolean);
      return sets.length ? editTsx({ sets }) : Promise.resolve(true);
    },
    drop: (v) => {
      if (fixedDrafts()[attr] === v) forget();
    },
    undraw: () => {
      forget();
    },
  });
}

/** A colour moved in the picker: shown on every layer at once, nothing written. */
export const holdFixed = (f: () => Fixed, v: string | boolean) => held().hold(fixedHeld(f), v);
/** A colour, switch or word set: each layer set to it, written once. */
export function setFixed(f: () => Fixed, v: string | boolean) {
  holdFixed(f, v);
  return held().commit(fixedHeld(f).key);
}
