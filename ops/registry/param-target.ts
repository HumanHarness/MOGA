// What element_params and set_param act on: an element as compiled, with the kind its values come by. A camera
// ("@camera", "<nested composition>@camera") is the camera layer its composition compiles (or one at rest, when it has
// none yet: setting a value makes it); a sound, which compiles to a track rather than a layer, is its element with its
// keyframe times in seconds; a composition of elements is a group, which has no values of its own.
import { MG } from '../project.ts';
import { cameraRest } from '../../core/param-catalog.ts';
import type { Context } from '../context.ts';
import type { Compiled, CompiledLayer, ComponentSchema, Doc, Layer } from '../../core/types.ts';

export type ParamTarget = {
  id: string;
  /** The element's type, "camera" or "group". */
  kind: string;
  layer: CompiledLayer;
  c: Compiled;
  tag?: string;
  schema?: Pick<ComponentSchema, 'properties'>;
};

const CAMERA = /^(.*)@camera$/;

function cameraTarget(doc: Doc, c: Compiled, id: string, owner: string): CompiledLayer {
  if (owner) {
    const f = MG.findElement(doc, owner);
    if (!f) throw new Error(`element "${owner}" not found (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
    if (!MG.isGroup(f.el)) throw new Error(`"${owner}" is not a composition nested inline in this one: only a composition has a camera`);
    if (f.el.space === 'shared') throw new Error(`"${owner}" shares the space it is in and is seen through that camera: use that one`);
  }
  const g = MG.groupOf(c, owner)!;
  if (g.camera) return { ...g.camera, id };
  const props = cameraRest(c.meta.width, c.meta.height) as CompiledLayer['props'];
  return { id, type: 'shape', group: owner, props, anim: [], start: g.start, end: g.end, startFrame: g.startFrame, endFrame: g.endFrame };
}

/** A sound as a layer: its asset's props under its own, its keyframes' times in seconds, its place from its track. */
function soundTarget(ctx: Context, c: Compiled, el: Layer, group: string): CompiledLayer {
  const asset = el.use ? ctx.project.assets()[el.use] : undefined;
  const fps = c.meta.fps;
  const props = { volume: 1, ...asset?.props, ...el.props } as CompiledLayer['props'];
  const anim = [...(asset?.anim ?? []), ...(el.anim ?? [])].map((s) => ({ ...s, at: MG.toFrames(s.at ?? 0, fps, c.meta.bpm) / fps }));
  const track = c.meta.sounds?.find((s) => s.id === el.id);
  const start = track?.at ?? MG.groupOf(c, group)?.start ?? 0;
  const end = track && Number.isFinite(track.dur) ? start + track.dur! : (MG.groupOf(c, group)?.end ?? start);
  return { id: el.id, type: 'audio', group, props, anim, start, end, startFrame: Math.round(start * fps), endFrame: Math.round(end * fps) };
}

/** The element named (id or name) in a composition, ready to read its values from. */
export function paramTarget(ctx: Context, composition: string, element: string): ParamTarget {
  const doc = ctx.project.get('compositions', composition) as Doc;
  const c = ctx.project.compiled({ composition });
  const cam = CAMERA.exec(element);
  if (cam) {
    const owner = cam[1] ? (MG.elementNames(doc).get(cam[1]) ?? cam[1]) : '';
    const id = owner ? `${owner}@camera` : '@camera';
    return { id, kind: 'camera', layer: cameraTarget(doc, c, id, owner), c };
  }
  const id = MG.elementNames(doc).get(element) ?? element;
  const l = MG.layerOf(c, id);
  if (l) {
    const tag = l.type === 'component' && typeof l.props.tag === 'string' ? l.props.tag : undefined;
    return { id, kind: l.type, layer: l, c, ...(tag ? { tag, schema: ctx.project.components()[tag] } : {}) };
  }
  const g = MG.groupOf(c, id);
  if (g && id) {
    const layer: CompiledLayer = {
      id,
      type: 'composition',
      group: g.parent ?? '',
      props: {},
      anim: [],
      start: g.start,
      end: g.end,
      startFrame: g.startFrame,
      endFrame: g.endFrame,
    };
    return { id, kind: 'group', layer, c };
  }
  const f = MG.findElement(doc, id);
  if (f && (f.el.type || (f.el.use ? ctx.project.assets()[f.el.use]?.type : undefined)) === 'audio')
    return { id, kind: 'audio', layer: soundTarget(ctx, c, f.el, f.key.split('/').at(-3) ?? ''), c };
  throw new Error(`element "${element}" not found (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
}

/** A camera's focus as set_param takes it: a depth (a number, or a number written as text) or "@<element>", which
 * must name an element of the composition. undefined stays undefined (no value given). */
export function focusValue(doc: Doc, v: unknown): unknown {
  if (v === undefined || typeof v === 'number') return v;
  const s = String(v).trim();
  if (s !== '' && Number.isFinite(Number(s))) return Number(s);
  if (s.startsWith('@') && MG.findElement(doc, s.slice(1))) return s;
  throw new Error(`focus is a depth (a number) or "@<element id>" (elements: ${MG.elementIds(doc).slice(0, 30).join(', ')})`);
}
