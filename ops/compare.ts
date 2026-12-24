// Compare a stretch of a composition with the same stretch of a reference video, frame by frame (EVAL L-16).
// Both are reduced to small grey frames; each frame is measured as how much "ink" (anything off the ground) it
// shows, where that ink sits, and how sharp it is. Comparing those curves says, in numbers, whether a move starts
// late, lands slowly, travels the wrong way or stays too soft, which is what a person sees but cannot measure.
import { ffmpegBeside, ffmpeg } from './ffmpeg.ts';

/** One frame, measured. ink: share of the frame off the ground; cx, cy: where that ink sits (0–1); edge: sharpness. */
export type FrameStats = { ink: number; cx: number; cy: number; edge: number };
/** A crop as fractions of the frame: [x, y, w, h]. */
export type Region = [number, number, number, number];

const W = 320;
const H = 180;
const INK = 40; // grey levels away from the ground that count as ink

function cropFilter(region?: Region) {
  if (!region) return '';
  const [x, y, w, h] = region;
  return `crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},`;
}

/** Grey frames of a video stretch, resampled to fps. */
export async function videoFrames(file: string, start: number, frames: number, fps: number, region?: Region): Promise<Uint8Array[]> {
  const r = await ffmpegBeside(ffmpeg(), [
    '-v',
    'error',
    '-ss',
    String(start),
    '-i',
    file,
    '-vf',
    `fps=${fps},${cropFilter(region)}scale=${W}:${H},format=gray`,
    '-frames:v',
    String(frames),
    '-f',
    'rawvideo',
    '-',
  ]);
  if (r.status !== 0) throw new Error('ffmpeg: ' + (r.stderr.trim() || r.error?.message || `ended by ${r.signal}`));
  const out: Uint8Array[] = [];
  for (let i = 0; i + W * H <= r.stdout.length; i += W * H) out.push(new Uint8Array(r.stdout.subarray(i, i + W * H)));
  return out;
}

/** Grey frames of still images (one per file). */
export async function imageFrames(files: string[], region?: Region): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (const f of files) {
    const r = await ffmpegBeside(ffmpeg(), ['-v', 'error', '-i', f, '-vf', `${cropFilter(region)}scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-']);
    if (r.status !== 0) throw new Error('ffmpeg: ' + (r.stderr.trim() || r.error?.message || `ended by ${r.signal}`));
    out.push(new Uint8Array(r.stdout));
  }
  return out;
}

/** The ground is the most common grey; ink is everything well away from it. */
export function measure(px: Uint8Array): FrameStats {
  const hist = new Uint32Array(256);
  for (const v of px) hist[v]++;
  const ground = hist.indexOf(Math.max(...hist));
  let n = 0,
    sx = 0,
    sy = 0,
    edge = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = px[y * W + x];
      if (Math.abs(v - ground) > INK) {
        n++;
        sx += x;
        sy += y;
      }
      if (x + 1 < W) edge += Math.abs(v - px[y * W + x + 1]);
      if (y + 1 < H) edge += Math.abs(v - px[(y + 1) * W + x]);
    }
  return { ink: n / (W * H), cx: n ? sx / n / W : 0.5, cy: n ? sy / n / H : 0.5, edge: edge / (W * H) };
}

/** Frames from the first to reach 10 % of the curve's final level to the first to stay within 10 % of it. */
export function arrival(v: number[]): { start: number; land: number } | undefined {
  const lo = Math.min(...v),
    end = v[v.length - 1],
    span = end - lo;
  if (span <= 1e-6) return undefined;
  const start = v.findIndex((x) => x - lo >= 0.1 * span);
  let land = v.length - 1;
  while (land > 0 && Math.abs(v[land - 1] - end) <= 0.1 * span) land--;
  return { start, land };
}

/**
 * The reference's move as an ease a layer can reuse: the channel that changes most (where the ink sits, or how much
 * there is), from its first frame to the frame it lands, scaled to 0–1 and kept as a CSS linear() curve over the
 * seconds it takes. Undefined when nothing moves.
 */
export function easeOf(st: FrameStats[], fps: number, maxStops = 16): { curve: string; dur: number } | undefined {
  const channels = [st.map((s) => s.cx), st.map((s) => s.cy), norm(st.map((s) => s.ink)).map((x) => x / 4)];
  const span = (v: number[]) => Math.abs(v[v.length - 1] - v[0]);
  const v = channels.reduce((a, b) => (span(b) > span(a) ? b : a));
  const total = span(v);
  if (total < 0.01) return undefined;
  // from the last frame at rest to the first frame that stays within 1 % of where it lands
  const end = v[v.length - 1];
  let from = v.findIndex((x) => Math.abs(x - v[0]) > 0.01 * total);
  from = Math.max(0, from - 1);
  let land = v.length - 1;
  while (land > from && Math.abs(v[land - 1] - end) <= 0.01 * total) land--;
  const seg = v.slice(from, land + 1);
  if (seg.length < 3) return undefined;
  const y0 = seg[0],
    y1 = seg[seg.length - 1];
  const n = Math.min(maxStops, seg.length);
  const stops = Array.from({ length: n }, (_, i) => {
    const x = (i / (n - 1)) * (seg.length - 1);
    const lo = Math.floor(x),
      hi = Math.min(seg.length - 1, lo + 1);
    const y = (seg[lo] + (seg[hi] - seg[lo]) * (x - lo) - y0) / (y1 - y0);
    return +y.toFixed(3);
  });
  stops[0] = 0;
  stops[n - 1] = 1;
  return { curve: `linear(${stops.join(', ')})`, dur: +((seg.length - 1) / fps).toFixed(3) };
}

const rms = (a: number[]) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / Math.max(1, a.length));
const norm = (v: number[]) => {
  const m = Math.max(...v.map(Math.abs)) || 1;
  return v.map((x) => x / m);
};

export type Comparison = {
  frames: number;
  /** Frames to shift the candidate so it lines up best: positive means the candidate is late. */
  lag: number;
  ink: { rms: number; reference?: { start: number; land: number }; candidate?: { start: number; land: number } };
  edge: { shapeRms: number; reference: number; candidate: number };
  position: { rms: number };
  findings: string[];
  /** The reference's move as an ease: put it on the layer's step ({ "curve": …, "dur": … }) to move like it. */
  referenceEase?: { curve: string; dur: number };
  rows: { f: number; reference: FrameStats; candidate: FrameStats }[];
};

export function compareSeries(reference: FrameStats[], candidate: FrameStats[], fps: number, maxLag = 10): Comparison {
  const n = Math.min(reference.length, candidate.length);
  const ref = reference.slice(0, n),
    cand = candidate.slice(0, n);
  // the shift that makes the ink curves agree best (over the frames both cover)
  const ri = norm(ref.map((s) => s.ink)),
    ci = norm(cand.map((s) => s.ink));
  let lag = 0,
    best = Infinity;
  for (let k = -maxLag; k <= maxLag; k++) {
    const d: number[] = [];
    for (let i = 0; i < n; i++) if (i + k >= 0 && i + k < n) d.push(ri[i] - ci[i + k]);
    if (d.length < n / 2) continue;
    const e = rms(d) + Math.abs(k) * 1e-4; // prefer no shift on a tie
    if (e < best) [best, lag] = [e, k];
  }
  const ra = arrival(ref.map((s) => s.ink)),
    ca = arrival(cand.map((s) => s.ink));
  const re = ref.map((s) => s.edge),
    ce = cand.map((s) => s.edge);
  const position = rms(ref.map((s, i) => Math.hypot(s.cx - cand[i].cx, s.cy - cand[i].cy)));
  const ms = (f: number) => `${Math.round((f * 1000) / fps)} ms`;
  const findings: string[] = [];
  if (Math.abs(lag) >= 2) findings.push(`the candidate is ${Math.abs(lag)} frames (${ms(Math.abs(lag))}) ${lag > 0 ? 'late' : 'early'}`);
  if (ra && ca) {
    const rd = ra.land - ra.start,
      cd = ca.land - ca.start;
    if (cd > rd * 1.5 + 1) findings.push(`it takes ${cd} frames to arrive where the reference takes ${rd}: too slow`);
    else if (rd > cd * 1.5 + 1) findings.push(`it arrives in ${cd} frames where the reference takes ${rd}: too abrupt`);
  } else if (ra && !ca) findings.push('nothing arrives in the candidate where the reference shows a move');
  const sharpRef = Math.max(...re),
    sharpCand = Math.max(...ce);
  // how soft each is on its way in: edge per unit of ink over the first half of the arrival, against the landed frame
  const soft = (st: FrameStats[], a?: { start: number; land: number }) => {
    if (!a) return 1;
    const per = (s: FrameStats) => s.edge / Math.max(s.ink, 1e-3);
    const end = per(st[st.length - 1]) || 1;
    const half = st.slice(a.start, Math.max(a.start + 1, Math.round((a.start + a.land) / 2)));
    return half.reduce((x, s) => x + per(s), 0) / half.length / end;
  };
  const sr = soft(ref, ra),
    sc = soft(cand, ca);
  if (sc > sr + 0.25) findings.push('it arrives sharp where the reference arrives blurred');
  if (sr > sc + 0.25) findings.push('it arrives blurred where the reference arrives sharp');
  if (position > 0.05) findings.push(`its ink sits ${Math.round(position * 100)} % of the frame away from the reference's on average`);
  return {
    frames: n,
    lag,
    ink: { rms: +rms(ref.map((s, i) => s.ink - cand[i].ink)).toFixed(4), reference: ra, candidate: ca },
    edge: { shapeRms: +rms(norm(re).map((x, i) => x - norm(ce)[i])).toFixed(3), reference: +sharpRef.toFixed(2), candidate: +sharpCand.toFixed(2) },
    position: { rms: +position.toFixed(3) },
    findings,
    ...(easeOf(ref, fps) ? { referenceEase: easeOf(ref, fps) } : {}),
    rows: ref.map((s, i) => ({ f: i, reference: round(s), candidate: round(cand[i]) })),
  };
}

const round = (s: FrameStats): FrameStats => ({ ink: +s.ink.toFixed(4), cx: +s.cx.toFixed(3), cy: +s.cy.toFixed(3), edge: +s.edge.toFixed(2) });
