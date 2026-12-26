// nest_elements: elements of a composition moved into a new composition of their own, with a composition element in their
// place that shows it (After Effects' Pre-compose). Their keyframes go with them, since they count from each element's
// start, and their times shift so the new composition starts at the first of them. Nested wherever else it is wanted
// (nest_composition), one animation is made once and shown in many places, and changing it there changes every place.
// Part of the operation registry (DP6): compositions.ts lists it after nest_composition.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxNestElements } from './tsx-nest.ts';

export const NEST_ELEMENTS: Operation = rpcOperation('nest_elements', {
  fr: 'FR1',
  description:
    "Move elements of a composition into a new composition and put a composition element showing it in their place, as After Effects' Pre-compose does: reuse the result in other TSX compositions by importing it and placing it as an element. The elements keep their keyframes, boxes and order; their times shift so the new composition starts at the first of them and lasts until the last ends. It has the size, frame rate and theme of the composition they came from and a transparent ground, so it draws exactly what they drew; the element in their place covers the frame, starts and ends where they did, and goes where the first of them was in the drawing order. Only elements of the composition itself (not inside a group), and not of a composition whose elements play one after another (sequence). An element pinned to another (on, card) moves with it or not at all. In a track composition it nests clips, as Resolve's compound clip: the picked clips (from one track or several, none on a locked track) move into a new track composition, each on a track of its own track's id in the same order, times shifted to start at 0, and one clip of it lasting from the first start to the last end goes on the highest picked track when that is free there, else on a new track right above it; an effect or node on that clip applies to all it holds. Returns the new composition, the element and the elements moved (and in a track composition the track of the new clip, and any track added).",
  mutates: true,
  positional: ['composition', 'name'],
  run: editTsx(tsxNestElements),
});
