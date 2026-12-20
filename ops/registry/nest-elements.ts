// nest_elements: elements of a composition moved into a new composition of their own, with a composition element in their
// place that shows it (After Effects' Pre-compose). Their keyframes go with them, since they count from each element's
// start, and their times shift so the new composition starts at the first of them. Nested wherever else it is wanted
// (nest_composition), one animation is made once and shown in many places, and changing it there changes every place.
// Part of the operation registry (DP6): compositions.ts lists it after nest_composition.
import { CLEAR } from '../../core/ground.ts';
import type { Doc, Layer } from '../../core/types.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { MG } from '../project.ts';
import { mutateComposition } from './editing.ts';
import { coded } from '../../core/error-code.ts';

/** The fields by which one element names another of its composition. */
const POINTERS = ['on', 'card'] as const;

/** The element that an element (or one inside it) points at on the other side of the move: one that stays when it
 * moves (`moves`), one that moves when it stays. */
function pointsAcross(l: Layer, moved: Set<string>, moves: boolean): string | undefined {
  for (const k of POINTERS) {
    const to = l[k];
    if (typeof to === 'string' && moved.has(to) !== moves) return to;
  }
  for (const c of l.elements ?? []) {
    const hit = pointsAcross(c, moved, moves);
    if (hit) return hit;
  }
  return undefined;
}

/** The ids of an element and of everything inside it. */
const idsIn = (l: Layer): string[] => [l.id, ...(l.elements ?? []).flatMap(idsIn)];

export const NEST_ELEMENTS: Operation = rpcOperation('nest_elements', {
  fr: 'FR1',
  description:
    "Move elements of a composition into a new composition and put a composition element showing it in their place, as After Effects' Pre-compose does: reuse the result in other TSX compositions by importing it and placing it as an element. The elements keep their keyframes, boxes and order; their times shift so the new composition starts at the first of them and lasts until the last ends. It has the size, frame rate and theme of the composition they came from and a transparent ground, so it draws exactly what they drew; the element in their place covers the frame, starts and ends where they did, and goes where the first of them was in the drawing order. Only elements of the composition itself (not inside a group), and not of a composition whose elements play one after another (sequence). An element pinned to another (on, card) moves with it or not at all. In a track composition it nests clips, as Resolve's compound clip: the picked clips (from one track or several, none on a locked track) move into a new track composition, each on a track of its own track's id in the same order, times shifted to start at 0, and one clip of it lasting from the first start to the last end goes on the highest picked track when that is free there, else on a new track right above it; an effect or node on that clip applies to all it holds. Returns the new composition, the element and the elements moved (and in a track composition the track of the new clip, and any track added).",
  mutates: true,
  positional: ['composition', 'name'],
  run: (ctx, i) => {
    const p = ctx.project;
    if (p.list('compositions').includes(i.name))
      throw coded('composition/taken', { name: i.name }, `composition "${i.name}" exists already: pass another name`);
    const doc = p.get('compositions', i.composition) as Doc;
    if (doc.sequence)
      throw new Error(`the elements of ${i.composition} play one after another (sequence): their times follow from their order, so none can be moved out`);
    const found = (i.elements as string[]).map((x) => {
      const f = MG.findElement(doc, x);
      if (!f) throw new Error(`${i.composition} has no element "${x}" (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
      if (f.list !== doc.elements)
        throw new Error(`"${x}" is inside a group of ${i.composition}: only its own elements can be nested (move it out of the group first)`);
      return f;
    });
    const ids = [...new Set(found.map((f) => f.el.id))];
    const moved = new Set(found.flatMap((f) => idsIn(f.el)));
    // an element pinned to one that stays (or the other way round) would lose what it is pinned to
    for (const l of doc.elements ?? []) {
      const inside = ids.includes(l.id);
      const to = pointsAcross(l, moved, inside);
      if (to) throw new Error(`"${l.id}" is pinned to "${to}" (on or card), which ${inside ? 'stays' : 'moves'}: nest them together`);
    }
    // a camera's focus may follow an element ("@hero"), in keyframes too
    const cam = JSON.stringify(doc.camera ?? {});
    const followed = [...moved].find((x) => cam.includes(JSON.stringify(`@${x}`)));
    if (followed) throw new Error(`the camera's focus follows "${followed}": a focus cannot follow an element into another composition`);
    // in a depth space each element is drawn at its own depth; inside a flat composition they would be one card
    if (doc.camera?.props?.lens !== undefined)
      throw new Error(`${i.composition} is a depth space (its camera has a lens): its elements cannot be nested in another composition`);
    const still = found.find((f) => f.el.fixed);
    if (doc.camera && still)
      throw new Error(`"${still.el.id}" stays on the frame while the camera moves (fixed): inside another composition it would move with it`);
    const c = p.compiled({ composition: i.composition });
    // a group of elements is compiled as a group, a sound under the composition as neither drawn
    const span = ids.map((id) => MG.timedOf(c, id)!).map((l) => ({ start: l.start, end: l.end }));
    const from = Math.min(...span.map((s) => s.start));
    const to = Math.max(...span.map((s) => s.end));
    if (!(to > from)) throw new Error(`the elements are never on screen (${from}–${to} s): there is nothing to nest`);
    const fps = c.meta.fps;
    const r = (x: number) => Math.round(x * fps) / fps;
    const shifted = [...(doc.elements ?? [])]
      .filter((l) => ids.includes(l.id))
      .map((l) => {
        const s = span[ids.indexOf(l.id)];
        // times as numbers, from the new composition's start; keyframes count from the element's start and stay
        return {
          ...structuredClone(l),
          start: +r(s.start - from).toFixed(4),
          end: +r(s.end - from).toFixed(4),
        };
      });
    const meta = c.meta;
    mutateComposition(
      ctx,
      i.name,
      () => ({
        version: MG.DOC_VERSION,
        meta: {
          width: meta.width,
          height: meta.height,
          fps,
          duration: +r(to - from).toFixed(4),
          theme: meta.theme,
          background: CLEAR,
        },
        elements: shifted,
      }),
      true,
    );
    const id = i.id ?? i.name;
    try {
      mutateComposition(ctx, i.composition, (d) => {
        const at = d.elements!.findIndex((l) => ids.includes(l.id));
        const left = d.elements!.filter((l) => !ids.includes(l.id));
        if (MG.findElement({ ...d, elements: left }, id))
          throw coded('element/taken', { id }, `${i.composition} has an element "${id}" already: pass another id`);
        const before = d.elements!.slice(0, at).filter((l) => !ids.includes(l.id)).length;
        left.splice(before, 0, {
          id,
          type: 'composition',
          start: +r(from).toFixed(4),
          end: +r(to).toFixed(4),
          props: { composition: i.name, x: meta.width / 2, y: meta.height / 2 },
        } as Layer);
        d.elements = left;
      });
    } catch (e) {
      // nothing half done: the new composition goes again
      p.remove('compositions', i.name);
      throw e;
    }
    return {
      composition: i.composition,
      element: id,
      nested: i.name,
      moved: ids,
      start: +r(from).toFixed(4),
      end: +r(to).toFixed(4),
    };
  },
});
