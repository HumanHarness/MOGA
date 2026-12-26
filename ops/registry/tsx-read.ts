import { placeTsxNotes } from '../feedback.ts';
import { notesFor, unreadOn, withUnread } from '../inbox.ts';
import { Library } from '../library.ts';
import { repeatsIn } from './tsx-judge.ts';
import { mediaFindings } from '../tsx-media.ts';
import { labelFindings } from '../tsx-meta.ts';
import { projectFindings } from '../tsx-rules.ts';
import { attributes } from '../../core/tsx-properties.ts';
import { isAnimatorAttr, UNIT_VALUES } from '../../core/text-animator.ts';
import { reads } from '../../core/tsx-dependencies.ts';
// The read operations on a TSX composition (compositions/<name>.tsx): what `timeline`, `elements_at` and `lint`
// answer for one, from the engine's compiler (ops/tsx-compile.ts) instead of the JSON document's renderer. Same
// shapes where the JSON answer has them: each element on a frame with its box, center, corners, place and margins.
// Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { toFrames } from '../../core/core.ts';
import { nearest, type NearBox } from '../../core/near.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { Context } from '../context.ts';
import * as history from '../history.ts';
import { versionSource } from '../engine-history.ts';
import { importedFile, isTsxPath, printTree, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { readTsx } from '../tsx-nodes.ts';
import { drawnLang } from '../tsx-target.ts';
import { untranslated } from './tsx-words.ts';
import { instanceAttrs, trackKind, resting, rigControls, keyable } from '../../core/tsx-inputs.ts';
import { dependencies } from '../../core/tsx-dependencies.ts';
import type { MappingInput } from '../../core/mapping-input.ts';
import { drivers, earlier, planMapping, readMap } from '../../core/tsx-mapping.ts';
import { layerRef, valueOf, displayNameOf } from '../../core/tsx-values.ts';
import { numberOf, windowOf } from '../../core/tsx-time.ts';
import { placedAt } from '../../core/tsx-source.ts';
import { compositionLength } from '../tsx-length.ts';
import { isTrackTree, lanes, switchOf } from '../../core/tsx-tracks.ts';
import { knownMedia, readAhead } from '../media-read.ts';
import { videoPath } from '../media-ids.ts';
import { canSwitchDepth, inDepth, depthInfo, visibleTransform } from '../../core/layer-depth.ts';
import {
  tsxCameras,
  camerasIn,
  compileTsx,
  compileTsxSources,
  tsxSources,
  tsxSourcesAt,
  soundEffectKinds,
  tsxBoxesAt,
  tsxProps,
  type TsxProp,
  type TsxBox,
  type TsxDiagnostic,
  type TsxElement,
  type TsxSummary,
} from '../tsx-compile.ts';
import { parseTsx } from '../tsx-parse.ts';
import { withPageParams } from './page-params.ts';
import { geometry } from './place.ts';
import type { Lint } from '../../core/chat-rpc.ts';
import type { ItemText } from '../../core/edit-rpc.ts';
import type { LayerSwitches, RowClip, TimelineRow, TimelineRows } from '../../core/timeline-edit-rpc.ts';
import type { ElementParams, ParamType } from '../../core/params.ts';
import type { PlacedFrame, PlacedStretch, TimelineOverview, TimelineResult, TsxElementInfo } from '../../core/timeline-rpc.ts';
import { refused, type Refusal } from '../../core/error-code.ts';

type Time = number | string;
export type TsxReadInput = {
  t?: Time | Time[];
  to?: Time;
  element?: string;
  region?: NearBox;
  near?: string[];
  max?: number;
};

/** The TSX composition an input names (`composition`, by name or path), or null when it names none: then the JSON
 * operations answer. */
export function tsxOf(ctx: Context, i: { composition?: string }): string | null {
  if (!i.composition) return null;
  const rel = isTsxPath(i.composition) ? i.composition : `compositions/${i.composition}.tsx`;
  return isTsxPath(rel) && fs.existsSync(path.join(ctx.project.dir, rel)) ? rel : null;
}

const where = (d: TsxDiagnostic) => `${d.file ? `${d.file}:` : ''}${d.line}:${d.column}`;

const compiled = async (ctx: Context, rel: string) => compositionOf(rel, await compileTsx(ctx.project.dir, rel));
function compositionOf(rel: string, s: TsxSummary) {
  if (!s.composition) {
    const errors = s.diagnostics.filter((d) => d.severity === 'error');
    throw new Error(`${rel} does not compile: ${errors.map((d) => `${where(d)} ${d.message}`).join('; ') || 'no composition'}`);
  }
  return { ...s, composition: s.composition };
}

/** Each element by id with its kind, parent, and start and end on the composition's clock where written as numbers;
 * one with no length of its own ends with its parent. */
function index(els: TsxElement[], duration: number) {
  const by = new Map<string, { kind: string; in?: string; start?: number; end?: number; composition?: string }>();
  // The compiler puts the picture an effect takes in a group of its own, and Glow and Shadow draw it twice. Index the
  // picture where that group stands, without the group. Only shared ids need their full path.
  // A null path means the box is the generated wrapper itself. Its children still have editable paths.
  const paths = new Map<string, string | null>();
  const entries: { id: string; parent: string; path: string; el: TsxElement; start: number; end: number | undefined }[] = [];
  const ids = new Set<string>();
  const shared = new Set<string>();
  const walk = (list: TsxElement[], parent: string, prefix: string, at: number, until: number | undefined) => {
    for (const el of list) {
      // a copy drawn as another layer's matte
      if (el.effectPass) continue;
      const id = el.id;
      const path = prefix + id;
      if (el.effectPicture) {
        paths.set(path, null);
        walk(el.children ?? [], parent, path + '/', at, until);
        continue;
      }
      const start = at + (el.start ?? 0);
      const end = el.duration !== undefined ? start + el.duration : until;
      if (ids.has(id)) shared.add(id);
      ids.add(id);
      entries.push({ id, parent, path, el, start, end });
      // the masked or blurred copy holds the picture's elements again
      if (el.children?.[0]?.effectPass) continue;
      walk(el.children ?? [], parent ? parent + '/' + id : id, path + '/', start, end);
    }
  };
  walk(els, '', '', 0, duration);
  for (const { id, parent, path, el, start, end } of entries) {
    const name = parent && shared.has(id) ? parent + '/' + id : id;
    const direct = parent.split('/').at(-1)!;
    const owner = shared.has(direct) ? parent : direct;
    if (parent) paths.set(path, parent + '/' + id);
    by.set(name, {
      kind: el.kind,
      start,
      ...(end !== undefined ? { end } : {}),
      ...(parent ? { in: owner } : {}),
      ...(el.composition ? { composition: el.composition } : {}),
    });
  }
  return { by, paths };
}

/** The axis-aligned box around a drawn element's corners, in whole composition pixels. */
function boxOf(b: TsxBox): NearBox {
  const xs = b.quad.map((q) => q[0]);
  const ys = b.quad.map((q) => q[1]);
  const x = Math.round(Math.min(...xs));
  const y = Math.round(Math.min(...ys));
  return { x, y, w: Math.round(Math.max(...xs)) - x, h: Math.round(Math.max(...ys)) - y };
}

const overlaps = (a: NearBox, b: NearBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

type Compiled = Awaited<ReturnType<typeof compiled>>['composition'];

/** What is drawn at t (one time or a list), or through the stretch from t to `to`: each element with its box and where
 * it sits in the frame. */
async function drawn(ctx: Context, rel: string, c: Compiled, { by, paths }: ReturnType<typeof index>, i: TsxReadInput & { t: Time | Time[] }) {
  const last = Math.max(0, Math.round(c.duration * c.fps) - 1);
  const seconds = (t: Time) => Math.min(last, Math.max(0, Math.round(toFrames(t, c.fps)))) / c.fps;
  const shown = (frame: TsxBox[]) =>
    frame
      .filter((b) => b.visible)
      .flatMap((b) => {
        const path = [...b.within].reverse().concat(b.id).join('/');
        const editable = paths.get(path);
        if (editable === null) return [];
        const key = editable ?? b.id;
        const parent = (by.get(key) ?? by.get(b.id))?.in;
        const item = { element: b.id, ...(parent ? { in: parent } : {}), box: boxOf(b), asset: null, good: [], bad: [] };
        return { key, item };
      })
      .filter(({ item }) => !i.region || overlaps(item.box, i.region));
  type Item = ReturnType<typeof shown>[number]['item'];
  const placed = <E extends { box: NearBox }>(e: E) => ({ ...e, ...geometry(e.box, c.width, c.height) });
  const framesAt = async (times: number[]) => {
    const got = await tsxBoxesAt(ctx.project.dir, rel, times);
    if ('diagnostics' in got) throw new Error(`${rel} does not compile`);
    return got.frames;
  };
  const t = i.t;

  if (i.to !== undefined) {
    if (i.near) throw new Error('near is about one frame: give t without to');
    if (Array.isArray(t)) throw new Error('with to, t is one time: the start of the stretch');
    const [a, b] = [seconds(t), seconds(i.to)].sort((x, y) => x - y) as [number, number];
    // every frame of a short stretch, at most 48 through a long one
    const n = Math.round((b - a) * c.fps);
    const step = Math.max(1, Math.ceil(n / 48));
    const times: number[] = [];
    for (let f = 0; f <= n; f += step) times.push(a + f / c.fps);
    if (times.at(-1) !== b) times.push(b);
    const seen = new Map<string, Item & { boxTo?: NearBox; from: number; to: number }>();
    (await framesAt(times)).forEach((frame, k) => {
      const at = +times[k]!.toFixed(3);
      for (const { key, item: e } of shown(frame)) {
        const had = seen.get(key);
        if (!had) seen.set(key, { ...e, from: at, to: at });
        else {
          had.to = at;
          const moved = e.box.x !== had.box.x || e.box.y !== had.box.y || e.box.w !== had.box.w || e.box.h !== had.box.h;
          if (moved) had.boxTo = e.box;
          else delete had.boxTo;
        }
      }
    });
    const elements = [...seen.values()].map((e) => {
      const to = e.boxTo && geometry(e.boxTo, c.width, c.height);
      return { ...placed(e), ...(to ? { placeTo: to.place, centerTo: to.center } : {}) };
    });
    return { from: +a.toFixed(3), to: +b.toFixed(3), compositions: [c.id], elements } satisfies PlacedStretch;
  }

  const times = (Array.isArray(t) ? t : [t]).map(seconds);
  const frames = (await framesAt(times)).map((frame, k) => {
    const visible = shown(frame);
    let elements: (Item & { gap?: number })[];
    if (i.near) {
      // A bare id picks all copies. Rank their neighbours by path so each gap stays with its own box.
      const at = new Map(visible.map(({ key, item }) => [key, item]));
      const names = new Set(i.near);
      const picked = visible.filter(({ key, item }) => names.has(key) || names.has(item.element)).map(({ key }) => key);
      const boxes = visible.map(({ key, item }) => ({ element: key, box: item.box }));
      elements = nearest(boxes, picked, { w: c.width, h: c.height }, i.max).map((n) => ({ ...at.get(n.element)!, gap: n.gap }));
    } else elements = visible.map(({ item }) => item);
    return {
      t: +times[k]!.toFixed(3),
      frame: Math.round(times[k]! * c.fps),
      compositions: [c.id],
      elements: elements.map(placed),
    } satisfies PlacedFrame;
  });
  return Array.isArray(t) ? frames : frames[0]!;
}

/** `elements_at` for a TSX composition. */
export async function tsxElementsAt(ctx: Context, rel: string, i: TsxReadInput & { t: Time | Time[] }): Promise<PlacedFrame | PlacedFrame[] | PlacedStretch> {
  const c = (await compiled(ctx, rel)).composition;
  return drawn(ctx, rel, c, index(c.elements, c.duration), i);
}

type Written = { el: TsxEl; path: string; drawn: string; file?: string };

/** Where the element `name` names is written: in this file, or, for what a component draws (`card/title`: `title` in the
 * file `<Card id="card">` is imported from), in that file. `path` is its ids from the file's root, and `drawn` its name on
 * the composition, as `timeline` lists it. */
function writtenAt(ctx: Context, rel: string, tree: TsxTree, name: string): Written | Refusal {
  const here = findElement(tree, name);
  if (!('why' in here)) return { el: here.el, path: here.path.join('/'), drawn: here.path.slice(1).join('/') };
  const ids = name.split('/');
  for (let n = ids.length - 1; n > 0; n--) {
    const placed = findElement(tree, ids.slice(0, n).join('/'));
    const file = 'why' in placed ? undefined : importedFile(tree, rel, placed.el.tag);
    if ('why' in placed || !file) continue;
    const inside = writtenAt(ctx, file, readTsx(ctx.project.dir, file).tree, ids.slice(n).join('/'));
    if ('why' in inside) continue;
    return { ...inside, drawn: `${placed.el.id}/${inside.file ? inside.drawn : inside.el.id}`, file: inside.file ?? file };
  }
  return here;
}

/** `timeline` for a TSX composition: with t, what is drawn then; with element, that element as written too; with
 * neither, a track for each element. */
export async function tsxTimeline(ctx: Context, rel: string, i: TsxReadInput): Promise<TimelineResult> {
  const c = (await compiled(ctx, rel)).composition;
  const size = { width: c.width, height: c.height };
  const indexed = index(c.elements, c.duration);
  const { by } = indexed;
  let whole: { path: string; tsx: TsxElementInfo } | undefined;
  if (i.element) {
    const found = writtenAt(ctx, rel, readTsx(ctx.project.dir, rel).tree, i.element);
    if ('why' in found) {
      const drawnAs = [...by.keys()].filter((name) => name.endsWith('/' + i.element));
      throw refused(drawnAs.length ? { ...found, why: `${found.why}: it is drawn as ${drawnAs.map((n) => `\`${n}\``).join(' or ')}` } : found);
    }
    const { el, path, file, drawn } = found;
    whole = { path, tsx: { id: el.id, tag: el.tag, attrs: el.attrs, ...(by.get(drawn) ?? (file ? {} : by.get(el.id))), ...(file ? { file } : {}) } };
  }
  // an element alone: where it sits half-way through its time, so one call answers "where is it"
  const t = i.t ?? (whole ? +(((whole.tsx.start ?? 0) + (whole.tsx.end ?? c.duration)) / 2).toFixed(3) : undefined);
  if (t === undefined) return overview(ctx, rel, c, by);
  const at = await drawn(ctx, rel, c, indexed, { ...i, t });
  if (whole) return { size, at, element: whole };
  return Array.isArray(at) ? at : { size, ...at };
}

/** `lint` for a TSX composition: the compiler's findings, each with where it is, what it is about and how to fix it, and
 * with `lang` the words that have no translation into it. */
export async function tsxLint(ctx: Context, rel: string, input: { render?: boolean; lang?: string } = {}): Promise<Lint> {
  const lang = drawnLang(ctx.project, input.lang);
  const s = await compileTsx(ctx.project.dir, rel, undefined, lang);
  const issues: Lint['issues'] = s.diagnostics.map((d) => ({
    rule: d.code,
    severity: d.severity === 'error' ? ('error' as const) : ('warn' as const),
    message: d.message,
    fix: d.suggestion ?? (d.expected ? `write ${d.expected}` : `see ${where(d)}`),
    ...(d.element ? { element: d.element } : {}),
    ...(d.param ? { param: d.param } : {}),
    at: where(d),
  }));
  issues.push(...mediaFindings(ctx.project.dir, s.files));
  if (lang) issues.push(...untranslated(ctx.project, s.words ?? [], lang));
  // bad examples are failing test cases: what a person marked bad must not come back unchanged
  for (const { example: e, element } of repeatsIn(ctx.project, rel))
    issues.push({
      rule: 'example/repeat',
      severity: 'error',
      message: `${element} is unchanged from bad example ${e.id}: ${e.note}`,
      fix: `Change it so the problem is gone (get_example ${e.id} shows what was judged), or, if the judgement no longer holds, remove_example ${e.id}.`,
      element,
      example: e.id,
    });
  if (s.composition) issues.push(...labelFindings(parseTsx(fs.readFileSync(path.join(ctx.project.dir, rel), 'utf8'))));
  if (s.composition) issues.push(...(await projectFindings(ctx.project.dir, rel, !!input.render)));
  const reviews = issues.filter((i) => i.severity === 'review').length;
  return {
    ...(reviews ? { reviews } : {}),
    errors: issues.filter((x) => x.severity === 'error').length,
    warnings: issues.filter((x) => x.severity === 'warn').length,
    issues,
  };
}

/** A nested composition's name, from its file (`compositions/intro.tsx` → `intro`); null for any other element. */
const nestedName = (file?: string) => /(?:^|\/)compositions\/([^/]+)\.tsx$/.exec(file ?? '')?.[1] ?? null;

/** `timeline` without a time: the composition's format, and a track for each element with when it is on screen. */
function overview(
  ctx: Context,
  rel: string,
  c: { width: number; height: number; fps: number; duration: number },
  by: ReturnType<typeof index>['by'],
): TimelineOverview {
  const name = nestedName(rel) ?? rel;
  return {
    composition: rel,
    asset: null,
    duration: c.duration,
    fps: c.fps,
    width: c.width,
    height: c.height,
    compositions: [],
    tracks: [...by].map(([id, e]) => ({
      track: id,
      asset: null,
      // a nested composition's track names it, so the Studio draws it in that one's icon and colour
      composition: nestedName(e.composition),
      type: e.kind,
      parts: [{ in: e.in ?? '', element: id, start: e.start ?? 0, end: e.end ?? c.duration }],
    })),
    examples: new Library(ctx.project).examples({ composition: name }).map(({ snapshot: _s, ...e }) => e),
    // every piece of feedback, comments and marks alike, where it sits now
    notes: withUnread(unreadOn(ctx, name), placeTsxNotes(ctx.project, name, notesFor(ctx, name))),
  };
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(.*\)|hsla?\(.*\))$/i;

/** A compiled attribute as a value a person tunes: its type, and whether a keyframe can move it. */
function paramType(p: TsxProp | undefined): { type: ParamType; keyable: boolean } {
  switch (p?.kind) {
    case 'number':
    case 'keys':
    case 'expression':
      return { type: 'number', keyable: p.kind !== 'expression' };
    case 'switch':
      return { type: 'boolean', keyable: false };
    case 'colour keys':
    case 'colour choice':
      return { type: 'color', keyable: p.kind === 'colour keys' };
    case 'text':
      return COLOR.test(String(p.value)) ? { type: 'color', keyable: true } : { type: 'text', keyable: false };
    default:
      return { type: 'text', keyable: false };
  }
}

/** A text animator's unit value's step and unit, as the group's rows show them. */
const unitLook = (name: string) => {
  const u = UNIT_VALUES.find((x) => x.attr === name);
  return u ? { step: u.step, ...(u.unit ? { unit: u.unit } : {}) } : {};
};

/** `element_params` for a TSX composition: written attributes followed by the same defaults as the preview, with its type,
 * its value where it rests (as the compiler works it out; its source when it is not one value), and its numeric
 * keyframes ({ t, v }, as the file writes their times). With t (seconds from the element's start), now: each value
 * then. */
export async function tsxElementParams(
  ctx: Context,
  rel: string,
  i: { element: string; t?: number; stops?: boolean; proposeMapping?: MappingInput },
): Promise<ElementParams> {
  const c = (await compiled(ctx, rel)).composition;
  const tree = readTsx(ctx.project.dir, rel).tree;
  const found = findElement(tree, i.element);
  if ('why' in found) throw refused(found);
  const el = found.el;
  const path = found.path.slice(1).join('/');
  const { by } = index(c.elements, c.duration);
  const known = by.get(path) ?? by.get(el.id);
  // A split keeps the node ids of both layers. Only the full path identifies which clock and values to read.
  const shared = found.path.length > 2 && 'why' in findElement(tree, el.id);
  const span = shared ? windowOf(tree, found.path) : null;
  const window = span && !('why' in span) ? span : known;
  const start = window?.start ?? 0;
  const read = async (t: number) => {
    const got = await tsxProps(ctx.project.dir, rel, shared ? path : el.id, t);
    if (got && !Array.isArray(got)) throw new Error(`${rel} does not compile`);
    return new Map((got ?? []).map((p) => [p.name, p]));
  };
  const rest = await read(start);
  const available = drivers(tree).filter((d) => earlier(tree, d.element, path));
  const edges = dependencies(tree).edges.filter((e) => e.from.path === found.path.join('/') && e.kind === 'prop');
  const proposal = i.proposeMapping ? planMapping(tree, path, i.proposeMapping) : undefined;
  const rig = rigControls(el);
  const soundEffect = found.parent === 'Audio' || found.parent === 'Video';
  const params = Object.entries(soundEffect ? instanceAttrs(el, tree) : attributes(el, tree))
    .filter(([name]) => name !== 'id')
    .map(([name, src]) => {
      const control = rig[name];
      const p = rest.get(name);
      const v = valueOf(src);
      const type = trackKind(tree, el, name, src);
      const keys = p?.stops ?? p?.keys;
      const stops =
        i.stops === false
          ? {}
          : v.kind === 'keys'
            ? { stops: v.stops.map((s) => ({ t: s.at, v: s.value, ...(s.ease !== undefined ? { ease: s.ease } : {}) })) }
            : keys?.length
              ? { stops: keys.map(([t, v]) => ({ t, v })) }
              : {};
      const mapping = v.kind === 'source' ? readMap(src, tree) : null;
      const drives = edges.filter((e) => e.from.attr === name).map((e) => ({ element: e.to.path.split('/').slice(1).join('/'), attr: e.to.attr }));
      return {
        name,
        prop: name,
        label: name,
        ...(mapping ? { mapping, expected: src } : type === 'number' && available.length && v.kind === 'number' ? { expected: el.attrs[name] ?? null } : {}),
        ...(control ? { control, group: control.group, min: control.min, max: control.max, options: control.options } : {}),
        // a text's animator is one group (docs/decisions/text-animators.md), its unit values with their steps and units
        ...(!control && el.tag === 'Text' && isAnimatorAttr(name) ? { group: 'units', ...unitLook(name) } : {}),
        ...(reads(src).some((r) => r.call === 'prop')
          ? {
              expected: src,
              sources: reads(src)
                .filter((r) => r.call === 'prop')
                .map((r) => ({ element: r.id, attr: r.attr })),
            }
          : {}),
        ...(drives.length ? { drives } : {}),
        type: control?.type === 'choice' || control?.type === 'element' ? ('choice' as const) : (type ?? paramType(p).type),
        keyable: !!type && keyable(el.tag, name) && visibleTransform(tree, el, name),
        value: control?.type.startsWith('point')
          ? ['x', 'y', 'z'].slice(0, control.type === 'point2' ? 2 : 3).map((axis) => rest.get(name + '.' + axis)?.value)
          : (p?.value ?? resting(v) ?? src),
        ...stops,
      };
    });
  await withEffectTable(el.tag, params);
  withPageParams(tree, el, params);
  const now = i.t === undefined ? undefined : await read(start + i.t);
  const top = tree.root[0]?.children;
  const layered = canSwitchDepth(el) && top?.includes(el);
  const plan =
    layered && inDepth(tree, el) && top.some((e) => e.tag === 'Camera')
      ? await tsxCameras(ctx.project.dir, rel, Math.round((start + (i.t ?? 0)) * c.fps))
      : undefined;
  return {
    element: el.id,
    type: known?.kind ?? el.tag,
    ...(layered ? { depth: depthInfo(tree, el, plan) } : {}),
    tag: el.tag,
    start,
    end: window?.end ?? c.duration,
    fps: c.fps,
    params,
    ...(available.length ? { drivers: available } : {}),
    ...(proposal ? { proposal } : {}),
    ...(now ? { now: Object.fromEntries(params.map((p) => [p.name, now.get(p.name)?.value ?? p.value])) } : {}),
  };
}

/** A sound effect's values as its table has them (list_sound_effects): each written one given its label, range, unit
 * and whether it keys; each not written added at its default, so a panel shows every value it can turn and where it
 * starts. */
async function withEffectTable(tag: string, params: ElementParams['params']) {
  const kind = (await soundEffectKinds()).find((k) => k.tag === tag);
  if (!kind) return;
  for (const d of kind.params) {
    const look = {
      label: d.label,
      min: d.minValue,
      max: d.maxValue,
      ...(d.type === 'int' ? { step: 1 } : {}),
      ...(d.units ? { unit: d.units } : {}),
      keyable: d.keys,
    };
    const at = params.findIndex((p) => p.name === d.id);
    if (at >= 0) params[at] = { ...params[at]!, ...look, keyable: params[at]!.keyable && d.keys };
    else params.push({ name: d.id, prop: d.id, type: 'number', value: d.defaultValue, ...look });
  }
  const c = kind.choice;
  if (!c) return;
  const at = params.findIndex((p) => p.name === c.id);
  const look = { label: c.label, type: 'choice' as const, options: c.values, keyable: false };
  if (at >= 0) params[at] = { ...params[at]!, ...look };
  else params.push({ name: c.id, prop: c.id, value: c.values[0], ...look });
}

/** `read_item` of a TSX composition (`name`) or one of its elements (`<composition>#<element>`, by id or path of ids):
 * the file as written, or the element printed as the file prints it. */
export function tsxItem(ctx: Context, rel: string, kind: 'composition' | 'element', name: string): ItemText {
  const [owner = '', id] = name.split('#');
  const text = fs.readFileSync(path.join(ctx.project.dir, rel), 'utf8');
  if (kind === 'composition' && id === undefined) {
    const root = parseTsx(text).root[0];
    return { kind, name, title: root?.id ?? owner, format: 'code', language: 'tsx', text, path: rel };
  }
  if (id === undefined) throw new Error(`an element is named "<composition>#<element>", not "${name}"`);
  const found = findElement(parseTsx(text), id);
  if ('why' in found) throw refused(found);
  // the element alone, printed in the file's one layout and taken out of the default export around it
  const lines = printTree({ $tsx: 1, tops: [], form: 'value', root: [found.el] }).split('\n');
  const body = lines.slice(lines.indexOf('export default (') + 1, lines.lastIndexOf(');'));
  const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return {
    kind,
    name,
    title: found.el.id,
    format: 'code',
    language: 'tsx',
    text: `${body.map((l) => l.slice(indent)).join('\n')}\n`,
    path: `${rel} · ${found.path.join('/')}`,
  };
}

/** Tags written in a composition that are not drawn, so not rows of its timeline. */
const UNDRAWN = new Set(['Note', 'Section', 'Marker']);
/** The layer row switches written as attributes, only when on. */
const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;

/** What a clip on a track carries of its element's own switches and colour: hidden alone (off), muted, whether it makes
 * sound and its label, for its bar and its right-click menu (issue 2168). */
function clipSwitches(l: TimelineRow['layer']) {
  return {
    ...(l?.off ? { off: true } : {}),
    ...(l?.muted ? { muted: true } : {}),
    ...(l?.sound ? { sound: true } : {}),
    ...(l?.label ? { label: l.label } : {}),
  };
}
/** What a track's clip shows under its name (RowClip.picture, RowClip.text): an image's file, a text's words. Only
 * literal values: a keyed or bound one shows nothing. */
function previewOf(dir: string, el: TsxEl): Pick<RowClip, 'picture' | 'text'> {
  const v = el.tag === 'Image' && el.attrs.src ? valueOf(el.attrs.src) : el.tag === 'Text' && el.attrs.text ? valueOf(el.attrs.text) : null;
  if (v?.kind !== 'text' || !v.text) return {};
  return el.tag === 'Image' ? { picture: videoPath(dir, v.text) } : { text: v.text.slice(0, 120) };
}
/** Tags that play sound. */
const HEARD = new Set(['Audio', 'Video']);

/** `timeline_rows` for a TSX composition: one row per element, top first (the last drawn on top), each by its path of
 * ids from the composition (`film/card/plate`: ids are only unique among siblings), its tag, its children's ids in the
 * order written and whether any of its attributes has keyframes. An element with children is a group, and its
 * children's rows name it (layer.group) and follow it. A clip's start and end are on the composition's clock; one whose
 * time is not written as a number runs from its parent's start to its end. */
/** A video file's length in seconds, as readAhead read it; undefined when it could not be read here (no ffprobe or no
 * memory for it on the desktop, not read yet in a browser tab), so its clip is drawn without its held stretch. */
export const fileLength = (file: string): number | undefined => knownMedia(file)?.duration;

/** Where a video clip holds a frame on the composition's clock (docs/decisions/media.md#freeze): all of it at speed 0,
 * and past the end of its file, where the engine keeps its last frame. A keyed speed or a remapped time is not worked
 * out here. */
function holdsOf(el: TsxEl, at: number, clip: { start: number; end: number }, length: () => number | undefined): { start: number; end: number }[] {
  if (el.tag !== 'Video' || el.attrs.time !== undefined) return [];
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  if (speed === null || offset === null) return [];
  if (speed === 0) return [{ start: clip.start, end: clip.end }];
  const d = length();
  if (d === undefined) return [];
  const from = Math.max(clip.start, at + (d - offset) / speed);
  return from < clip.end - 1e-6 ? [{ start: +from.toFixed(6), end: clip.end }] : [];
}

/** Which second of its file a video shows at its start, and its speed (RowClip.plays): none when its time is an
 * expression or a keyframed value. */
function playsOf(el: TsxEl): { from: number; speed: number } | undefined {
  if (el.tag !== 'Video' || el.attrs.time !== undefined) return;
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  return speed === null || offset === null ? undefined : { from: offset, speed };
}

/** What a sound or a video plays, to draw its waveform (RowClip.wave): its file, offset and speed, and its volume. None
 * when its speed or time is keyed (its source time is then not a straight line), or it names no file. */
function waveOf(dir: string, el: TsxEl): RowClip['wave'] | undefined {
  if ((el.tag !== 'Video' && el.tag !== 'Audio') || el.attrs.time !== undefined || !el.attrs.src) return;
  const src = valueOf(el.attrs.src);
  const speed = numberOf(el, 'speed') ?? 1;
  const offset = numberOf(el, 'offset') ?? 0;
  if (src.kind !== 'text' || speed === null || offset === null) return;
  const v = el.attrs.volume === undefined ? null : valueOf(el.attrs.volume);
  const volume = v?.kind === 'number' ? v.n : v?.kind === 'keys' && v.numeric ? v.stops.map((s) => ({ at: s.at, value: s.value as number })) : undefined;
  return { src: videoPath(dir, src.text), offset, speed, ...(volume !== undefined && volume !== 1 ? { volume } : {}) };
}

/** The files the videos at and under `el` play, as their rows read their lengths. */
function clipFiles(dir: string, el: TsxEl): string[] {
  const src = el.tag === 'Video' && el.attrs.src ? valueOf(el.attrs.src) : null;
  return [...(src?.kind === 'text' ? [path.resolve(dir, videoPath(dir, src.text))] : []), ...el.children.flatMap((k) => clipFiles(dir, k))];
}

export async function tsxTimelineRows(ctx: Context, rel: string, i: { version?: string } = {}): Promise<TimelineRows> {
  const at = i.version ? history.get(ctx.project, i.version).id : null;
  const source = at ? tsxSourcesAt(ctx.project.dir, rel, versionSource(ctx.project, at)) : tsxSources(ctx.project.dir, rel);
  const c = compositionOf(rel, await compileTsxSources(source.entry, source.files)).composition;
  const tree = parseTsx(source.files[source.entry]!);
  const root = tree.root[0]!;
  const plan = root.children.some((el) => el.tag === 'Camera') ? await camerasIn(source.entry, source.files) : null;
  await readAhead(clipFiles(ctx.project.dir, root));
  const rows: TimelineRow[] = [];
  const groups: NonNullable<TimelineRows['groups']> = [];
  // a track's clip's keyframes, as its keyframe chip counts them (RowClip keys): its own and its nodes', which share its time
  const clipKeys = new Map<string, Pick<RowClip, 'keys'>>();
  const keysOf = (el: TsxEl, includeChildren: boolean): Pick<RowClip, 'keys'> => {
    const own = (e: TsxEl): { t: number }[][] => [
      ...Object.values(e.attrs).flatMap((src) => {
        const v = valueOf(src);
        return v.kind === 'keys' ? [v.stops.map((k) => ({ t: k.at }))] : [];
      }),
      ...(includeChildren ? e.children.flatMap(own) : []),
    ];
    const lists = own(el);
    if (!lists.length) return {};
    const frames = lists.reduce((n, l) => n + new Set(l.map((k) => Math.round(k.t * c.fps))).size, 0);
    return { keys: { values: lists.length, frames } };
  };
  // the layer row switches and label, as set_layers writes them (docs/decisions/tsx-format.md#switches)
  const switches = (el: TsxEl): LayerSwitches => {
    const out: LayerSwitches = {};
    for (const k of SWITCHES) {
      const v = el.attrs[k] === undefined ? null : valueOf(el.attrs[k]);
      if (v?.kind === 'switch' && v.on) out[k] = true;
    }
    const label = el.attrs.label === undefined ? null : valueOf(el.attrs.label);
    if (label?.kind === 'text') out.label = label.text;
    return out;
  };
  // whether it plays sound, so its row has a mute switch: a video or sound, a composition it places, or one it holds
  const heard = (el: TsxEl, e: TsxElement | undefined): boolean =>
    HEARD.has(el.tag) ||
    !!e?.composition ||
    el.children.some((k) =>
      heard(
        k,
        e?.children?.find((x) => x.id === k.id),
      ),
    );
  const lengthOf = compositionLength(ctx.project.dir);
  const walk = (written: TsxEl[], timed: TsxElement[], up: string[], from: number, until: number) => {
    const drawn = written.filter((el) => !UNDRAWN.has(el.tag));
    for (const el of [...drawn].reverse()) {
      const e = timed.find((x) => x.id === el.id);
      const at = [...up, el.id];
      const id = at.slice(1).join('/');
      const parent = up.length > 1 ? up.slice(1).join('/') : undefined;
      const type = e?.kind ?? el.tag;
      // a clip on a track is where its time is, which may sit inside it (a nested composition's clock: core/tsx-tracks.ts)
      const lane = up.length === 2 ? onTracks.get(id) : undefined;
      const start = lane ? lane.from / c.fps : from + (e?.start ?? 0);
      const end = lane ? lane.to / c.fps : e?.duration !== undefined ? start + e.duration : until;
      const src = el.tag === 'Video' && el.attrs.src ? valueOf(el.attrs.src) : null;
      const file = src?.kind === 'text' ? videoPath(ctx.project.dir, src.text) : undefined;
      const span = { start, end: Math.max(start, end) };
      // a video has a time of its own (format 2.0): its file starts where its row does
      const holds = holdsOf(el, start, span, () => (file ? fileLength(path.resolve(ctx.project.dir, file)) : undefined));
      const plays = file ? playsOf(el) : undefined;
      const wave = waveOf(ctx.project.dir, el);
      // what people call it (`displayName`, any text); the id stays what the operations name it by
      const named = displayNameOf(el);
      const clip = {
        element: id,
        ...(named ? { name: named } : {}),
        ...(file ? { src: file } : {}),
        type,
        ...span,
        ...(holds.length ? { holds } : {}),
        ...(plays ? { plays } : {}),
        ...previewOf(ctx.project.dir, el),
        ...(wave ? { wave } : {}),
        ...placedAt(tree, rel, at, lengthOf),
      };
      const kids = el.children.filter((k) => !UNDRAWN.has(k.tag));
      const filmed = canSwitchDepth(el);
      const follows = layerRef(el.attrs.parent);
      const camera = up.length === 1 && el.tag === 'Camera' ? plan?.cameras.find((c) => c.id === el.id) : undefined;
      const angle = el.attrs[el.tag === 'Camera' ? 'shutter' : 'motionBlur'];
      const blurOff = valueOf(el.attrs.motionBlurOff ?? '{false}');
      const blur =
        angle !== undefined || el.attrs.motionBlurOff !== undefined
          ? {
              off: blurOff.kind === 'switch' && blurOff.on,
              own: camera ? camera.local.shutter > 0 : !!angle && Number(angle.slice(1, -1)) !== 0,
            }
          : null;
      const own = keysOf(el, false);
      if (up.length === 2 && tracked) clipKeys.set(id, el.children.length ? keysOf(el, true) : own);
      rows.push({
        id,
        label: el.id,
        ...(named ? { name: named } : {}),
        layer: { type: clip.type, ...(parent ? { group: parent } : {}), ...switches(el), ...own, ...(heard(el, e) ? { sound: true } : {}) },
        tsx: {
          path: at.join('/'),
          tag: el.tag,
          children: kids.map((k) => k.id),
          keyed: !!own.keys,
          ...(camera ? { filming: camera.effective } : {}),
          ...(blur ? { blur } : {}),
          ...(filmed ? { depth: inDepth(tree, el, written) ? ('in' as const) : ('flat' as const) } : {}),
          ...(follows ? { parent: follows } : {}),
        },
        clips: [clip],
      });
      if (kids.length) {
        groups.push({ id, name: named || el.id });
        // what it holds counts from its own start, which for a wrapped clip is its track's
        walk(kids, e?.children ?? [], at, lane ? from + (e?.start ?? 0) : start, lane ? until : clip.end);
      }
    }
  };
  // a track composition's clips are compiled side by side, as if no track held them (each on the composition's clock)
  const tracked = isTrackTree(tree);
  // each track clip's frames by its row id, `<track>/<clip>`; none when a time is not written as a number
  const onTracks = new Map<string, { from: number; to: number }>();
  if (tracked) {
    try {
      for (const l of lanes(tree)) for (const k of l.clips) onTracks.set(`${l.id}/${k.id}`, k);
    } catch {
      // a time written another way: its row reads the compiled time, as any element's does
    }
  }
  if (tracked) for (const t of root.children) if (t.tag === 'Track') walk(t.children, c.elements, [root.id, t.id], 0, c.duration);
  if (!tracked) walk(root.children, c.elements, [root.id], 0, c.duration);
  // the composition's markers, for the ruler
  const text = (el: TsxEl, a: string) => {
    const v = el.attrs[a] === undefined ? null : valueOf(el.attrs[a]);
    return v?.kind === 'text' ? v.text : v?.kind === 'number' ? v.n : undefined;
  };
  const markers = root.children
    .filter((el) => el.tag === 'Marker' && typeof text(el, 'at') === 'number')
    .map((el) => ({ id: el.id, at: text(el, 'at') as number, text: String(text(el, 'text') ?? '') }));
  const version = at ?? history.head(ctx.project)?.id ?? null;
  // a track's clip's nodes, in the order written (RowClip nodes)
  const nodesOf = (r: TimelineRow): Pick<RowClip, 'nodes'> => {
    const order = r.tsx?.children ?? [];
    const kids = rows
      .filter((x) => x.layer?.group === r.id && x.tsx)
      .map((x) => ({ id: x.id, tag: x.tsx!.tag, keyed: x.tsx!.keyed }))
      .sort((a, b) => order.indexOf(a.id.slice(r.id.length + 1)) - order.indexOf(b.id.slice(r.id.length + 1)));
    return kids.length ? { nodes: kids } : {};
  };
  // a track composition: its tracks, top first, each with the clips it holds (by their path, `<track>/<clip>`, which
  // the track operations take), numbered from the bottom as the JSON tracks are
  if (tracked) {
    const tracks = root.children
      .filter((t) => t.tag === 'Track')
      .map((t, k): TimelineRow => {
        const on = (a: string) => switchOf(t, a);
        const name = displayNameOf(t);
        const volume = t.attrs.volume === undefined ? undefined : text(t, 'volume');
        return {
          id: t.id,
          label: String(k + 1),
          ...(name ? { name } : {}),
          ...(on('off') ? { off: true } : {}),
          ...(on('solo') ? { solo: true } : {}),
          ...(on('muted') ? { muted: true } : {}),
          ...(on('locked') ? { locked: true } : {}),
          ...(on('sync') === false ? { sync: false } : {}),
          ...(typeof volume === 'number' && volume !== 1 ? { volume } : {}),
          clips: rows
            .filter((r) => r.layer?.group === t.id)
            .flatMap((r) =>
              r.clips.map((clip) => ({ ...clip, ...clipSwitches(r.layer), ...clipKeys.get(r.id), ...(r.tsx ? { tsx: r.tsx } : {}), ...nodesOf(r) })),
            )
            .sort((a, b) => a.start - b.start),
        };
      })
      .reverse();
    return { version, layout: 'tracks', fps: c.fps, duration: c.duration, rows: tracks, ...(markers.length ? { markers } : {}) };
  }
  return {
    version,
    layout: 'layers',
    fps: c.fps,
    duration: c.duration,
    rows,
    ...(groups.length ? { groups } : {}),
    ...(markers.length ? { markers } : {}),
  };
}
