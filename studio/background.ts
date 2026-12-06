// Work the Studio does for later, while nobody waits on it: library covers now, baked frames next. Each piece is a whole
// stage loaded in the same page as the preview, so it runs only once the Studio has been quiet a while: no window plays
// or moves its playhead, no window's preview is loading what it shows (holdWhile: a project just opened loads its
// composition first, and a cover drawn alongside loads the same stage scripts and fonts on a busy PC), and nothing was
// just asked for (a project just opened asks for its covers all at once, and its first seconds of play are the ones a
// person sees). The most wanted piece goes first. When a window plays or scrubs,
// the piece running is told to stop through its signal; one that stops is asked again later, one that cannot finishes.
import { playhead, playing } from './store';
import { scopes } from './scope';

export type Chore = {
  /** Higher goes first; read when the next piece is picked, so it can follow the playhead. */
  priority?: () => number;
  /** Does the piece; when `signal` aborts it may stop early by rejecting, and is then asked again later. */
  run: (signal: AbortSignal) => Promise<unknown>;
};

const QUIET_MS = 2000;
/** What else keeps the Studio from being quiet, asked in each open window (holdWhile). */
const holds: (() => boolean)[] = [];
/** Keeps background work waiting, and stops the piece running, while `busy` is true in any open window. */
export function holdWhile(busy: () => boolean) {
  holds.push(busy);
}
const LOOK_MS = 250;
const waiting: Chore[] = [];
let quietSince = Date.now();
let heads = '';
let looping = false;

/** Whether any window plays or moved its playhead since the last look. */
function busy(): boolean {
  const open = scopes().filter((s) => !s.closed);
  const now = open.map((s) => s.run(() => playhead())).join();
  const moved = now !== heads;
  heads = now;
  return moved || open.some((s) => s.run(() => playing() || holds.some((h) => h())));
}

/** What has work start at once, asked in each open window (rushWhile). */
const rushes: (() => boolean)[] = [];
/** While `urgent` is true in a window (playing waits there for seconds to bake), work starts at once instead of after the
 * Studio has been quiet a while, unless a window plays or holds it (holdWhile). */
export function rushWhile(urgent: () => boolean) {
  rushes.push(urgent);
}

function look(): boolean {
  if (busy()) quietSince = Date.now();
  // a rush skips the wait for quiet, never a hold (a preview still loading what it shows keeps everything waiting)
  const open = scopes().filter((s) => !s.closed);
  if (open.some((s) => s.run(() => rushes.some((r) => r()))) && !open.some((s) => s.run(() => playing() || holds.some((h) => h())))) return true;
  return Date.now() - quietSince >= QUIET_MS;
}

const pause = () => new Promise((r) => setTimeout(r, LOOK_MS));

function pick(): Chore {
  let best = 0;
  for (let i = 1; i < waiting.length; i++) if ((waiting[i]!.priority?.() ?? 0) > (waiting[best]!.priority?.() ?? 0)) best = i;
  return waiting.splice(best, 1)[0]!;
}

async function work() {
  looping = true;
  while (waiting.length) {
    if (!look()) {
      await pause();
      continue;
    }
    const chore = pick();
    const stop = new AbortController();
    let done = false;
    void (async () => {
      while (!done) {
        await pause();
        if (!done && !look()) stop.abort();
      }
    })();
    const stopped = await chore.run(stop.signal).then(
      () => false,
      () => stop.signal.aborted,
    );
    done = true;
    if (stopped) waiting.push(chore);
  }
  looping = false;
}

/** Asks for a piece of work to be done when the Studio is quiet. */
export function later(chore: Chore) {
  if (!waiting.length && !looping) quietSince = Date.now();
  waiting.push(chore);
  if (!looping) void work();
}
