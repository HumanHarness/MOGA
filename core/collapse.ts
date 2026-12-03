// Collapsing a shared nested composition (core/depth.ts): a composition element that names another composition of the
// project and is marked `space: "shared"` gives up its own frame, and its elements join the space of the composition
// it is in, as an inline nested composition marked shared does. One space across the project, as After Effects'
// collapsed 3D layers: the outer camera sees them, and an outer element can pass between them.
import { migrate } from './migrate.ts';
import { resolveSequences } from './sequence.ts';
import type { Doc, DocV1, Layer } from './types.ts';

/** A document as compile reads it: the current version, sequences written out, shared compositions collapsed. */
export const readDoc = (input: DocV1): Doc => collapseShared(resolveSequences(migrate(input)));

/** Why a shared composition element cannot collapse, or null when it can. */
export function cannotCollapse(l: Layer, precomps: Doc['precomps']): string | null {
  const p = (l.props ?? {}) as Record<string, unknown>;
  const name = String(p.composition ?? '');
  if (!precomps?.[name]) return `it names no composition of the project ("${name}")`;
  if ((Number(p.rate) || 1) !== 1) return 'it plays at another rate (rate), and a shared space has one clock';
  if (p.loop) return 'it loops, and a shared space has one clock';
  return null;
}

/** Every composition element marked shared, replaced by an inline nested composition of its elements (ids prefixed
 * "<element id>-" to stay unique), starting when its clock starts and ending when it does. */
export function collapseShared(doc: Doc): Doc {
  const pre = doc.precomps;
  if (!pre) return doc;
  const fps = doc.meta?.fps || 30;
  const sec = (t: unknown): number => (typeof t === 'number' ? t : /^\d+(\.\d+)?f$/.test(String(t)) ? parseFloat(String(t)) / fps : Number(t) || 0);
  const walk = (els: Layer[] | undefined): Layer[] | undefined =>
    els?.map((l): Layer => {
      if (l.elements) return { ...l, elements: walk(l.elements) };
      if (l.space !== 'shared' || l.type !== 'composition' || cannotCollapse(l, pre)) return l;
      const p = l.props as Record<string, unknown>;
      const child = resolveSequences(migrate(pre[String(p.composition)]!));
      const start = sec(l.start) + sec(p.start) - sec(p.in);
      const own = Number(child.meta?.duration) || 0;
      const end = l.end !== undefined ? sec(l.end) : own ? start + own : undefined;
      const rename = (e: Layer): Layer => ({ ...e, id: `${l.id}-${e.id}`, ...(e.elements ? { elements: e.elements.map(rename) } : {}) });
      return {
        id: l.id,
        type: 'composition',
        space: 'shared',
        start: Math.max(0, start),
        ...(end !== undefined ? { end } : {}),
        elements: walk((child.elements ?? []).map(rename)),
      } as Layer;
    });
  return { ...doc, elements: walk(doc.elements) };
}
