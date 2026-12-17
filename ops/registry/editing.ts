// What the operations that change a composition share: change one under the project's lock with the new props and
// names checked (mutateComposition), find an element or the list a new one goes into, a size from a format, and how a
// layer names a media file. Part of the operation registry (DP6).
import { idOf } from '../media-ids.ts';
import { MG, Project } from '../project.ts';
import type { Context } from '../context.ts';
import { paramLayerOf } from '../../core/compiled-layers.ts';
import { tidyGroups } from '../../core/group-layers.ts';
import { PLACEMENT_PROPS } from '../../core/placement.ts';
import type { Compiled, Doc, Layer, LayerType } from '../../core/types.ts';
import { propType, unknownProp } from '../../core/props.ts';
import { coded } from '../../core/error-code.ts';

/** How a layer names a file: "media:<id>", or its path while it is not on disk. */
export const mediaRef = (dir: string, p: string) => {
  const id = idOf(dir, p);
  return id ? `media:${id}` : p;
};
/** Video encoders want even sides. */
export function evenSides(i: { width?: number; height?: number }) {
  for (const v of [i.width, i.height]) if (v !== undefined && v % 2) throw new Error(`a side of ${v} px: sizes must be even (1920, 1080)`);
}
/** A size from a named format (and an orientation that turns it), else width × height as given, else the fallback. */
export function formatSize(i: { format?: string; orientation?: string; width?: number; height?: number }, fallback: { width: number; height: number }) {
  const f = i.format ? MG.FORMATS[i.format] : undefined;
  if (i.format && !f) throw new Error(`unknown format "${i.format}" (${Object.keys(MG.FORMATS).join(', ')})`);
  let width = i.width ?? f?.width ?? fallback.width,
    height = i.height ?? f?.height ?? fallback.height;
  if ((i.orientation === 'portrait' && width > height) || (i.orientation === 'landscape' && height > width)) [width, height] = [height, width];
  return { width, height };
}
// Each element by id, with the props and keyframed props it has.
export function propsById(d: Doc): Map<string, { l: Layer; group: boolean; keys: Set<string> }> {
  const out = new Map<string, { l: Layer; group: boolean; keys: Set<string> }>();
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      const group = MG.isGroup(l);
      out.set(l.id, { l, group, keys: new Set([...Object.keys(l.props ?? {}), ...(l.anim ?? []).flatMap((g) => (g.prop ? [g.prop] : []))]) });
      if (group) walk(l.elements!);
    }
  };
  walk(d.elements ?? []);
  return out;
}

// A prop an element's type does not have is ignored when it paints, so an edit that adds one fails instead, naming the
// prop the type has for it. Props an element had before the edit are left alone.
export function newPropsCheck(ctx: Context, was: Doc, next: Doc): void {
  const before = propsById(was);
  const assets = ctx.project.assets() as Record<string, { type?: LayerType; props?: Layer['props'] }>;
  let schemas: ReturnType<Project['components']> | undefined;
  const bad: string[] = [];
  for (const [id, { l, group, keys }] of propsById(next)) {
    const old = before.get(id)?.keys;
    const added = [...keys].filter((k) => !old?.has(k));
    const oldAttrs = Object.keys((before.get(id)?.l.props?.attrs as object) ?? {});
    const addedAttrs = Object.keys((l.props?.attrs as object) ?? {}).filter((k) => !oldAttrs.includes(k));
    const audio = (l.type ?? (l.use ? assets[l.use]?.type : undefined)) === 'audio';
    // a sound's level is keyframed (its volume curve); its other props are read once, so a keyframe there would not be heard
    if (audio)
      for (const g of l.anim ?? [])
        if (g.prop && g.prop !== 'volume' && !before.get(id)?.l.anim?.some((h) => h.prop === g.prop))
          bad.push(`${id}: of a sound's props only volume is keyframed (not ${g.prop}): key volume for its curve, or fadeIn and fadeOut (seconds)`);
    if (l.space === 'shared') {
      const previous = before.get(id)?.l;
      for (const prop of PLACEMENT_PROPS) {
        const position = !group && (prop === 'x' || prop === 'y');
        const changedRest = !position && l.props?.[prop] != null && l.props[prop] !== previous?.props?.[prop];
        const track = (l.anim ?? []).filter((s) => s.prop === prop);
        if (changedRest || (track.length && JSON.stringify(track) !== JSON.stringify(previous?.anim?.filter((s) => s.prop === prop) ?? [])))
          bad.push(`${id}: a shared composition has no flat ${prop} transform; use flat space to transform its picture`);
      }
    }
    if (!added.length && !addedAttrs.length) continue;
    const t = propType(l.type ?? (l.use ? assets[l.use]?.type : undefined), group);
    const tag = t === 'component' ? String(l.props?.tag ?? '') : '';
    const attrs = tag ? Object.keys(((schemas ??= ctx.project.components())[tag]?.properties as object) ?? {}) : undefined;
    const known = attrs?.length ? attrs : undefined;
    for (const k of added) {
      if ((k === 'anchorX' || k === 'anchorY') && t === 'shape' && Array.isArray(l.props?.points ?? (l.use ? assets[l.use]?.props?.points : undefined))) {
        bad.push(`${id}: a shape with 3D points has its origin at x, y, z and no local box for ${k}`);
        continue;
      }
      const why = unknownProp(t, k, known);
      if (why) bad.push(`${id}: ${why}`);
    }
    if (known) for (const k of addedAttrs) if (!known.includes(k)) bad.push(`${id}: component ${tag} has no attr "${k}": its attrs are ${known.join(', ')}`);
  }
  if (bad.length) throw new Error(bad.join('\n'));
}

// The lists of a document are lists: a single object where a list goes (motion: { use } for [{ use }], elements as a
// map by id) would otherwise fail deep in migrate or compile as "x.some is not a function", which says nothing to fix.
const LISTS = ['elements', 'motion', 'anim', 'path'] as const;
/** Props an element does not have as fields of its own (core/types.ts Layer). */
const PROPS_NOT_FIELDS = [
  'text',
  'x',
  'y',
  'anchorX',
  'anchorY',
  'w',
  'h',
  'z',
  'opacity',
  'scale',
  'rotate',
  'color',
  'fontSize',
  'fontWeight',
  'fontFamily',
  'src',
  'fit',
  'in',
  'volume',
  'tag',
  'attrs',
] as const;
export function shapeCheck(d: unknown): void {
  const walk = (ls: unknown, at: string) => {
    if (!Array.isArray(ls)) throw new Error(`${at} is a list of elements ([{ "id": … }, …]), not ${ls === null ? 'null' : typeof ls}`);
    ls.forEach((l, k) => {
      const here = `${at}/${k}`;
      if (!l || typeof l !== 'object' || Array.isArray(l)) throw new Error(`${here} is an element: an object with an id`);
      const el = l as Record<string, unknown>;
      for (const key of LISTS) {
        const v = el[key];
        if (v === undefined || Array.isArray(v)) continue;
        const id = typeof el.id === 'string' ? ` (${el.id})` : '';
        throw new Error(
          `${here}/${key}${id} is a list, not ${v === null ? 'null' : typeof v}: e.g. "${key}": [${key === 'motion' ? '{ "use": "pop", "at": 0.5 }' : '…'}]`,
        );
      }
      // what is drawn goes under props: a text, place or source written beside id and start would be dropped unseen
      const loose = PROPS_NOT_FIELDS.filter((k) => el[k] !== undefined);
      if (loose.length) {
        const id = typeof el.id === 'string' ? ` (${el.id})` : '';
        throw new Error(
          `${here}${id}: ${loose.join(', ')} ${loose.length > 1 ? 'are props' : 'is a prop'}: put ${loose.length > 1 ? 'them' : 'it'} under "props" ({ "id": …, "type": …, "start": …, "props": { ${loose.map((k) => `"${k}": …`).join(', ')} } })`,
        );
      }
      if (el.elements !== undefined) walk(el.elements, `${here}/elements`);
    });
  };
  const doc = d as { elements?: unknown };
  if (doc && doc.elements !== undefined) walk(doc.elements, '/elements');
}

// A name stands for its element wherever an id goes, so it names one element: no other has it as its name or its id.
export function namesCheck(d: Doc, ids: string[]): void {
  const taken = new Map<string, string>();
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      if (l.name !== undefined) {
        const n = l.name;
        if (typeof n !== 'string' || !n.trim()) throw new Error(`${l.id}: a name is a non-empty string`);
        const other = taken.get(n) ?? (ids.includes(n) && n !== l.id ? n : undefined);
        if (other !== undefined) {
          let k = 2;
          while (taken.has(`${n} ${k}`) || ids.includes(`${n} ${k}`)) k++;
          throw new Error(`${l.id}: the name "${n}" is taken by ${other}: names are unique in a composition, e.g. "${n} ${k}"`);
        }
        taken.set(n, l.id);
      }
      if (MG.isGroup(l)) walk(l.elements!);
    }
  };
  walk(d.elements ?? []);
}

export function mutateComposition(ctx: Context, name: string, fn: (d: Doc) => Doc | void, create = false): Doc {
  const have = ctx.project.list('compositions');
  // only put_composition makes a new one: an edit to a name that is not a composition would write into a new, empty
  // document nobody sees (a nested composition is an element of its composition, not a composition of its own)
  if (!have.includes(name) && !create) {
    const inside = have.find((n) => MG.elementIds(ctx.project.get('compositions', n) as Doc).includes(name));
    throw new Error(
      inside
        ? `"${name}" is an element of composition "${inside}", not a composition: change it there (its elements are reached by id; get_composition ${inside} --element ${name} reads it)`
        : `no composition "${name}": there are ${have.join(', ')} (put_composition makes a new one)`,
    );
  }
  const draft: Doc = have.includes(name) ? structuredClone(ctx.project.get('compositions', name)) : { version: MG.DOC_VERSION, elements: [] };
  const was = MG.migrate(structuredClone(draft));
  const edited = fn(draft) || draft;
  shapeCheck(edited);
  // a copy pasted away from its group, a layer moved out of one: the group layers stay whole (I9)
  tidyGroups(edited);
  const next = MG.migrate(edited);
  next.version = MG.DOC_VERSION;
  newPropsCheck(ctx, was, next);
  // element ids name an element anywhere in the composition, so two may not share one
  const ids = MG.elementIds(next);
  const twice = ids.find((x, k) => ids.indexOf(x) !== k);
  if (twice !== undefined) throw new Error(`two elements have the id "${twice}": element ids are unique in a composition`);
  namesCheck(next, ids);
  // throws on a broken doc, or one that nests itself (through the compositions it nests)
  MG.compile(ctx.project.withPrecomps({ ...next, assets: ctx.project.assets() }, ctx.project.assets(), undefined, name), ctx.project.tokens());
  return ctx.project.put('compositions', name, next);
}
/** A camera edited as an element ("@camera", "<nested composition>@camera"): only its props and keyframes. */
export const CAMERA = /@camera$/;
const CAMERA_PROPS = ['x', 'y', 'zoom', 'z', 'roll', 'motionBlur', 'lens', 'focus', 'aperture'];
export function cameraEdit(x: { [k: string]: any }, d: Doc): void {
  for (const k of ['name', 'start', 'end', 'dur', 'order', 'into', 'space'] as const)
    if (x[k] !== undefined) throw new Error(`${x.element}: a camera has no ${k}; it has props and keyframes (${CAMERA_PROPS.join(', ')})`);
  for (const k of [...Object.keys(x.props ?? {}), ...Object.keys(x.keyframes ?? {})])
    if (!CAMERA_PROPS.includes(k)) throw new Error(`${x.element}: a camera has no ${k}; its props are ${CAMERA_PROPS.join(', ')}`);
  // a focus that follows an element ("@hero") must name one
  const focus = [x.props?.focus, ...((x.keyframes?.focus as { v: unknown }[] | null) ?? []).map((s) => s.v)];
  for (const v of focus)
    if (typeof v === 'string' && v.startsWith('@') && !MG.findElement(d, v.slice(1)))
      throw new Error(`${x.element}: focus "${v}" names no element (elements: ${MG.elementIds(d).slice(0, 30).join(', ')}); give a z or "@<element id>"`);
}

export function paramTarget(c: Compiled, id: string, doc: Doc) {
  const layer = paramLayerOf(c, id);
  if (layer) return layer;
  if (c.groups.some((g) => g.id === id && g.shared))
    throw new Error(`"${id}" shares the parent depth space; edit its elements or use flat space to transform its picture`);
  // a composition nested inline that the layer row switches leave out is not compiled, nor is anything in it
  if (MG.findElement(doc, id))
    throw new Error(`"${id}" is inside a composition the layer switches leave out (off, or not solo while another is): turn it on to edit it`);
  throw coded('element/missing', { id }, `element "${id}" not found (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
}

/** An element of a document by its id (unique in a composition), to edit in place. */
export const elementOf = (doc: Doc, id: string): Layer => {
  // a camera is edited as an element: "@camera" is the composition's, "<nested composition>@camera" that one's
  const cam = /^(.*)@camera$/.exec(id);
  if (cam) {
    const owner = cam[1] ? elementOf(doc, cam[1]) : doc;
    if (cam[1] && !MG.isGroup(owner as Layer)) throw new Error(`"${cam[1]}" is not a composition nested inline in this one: only a composition has a camera`);
    if ((owner as Layer).space === 'shared') throw new Error(`"${cam[1]}" shares the space it is in and is seen through that camera: edit that one`);
    return (owner.camera ??= {}) as Layer;
  }
  const f = MG.findElement(doc, id);
  if (!f) throw coded('element/missing', { id }, `element "${id}" not found (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
  return f.el;
};
/** The list a new element goes into: a nested composition's (into), or the composition's own. */
export const listOf = (doc: Doc, into?: string): Layer[] => {
  if (!into) return (doc.elements ??= []);
  const g = elementOf(doc, into);
  if (!MG.isGroup(g)) throw new Error(`"${into}" is not a composition nested in this one`);
  return g.elements!;
};

/** After elements moved into another composition (into): a card is an element beside it, so one moved away from its
 * card, or a card moved away from those on it, is refused. Moved together in one change, they stay beside each other. */
export function cardsStayBeside(doc: Doc, moved: Set<string>): void {
  const walk = (list: Layer[]) => {
    for (const l of list) {
      if (l.card && (moved.has(l.id) || moved.has(l.card)) && !list.some((m) => m.id === l.card))
        throw new Error(`"${l.id}" is on the card "${l.card}", which would not be beside it: move them together, or take it off the card first (card: null)`);
      if (MG.isGroup(l)) walk(l.elements ?? []);
    }
  };
  if (moved.size) walk(doc.elements ?? []);
}

// the operations that edit an asset or a composition, after which the target is linted (data rules only)
export const LINT_AFTER = new Set([
  'put_asset',
  'put_composition',
  'new_composition',
  'set_format',
  'nest_composition',
  'move_track',
  'set_props',
  'set_keyframe',
  'set_param',
  'edit_elements',
]);
