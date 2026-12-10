// How the Studio keeps an element's values and keyframes (element_params) in step with the document: one state
// machine, every move checked against SYNC, as live sync's link is (ops/live-link.ts). The stops are asked for once per
// element and document version; the values at the playhead are worked out here from them (param-now.ts), so a scrub or
// a play asks for nothing.
//
//            aim(element)                 answer                    aim(same element, newer version)
//   idle ───────────────▶ loading{seq} ─────────▶ ready{data} ──────────────────────────▶ refreshing{seq, data}
//    ▲                      │   ▲  fail             ▲  │                                    │  │   ▲
//    │                      │   └─ aim(another)     │  └─ aim(another element): loading   │  │   └ aim(newer still)
//    │                      ▼                       └──────────── answer ──────────────────┘  │
//    │                    error{data?} ◀──────────────────────────── fail ─────────────────────┘
//    └──── aim(nothing), from any state          error ── aim(newer version) ──▶ loading / refreshing
//
// Every request carries the number (seq) the state that sent it was given. An answer or a failure is heard only by the
// state still waiting for that number: one for an element or a version since left behind is dropped, so a slow answer
// never overwrites a newer one.
import { machine } from '../../core/machine.ts';

/** What the Studio wants shown: an element of a composition, at a version of the document (the files' revision and the
 * values set here, `revision#mine`). */
export type Want = { project?: string; composition: string; element: string; version: string };

/** Where the element's values are (see the drawing at the top); a state object is replaced, never changed. */
export type ParamsSync<T> =
  | { s: 'idle' }
  | { s: 'loading'; want: Want; seq: number }
  | { s: 'ready'; want: Want; data: T }
  | { s: 'refreshing'; want: Want; seq: number; data: T }
  | { s: 'error'; want: Want; error: string; data?: T };

/** Where the sync may go from each state: the drawing at the top as a table. */
export const SYNC: Record<ParamsSync<unknown>['s'], ParamsSync<unknown>['s'][]> = {
  idle: ['idle', 'loading'],
  loading: ['loading', 'ready', 'error', 'idle'],
  ready: ['ready', 'loading', 'refreshing', 'idle'],
  refreshing: ['refreshing', 'loading', 'ready', 'error', 'idle'],
  error: ['error', 'loading', 'refreshing', 'idle'],
};

export const IDLE: ParamsSync<never> = { s: 'idle' };

const machineOf = machine('element params', SYNC);
/** The sync's next state; a move not in SYNC is a bug. */
export function move<T>(from: ParamsSync<T>, to: ParamsSync<T>): ParamsSync<T> {
  machineOf.move(from.s, to.s);
  return to;
}

const sameElement = (a: Want, b: Want) => a.project === b.project && a.composition === b.composition && a.element === b.element;
const same = (a: Want, b: Want) => sameElement(a, b) && a.version === b.version;

/** The last answer a state holds, if any. */
export const dataOf = <T>(st: ParamsSync<T>): T | undefined => (st.s === 'ready' || st.s === 'refreshing' || st.s === 'error' ? st.data : undefined);
/** The number a state waits for an answer under, if it waits for one. */
export const seqOf = (st: ParamsSync<unknown>): number | undefined => (st.s === 'loading' || st.s === 'refreshing' ? st.seq : undefined);

/**
 * The Studio wants `w` shown (null: nothing, no element's tab in front). Already wanted: nothing changes (an error stays
 * until the document changes). The same element at another version, with an answer to show meanwhile: refreshing.
 * Anything else: loading. `seq` is the number the request it sends will carry.
 */
export function aim<T>(st: ParamsSync<T>, w: Want | null, seq: number): ParamsSync<T> {
  if (!w) return move(st, IDLE);
  if (st.s !== 'idle' && same(st.want, w)) return st;
  const data = st.s !== 'idle' && sameElement(st.want, w) ? dataOf(st) : undefined;
  return move(st, data !== undefined ? { s: 'refreshing', want: w, seq, data } : { s: 'loading', want: w, seq });
}

/** The answer to request `seq` came: heard only by the state waiting for it. */
export function answer<T>(st: ParamsSync<T>, seq: number, data: T): ParamsSync<T> {
  if (seqOf(st) !== seq || (st.s !== 'loading' && st.s !== 'refreshing')) return st;
  return move(st, { s: 'ready', want: st.want, data });
}

/** Request `seq` failed: heard only by the state waiting for it, which keeps what it showed. */
export function fail<T>(st: ParamsSync<T>, seq: number, error: string): ParamsSync<T> {
  if (seqOf(st) !== seq || (st.s !== 'loading' && st.s !== 'refreshing')) return st;
  const data = dataOf(st);
  return move(st, { s: 'error', want: st.want, error, ...(data !== undefined ? { data } : {}) });
}

/** The state needs a request sent: it entered loading or refreshing under a number not sent yet. */
export const sends = (before: ParamsSync<unknown>, after: ParamsSync<unknown>) => seqOf(after) !== undefined && seqOf(after) !== seqOf(before);
