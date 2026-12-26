// Changing the elements of a composition (FR1): edit many in one call, keyframes, motion presets, a stagger, and a
// variant picked. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at their place, so the
// order every surface shows stays the same.
import { S } from './inputs.ts';
import { MG, type Project } from '../project.ts';
import type { Compiled, CompiledGroup, CompiledLayer, Components, Doc, Layer } from '../../core/types.ts';
import { propsGuide } from '../../core/props.ts';
import { elementParams, gradersOf, paramTokens } from '../../core/params.ts';
import { anchorValue } from '../../core/placement.ts';
import { paramLayerOf } from '../../core/compiled-layers.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { TIMELINE_EDIT_OPERATIONS } from './timeline-edit.ts';
import { CLIP_STILLS } from './clip-stills.ts';
import { TIMELINE_TRACK_OPERATIONS } from './timeline-tracks-edit.ts';
import { TIMELINE_GROUP_OPERATIONS } from './timeline-group.ts';
import { TIMELINE_PASTE_OPERATIONS } from './timeline-paste.ts';
import { TIMELINE_SLIP_OPERATIONS } from './timeline-slip.ts';
import { TIMELINE_AUDIO_OPERATIONS } from './timeline-audio.ts';
import { TIMELINE_ADD_OPERATIONS } from './timeline-add.ts';
import { TIMELINE_TRANSFORM_OPERATIONS } from './timeline-transform.ts';
import fs from 'node:fs';
import path from 'node:path';
import { editTsx, readTsx } from './tsx-run.ts';
import { tsxEditElements } from './tsx-edit-elements.ts';
import { tsxElementParams } from './tsx-read.ts';
import { tsxSetParam } from './tsx-elements.ts';
import { tsxSetKeyframe } from './tsx-arrange.ts';

/** The project's colour looks, as an adjustment element's lut names them ("/media/luts/<name>.cube"), by name. */
const projectLuts = (dir: string): string[] => {
  try {
    return fs
      .readdirSync(path.join(dir, 'media', 'luts'))
      .filter((f) => f.toLowerCase().endsWith('.cube'))
      .sort()
      .map((f) => `/media/luts/${f}`);
  } catch {
    return [];
  }
};

function readParams(
  c: Compiled,
  id: string,
  l: CompiledLayer,
  raw: Layer,
  components: () => Components,
  luts: () => string[],
  opts: { t?: number; stops?: boolean },
) {
  const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
  const schema = tag ? components()[tag] : undefined;
  const fps = c.meta.fps;
  const { params, keys } = elementParams(l, schema, fps, c.tokens, l.type === 'adjustment' ? luts() : undefined, raw.anim);
  const now =
    typeof opts.t === 'number' && params.length
      ? ((p) =>
          Object.fromEntries(params.map((x) => [x.name, x.prop === 'anchorX' || x.prop === 'anchorY' ? anchorValue(x.prop, p) : (p[x.prop] ?? x.value)])))(
          MG.layerProps(l, opts.t, c),
        )
      : undefined;
  const slim = opts.stops === false;
  return {
    element: id,
    ...(raw.name !== undefined ? { name: raw.name } : {}),
    type: l.type,
    ...(tag ? { tag } : {}),
    start: +l.start.toFixed(3),
    end: +l.end.toFixed(3),
    fps,
    theme: c.meta.theme,
    params: slim ? params.map(({ stops: _stops, ...p }) => p) : params,
    ...(slim ? {} : { keys, tokens: paramTokens(params, c.tokens) }),
    ...(now ? { now } : {}),
    ...((g) => (g.length ? { graded: g } : {}))(gradersOf(c, id)),
  };
}

type RowParams = Record<string, ReturnType<typeof readParams>>;
// The compiled snapshot changes with the composition, assets, components and tokens. The available colour looks
// come from filenames and only affect adjustment controls.
const preparedRows = new WeakMap<CompiledGroup, { luts: string; rows: RowParams }>();

/** The direct rows' controls, made from the same read as element_params. Limit speculative work on long compositions
 * and baked motion: the first rows get the budget, and any missing row reads its own values on demand. */
export function rowParams(project: Project, c: Compiled, doc: Doc, parent: string) {
  const g = c.groups.find((x) => x.id === parent);
  if (!g) return {};
  const luts = g.layers.some((l) => l.type === 'adjustment') ? projectLuts(project.dir) : [];
  const stamp = JSON.stringify(luts);
  const cached = preparedRows.get(g);
  if (cached?.luts === stamp) return cached.rows;
  const raw = parent ? MG.findElement(doc, parent)?.el : doc;
  if (!raw?.elements) return {};
  const layers = new Map([...g.layers, ...(c.audioLayers ?? []).filter((l) => l.group === parent)].map((l) => [l.id, l]));
  const out: [string, ReturnType<typeof readParams>][] = [];
  let components: Components | undefined;
  let segments = 0;
  for (const el of raw.elements.slice(0, 64)) {
    const l = layers.get(el.id) ?? (MG.isGroup(el) ? paramLayerOf(c, el.id) : undefined);
    if (!l || segments + l.anim.length > 2048) continue;
    segments += l.anim.length;
    out.push([
      el.id,
      readParams(
        c,
        el.id,
        l,
        el,
        () => (components ??= project.components()),
        () => luts,
        {},
      ),
    ]);
  }
  const rows = Object.fromEntries(out);
  preparedRows.set(g, { luts: stamp, rows });
  return rows;
}

export const ELEMENT_OPERATIONS: Operation[] = [
  rpcOperation('edit_elements', {
    idempotent: true,
    fr: 'FR1',
    description:
      'For TSX control mappings use elements[].mapping (read element_params first). Keep source keyframes. Change elements of a composition in one change, sending only what changes. An element is named by its id or its name. Per element, name renames it (unique in the composition). To line elements up, centre them or space them evenly, give align or distribute and let them measure the boxes on screen: do not work out x or y yourself. Per element: props (where it sits: x, y (location of its anchor in the parent), anchorX, anchorY (local px from the top left, centred by default), w, h, scale, rotate, opacity, or any prop of its type, listed at the end; tokens like "{md.sys.color.primary}"; null removes one), start and end (when it is on its composition\'s clock: seconds, "12f" or "4b"), motion (presets: [{ use, at, by? }], search kind preset lists them; null goes back to the asset\'s), keyframes (per prop a list of stops { t, v, ease? }: t from the element\'s start, ease shapes the move into that stop: a spring token such as "{md.sys.motion.spring.standard.spatial.default}", a cubic bezier [x1, y1, x2, y2] as in an editor\'s speed curve, or "linear"; null clears that prop\'s keyframes), order (front, forward, backward, back) and into (a nested composition id, "" the top). To start several one after another, give each its own start or motion at. align: { elements, edge: left | center | right | top | middle | bottom, to: frame | safe | selection | an element id }, e.g. the top edges of three cards to the top of the frame. distribute: { elements, axis: horizontal | vertical, gap? }: with gap, the first (left- or top-most) stays where it is and the rest follow it gap pixels apart, their widths measured for you; without gap, three or more spread evenly between the outer two. Moving to a corner or an edge of the frame is align too (two aligns, edge right and edge top; to safe keeps it inside the title-safe area lint checks). In either, an entry can be a list of ids that move as one, such as a card and its label: [["card1", "label1"], ["card2", "label2"]]. Give a list of aligns or distributes for several. Both measure at t (default: half-way through the first element\'s time). Many elements by one rule (a grid, a stagger, a wave, the same change to a set): script, a JavaScript body that computes and assigns them, instead of listing each one: in scope inside(id) (the elements in that nested composition: narrow to the set asked for), els (every element of every nested composition), el(id), $(glob) (elements: $("card*")), comps (the nested compositions: start, end, shift and flat placement), W, H, fps; per element e: e.anchorX, e.anchorY (local px), e.x, e.y (position of the anchor, centred by default), e.w, e.h, e.left, e.right, e.top, e.bottom (unrotated resting box), e.opacity, e.scale, e.rotate, e.fontSize to read and assign, e.set({ prop: v }), e.start, e.end (seconds on this composition\'s clock; assigning start moves it), e.shift(dt), e.motion ([{ use, at }], at from its own start; edit in place); e.g. inside("team").forEach((e, k) => { e.left = 120 + k * 300; e.motion[0].at = 0.2 + k * 0.08 }). The script reads every value itself, so it needs no read of the composition first. It runs first, and align and distribute measure where it put things; elements apply last. Props by type (a prop its type lacks is refused): ' +
      propsGuide() +
      '.',
    mutates: true,
    run: editTsx(tsxEditElements),
  }),
  rpcOperation('element_params', {
    fr: 'FR1',
    description:
      'On TSX returns depth mode and projection for top-level visual elements (threeD={true} enables a default 50mm lens in gaps, false keeps depth keys dormant, rotate is Z and originZ the pivot offset), available drivers, mapped attributes and their dependents. Pass proposeMapping to review a change without writing. The values a person tunes on a code element (its params), a component element (its schema\'s props), a shape (its kind: "" a box or its own path, ellipse, polygon, star; sides, inner, radius, fill, stroke, strokeWidth) or an adjustment element (its grade: lut, a choice among the project\'s colour looks in media/luts, "" for none; opacity as its strength, lutMix when it has a LUT, exposure, contrast, saturation, temperature, tint, each keyframed as its own prop) or a video element (its own sound: volume, 1 = as recorded, keyframed for a duck; muted); and on every element drawn in the frame its place and look, as an After Effects layer\'s transform (anchorX and anchorY in local box pixels, default half the current width and height, null when measured at layout; x and y place that anchor in the parent unless the element follows a path; scale, rotate, opacity; also on a flat inline composition whose box is its frame; group "transform"; a value a motion preset moves is left out), and on a composition element naming another composition its timing (in, rate: group "timing", set where they rest, not keyframed): each with name, prop ("param:<name>" or "attr:<name>", the prop edit_elements sets and keyframes), label, type (number, color, boolean, text or choice), min, max, step, unit, options, group (a component prop\'s "x-moga-group": the part of the picture it changes; unset, it is in the one group of the rest), its resting value and whether it can be keyframed; a keyframed one with its stops ({ t, v, ease }, t from the element\'s start, as edit_elements\' keyframes take them). keys: the moments any of them has a stop at, in time order, with the values there. With t (seconds from the element\'s start), now: each value at that moment; stops: false leaves the stops and keys out. theme and tokens (those the stops name) let a caller work out the values between keyframes itself. graded: the adjustment elements that colour-grade it on screen (drawn after it in its group or a group it is in; id, name, lut, start, end in the composition\'s time), nearest first, so a colour value set here may show differently in the film. Also lists numeric tracks explicitly keyframed on an element (such as video X/Y), cameras by @camera or <group>@camera, and audio volume.',
    run: readTsx(tsxElementParams),
  }),
  rpcOperation('set_param', {
    idempotent: true,
    fr: 'FR1',
    description:
      "Set a visual element’s or flat inline composition’s anchorX, anchorY, x, y, scale, rotate or opacity (element_params gives the names), or one of the values a person tunes on a code element, a component element, a shape, an adjustment element or a video element's sound (element_params lists them), by its name. Without t, where it rests (its \"param:<name>\" or \"attr:<name>\" prop, or an adjustment's or a video's own prop). With t (seconds from the element's start) on one that can be keyframed, its value at that moment: the keyframe there takes it, or a keyframe goes in there (the first one starts its keyframes), and the others stay as they are. With t and remove, the keyframe at t goes; with t and to, it moves to that moment (names: several values' keyframes at t move together); with t and ease, the curve into it changes (a speed curve [x1, y1, x2, y2] or \"linear\", which span the time from the keyframe before; a spring token or a spring by feel { bounce, dur }, which lands when it settles; a named curve such as \"outCubic\"; or an ease token of the project's); with t and split (no value), a keyframe goes in at t with the value already there and the motion unchanged (a speed curve or linear stretch is cut exactly in two; a spring or named curve gives the new keyframe the same curve); ts with ease sets the same curve into several of its keyframes at once, one change. fit smooths a run of a number's keyframes into fewer (from and to: the moments of its first and last keyframe, default all of them; count: how many stay, ends included, default 3; or tolerance: as few as stay within that much of the old motion): the ones kept are some of the run's own, holding their values, and the curve into each is a speed curve fitted by least squares to the motion it replaces, with the same speed on both sides of each kept keyframe (smooth: false lets it change there); it answers fitted (how many stay) and missed_by (the most the new motion misses the old one by on any frame). Only the named values' keyframes change.",
    mutates: true,
    run: editTsx(tsxSetParam),
  }),
  {
    name: 'set_keyframe',
    fr: 'FR1',
    description:
      'Add a keyframe segment to an element, or update the one with the same prop and index. "at" is the time from the element\'s start: seconds, "12f" or "1b"; it snaps to a whole frame. ease must be a {md.sys.motion.spring.*} token. Prefer a named motion preset (edit_elements motion): a hand-keyed move is a review finding.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element', 'prop', 'to', 'at'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The element id' },
        prop: { type: 'string', description: 'The prop to move, e.g. x, opacity, scale' },
        from: { description: 'Value at the start of the segment' },
        to: { description: 'Value at its end' },
        at: S.time,
        ease: { type: 'string', default: '{md.sys.motion.spring.standard.spatial.default}', description: 'A spring token' },
        index: { type: 'integer', minimum: 0, description: "Update this segment (index in the element's anim) instead of adding one" },
      },
    },
    run: editTsx(tsxSetKeyframe),
  },
  // ------------------------------------------------------------------ review (HITL)
  // the timeline's operations (trim_elements and the ones to come), listed with the elements' own
  ...TIMELINE_EDIT_OPERATIONS,
  CLIP_STILLS,
  ...TIMELINE_TRACK_OPERATIONS,
  ...TIMELINE_GROUP_OPERATIONS,
  ...TIMELINE_PASTE_OPERATIONS,
  ...TIMELINE_SLIP_OPERATIONS,
  ...TIMELINE_AUDIO_OPERATIONS,
  ...TIMELINE_ADD_OPERATIONS,
  ...TIMELINE_TRANSFORM_OPERATIONS,
];
