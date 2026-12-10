// Changing the elements of a composition (FR1): edit many in one call, keyframes, motion presets, a stagger, and a
// variant picked. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at their place, so the
// order every surface shows stays the same.
import { CAMERA, cameraEdit, elementOf, listOf, mutateComposition, paramTarget } from './editing.ts';
import { MOTION_LIST, S, UNIT, type Unit, oneOrMany, target, toFrame } from './inputs.ts';
import { MG, type Project } from '../project.ts';
import { cannotCollapse } from '../../core/collapse.ts';
import type { Compiled, CompiledGroup, CompiledLayer, Components, Doc, Layer } from '../../core/types.ts';
import { propsGuide } from '../../core/props.ts';
import {
  easedStop,
  elementParams,
  gradersOf,
  movedStop,
  paramSegments,
  paramTokens,
  segmentsOf,
  splitStop,
  withStop,
  withoutStop,
  type Stop,
} from '../../core/params.ts';
import { mixValue } from '../../core/core.ts';
import { runScript } from '../script.ts';
import { FIT_INPUT, fitParam } from './fit-param.ts';
import { anchorValue } from '../../core/placement.ts';
import { paramLayerOf } from '../../core/compiled-layers.ts';
import { operation, type In, type Operation } from '../operation.ts';
import fs from 'node:fs';
import path from 'node:path';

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
    params: slim ? params.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'stops'))) : params,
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
  {
    name: 'edit_elements',
    idempotent: true,
    fr: 'FR1',
    description:
      'Change elements of a composition in one change, sending only what changes. An element is named by its id or its name. Per element, name renames it (unique in the composition). To line elements up, centre them or space them evenly, give align or distribute and let them measure the boxes on screen: do not work out x or y yourself. Per element: props (where it sits: x, y (location of its anchor in the parent), anchorX, anchorY (local px from the top left, centred by default), w, h, scale, rotate, opacity, or any prop of its type, listed at the end; tokens like "{md.sys.color.primary}"; null removes one), start and end (when it is on its composition\'s clock: seconds, "12f" or "4b"), motion (presets: [{ use, at, by? }], search kind preset lists them; null goes back to the asset\'s), keyframes (per prop a list of stops { t, v, ease? }: t from the element\'s start, ease shapes the move into that stop: a spring token such as "{md.sys.motion.spring.standard.spatial.default}", a cubic bezier [x1, y1, x2, y2] as in an editor\'s speed curve, or "linear"; null clears that prop\'s keyframes), order (front, forward, backward, back) and into (a nested composition id, "" the top). To start several one after another, give each its own start or motion at. align: { elements, edge: left | center | right | top | middle | bottom, to: frame | safe | selection | an element id }, e.g. the top edges of three cards to the top of the frame. distribute: { elements, axis: horizontal | vertical, gap? }: with gap, the first (left- or top-most) stays where it is and the rest follow it gap pixels apart, their widths measured for you; without gap, three or more spread evenly between the outer two. Moving to a corner or an edge of the frame is align too (two aligns, edge right and edge top; to safe keeps it inside the title-safe area lint checks). In either, an entry can be a list of ids that move as one, such as a card and its label: [["card1", "label1"], ["card2", "label2"]]. Give a list of aligns or distributes for several. Both measure at t (default: half-way through the first element\'s time). Many elements by one rule (a grid, a stagger, a wave, the same change to a set): script, a JavaScript body that computes and assigns them, instead of listing each one: in scope inside(id) (the elements in that nested composition: narrow to the set asked for), els (every element of every nested composition), el(id), $(glob) (elements: $("card*")), comps (the nested compositions: start, end, shift and flat placement), W, H, fps; per element e: e.anchorX, e.anchorY (local px), e.x, e.y (position of the anchor, centred by default), e.w, e.h, e.left, e.right, e.top, e.bottom (unrotated resting box), e.opacity, e.scale, e.rotate, e.fontSize to read and assign, e.set({ prop: v }), e.start, e.end (seconds on this composition\'s clock; assigning start moves it), e.shift(dt), e.motion ([{ use, at }], at from its own start; edit in place); e.g. inside("team").forEach((e, k) => { e.left = 120 + k * 300; e.motion[0].at = 0.2 + k * 0.08 }). The script reads every value itself, so it needs no read of the composition first. It runs first, and align and distribute measure where it put things; elements apply last. Props by type (a prop its type lacks is refused): ' +
      propsGuide() +
      '.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        elements: {
          type: 'array',
          items: {
            type: 'object',
            required: ['element'],
            properties: {
              element: {
                type: 'string',
                description:
                  'Element id or name (timeline lists them); "@camera" is the composition\'s camera, "<nested composition>@camera" that one\'s (props and keyframes only)',
              },
              name: { type: ['string', 'null'], description: 'A new name for it, unique in the composition; null removes it' },
              props: { type: 'object', description: 'Props to set, e.g. { x: 120, opacity: 0.8, text: "Hi" }' },
              start: S.time,
              end: S.time,
              dur: { ...S.time, description: 'In a sequence: how long this part lasts; later parts move with it' },
              motion: MOTION_LIST,
              keyframes: {
                type: 'object',
                description:
                  'Per prop, its stops: { "opacity": [{ "t": 0, "v": 0 }, { "t": 0.4, "v": 1, "ease": "{md.sys.motion.spring.standard.effects.default}" }] }; ease may also be a bezier [0.4, 0, 0.2, 1] or "linear"; null clears',
              },
              order: { enum: ['front', 'forward', 'backward', 'back'] },
              into: { type: 'string', description: 'Nested composition id to move it into ("" the top)' },
              space: { enum: ['flat', 'shared', null], description: 'A nested composition only: "shared" puts its elements into the depth space it is in' },
              card: {
                type: ['string', 'null'],
                description:
                  "The element whose card this one is part of (an element of the same group, most often the card's background): it travels, turns (rotate, tiltX, tiltY), scales and fades with that element as one plane, keeping its own place on it; null takes it off",
              },
            },
          },
        },
        align: oneOrMany({
          type: 'object',
          required: ['elements', 'edge'],
          properties: {
            elements: { type: 'array', items: UNIT, minItems: 1 },
            edge: { enum: ['left', 'center', 'right', 'top', 'middle', 'bottom'] },
            to: {
              type: 'string',
              description: 'frame (default), safe (the title-safe area lint checks, 5 % in from each edge), selection (their joint box) or an element id',
            },
          },
        }),
        distribute: oneOrMany({
          type: 'object',
          required: ['elements', 'axis'],
          properties: {
            elements: { type: 'array', items: UNIT, minItems: 2 },
            axis: { enum: ['horizontal', 'vertical'] },
            gap: { type: 'number', description: 'Pixels between neighbours' },
          },
        }),
        t: { ...S.time, description: 'When align and distribute measure the boxes' },
        script: { type: 'string', minLength: 1, description: 'A JavaScript body that changes many elements by a rule (see above)' },
      },
    },
    run: async (ctx, i) => {
      const each: In[] = i.elements ?? [];
      if (!each.length && !i.align && !i.distribute && !i.script)
        throw new Error('give elements, align or distribute: elements: [{ element: "headline", props: { fontSize: 140 } }]');
      // a script with align or distribute runs first, on its own, so they measure where it put things
      let ran: ReturnType<typeof runScript> | undefined;
      let script: string | undefined = i.script;
      if (script && (i.align || i.distribute)) {
        const now = ctx.project.compiled({ composition: i.composition });
        mutateComposition(ctx, i.composition, (d) => {
          ran = runScript(d, now, ctx.project.assets() as Record<string, { motion?: unknown[] }>, script!);
        });
        script = undefined;
      }
      // align and distribute: moves worked out from the boxes on screen, applied as x / y deltas
      const moves = new Map<string, { x?: number; y?: number }>();
      const aligns: { elements: Unit[]; edge: string; to?: string }[] = [i.align ?? []].flat();
      const distributes: { elements: Unit[]; axis: string; gap?: number }[] = [i.distribute ?? []].flat();
      if (aligns.length || distributes.length) {
        const ids = [...aligns, ...distributes].flatMap((x) => x.elements.flat());
        const c = ctx.project.compiled({ composition: i.composition });
        const first = c.groups.flatMap((g) => g.layers).find((l) => l.id === ids[0]);
        const t = i.t ?? (first ? +((first.start + first.end) / 2).toFixed(3) : 0);
        const seen = (await operation('elements_at').run(ctx, { composition: i.composition, t })) as {
          elements: { element: string; box: { x: number; y: number; w: number; h: number } }[];
        };
        // an entry is an element or a list that moves as one (a card and its label): its box is their joint box
        const boxOf = (u: Unit) => {
          const bs = [u].flat().map((id) => {
            const b = seen.elements.find((e) => e.element === id)?.box;
            if (!b) throw new Error(`"${id}" is not on screen at ${t} s: give t when it shows`);
            return b;
          });
          const x = Math.min(...bs.map((b) => b.x)),
            y = Math.min(...bs.map((b) => b.y));
          return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
        };
        const W = c.meta.width,
          H = c.meta.height;
        const shift = (u: Unit, d: { x?: number; y?: number }) => {
          for (const id of [u].flat()) {
            const m = moves.get(id) ?? {};
            moves.set(id, { x: (m.x ?? 0) + (d.x ?? 0), y: (m.y ?? 0) + (d.y ?? 0) });
          }
        };
        for (const al of aligns) {
          const bs = al.elements.map(boxOf);
          const to = al.to ?? 'frame';
          const ref =
            to === 'frame'
              ? { x: 0, y: 0, w: W, h: H }
              : to === 'safe'
                ? { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 }
                : to === 'selection'
                  ? boxOf(al.elements.flat())
                  : boxOf(to);
          const e = al.edge;
          al.elements.forEach((u, k) => {
            const b = bs[k]!;
            if (e === 'left') shift(u, { x: ref.x - b.x });
            if (e === 'right') shift(u, { x: ref.x + ref.w - (b.x + b.w) });
            if (e === 'center') shift(u, { x: ref.x + ref.w / 2 - (b.x + b.w / 2) });
            if (e === 'top') shift(u, { y: ref.y - b.y });
            if (e === 'bottom') shift(u, { y: ref.y + ref.h - (b.y + b.h) });
            if (e === 'middle') shift(u, { y: ref.y + ref.h / 2 - (b.y + b.h / 2) });
          });
        }
        for (const di of distributes) {
          if (di.elements.length < 3 && di.gap === undefined) throw new Error('distribute needs three or more, or a gap');
          const h = di.axis === 'horizontal';
          const pos = (b: { x: number; y: number }) => (h ? b.x : b.y);
          const size = (b: { w: number; h: number }) => (h ? b.w : b.h);
          const row = di.elements.map((u) => ({ u, b: boxOf(u) })).sort((a, b) => pos(a.b) - pos(b.b));
          const span = pos(row.at(-1)!.b) + size(row.at(-1)!.b) - pos(row[0]!.b);
          const gap = di.gap ?? (span - row.reduce((a, r) => a + size(r.b), 0)) / (row.length - 1);
          let at = pos(row[0]!.b);
          for (const r of row) {
            shift(r.u, h ? { x: at - r.b.x } : { y: at - r.b.y });
            at += size(r.b) + gap;
          }
        }
        // a move is on the prop the element has, or its asset gives it
        for (const [id, d] of moves) {
          const now = paramLayerOf(c, id)?.props ?? {};
          const props: Record<string, number> = {};
          if (d.x) props.x = Math.round(Number(now.x ?? 0) + d.x);
          if (d.y) props.y = Math.round(Number(now.y ?? 0) + d.y);
          const was = each.find((x) => x.element === id);
          if (was) was.props = { ...props, ...was.props };
          else each.push({ element: id, props });
        }
      }
      // a script runs on the document as it is now, before the edits listed beside it
      const before = script ? ctx.project.compiled({ composition: i.composition }) : undefined;
      const doc = mutateComposition(ctx, i.composition, (d) => {
        if (before && script) ran = runScript(d, before, ctx.project.assets() as Record<string, { motion?: unknown[] }>, script);
        for (const x of each) {
          const l = elementOf(d, x.element);
          if (CAMERA.test(x.element)) cameraEdit(x, d);
          if (x.space !== undefined) {
            if (!MG.isGroup(l) && l.type !== 'composition') throw new Error(`"${x.element}" is not a nested composition: only one has a space`);
            if (!MG.isGroup(l) && x.space === 'shared') {
              const name = String(l.props?.composition ?? '');
              let child: Doc | undefined;
              try {
                child = ctx.project.get('compositions', name) as Doc;
              } catch {}
              const why = cannotCollapse(l, child ? { [name]: child } : {});
              if (why) throw new Error(`"${x.element}" cannot share the space it is in: ${why}`);
            }
            if (x.space === 'shared') l.space = 'shared';
            else delete l.space;
          }
          if (x.card !== undefined) {
            if (x.card === null) delete l.card;
            else {
              const card = elementOf(d, String(x.card));
              const group = siblingsOf(d.elements ?? [], l.id);
              if (card === l) throw new Error(`"${x.element}" cannot be on its own card`);
              if (!group?.includes(card)) throw new Error(`"${x.card}" is not in the same group as "${x.element}": a card is an element beside it`);
              if (card.card) throw new Error(`"${x.card}" is on a card itself ("${card.card}"): put "${x.element}" on "${card.card}"`);
              l.card = card.id;
            }
          }
          if (x.name === null) delete l.name;
          else if (x.name !== undefined) l.name = x.name;
          if (x.props)
            for (const [k, v] of Object.entries(x.props as Record<string, unknown>)) {
              // an attr is a component's: on a text or a picture it would be kept and never drawn
              if (k.startsWith('attr:') && ['text', 'image', 'video', 'audio', 'shape'].includes(l.type ?? ''))
                throw new Error(`"${x.element}" is a ${l.type} element, which has no attrs: set "${k.slice(5)}" itself, not "${k}"`);
              if (v === null) {
                delete (l.props ??= {})[k];
                // "attr:<prop>": null removes the attr however it was set, so the component's default shows
                const attrs = (l.props as { attrs?: Record<string, unknown> }).attrs;
                if (k.startsWith('attr:') && attrs) delete attrs[k.slice(5)];
              } else (l.props ??= {})[k] = v as never;
            }
          if (x.start !== undefined) l.start = x.start;
          if (x.end !== undefined) l.end = x.end;
          if (x.dur !== undefined) {
            // dur is a part's length in a sequence, or how long an attached element lasts; anywhere else nothing reads it
            const inSequence = (els: Layer[] | undefined, seq: boolean | undefined): boolean | undefined => {
              for (const e of els ?? []) {
                if (e.id === x.element) return !!seq || !!e.attach;
                const r = inSequence(e.elements, e.sequence);
                if (r !== undefined) return r;
              }
              return undefined;
            };
            if (!inSequence(d.elements, d.sequence))
              throw new Error(`"${x.element}" is not in a sequence, so dur would change nothing: set its start and end (and move the shots after it)`);
            l.dur = x.dur;
          }
          if (x.motion === null) delete l.motion;
          else if (x.motion !== undefined) l.motion = x.motion;
          if (x.keyframes)
            for (const [prop, stops] of Object.entries(x.keyframes as Record<string, { t: number | string; v: unknown; ease?: unknown }[] | null>)) {
              l.anim = (l.anim ?? []).filter((g) => g.prop !== prop);
              if (!stops?.length) continue;
              const at = (s: { t: number | string }) =>
                typeof s.t === 'number' ? s.t : Number(toFrame(ctx, i, s.t)) / ctx.project.compiled({ composition: i.composition }).meta.fps;
              l.anim.push(
                ...segmentsOf(
                  prop,
                  stops.map((s) => ({ t: at(s), v: s.v, ...(s.ease !== undefined ? { ease: s.ease } : {}) })),
                ),
              );
            }
          if (!l.anim?.length) delete l.anim;
        }
        // order and into last, so the edits above find each element where it was
        for (const x of each) {
          if (x.order === undefined && x.into === undefined) continue;
          const f = MG.findElement(d, x.element)!;
          if (x.into !== undefined) {
            if (x.into === x.element || (x.into && MG.isGroup(f.el) && MG.findElement({ elements: f.el.elements }, x.into)))
              throw new Error(`"${x.element}" cannot go into itself`);
            f.list.splice(f.index, 1);
            listOf(d, x.into).push(f.el);
            continue;
          }
          const ls = f.list,
            k = f.index;
          const to = x.order === 'front' ? ls.length - 1 : x.order === 'back' ? 0 : Math.max(0, Math.min(ls.length - 1, k + (x.order === 'forward' ? 1 : -1)));
          const [el] = ls.splice(k, 1);
          ls.splice(to, 0, el!);
        }
      });
      return {
        elements: each.map((x) => {
          if (CAMERA.test(x.element)) return { element: x.element, props: elementOf(doc, x.element).props, anim: elementOf(doc, x.element).anim };
          const f = MG.findElement(doc, x.element);
          return {
            element: x.element,
            ...(f?.el.name !== undefined ? { name: f.el.name } : {}),
            path: f?.path,
            props: f?.el.props,
            start: f?.el.start,
            end: f?.el.end,
            motion: f?.el.motion,
            anim: f?.el.anim,
          };
        }),
        ...(ran ? { script: ran } : {}),
      };
    },
  },
  {
    name: 'element_params',
    fr: 'FR1',
    description:
      'The values a person tunes on a code element (its params), a component element (its schema\'s props), a shape (its kind: "" a box or its own path, ellipse, polygon, star; sides, inner, radius, fill, stroke, strokeWidth) or an adjustment element (its grade: lut, a choice among the project\'s colour looks in media/luts, "" for none; opacity as its strength, lutMix when it has a LUT, exposure, contrast, saturation, temperature, tint, each keyframed as its own prop) or a video element (its own sound: volume, 1 = as recorded, keyframed for a duck; muted); and on every element drawn in the frame its place and look, as an After Effects layer\'s transform (anchorX and anchorY in local box pixels, default half the current width and height, null when measured at layout; x and y place that anchor in the parent unless the element follows a path; scale, rotate, opacity; also on a flat inline composition whose box is its frame; group "transform"; a value a motion preset moves is left out), and on a composition element naming another composition its timing (in, rate: group "timing", set where they rest, not keyframed): each with name, prop ("param:<name>" or "attr:<name>", the prop edit_elements sets and keyframes), label, type (number, color, boolean, text or choice), min, max, step, unit, options, group (a component prop\'s "x-moga-group": the part of the picture it changes; unset, it is in the one group of the rest), its resting value and whether it can be keyframed; a keyframed one with its stops ({ t, v, ease }, t from the element\'s start, as edit_elements\' keyframes take them). keys: the moments any of them has a stop at, in time order, with the values there. With t (seconds from the element\'s start), now: each value at that moment; stops: false leaves the stops and keys out. theme and tokens (those the stops name) let a caller work out the values between keyframes itself. graded: the adjustment elements that colour-grade it on screen (drawn after it in its group or a group it is in; id, name, lut, start, end in the composition\'s time), nearest first, so a colour value set here may show differently in the film. Also lists numeric tracks explicitly keyframed on an element (such as video X/Y), cameras by @camera or <group>@camera, and audio volume.',
    input: {
      type: 'object',
      required: ['composition', 'element'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The element id or name' },
        t: { type: 'number', minimum: 0, description: "A moment, seconds from the element's start: answer each value there too (now)" },
        stops: {
          type: 'boolean',
          description: 'false: leave out every stop and the keys (with t, just each value there: a small answer for a long baked path)',
        },
      },
    },
    run: (ctx, i) => {
      const doc = ctx.project.get('compositions', i.composition) as Doc;
      const id = MG.elementNames(doc).get(i.element) ?? i.element;
      const c = ctx.project.compiled({ composition: i.composition });
      const l = paramTarget(c, id, doc);
      return readParams(
        c,
        id,
        l,
        elementOf(doc, id),
        () => ctx.project.components(),
        () => projectLuts(ctx.project.dir),
        i,
      );
    },
  },
  {
    name: 'set_param',
    idempotent: true,
    fr: 'FR1',
    description:
      "Set a visual element’s or flat inline composition’s anchorX, anchorY, x, y, scale, rotate or opacity (element_params gives the names), or one of the values a person tunes on a code element, a component element, a shape, an adjustment element or a video element's sound (element_params lists them), by its name. Without t, where it rests (its \"param:<name>\" or \"attr:<name>\" prop, or an adjustment's or a video's own prop). With t (seconds from the element's start) on one that can be keyframed, its value at that moment: the keyframe there takes it, or a keyframe goes in there (the first one starts its keyframes), and the others stay as they are. With t and remove, the keyframe at t goes; with t and to, it moves to that moment (names: several values' keyframes at t move together); with t and ease, the curve into it changes (a speed curve [x1, y1, x2, y2] or \"linear\", which span the time from the keyframe before; a spring token or a spring by feel { bounce, dur }, which lands when it settles; a named curve such as \"outCubic\"; or an ease token of the project's); with t and split (no value), a keyframe goes in at t with the value already there and the motion unchanged (a speed curve or linear stretch is cut exactly in two; a spring or named curve gives the new keyframe the same curve); ts with ease sets the same curve into several of its keyframes at once, one change. fit smooths a run of a number's keyframes into fewer (from and to: the moments of its first and last keyframe, default all of them; count: how many stay, ends included, default 3; or tolerance: as few as stay within that much of the old motion): the ones kept are some of the run's own, holding their values, and the curve into each is a speed curve fitted by least squares to the motion it replaces, with the same speed on both sides of each kept keyframe (smooth: false lets it change there); it answers fitted (how many stay) and missed_by (the most the new motion misses the old one by on any frame). Only the named values' keyframes change.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'element'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The element id or name' },
        name: { type: 'string', description: 'The value by the name its page or component reads it (element_params name)' },
        names: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'With t and to: several values, their keyframes at t moved together' },
        value: { description: 'Its value: a number, a colour (a token like "{md.sys.color.primary}" or #hex), true or false, a text or one of its options' },
        t: { type: 'number', minimum: 0, description: "A moment, seconds from the element's start: set the keyframe there" },
        remove: { type: 'boolean', description: 'With t: take the keyframe at t away' },
        to: { type: 'number', minimum: 0, description: "With t: move the keyframe at t to this moment (seconds from the element's start)" },
        ease: {
          description:
            'With t (or ts): the curve into the keyframe: [x1, y1, x2, y2], "linear", a spring token, { bounce, dur }, a named curve ("outBack(1.7)") or an ease token',
        },
        split: { type: 'boolean', description: 'With t and no value: add a keyframe at t holding the value there, the motion unchanged' },
        ts: {
          type: 'array',
          items: { type: 'number', minimum: 0 },
          minItems: 1,
          description: "With ease: several keyframes' moments (seconds from the element's start), each eased the same, in one change",
        },
        fit: FIT_INPUT,
      },
    },
    run: (ctx, i) => {
      const names: string[] = i.names ?? (i.name !== undefined ? [i.name] : []);
      if (!names.length) throw new Error('set_param takes name (or names, to move several keyframes)');
      if (names.length > 1 && i.to === undefined) throw new Error('names is for moving several keyframes: give t and to');
      if (i.fit) return fitParam(ctx, i);
      const edits = i.remove || i.to !== undefined || i.ease !== undefined || i.split;
      if (i.value === undefined && !edits) throw new Error('set_param takes a value (or t with remove, to, ease or split)');
      if (i.ts && (i.ease === undefined || i.value !== undefined || i.remove || i.to !== undefined || i.split))
        throw new Error('ts is for easing several keyframes: give ease alone');
      if (edits && typeof i.t !== 'number' && !i.ts) throw new Error('remove, to, ease and split take t: the moment of the keyframe');
      if (i.split && i.value !== undefined) throw new Error('split takes no value: the keyframe holds the value already at t');
      const raw = ctx.project.get('compositions', i.composition) as Doc;
      const id = MG.elementNames(raw).get(i.element) ?? i.element;
      const c = ctx.project.compiled({ composition: i.composition });
      const l = paramTarget(c, id, raw);
      const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
      const { params } = elementParams(
        l,
        tag ? ctx.project.components()[tag] : undefined,
        c.meta.fps,
        c.tokens,
        projectLuts(ctx.project.dir),
        elementOf(raw, id).anim,
      );
      const fps = c.meta.fps;
      const ps = names.map((n) => {
        const p = params.find((x) => x.name === n);
        if (!p)
          throw new Error(
            params.length
              ? `"${id}" has no value "${n}" (it has ${params.map((x) => x.name).join(', ')})`
              : `"${id}" has no values to tune: a code element's params, a component's props, a shape's, an adjustment's grade and a video's sound have them`,
          );
        if ((p.prop === 'anchorX' || p.prop === 'anchorY') && i.value !== undefined && !(typeof i.value === 'number' && Number.isFinite(i.value)))
          throw new Error(`"${p.name}" takes a finite number in local pixels; edit_elements props with null restores the automatic centre`);
        if (p.type === 'choice' && i.value !== undefined && !p.options?.includes(String(i.value))) throw new Error(`"${n}" is one of ${p.options?.join(', ')}`);
        return p;
      });
      return mutateComposition(ctx, i.composition, (d) => {
        const el = elementOf(d, id);
        for (const p of ps) {
          const stops = 'stops' in p ? (p.stops as Stop[]) : [];
          if (i.ts && p.keyable) {
            const next = (i.ts as number[]).reduce((s, t) => easedStop(s, t, i.ease, fps), stops);
            el.anim = [...(el.anim ?? []).filter((g) => g.prop !== p.prop), ...paramSegments(p.prop, next)];
            continue;
          }
          if (typeof i.t !== 'number' || !p.keyable) {
            if (i.value !== undefined) el.props = { ...el.props, [p.prop]: i.value };
            continue;
          }
          const here = () => {
            const props = MG.layerProps(l, i.t, c);
            if (p.prop === 'anchorX' || p.prop === 'anchorY') {
              const anchor = anchorValue(p.prop, props);
              if (anchor === null) throw new Error(`"${p.name}" follows its intrinsic size: give a numeric keyframe value in local pixels`);
              return anchor;
            }
            return props[p.prop] ?? p.value;
          };
          const mix = (a: unknown, b: unknown, k: number) => mixValue(a as never, b as never, k, c.tokens, c.meta.theme);
          const next = i.split
            ? splitStop(stops, i.t, fps, mix, here())
            : i.remove
              ? withoutStop(stops, i.t, fps)
              : i.to !== undefined
                ? movedStop(stops, i.t, i.to, fps)
                : i.ease !== undefined && i.value === undefined
                  ? easedStop(stops, i.t, i.ease, fps)
                  : ((s) => (i.ease !== undefined ? easedStop(s, i.t, i.ease, fps) : s))(withStop(stops, i.t, i.value, fps));
          el.anim = [...(el.anim ?? []).filter((g) => g.prop !== p.prop), ...paramSegments(p.prop, next)];
        }
        if (!el.anim?.length) delete el.anim;
      });
    },
  },
  {
    name: 'set_keyframe',
    fr: 'FR1',
    description:
      'Add a keyframe segment to an element, or update the one with the same prop and index. "at" is the time from the element\'s start: seconds, "12f" or "1b"; it snaps to a whole frame. ease must be a {md.sys.motion.spring.*} token. Prefer set_motion with a named preset: a hand-keyed move is a review finding.',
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
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = elementOf(d, i.element);
        l.anim = l.anim || [];
        const seg = {
          prop: i.prop,
          ...(i.from !== undefined ? { from: i.from } : {}),
          to: i.to,
          at: i.at,
          ease: i.ease || '{md.sys.motion.spring.standard.spatial.default}',
        };
        if (i.index !== undefined) {
          if (!l.anim[i.index]) throw new Error(`no segment ${i.index} on ${i.element}`);
          l.anim[i.index] = seg;
        } else l.anim.push(seg);
      }),
  },
  // ------------------------------------------------------------------ review (HITL)
  {
    name: 'set_motion',
    idempotent: true,
    fr: 'FR1',
    description:
      "Set an element's motion presets, or several elements' at once with elements: motion: [{ use, at, by? }] (use: a preset from search kind preset; at: from the element's start, seconds, \"12f\" or \"1b\"; by: how far, replacing the preset's relative distance). It replaces the element's list, and the asset's; [] means no preset motion, null goes back to the asset's.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The element id' },
        motion: MOTION_LIST,
        elements: {
          type: 'array',
          description: 'Several elements in one change, instead of element and motion',
          items: { type: 'object', required: ['element', 'motion'], properties: { element: { type: 'string' }, motion: MOTION_LIST } },
        },
      },
    },
    run: (ctx, i) => {
      const each: { element: string; motion: Layer['motion'] | null }[] =
        i.elements ?? (i.element && i.motion !== undefined ? [{ element: i.element, motion: i.motion }] : []);
      if (!each.length) throw new Error('set_motion takes element and motion, or elements: [{ element, motion }]');
      return mutateComposition(ctx, i.composition, (d) => {
        for (const x of each) {
          const l = elementOf(d, x.element);
          if (x.motion === null) delete l.motion;
          else l.motion = x.motion;
        }
      });
    },
  },
  {
    name: 'stagger_layers',
    fr: 'FR1',
    description:
      'Start several elements one after another, the way Anime.js stagger() does: each element\'s first motion preset starts at `at` plus `each` seconds per step of distance from where the wave starts (from: first, last, center, edges, random, an index in elements, or [x, y] as fractions of the box they fill). Distance is measured on the frame, so a grid of cards waves out in rings from the centre; ease (a named curve, "in(2)", "out(3)") bends the spread, seed fixes random. Returns each element\'s new start (whole frames). Elements the wave starts together (mirrored cards) get allow.together, so motion/stagger knows it is meant.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'elements', 'each'],
      properties: {
        composition: S.composition,
        elements: { type: 'array', items: { type: 'string' }, minItems: 2, description: 'Element ids, in order (first and last follow it)' },
        at: {
          type: 'number',
          minimum: 0,
          description: 'Seconds from the start of the composition the first element is in that the wave starts (default: the earliest start now)',
        },
        each: { type: 'number', exclusiveMinimum: 0, maximum: 1, description: 'Seconds per step' },
        from: {
          oneOf: [
            { enum: ['first', 'last', 'center', 'edges', 'random'] },
            { type: 'integer', minimum: 0 },
            { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          ],
        },
        ease: { type: 'string', description: 'A named curve that bends the spread' },
        seed: { type: 'integer', minimum: 1 },
      },
    },
    run: (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const compiled = (i.elements as string[]).map((id) => {
        const k = MG.layerOf(c, id);
        if (!k) throw new Error(`element "${id}" not found`);
        return k;
      });
      // one clock for the wave: the composition the first element is in; each element's own times count from its start
      const zero = MG.groupOf(c, compiled[0].group)!.start;
      const assets = ctx.project.assets();
      const out: { element: string; at: number; frame: number }[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        const ls = (i.elements as string[]).map((id) => elementOf(d, id));
        const motions = ls.map((l) => structuredClone(l.motion ?? (l.use ? assets[l.use]?.motion : undefined) ?? []));
        const bare = ls.filter((_, j) => !motions[j].length).map((l) => l.id);
        if (bare.length) throw new Error(`no motion preset on ${bare.join(', ')}: give each element an entrance with edit_elements (motion) first`);
        const points = ls.map((_l, j): [number, number] => {
          const p = compiled[j].props;
          const n = (k: string) => Number(MG.resolve(p[k] as any, c.tokens)) || 0;
          return [n('x') + n('w') / 2, n('y') + n('h') / 2];
        });
        // starts land on whole frames ("12f"), as everything that renders does
        const fps = c.meta.fps;
        const secs = (t: unknown) => (typeof t === 'string' && /^\d+f$/.test(t) ? parseInt(t) / fps : Number(t) || 0);
        const off = compiled.map((k) => k.start - zero);
        const base = i.at ?? Math.min(...motions.map((m, j) => off[j] + secs(m[0].at)));
        const delays = MG.staggerDelays(points, { each: i.each, from: i.from, ease: i.ease, seed: i.seed });
        ls.forEach((l, j) => {
          const f = Math.round((base + delays[j]) * fps);
          motions[j][0].at = `${f - Math.round(off[j] * fps)}f`;
          l.motion = motions[j];
          out.push({ element: l.id, at: +(f / fps).toFixed(3), frame: f });
        });
        // mirrored layers of one wave start together on purpose: say so where motion/stagger reads it
        ls.forEach((l, j) => {
          const twin = out.some((o, k) => k !== j && o.frame === out[j].frame);
          if (twin) l.allow = { ...l.allow, together: `one stagger wave from ${JSON.stringify(i.from ?? 'first')}` };
          else if (l.allow?.together) {
            const { together: _, ...rest } = l.allow;
            l.allow = Object.keys(rest).length ? rest : undefined;
          }
        });
      });
      return out;
    },
  },
  {
    name: 'pick_variant',
    fr: 'FR1',
    description:
      'A person compared variants and picked one (Anime.js keeps versions to switch between; here the choice is taste): the picked composition is marked good and every other one bad, on the same element (or nested composition) when given (else the whole composition), each mark naming what it was compared with. They become cases like any mark, so after a few picks distill can say what the person keeps choosing. Make the variants first as separate compositions (copies with one thing changed: a curve, a stagger, a timing).',
    mutates: true,
    input: {
      type: 'object',
      required: ['variants', 'pick'],
      properties: {
        variants: { type: 'array', items: S.composition, minItems: 2, description: 'The compositions compared' },
        pick: { ...S.composition, description: 'The one the person chose (one of variants)' },
        element: { type: 'string', description: 'The element or nested composition compared (same id in every variant)' },
        note: { type: 'string', minLength: 1, description: "Why, in the person's words" },
        still: { type: 'boolean', default: false, description: 'Render the judged frame next to each mark' },
      },
    },
    run: async (ctx, i) => {
      const variants = [...new Set(i.variants as string[])];
      if (!variants.includes(i.pick)) throw new Error(`pick "${i.pick}" is not one of the variants`);
      for (const v of variants) ctx.project.get('compositions', v);
      const mark = operation('mark_example');
      const scope = i.element ? 'element' : 'composition';
      const others = variants.filter((v) => v !== i.pick);
      const out = [];
      for (const v of variants) {
        const good = v === i.pick;
        const said = good ? `picked over ${others.join(', ')}` : `${i.pick} was picked over this`;
        out.push(
          await mark.run(ctx, {
            verdict: good ? 'good' : 'bad',
            scope,
            composition: v,
            ...(i.element ? { element: i.element } : {}),
            note: i.note ? `${i.note} (${said})` : said,
            tags: ['variant'],
            still: i.still ?? false,
            clip: false,
          }),
        );
      }
      return out;
    },
  },
];

/** The elements beside the one with this id (its group's), or undefined when it is not there. */
function siblingsOf(els: Layer[], id: string): Layer[] | undefined {
  if (els.some((e) => e.id === id)) return els;
  for (const e of els) {
    const found = e.elements && siblingsOf(e.elements, id);
    if (found) return found;
  }
  return undefined;
}
