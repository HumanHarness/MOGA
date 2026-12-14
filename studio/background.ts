// Work the Studio does for later, while nobody waits on it: library covers now, baked frames next. Each piece is a whole
// stage loaded in the same page as the preview, so it runs only once the Studio has been quiet a while: no window plays
// or moves its playhead, nobody drags a panel or its edge (ui/collapse.tsx), no window's preview is loading what it
// shows (holdWhile: a project just opened loads its composition first, and a cover drawn alongside loads the same stage
// scripts and fonts on a busy PC), and nothing was just asked for (a project just opened asks for its covers all at
// once, and its first seconds of play are the ones a person sees). The most wanted piece goes first. When a window
// plays or scrubs, the piece running is told to stop through its signal; one that stops is asked again later, one that
// cannot finishes.
// A person working the UI holds it all as well: from the moment a press or drag starts until a while after the last
// press, wheel or key, the piece running is stopped at once (not at its next look) and none starts. In Safari, and in
// every browser on an iPad, the stage that bakes shares the page's thread, so a drag that waits on a frame being baked
// stutters at once.
// A piece that may run alongside playing (`alongside`: baking the seconds ahead of the playhead, so they play as video
// when it gets there) keeps going while a window plays, and only it starts then; scrubbing and holds still stop it.
import { untracked } from 'nsh';
import { playhead, playing } from './store';
import { scopes } from './scope';

export type Chore = {
  /** Higher goes first; read when the next piece is picked, so it can follow the playhead. */
  priority?: () => number;
  /** Does the piece; when `signal` aborts it may stop early by rejecting, and is then asked again later. */
  run: (signal: AbortSignal) => Promise<unknown>;
  /** True while this piece may run as a window plays. */
  alongside?: () => boolean;
};

const QUIET_MS = 2000;
/** What else keeps the Studio from being quiet, asked in each open window (holdWhile). */
const holds: (() => boolean)[] = [];
/** Keeps background work waiting, and stops the piece running, while `busy` is true in any open window. */
export function holdWhile(busy: () => boolean) {
  holds.push(busy);
}
const LOOK_MS = 250;
/** How long after the last press, wheel or key the UI counts as being worked. */
const INPUT_MS = 1500;
/** Presses held down now (by pointer id), and when a person last pressed, scrolled or typed. */
const pressed = new Set<number>();
let lastInput = 0;
/** Stops the piece running at once (set while one runs). */
let stopRunning: (() => void) | null = null;
type Listens = { addEventListener?: (type: string, f: (e: { pointerId?: number }) => void, capture?: boolean) => void };
/** Where presses land: on the web the Studio's code runs in an iframe of its own while its views are drawn in the page
 * around it (studio/perf.ts), so the page's window hears them, not this realm's. */
const page: Listens = (() => {
  try {
    const up = (globalThis as { parent?: Listens & { document?: unknown } }).parent;
    if (up && up !== (globalThis as unknown) && up.document && up.addEventListener) return up;
  } catch {}
  return globalThis as Listens;
})();
const inputStarts = new Set<() => void>();
/** Notify background queues once per burst of activity, even before their next timer tick. */
export function onInputStart(f: () => void) {
  inputStarts.add(f);
  return () => inputStarts.delete(f);
}
const worked = () => {
  const starting = !working();
  lastInput = Date.now();
  quietSince = lastInput;
  if (starting) queueMicrotask(() => untracked(() => inputStarts.forEach((f) => f())));
};
page.addEventListener?.(
  'pointerdown',
  (e) => {
    worked();
    pressed.add(e.pointerId ?? 0);
    stopRunning?.();
  },
  true,
);
for (const end of ['pointerup', 'pointercancel'])
  page.addEventListener?.(
    end,
    (e) => {
      worked();
      pressed.delete(e.pointerId ?? 0);
    },
    true,
  );
// a press let go outside the page never says so here
page.addEventListener?.('blur', () => pressed.clear());
// a wheel (a pinch zooming the preview) or a key stops the piece running too, as a press does: a frame it draws on the
// UI's thread (WebKit) otherwise held the zoom until the next look
for (const kind of ['wheel', 'keydown'])
  page.addEventListener?.(
    kind,
    () => {
      worked();
      stopRunning?.();
    },
    true,
  );
/** Whether a press is held down now (a drag going on): work it would wait on can wait until it is let go. */
export const pressing = () => pressed.size > 0;
/** Whether a person is working the UI: a press held, or one, a wheel or a key a moment ago. */
export const working = () => pressed.size > 0 || Date.now() - lastInput < INPUT_MS;
const waiting: Chore[] = [];
let quietSince = Date.now();
let heads = '';
let looping = false;

/** Whether any window plays, holds (holdWhile), or moved its playhead since the last look. */
function state() {
  const open = scopes().filter((s) => !s.closed);
  const now = open.map((s) => s.run(() => playhead())).join();
  const moved = now !== heads;
  heads = now;
  return {
    moved,
    playing: open.some((s) => s.run(() => playing())),
    held: working() || open.some((s) => s.run(() => holds.some((h) => h()))),
    rush: open.some((s) => s.run(() => rushes.some((r) => r()))),
  };
}

/** What has work start at once, asked in each open window (rushWhile). */
const rushes: (() => boolean)[] = [];
/** While `urgent` is true in a window (bake, then play waits there for seconds to bake), work starts at once instead of
 * after the Studio has been quiet a while, unless a window plays or holds it (holdWhile). */
export function rushWhile(urgent: () => boolean) {
  rushes.push(urgent);
}

/** Whether a piece may run now: `chore` undefined asks for any piece (one that may not run alongside playing). */
function look(chore?: Chore): boolean {
  const st = state();
  if (st.moved || st.playing || st.held) quietSince = Date.now();
  if (st.held) return false;
  // playing: only a piece that runs alongside it
  if (st.playing) return !!chore?.alongside?.();
  // a rush skips the wait for quiet, never a hold (a preview still loading what it shows keeps everything waiting)
  if (st.rush) return true;
  return Date.now() - quietSince >= QUIET_MS;
}

const pause = () => new Promise((r) => setTimeout(r, LOOK_MS));

/** The most wanted piece of those `ok` lets run, or null. */
function pick(ok: (c: Chore) => boolean): Chore | null {
  let best = -1;
  for (let i = 0; i < waiting.length; i++) if (ok(waiting[i]!) && (best < 0 || (waiting[i]!.priority?.() ?? 0) > (waiting[best]!.priority?.() ?? 0))) best = i;
  return best < 0 ? null : waiting.splice(best, 1)[0]!;
}

async function work() {
  looping = true;
  while (waiting.length) {
    // while a window plays, only a piece that runs alongside it
    const chore = look() ? pick(() => true) : pick((c) => !!c.alongside?.() && look(c));
    if (!chore) {
      await pause();
      continue;
    }
    const stop = new AbortController();
    stopRunning = () => {
      if (!look(chore)) stop.abort();
    };
    let done = false;
    void (async () => {
      while (!done) {
        await pause();
        if (!done && !look(chore)) stop.abort();
      }
    })();
    const stopped = await chore.run(stop.signal).then(
      () => false,
      () => stop.signal.aborted,
    );
    done = true;
    stopRunning = null;
    if (stopped) waiting.push(chore);
  }
  looping = false;
}

/** Asks for a piece of work to be done when the Studio is quiet. */
export function later(chore: Chore) {
  if (!waiting.length && !looping) quietSince = Date.now();
  waiting.push(chore);
  // The first check reads the playhead and drag state synchronously. Those choose when work runs, independently of
  // the effect that queued it (a scrub must keep the baked seconds).
  if (!looping) void untracked(work);
}
