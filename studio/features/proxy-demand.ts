import type { RpcInput } from '../../core/operation-rpc.ts';
import { base, rpc, stillInProject } from '../api';
import { requestOperation } from '../operation-client';
import { onInputStart, pressing, working } from '../background';
import { here, scoped, scopedComputed } from '../scope';
import { playhead, playing, timelineComposition } from '../store';
import { bakeDetails } from './preview-quality';
import { rows, rowsOf } from './timeline-rows';

type Demand = RpcInput<'proxy_demand'>;
type Sample = { t: number; decodedSamples: number; decodeLate: number };
type Feedback = { type: string; src?: string; html?: boolean } & Partial<Sample>;

const refresh = scoped(0);
export const refreshDemand = () => refresh.update((v) => v + 1);
const current = scopedComputed(() => {
  refresh();
  const film = timelineComposition();
  const table = rowsOf() === film && film ? rows() : null;
  const solo = table?.rows.some((r) => r.solo || r.layer?.solo);
  const clips = table?.rows.flatMap((r) => (r.off || r.layer?.off || (solo && !r.solo && !r.layer?.solo) ? [] : r.clips.filter((c) => c.src))) ?? [];
  return { clips, fps: table?.fps, duration: table?.duration ?? 0 };
});
const pathOf = (src: string) => src.replace(/^\.?\/(?=media\/)/, '');
const feedback = scopedComputed(() => ({
  film: timelineComposition(),
  missing: new Set<string>(),
  start: undefined as Sample | undefined,
  last: undefined as Sample | undefined,
  sample: undefined as Pick<Demand, 'decodeLateRate' | 'sampleSeconds'> | undefined,
  late: false,
}));

/** Count decoder samples only. UI frame gaps say nothing about whether another size would help. */
export function proxyFeedback(m: Feedback) {
  if (m.type === 'unplayable' && m.src && !m.html) feedback().missing.add(pathOf(m.src));
  if (m.type !== 'perf' && m.type !== 'loaded') return;
  const f = feedback();
  if (m.type === 'loaded') {
    f.last = f.start = f.sample = undefined;
    f.late = false;
    return;
  }
  if (m.t === undefined || m.decodedSamples === undefined || m.decodeLate === undefined) return;
  const now = { t: m.t, decodedSamples: m.decodedSamples, decodeLate: m.decodeLate };
  const last = f.last;
  f.last = now;
  // The stage reports once a second. A seek, loop, restart or drag begins another observation.
  if (!last || now.t <= last.t || now.t - last.t > 1.5 || now.decodedSamples <= last.decodedSamples || now.decodeLate < last.decodeLate || pressing()) {
    f.start = now;
    f.late = false;
    return;
  }
  f.late = (now.decodeLate - last.decodeLate) / (now.decodedSamples - last.decodedSamples) > 0.02;
  const start = f.start ?? last;
  if (now.t - start.t < 5) return;
  f.sample = { decodeLateRate: Math.min(1, (now.decodeLate - start.decodeLate) / (now.decodedSamples - start.decodedSamples)), sampleSeconds: now.t - start.t };
  f.start = now;
}

/** One request per source at its first use. An earlier cut comes around after the rest of the composition. */
function nextClips(t: number): Demand['clips'] {
  const { clips, duration } = current();
  const next = new Map<string, number>();
  for (const clip of clips) {
    const src = pathOf(clip.src!);
    const at = Math.max(0, clip.start + (clip.end <= t ? duration : 0) - t);
    if (at < (next.get(src) ?? Infinity)) next.set(src, at);
  }
  const { missing } = feedback();
  return [...next]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 500)
    .map(([src, at]) => ({ src, at, ...(missing.has(src) ? { missing: true } : {}) }));
}

export const proxySources = scopedComputed(() => nextClips(playhead()).map((c) => c.src));

/** Report input immediately without sorting the timeline. Send the settled order once quiet.
 * A busy or playing window renews its pressure once per second. */
export function watchDemand(window: string, active: () => boolean, measured: (size: 540 | 720 | 1080) => void) {
  const w = here();
  const atProject = base();
  const currentProject = stillInProject(w);
  let sent: Demand | undefined;
  let at = 0;
  let head = -1;
  let reading = false;
  let retryAt = 0;
  let previous: ReturnType<typeof current> | undefined;
  let missing = 0;
  const tick = () => {
    if (reading || !currentProject() || Date.now() < retryAt) return;
    const film = current();
    if (!film.clips.length && !sent?.clips.length && !sent?.busy && !active()) return;
    const busy = working();
    const plays = playing();
    const t = playhead();
    const f = feedback();
    if (!plays || busy) {
      f.last = f.start = f.sample = undefined;
      f.late = false;
    }
    const now = Date.now();
    if (busy && sent?.busy && now - at < 1000) return;
    const changed = film !== previous || busy !== sent?.busy || plays !== sent?.playing || f.late !== sent?.late || missing !== f.missing.size;
    if (!changed && (plays || busy ? now - at < 1000 : t === head)) return;
    const size = busy ? undefined : bakeDetails();
    const demand: Demand = {
      window,
      busy,
      playing: plays,
      late: f.late,
      fps: film.fps,
      clips: busy ? [] : nextClips(t),
      width: size?.fittedWidth,
      height: size?.fittedHeight,
      ...f.sample,
    };
    previous = film;
    head = t;
    at = now;
    sent = demand;
    missing = f.missing.size;
    f.sample = undefined;
    reading = true;
    void rpc('proxy_demand', demand, w)
      .then(
        (r) => {
          if (currentProject()) w.run(() => measured(r.effectiveSize));
        },
        () => {
          retryAt = Date.now() + 5000;
          previous = undefined;
        },
      )
      .finally(() => {
        reading = false;
        if (!busy && working() && currentProject()) w.run(tick);
      });
  };
  const notify = () => w.run(tick);
  const unsubscribe = onInputStart(notify);
  const timer = setInterval(notify, 250);
  return () => {
    unsubscribe();
    clearInterval(timer);
    if (sent) void requestOperation(atProject, 'proxy_demand', { window, busy: false, playing: false, late: false, clips: [] }).catch(() => {});
  };
}
