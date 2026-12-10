import type { Compiled, Doc, Layer } from './types.ts';
import { CLEAR } from './ground.ts';
import { readDoc } from './collapse.ts';

/** Compile dependencies first so a parent has its child's intrinsic size and sound even through several instances. */
export function compileSources(doc: Doc, names: (d: Doc) => string[], build: (d: Doc, children: Record<string, Compiled>) => Compiled) {
  const sources = doc.precomps!;
  const compiled: Record<string, Compiled> = Object.create(null);
  const visiting = new Set<string>();
  function visit(name: string) {
    if (compiled[name] || !Object.hasOwn(sources, name)) return;
    if (visiting.has(name)) throw new Error(`composition "${name}" nests itself`);
    visiting.add(name);
    const d = sources[name]!;
    names(d).forEach(visit);
    const placed = readDoc({ ...d, precomps: sources });
    compiled[name] = build({ ...placed, components: d.components ?? doc.components, precomps: undefined }, compiled);
    visiting.delete(name);
  }
  Object.keys(sources).forEach(visit);
  return compiled;
}

/** The transition compositor draws adjacent pictures together, including the outgoing picture past its cut.
 * Build its groups from the referenced definitions. This tree belongs only to the painter. The timeline and the
 * document keep the original instances so selecting one never exposes another composition's elements. */
export function transitionPictures(doc: Doc, sources: Record<string, Compiled> | undefined): Doc | undefined {
  const elements = doc.elements;
  if (!sources || !elements?.some((e) => e.type === 'composition' && e.transition && e.transition.type !== 'cut')) return;
  const names = new Set(elements.map((e) => e.id));
  let expanded = false;
  const pictures = elements.map((e): Layer => {
    const child = e.type === 'composition' && !e.elements && sources[String(e.props?.composition)];
    if (!child) return e;
    expanded = true;
    const p = e.props ?? {};
    const own = child.doc;
    const width = doc.meta?.width ?? 1920,
      height = doc.meta?.height ?? 1080;
    // A full-frame picture on the same clock can keep drawing through the cut using the group's exact clock.
    // A fitted or retimed picture keeps its own player inside the transition.
    const local = own.elements ?? [];
    const same =
      child.meta.width === width &&
      child.meta.height === height &&
      child.meta.fps === (doc.meta?.fps ?? 30) &&
      Object.keys(p).every((k) => ['composition', 'x', 'y', 'anchorX', 'anchorY', 'scale', 'rotate', 'opacity'].includes(k)) &&
      local.every((l) => !names.has(l.id) && !l.elements) &&
      own.meta?.bpm === doc.meta?.bpm &&
      own.meta?.seed === doc.meta?.seed &&
      own.meta?.variant === doc.meta?.variant &&
      Object.keys(own.assets ?? {}).every((k) => JSON.stringify(own.assets![k]) === JSON.stringify(doc.assets?.[k])) &&
      Object.keys(own.motion ?? {}).every((k) => JSON.stringify(own.motion![k]) === JSON.stringify(doc.motion?.[k]));
    if (same) {
      local.forEach((l) => names.add(l.id));
      return { ...e, elements: local, camera: own.camera, background: own.meta?.background ?? CLEAR };
    }
    let id = e.id + '-picture';
    while (names.has(id)) id += '-picture';
    names.add(id);
    return {
      id: e.id,
      type: 'composition',
      start: e.start,
      end: e.end,
      transition: e.transition,
      elements: [{ ...e, id, start: 0, end: undefined, transition: undefined, props: { ...p, hold: p.hold ?? true } }],
    };
  });
  return expanded ? { ...doc, elements: pictures, sequence: undefined, precomps: undefined } : undefined;
}
