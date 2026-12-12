// Baking the preview as the Studio goes (docs/decisions/studio.md#baked-frames): every second of the composition shown
// is baked (ops/registry/bake.ts) when the Studio is quiet (studio/background.ts), and while it plays, one second at a
// time (moga-capture paints each with one view per performance core), so playing shows video instead of painting the
// page wherever the bake keeps ahead of the playhead. The order:
//   0. what bake, then play waits for (bake-buffer.ts), first to last;
//   1. one stretch forward to the end, as a video player buffers: paused, from the playhead; playing, from a second or
//      two ahead of it (the one playing is played before it could be baked), and on from where that stretch got to,
//      until the playhead catches up with it (a bake slower than the film), when it starts again ahead of the playhead.
//      So what is baked ahead grows as one piece and the playhead runs into it, instead of a second here and there;
//   2. then from the start of the film up to there, so the next time through (a loop) plays those seconds baked too.
//      Frames painted live are not kept: reading them back from the preview costs what baking them does.
// A second that plays live because the disk budget was full (a bake stops rather than drop frames nearer the playhead
// than the second it bakes, ops/registry/bake.ts) is baked again once the playhead comes near it: the budget then drops
// frames farther from the new playhead instead (retryNear).
// A second already baked as the film is now is kept, so after an edit only the seconds it touched are baked again.
// Only a second this device was seen dropping frames on while playing it live is baked (live-pace.ts), at once, after
// what bake, then play waits for: on a Mac mini every second of five test films played live in time
// (bench/live-or-bake), and baking them filled 12.6 GiB for nothing. A second not played yet plays live.
// Where the Studio bakes (BAKES): the desktop, and the web version where the browser encodes video.
import type { PreviewFrames } from '../../core/preview-frames.ts';
import { untracked } from 'nsh';
import { bakeVariant } from '../../core/bake-key.ts';
import { bakeScaleOf, previewScaleOf } from '../../core/bake-scale.ts';
import { BAKES, base, op } from '../api';
import { composition, lang, mode, playhead, playing, previewRevision, timeline } from '../store';
import { later, rushWhile } from '../background';
import { bakeCache, bakeScale, bakeWhilePlaying, framePreview, previewMotion, previewScale, sharedThread } from './preview-quality';
import { here, scopeEffect } from '../scope';
import { baked, baking, checked, endAttempt, bakeView, publishFrames, repairFrames, startView } from './bake-status';
import { openGroup, layerSpan } from './layer-focus';
import { looking } from './feedback';
import { post } from './preview-stage';
import { playingBaked, resume, waiting } from './bake-buffer';
import { benchBaked, benchFresh, benchPhase, benchRun } from './bake-bench';
import { dropsFrames, paceView, playsInTime } from './live-pace';

/** Each window's latest asking: a second asked for before the latest edit or switch is dropped as it comes up. */
let generation = 0;
// Progress is broadcast across clients; identify each attempt, including on plain HTTP where randomUUID is unavailable.
const client = Math.random().toString(36).slice(2);
let attempt = 0;

/** How many of moga-capture's views a bake made while playing paints with (one per performance core otherwise): on a
 * MacBook Air M3 every view cost live playing 7–15 fps and froze the preview at times (PR #645). */
const ALONGSIDE_VIEWS = 1;

/** How many seconds ahead of the playhead baking starts when the playhead has caught up with it: about what a second
 * takes to bake, so the one it bakes is not played before it is done. */
const LEAD = 2;
/** Where baking ahead of a playing film goes on from, per window: it only moves forward while it stays ahead of the
 * playhead, so what is baked grows as one stretch from there instead of chasing the playhead in steps. */
const anchors = new Map<string, { at: number; from: number }>();

/** Where the stretch baked ahead starts: the playhead's second when paused; playing, the anchor while it is still
 * ahead, else LEAD seconds ahead of the playhead. */
function anchorFor(key: string, at: number) {
  const here = Math.floor(at) + 1;
  if (!playing()) {
    anchors.delete(key);
    return Math.floor(at);
  }
  const a = anchors.get(key);
  // still ahead, and the playhead did not jump back (a loop, a press on the bar) to well before it
  if (a && a.from >= here && at >= a.at) {
    a.at = at;
    return a.from;
  }
  anchors.set(key, { at, from: here + LEAD - 1 });
  return here + LEAD - 1;
}

/** The order a second is baked in: higher first (see the top of this file). What bake, then play waits for goes before
 * all; then one stretch forward from the anchor, nearest first, to the end; then from the start up to it. */
function priority(name: string, s: number, at: number, key: string) {
  if (waitedFor(name, s)) return 10000 - s;
  const from = anchorFor(key, at);
  return s >= from ? 5000 - (s - from) : 3000 - s;
}

/** Whether bake, then play waits for second `s` of `name`: it is baked whether it plays live or not. */
function waitedFor(name: string, s: number) {
  const wait = waiting();
  return wait?.composition === name && wait.seconds.includes(s);
}

/** Waits `ms`, or until `signal` aborts. */
const rest = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const t = setTimeout(done, Math.min(ms, 10_000));
    signal.addEventListener('abort', () => (clearTimeout(t), done()), { once: true });
  });

/** Aborted when either is. */
function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  const c = new AbortController();
  const stop = () => c.abort();
  if (a.aborted || b.aborted) stop();
  a.addEventListener('abort', stop, { once: true });
  b.addEventListener('abort', stop, { once: true });
  return c.signal;
}

/** Bakes every second of the composition shown, in the order above, again after each edit. */
export function bakeAsShown() {
  if (!BAKES) return;
  rushWhile(() => !!waiting());
  scopeEffect(() => {
    const name = composition();
    const tl = timeline();
    const theme = mode();
    const motion = previewMotion();
    const scale = bakeScale();
    const detail = previewScale();
    const frames = framePreview();
    const language = lang();
    const group = openGroup() || '';
    const span = layerSpan();
    const filtered = !group && !!(looking().layers.length || looking().hidden.length);
    const document = JSON.stringify([base(), name, language, previewRevision(), group]);
    // 烘焙测试 (bake-bench.ts) starts every second again
    benchRun();
    if (!name || !tl?.duration || filtered) {
      startView('', '');
      return;
    }
    const w = here();
    const view = `${name}|${++generation}`;
    const phase = untracked(benchPhase);
    const freshRun = phase === 'bake' || phase === 'scrub';
    startView(view, document);
    post({ type: 'frame-parts', parts: frames ? [] : null });
    // a second baking for the settings or the edit before stops as these change: baked at full blur and resolution after
    // the preview was set lower, it kept an iPad as busy as before, and the change seemed not to take
    const gone = new AbortController();
    const now = () => !gone.signal.aborted && !w.closed;
    const look = {
      composition: name,
      keys: true,
      framePreview: frames,
      ...(group ? { group } : {}),
      theme,
      motion,
      scale,
      previewScale: detail,
      ...(language ? { lang: language } : {}),
    };
    const read = () =>
      op<{ seconds: number; baked: number[]; keys?: Record<number, string>; segments?: Record<number, string>; frameParts?: PreviewFrames[] }>(
        'bake_status',
        look,
        w,
        gone.signal,
      );
    // the stage plays a second baked only by the key worked out on the server, for this revision (runtime/baked.ts)
    const revision = untracked(previewRevision);
    const variant = bakeVariant(theme, motion, bakeScaleOf(scale), previewScaleOf(detail), group);
    const handKeys = (r: { segments?: Record<number, string>; frameParts?: PreviewFrames[] } | null) => {
      const seconds = r?.segments ?? (r?.frameParts && Object.fromEntries(r.frameParts.map((p) => [p.second, p.segment])));
      if (seconds) post({ type: 'baked', revision, bakeKeys: { variant, seconds } });
    };
    /** Seconds waiting in the queue or baking, so a retry never asks for one twice. */
    const queued = new Set<number>();
    /** Live seconds a bake again would not change: it failed, or the bake skips them (too large, transparent). */
    const hopeless = new Set<number>();
    /** Bake, then play waits for it, or it was seen dropping frames live: anything else plays live. */
    const needsBake = (s: number) => w.run(() => dropsFrames(s) || waitedFor(name, s));
    /** Seen dropping frames live: baked after what bake, then play waits for, before the rest. */
    const firstUp = new Set<number>();
    const queue = (s: number) => {
      queued.add(s);
      /** How many capture views this second's bake paints with: 1 when it started while playing. */
      let views: number | undefined;
      let running = false;
      later({
        // one asked for before the latest edit goes first: it is dropped at once
        priority: () => (!now() ? 1e9 : firstUp.has(s) && !w.run(() => waitedFor(name, s)) ? 8000 - s : w.run(() => priority(name, s, playhead(), w.key))),
        // while playing (where turned on: preview-quality.ts), only the seconds ahead of the playhead start baking,
        // one capture view at a time (a bake started paused with every view stops; one started playing finishes even
        // once the playhead passes it, so the next time through plays it baked), so playing keeps the cores it needs;
        // not while bake, then play plays what it baked
        alongside: () =>
          bakeWhilePlaying() &&
          now() &&
          (running ? views === ALONGSIDE_VIEWS : w.run(() => s > Math.floor(playhead()))) &&
          w.run(() => playing() && !playingBaked()),
        // playing or scrubbing stops it (the request is dropped, and MOGA stops rendering): it is asked again later
        run: async (stopped) => {
          if (!now()) return;
          // nothing needs it baked any more (bake, then play was ended): it plays live
          if (!needsBake(s)) {
            queued.delete(s);
            return;
          }
          const signal = either(stopped, gone.signal);
          views = w.run(() => playing()) ? ALONGSIDE_VIEWS : undefined;
          running = true;
          const request = `${client}-${++attempt}`;
          w.run(() => baking(view, s, request));
          const end = () => w.run(() => endAttempt(view, request));
          signal.addEventListener('abort', end, { once: true });
          const began = performance.now();
          const fresh = benchFresh(s);
          try {
            const r = await op<{
              baked?: number;
              kept?: number;
              skipped?: number;
              pruned?: boolean;
              keys?: Record<number, string>;
              frameParts?: PreviewFrames[];
              full?: boolean;
            }>(
              'bake',
              {
                ...look,
                request,
                keep: bakeCache(),
                seconds: [s],
                playhead: w.run(() => Math.max(0, playhead())),
                live: w.run(playsInTime),
                ...(views ? { views } : {}),
                ...(fresh ? { fresh } : {}),
              },
              w,
              signal,
            );
            if (!now()) return;
            signal.throwIfAborted();
            const remaining = r.pruned ? await read().catch(() => null) : null;
            if (!now()) return;
            signal.throwIfAborted();
            const published = remaining ? remaining.baked.includes(s) : r.keys ? !!r.keys[s] : !r.skipped && (r.baked ?? 0) + (r.kept ?? 0) > 0;
            benchBaked(s, performance.now() - began, published ? 'baked' : 'skipped');
            queued.delete(s);
            if (published || r.full) hopeless.delete(s);
            else hopeless.add(s);
            w.run(() => {
              if (r.pruned) checked(view, remaining?.baked ?? [], true, remaining?.keys);
              baked(view, s, !published, remaining ? remaining.keys?.[s] : r.keys?.[s]);
              const parts = remaining?.frameParts ?? r.frameParts;
              if (parts) {
                publishFrames(view, parts, !!remaining);
                post({ type: 'frame-parts', parts, replace: !!remaining });
              } else post({ type: 'baked' });
              resume();
            });
            // where the stage shares the UI's thread, baking takes at most about half of it: as long again as the
            // second took, the thread is the UI's (not while bake, then play waits on it: the person asked for that)
            if (sharedThread && !r.skipped && !w.run(() => waiting())) await rest(performance.now() - began, signal);
          } catch (e) {
            if (!now()) return;
            benchBaked(s, performance.now() - began, signal.aborted ? 'stopped' : 'skipped');
            // a second that fails to bake plays live, so playing never waits on it
            if (!signal.aborted) {
              queued.delete(s);
              hopeless.add(s);
              w.run(() => {
                baked(view, s, true);
                resume();
              });
            }
            throw e;
          } finally {
            running = false;
            signal.removeEventListener('abort', end);
            end();
          }
        },
      });
    };
    const collect = async () => {
      // An older server may not know bake_status. Its bake operation still checks each second on disk.
      const status = await read().catch(() => null);
      const disk = freshRun ? null : status;
      if (!now()) return;
      const have = new Set(disk?.baked);
      w.run(() => {
        checked(view, disk?.baked ?? [], false, disk?.keys);
        handKeys(status);
        if (disk?.frameParts) {
          publishFrames(view, disk.frameParts, true);
          post({ type: 'frame-parts', parts: disk.frameParts, replace: true });
        } else {
          post({ type: 'frame-parts', parts: null });
          post({ type: 'baked' });
        }
        resume();
      });
      for (let s = Math.floor(span?.from ?? 0); s < Math.min(disk?.seconds ?? Infinity, Math.ceil(span?.to ?? tl.duration)); s++) {
        if (have.has(s)) continue;
        if (needsBake(s)) queue(s);
      }
    };
    // a second seen dropping frames live is baked first, after what bake, then play waits for
    paceView(`${name}|${variant}`, (s) => {
      if (now() && !queued.has(s) && !hopeless.has(s) && !untracked(bakeView).baked.has(s)) {
        firstUp.add(s);
        queue(s);
      }
    });
    /** The second the playhead was in when live seconds near it were last asked again. */
    let near = -1;
    /** Bakes again the live seconds from `at` to LEAD seconds ahead, once each time the playhead arrives in a second: a
     * second marked live because the disk was full (or whose frames the budget dropped) plays live until then, since a
     * missing frame alone only bakes that frame (fillLatest). */
    const retryNear = (at: number) => {
      if (at === near) return;
      near = at;
      const live = bakeView().live;
      for (let s = at; s <= at + LEAD; s++) if (live.has(s) && !hopeless.has(s) && !queued.has(s) && needsBake(s)) queue(s);
    };
    const repair = repairFrames();
    let pending: { frame: number; expectedSegment: string } | null = null;
    let busy = false;
    repair.need = (frame, expectedSegment) => {
      const p = bakeView().frameParts?.find((p) => p.second === Math.floor(frame / p.fps));
      if (now() && p) retryNear(p.second);
      if (!now() || !p || p.segment !== expectedSegment || p.files[frame % p.fps] || p.width * p.height * 4 > 32 * 2 ** 20) return;
      pending = { frame, expectedSegment };
      void fillLatest();
    };
    async function fillLatest() {
      if (busy || !pending || !now()) return;
      const target = pending;
      pending = null;
      busy = true;
      try {
        const r = await op<{ frameParts?: PreviewFrames[]; pruned?: boolean }>(
          'bake',
          { ...look, ...target, views: 1, keep: w.run(bakeCache) },
          w,
          gone.signal,
        );
        if (!now() || !r.frameParts) return;
        const remaining = r.pruned ? await read() : null;
        if (!now()) return;
        w.run(() => {
          if (remaining) checked(view, remaining.baked, true, remaining.keys);
          const parts = remaining?.frameParts ?? r.frameParts!;
          publishFrames(view, parts, !!remaining);
          post({ type: 'frame-parts', parts, replace: !!remaining });
          resume();
        });
      } catch {
        // The requested time is already drawn live. The background queue can retry.
      } finally {
        busy = false;
        if (pending) void fillLatest();
      }
    }
    const repaired = new Set<number>();
    repair.queue = (s) => {
      if (now() && !repaired.has(s) && !queued.has(s) && needsBake(s)) {
        repaired.add(s);
        queue(s);
      }
    };
    repair.ask = (s) => {
      if (now() && !queued.has(s) && !hopeless.has(s) && !untracked(bakeView).baked.has(s)) queue(s);
    };
    void untracked(collect);
    return () => {
      paceView('', null);
      repair.need = null;
      repair.queue = null;
      repair.ask = null;
      gone.abort();
    };
  });
}
