// Reads a document of any version as the current one (2: elements, and compositions nested in it). A version 1 document held scenes:
// one scene becomes the composition itself (its layers its elements, its background and camera the composition's);
// several become compositions nested in it, one per scene, with the scene's window, transition, background and camera. Times inside a
// layer were counted from its scene's start and now count from the element's start, which is the scene's, so no time
// changes and every frame renders as it did.
import type { Doc, DocV1, Layer, Note, Scene } from './types.ts';

/** The document version this MOGA writes. */
export const DOC_VERSION = 2;

/** True when the document still holds scenes (version 1). */
export const isV1 = (doc: DocV1 | null | undefined): doc is DocV1 & { scenes: Scene[] } => !!doc && Array.isArray(doc.scenes);

/** Element ids a version 1 document had to rename (a layer id another scene, or a scene, also used), by scene. */
export type Renamed = Record<string, Record<string, string>>;

/**
 * The document as version 2, and the layer ids it renamed. The input is not changed. A document that is already
 * version 2 comes back as it is.
 */
export function migrateDoc(doc: DocV1): { doc: Doc; renamed: Renamed } {
  if (!isV1(doc)) return { doc, renamed: {} };
  const { scenes: raw, ...rest } = structuredClone(doc);
  const scenes: Scene[] = raw || [];
  const renamed: Renamed = {};
  const meta = { ...rest.meta };
  // the last scene's end, in the form its author wrote it (seconds, frames, beats)
  if (meta.duration === undefined && scenes.length)
    meta.duration = scenes.reduce((a, s) => (seconds(s.end, meta.fps, meta.bpm) > seconds(a.end, meta.fps, meta.bpm) ? s : a)).end;
  if (scenes.length <= 1) {
    const s = scenes[0];
    const out: Doc = { ...rest, version: DOC_VERSION, meta, elements: [] };
    if (!s) return { doc: out, renamed };
    if (s.background !== undefined) meta.background = s.background;
    if (s.camera) out.camera = s.camera;
    // a scene that starts late: its layers start with it, so their own times stay as they were
    const late = seconds(s.start, meta.fps, meta.bpm) > 0;
    out.elements = (s.layers || []).map((l) => (late ? { ...l, start: s.start } : l));
    return { doc: out, renamed };
  }
  // several scenes: one nested composition each. Layer ids are unique in the whole composition now, so a layer id that another
  // scene (or a scene itself) uses is renamed "<scene>-<id>", with the layers that name it (clicks, on).
  const count = new Map<string, number>();
  for (const s of scenes) {
    count.set(s.id, (count.get(s.id) || 0) + 1);
    for (const l of s.layers || []) count.set(l.id, (count.get(l.id) || 0) + 1);
  }
  const taken = new Set(count.keys());
  const elements: Layer[] = scenes.map((s) => {
    const names: Record<string, string> = {};
    for (const l of s.layers || []) {
      if ((count.get(l.id) || 0) < 2) continue;
      let id = `${s.id}-${l.id}`;
      for (let k = 2; taken.has(id); k++) id = `${s.id}-${l.id}-${k}`;
      taken.add(id);
      names[l.id] = id;
    }
    if (Object.keys(names).length) renamed[s.id] = names;
    const re = (id: string | undefined) => (id !== undefined && names[id]) || id;
    const layers = (s.layers || []).map((l): Layer => {
      const out = { ...l, id: re(l.id)! };
      if (l.clicks) out.clicks = re(l.clicks);
      if (l.on) out.on = re(l.on);
      return out;
    });
    const g: Layer = { id: s.id, type: 'composition', start: s.start, end: s.end };
    if (s.transition) g.transition = s.transition;
    // a scene painted its ground (the composition's when it named none); a nested composition paints only the one it names
    g.background = s.background ?? meta.background ?? '{md.sys.color.surface}';
    if (s.camera) g.camera = s.camera;
    g.elements = layers;
    return g;
  });
  return { doc: { ...rest, version: DOC_VERSION, meta, elements }, renamed };
}

/** The document as version 2 (see migrateDoc). */
export const migrate = (doc: DocV1): Doc => migrateDoc(doc).doc;

/**
 * A note said about a version 1 document, pointed at the same element in version 2: its layer by the new id (renamed
 * when its id clashed), or, said about a whole scene, at the nested composition the scene became (none when the one scene is now
 * the composition itself).
 */
export function migrateNote<N extends Pick<Note, 'scene' | 'layer'>>(n: N, doc: DocV1, renamed: Renamed): N {
  if (!n.scene) return n;
  const { scene, ...rest } = n;
  const groups = (doc.scenes?.length || 0) > 1;
  const layer = n.layer ? renamed[scene]?.[n.layer] || n.layer : groups ? scene : undefined;
  return { ...(rest as N), ...(layer ? { layer } : {}) };
}

function seconds(t: unknown, fps = 30, bpm?: number): number {
  if (typeof t === 'number') return t;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(f|b|s)?\s*$/.exec(String(t));
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (m[2] === 'f') return n / fps;
  if (m[2] === 'b') return bpm ? (n * 60) / bpm : 0;
  return n;
}
