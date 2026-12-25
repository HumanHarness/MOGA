// The time window: an element or group that is off screen at this time is taken out of the page, and put back where
// it was when its time comes. Hidden (display: none) it would still hold its node, its styles and, in WebKit, the
// pictures it decoded; out of the page a long film keeps only what is on screen around now. A code layer, and a group
// holding one, stays in (hidden), since a browser stops drawing a page in a frame taken out (runtime.ts, hideScene).

import type { CompiledGroup, CompiledLayer } from '../core/types.ts';

type Parked = Element & { _slot?: Comment };
// on the window, so the host (runtime/engine-stage.ts) sees the runtime's even if the two are ever bundled apart
const parked: Set<Parked> = ((globalThis as { mogaParked?: Set<Parked> }).mogaParked ??= new Set());

/** Puts everything parked back: the composition is about to be built again, keeping its components (own-components.ts). */
export function unparkAll() {
  for (const e of parked) unpark(e);
  parked.clear();
}

/** Takes the node out of the page, leaving a mark where it goes back. */
export function park(e: Parked) {
  if (!e.parentNode) return;
  e.replaceWith((e._slot ??= document.createComment('')));
  parked.add(e);
}

/** Puts a parked node back where it was. */
export function unpark(e: Parked) {
  if (e.parentNode || !e._slot?.parentNode) return;
  e._slot.replaceWith(e);
  parked.delete(e);
}

/** Every element matching the selector, in the page or parked (a solo set now still holds when a parked one is back). */
export function everyEl<E extends Element>(selector: string): E[] {
  const out = [...document.querySelectorAll<E>(selector)];
  for (const e of parked) {
    if (e.matches(selector)) out.push(e as unknown as E);
    out.push(...e.querySelectorAll<E>(selector));
  }
  return out;
}

/** The kinds of element built only when their time first comes: plain, with nothing to load or start. */
export const LAZY = new Set(['text', 'shape']);

const blockSize = 32;

function blocksOf(group: CompiledGroup) {
  const blocks = [];
  for (let i = 0; i < group.layers.length; i += blockSize) {
    const layers = group.layers.slice(i, i + blockSize);
    let start = Infinity;
    let end = -Infinity;
    for (const l of layers) {
      if (!LAZY.has(l.type)) {
        // Other kinds have state to update even outside their window (e.g. video, code and adjustment passes).
        start = -Infinity;
        end = Infinity;
        break;
      }
      start = Math.min(start, l.start);
      // layerLive extends an element reaching its group's end throughout the outgoing transition.
      end = Math.max(end, l.endFrame >= group.endFrame ? Infinity : l.end);
    }
    blocks.push({ layers, start, end });
  }
  return blocks;
}

/** Each view retires what it last painted in this group, even after a backward seek or time spent off screen. */
export function layerWindows() {
  const groups = new WeakMap<CompiledGroup, { blocks: ReturnType<typeof blocksOf>; previous?: number }>();
  return (group: CompiledGroup, t: number, visit: (l: CompiledLayer) => void) => {
    if (group.layers.length <= blockSize) {
      for (const l of group.layers) visit(l);
      return;
    }
    let state = groups.get(group);
    if (!state) {
      state = { blocks: blocksOf(group) };
      groups.set(group, state);
    }
    // A replaced document can keep its DOM. Reconcile every block on the first paint of the new compiled group.
    const previous = state.previous;
    state.previous = undefined;
    for (const { layers, start, end } of state.blocks)
      if (previous === undefined || (t >= start && t < end) || (previous >= start && previous < end)) for (const l of layers) visit(l);
    state.previous = t;
  };
}

/** Hears each element built late (the host puts a solo set on it). */
const heard: { fn?: (e: HTMLElement) => void } = ((globalThis as { mogaMounted?: { fn?: (e: HTMLElement) => void } }).mogaMounted ??= {});
export const onMounted = (fn: (e: HTMLElement) => void) => (heard.fn = fn);
export const mounted = (e: HTMLElement) => heard.fn?.(e);
