// A quoted moment as the parts a person sees and may take out (#1722): when, each element, the region, each value's
// keyframes. Taking one out gives the quote without it, which is what is then sent. Pure: test/quote-parts.test.ts.
import type { Quote } from '../../core/chat-rpc.ts';

export type Moment = Extract<Quote, { kind: 'moment' }>;
export type Part = { kind: 'element'; id: string } | { kind: 'region' } | { kind: 'track' } | { kind: 'keys'; index: number };

/** The last name of a path (`intro/title`), as a quote's keyframes name their element. */
export const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The quote without `part`. `here` is every element the agent gets for it now: a stretch quoted with none picked brings
 * all on screen in it, so taking one out names the rest. An element takes its nodes and keyframes with it. */
export function without(q: Moment, part: Part, here: readonly string[]): Moment {
  const { region, inPage, track, keys, layers, nodes, ...rest } = q;
  const keep = (m: Moment): Moment => ({
    ...m,
    ...(part.kind !== 'region' && region ? { region, ...(inPage ? { inPage } : {}) } : {}),
    ...(part.kind !== 'track' && track ? { track } : {}),
  });
  if (part.kind !== 'element') {
    const left = part.kind === 'keys' ? keys?.filter((_, i) => i !== part.index) : keys;
    return keep({ ...rest, ...(layers ? { layers } : {}), ...(nodes ? { nodes } : {}), ...(left?.length ? { keys: left } : {}) });
  }
  const named = (layers?.length ? layers : here).filter((x) => x !== part.id && lastOf(x) !== part.id);
  const ofRest = nodes?.filter((n) => lastOf(n.slice(0, n.lastIndexOf('/'))) !== part.id);
  const others = keys?.filter((k) => !('keys' in k) || lastOf(k.keys) !== part.id);
  return keep({ ...rest, layers: named, ...(ofRest?.length ? { nodes: ofRest } : {}), ...(others?.length ? { keys: others } : {}) });
}

/** Where on the quoted stretch an element is, as fractions of it; null for a moment, or an element there throughout. */
export function coverOf(q: Moment, inRange?: { start: number; end: number }): { from: number; width: number } | null {
  if (!inRange || q.to === undefined || q.to <= q.t) return null;
  const from = (inRange.start - q.t) / (q.to - q.t);
  const width = (inRange.end - inRange.start) / (q.to - q.t);
  return width > 0.999 ? null : { from: Math.max(0, from), width: Math.min(1, width) };
}
