import { isGroup, nestedNames, toFrames } from './core.ts';
import { CLEAR } from './ground.ts';
import { resolveSequences } from './sequence.ts';
import type { Doc, Layer } from './types.ts';

/** Convert an old document or a whole document supplied in one operation to independent definitions.
 * Reserve all file names up front, including unresolved references, so creating a definition never
 * changes what an unrelated instance points at. Files are returned in dependency order. */
export function separateCompositions(
  name: string,
  doc: Doc,
  occupied: Set<string>,
  previous?: (name: string) => Doc | undefined,
  locate?: (id: string, owner: string, from: number) => void,
): Map<string, Doc> {
  const files = new Map<string, Doc>();
  if (!doc.elements?.some(isGroup)) return files;
  const resolved = resolveSequences(doc);
  const defined = new Set([name]);
  const reserved = new Set([...occupied, name, ...nestedNames(doc)].map((n) => n.toLowerCase()));
  function available(id: string): string {
    const clean = id.replace(/[^a-z0-9_-]/gi, '-').replace(/^[^a-z0-9]+/i, '') || 'composition';
    const stem = (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(clean) || clean in Object.prototype ? 'composition-' + clean : clean).slice(0, 64);
    let candidate = stem;
    for (let i = 2; reserved.has(candidate.toLowerCase()); i++) {
      const suffix = '-' + i;
      candidate = stem.slice(0, 64 - suffix.length) + suffix;
    }
    reserved.add(candidate.toLowerCase());
    return candidate;
  }
  const { width = 1920, height = 1080, fps = 30, bpm, seed, theme, variant } = doc.meta ?? {};
  const frame = (t: NonNullable<Layer['start']>) => Math.round(toFrames(t, fps, bpm));
  function lastEnd(layers: Layer[], from = 0): number {
    return layers.reduce(
      (last, l) => Math.max(last, l.end === undefined ? 0 : from + frame(l.end), l.elements ? lastEnd(l.elements, from + frame(l.start ?? 0)) : 0),
      0,
    );
  }
  const rootFrames = resolved.meta?.duration === undefined ? lastEnd(resolved.elements!) : frame(resolved.meta.duration);
  function separate(owner: string, elements: Layer[], placed: Layer[], parentFrames: number, sequence?: boolean, origin = 0): Layer[] {
    const old = previous?.(owner)?.elements ?? [];
    return elements.map((element, index) => {
      locate?.(element.id, owner, origin / fps);
      if (!isGroup(element)) return element;
      const { elements: children, background, camera, sequence: childSequence, label, icon, ...instance } = element;
      const ref = old.find((l) => l.id === element.id && l.type === 'composition')?.props?.composition;
      const target = typeof ref === 'string' && occupied.has(ref) ? ref : available(element.id);
      if (defined.has(target)) throw new Error(`ambiguous definition of "${target}": edit the composition by name`);
      defined.add(target);
      const onClock = placed[index]!;
      const duration = (onClock.end === undefined ? parentFrames : frame(onClock.end)) - frame(onClock.start ?? 0);
      files.set(target, {
        version: doc.version,
        meta: {
          width,
          height,
          fps,
          bpm,
          theme,
          seed,
          variant,
          title: element.name || element.id,
          background: background ?? CLEAR,
          duration: duration / fps,
          label,
          icon,
        },
        camera,
        sequence: childSequence,
        assets: doc.assets,
        motion: doc.motion,
        elements: separate(target, children!, onClock.elements!, duration, childSequence, origin + frame(onClock.start ?? 0)),
      });
      return {
        ...instance,
        ...(sequence && !instance.attach && instance.dur === undefined ? { dur: duration / fps } : {}),
        props: { x: width / 2, y: height / 2, ...instance.props, composition: target },
      };
    });
  }
  const elements = separate(name, doc.elements, resolved.elements!, rootFrames, doc.sequence);
  // The old document could infer its length from an end several levels below it.
  const meta = doc.meta?.duration === undefined && !doc.sequence ? { ...doc.meta, duration: rootFrames / fps } : doc.meta;
  files.set(name, { ...doc, meta, elements });
  return files;
}
