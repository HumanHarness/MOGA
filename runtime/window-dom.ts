// The time window: an element or group that is off screen at this time is taken out of the page, and put back where
// it was when its time comes. Hidden (display: none) it would still hold its node, its styles and, in WebKit, the
// pictures it decoded; out of the page a long film keeps only what is on screen around now. A code layer, and a group
// holding one, stays in (hidden), since a browser stops drawing a page in a frame taken out (runtime.ts, hideScene).

type Parked = Element & { _slot?: Comment };
// on the window, so the host (runtime/host.ts) sees the runtime's even if the two are ever bundled apart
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

/** Hears each element built late (the host puts a solo set on it). */
const heard: { fn?: (e: HTMLElement) => void } = ((globalThis as { mogaMounted?: { fn?: (e: HTMLElement) => void } }).mogaMounted ??= {});
export const onMounted = (fn: (e: HTMLElement) => void) => (heard.fn = fn);
export const mounted = (e: HTMLElement) => heard.fn?.(e);
