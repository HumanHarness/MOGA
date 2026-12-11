// The preview's frame while the playhead is dragged. In WebKit (Safari, every browser on an iPad) the stage shares the
// UI's thread, and a heavy frame (a blurred one) holds it about a second: drawn at every step of a drag, the playhead
// stopped following the hand. There the hand comes first and the frame follows as it can:
//   - one frame is drawn at a time; a time asked meanwhile waits, and a newer one replaces it (the frames the hand
//     passed over are skipped), and the UI gets a breath after each frame before the next;
//   - while a press is held, a frame that costs more than LIVE_MS to draw waits until the hand rests on a time: REST_MS,
//     or half what the frame costs, up to REST_MOST_MS (a hand's pause mid-drag is about 250 ms; a frame that holds the
//     thread 1–3 s drawn at each such pause froze the playhead under a moving hand, ui-budget --browser ipad --drag 30):
//     a light frame shows live as the hand moves, a heavy one where it pauses. A frame cannot be stopped once it is
//     drawing (it holds the thread), so its cost is judged before: by what frames of the same second cost, and for a
//     second not drawn yet, as the heaviest drawn so far (heavy before any was);
//   - let go, the latest time is drawn at once.
// Elsewhere the stage has its own thread and draws each time at once.
import { untracked } from 'nsh';
import { pressing } from '../background';
import { here, perScope, scoped } from '../scope';
import { sharedThread } from './preview-quality';
import { drewAt } from './zoom-underlay';

/** Whether the playhead's frame is not drawn yet: drawing, or waiting to be. */
export const frameOwed = scoped(false);
/** How long the UI gets between two frames drawn on its thread, ms. */
const BREATHE_MS = 60;
/** A frame that took longer than this to draw (ms) is not drawn while the hand moves, only where it rests. */
const LIVE_MS = 60;
/** How long the hand stays on a time before a heavy frame is drawn there, ms. */
const REST_MS = 180;
/** What a frame is taken to cost before any of this film was drawn: heavy, so the first one waits for a rest too. */
const UNKNOWN_MS = LIVE_MS + 1;
/** The longest the hand need rest before the heaviest frame is drawn under it, ms. */
const REST_MOST_MS = 900;
/** A frame drawn that never says so frees the way after this long, ms. */
const LOST_MS = 2500;

type Pace = {
  drawing: boolean;
  request: number;
  draw?: (t: number, request: number) => void;
  next: number | null;
  /** When the last time was asked for; what each second's frames cost to draw (ms, the most of them), and the most any
   * did; the time drawing now and when it was sent. */
  movedAt: number;
  costs: Map<number, number>;
  most: number;
  sending: number;
  sentAt: number;
  timer?: ReturnType<typeof setTimeout>;
  lost?: ReturnType<typeof setTimeout>;
};
const own = perScope((): Pace => ({ drawing: false, request: 0, next: null, movedAt: 0, costs: new Map(), most: 0, sending: 0, sentAt: 0 }));
/** What drawing the frame at `t` will cost, as far as is known (ms). */
const costAt = (o: Pace, t: number) => o.costs.get(Math.floor(t)) ?? (o.costs.size ? o.most : UNKNOWN_MS);
/** Whether drawing the frame at `t` holds the UI's thread longer than a step of the hand may (see above). */
export const heavyAt = (t: number) => sharedThread && costAt(own(), t) > LIVE_MS;

/** Draws the frame at `t` with `draw`: at once, or where the stage shares the UI's thread (and `paced`), as above. */
export function drawFrame(t: number, draw: (t: number, request: number) => void, paced = true) {
  const o = own();
  o.draw = draw;
  if (!sharedThread || !paced) {
    o.next = null;
    return draw(t, ++o.request);
  }
  o.next = t;
  o.movedAt = performance.now();
  frameOwed.set(true);
  if (!o.drawing && o.timer === undefined) go(o);
}

/** Draws the time waiting now, or looks again soon while a heavy frame waits for the hand to rest. */
function go(o: Pace) {
  const w = here();
  clearTimeout(o.timer);
  o.timer = undefined;
  if (o.next === null) return void frameOwed.set(false);
  const t = o.next;
  const cost = costAt(o, t);
  const heavy = cost > LIVE_MS && pressing() && performance.now() - o.movedAt < Math.min(REST_MOST_MS, Math.max(REST_MS, cost / 2));
  if (heavy) return void (o.timer = setTimeout(() => w.run(() => go(o)), 40));
  o.drawing = true;
  o.next = null;
  o.sending = t;
  o.sentAt = performance.now();
  clearTimeout(o.lost);
  const request = ++o.request;
  o.lost = setTimeout(() => w.run(() => shown(request)), LOST_MS);
  o.draw?.(t, request);
}

/** The stage drew the frame it was asked for: the next one waiting, after a breath. */
export function shown(request?: number, t?: number) {
  const o = own();
  if (!o.drawing || (request === undefined ? t !== o.sending : request !== o.request)) return;
  const w = here();
  clearTimeout(o.lost);
  if (o.drawing && o.sentAt) {
    const took = performance.now() - o.sentAt;
    const s = Math.floor(o.sending);
    o.costs.set(s, Math.max(o.costs.get(s) ?? 0, took));
    o.most = Math.max(o.most, took);
  }
  const drew = o.drawing ? o.sending : null;
  o.drawing = false;
  if (o.next === null) {
    if (drew !== null) drewAt(drew);
    return void frameOwed.set(false);
  }
  o.timer = setTimeout(() => requestAnimationFrame(() => w.run(() => go(o))), BREATHE_MS);
}

/** A new page, or playing: nothing drawing any more, nothing owed. */
export function frameReset() {
  const o = own();
  clearTimeout(o.lost);
  clearTimeout(o.timer);
  o.timer = undefined;
  o.drawing = false;
  o.next = null;
  if (untracked(frameOwed)) frameOwed.set(false);
}
