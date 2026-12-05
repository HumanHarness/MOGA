// The preview's baked frames (docs/decisions/studio.md#baked-frames): which stretches of the composition shown are
// baked for the view the stage shows them in (the stage says, runtime/host.ts `baked`), lit on the play bar; and
// baking more of them while the person leaves the preview alone. A second after the playhead last moved, with nothing
// playing, the frames around the playhead are baked a few at a time (the bake operation), outward from it; a press,
// a scrub, playing or an edit stops it before the next few. Nothing bakes on the web: there is no page to bake in.
import { untracked } from 'nsh';
import { op, WEB } from '../api';
import { composition, playhead, playing, revision } from '../store';
import { scoped, scopeEffect, here } from '../scope';
import { baked, post, ready, type Baked } from './preview-stage';

/** The baked stretches in seconds, for the play bar. */
export const bakedRanges = () => {
  const b = baked();
  return b && b.fps ? b.runs.map(([a, z]) => ({ from: a / b.fps, to: z / b.fps })) : [];
};

/** How long the preview is left alone before baking starts (ms). */
const IDLE_MS = 1000;
/** Frames baked a call: about a second of work, so a press waits for at most that much. */
const CHUNK = 12;
/** The stretches baked around the playhead, widening as each is done (seconds behind, ahead). */
const RINGS: [number, number][] = [
  [1, 2],
  [3, 6],
  [10, 20],
  [Infinity, Infinity],
];

const timer = scoped<ReturnType<typeof setTimeout> | undefined>(undefined);
const busy = scoped(false);
/** Where the last bake left the playhead: the stage's answer to it goes on at once, anything else waits IDLE_MS. */
const goingOn = scoped<{ at: number; revision: number } | null>(null);
/** The playhead, the composition, playing and edits each start the wait again; baking goes on only while none moves. */
scopeEffect(() => {
  const at = playhead();
  composition();
  const rev = revision();
  const b = baked();
  const on = !WEB && ready() && !playing() && !!b?.composition && b.fps > 0;
  clearTimeout(untracked(timer));
  if (!on || untracked(busy)) return;
  const w = here();
  const on2 = untracked(goingOn);
  const next = on2 && on2.at === at && on2.revision === rev ? 30 : IDLE_MS;
  goingOn.set(null);
  timer.set(setTimeout(() => w.run(() => void bakeMore()), next));
});

/** The nearest stretch around the playhead with frames left to bake, as frames [from, to). */
function nextStretch(b: Baked, at: number): [number, number] | null {
  const n = Math.round(at * b.fps);
  const done = (f: number) => [...b.runs, ...b.live].some(([a, z]) => f >= a && f < z);
  for (const [back, ahead] of RINGS) {
    const from = Math.max(0, n - Math.min(b.frames, back * b.fps)),
      to = Math.min(b.frames, n + Math.min(b.frames, ahead * b.fps));
    for (let f = from; f < to; f++) if (!done(f)) return [from, to];
  }
  return null;
}

async function bakeMore() {
  const b = untracked(baked);
  if (!b?.composition || untracked(playing) || untracked(busy)) return;
  const at = untracked(playhead);
  const span = nextStretch(b, at);
  if (!span) return;
  busy.set(true);
  const asked = { composition: untracked(composition), at, revision: untracked(revision) };
  try {
    const r = await op<{ baked: number; never: number }>('bake', {
      composition: b.composition,
      ...(b.lang ? { lang: b.lang } : {}),
      ...(b.theme === 'light' || b.theme === 'dark' ? { theme: b.theme } : {}),
      width: b.width,
      dpr: b.dpr,
      ...(b.browser ? { browser: b.browser } : {}),
      from: `${span[0]}f`,
      to: `${span[1]}f`,
      near: `${Math.round(at * b.fps)}f`,
      max: CHUNK,
    });
    busy.set(false);
    // the stage asks which frames are baked now; its answer (a new `baked`) starts the next wait, unless something moved
    const still = untracked(composition) === asked.composition && untracked(playhead) === asked.at && untracked(revision) === asked.revision;
    if (r.baked && still) {
      goingOn.set({ at, revision: asked.revision });
      post({ type: 'baked' });
    }
  } catch {
    // a bake that failed (no Chromium yet, the composition went away) is not tried again until something changes
    busy.set(false);
  }
}
