// Compare a stretch of a composition with the same stretch of a reference video, frame by frame (EVAL L-16).
// Both are reduced to small grey frames; each frame is measured as how much "ink" (anything off the ground) it
// shows, where that ink sits, and how sharp it is. Comparing those curves says, in numbers, whether a move starts
// late, lands slowly, travels the wrong way or stays too soft, which is what a person sees but cannot measure.
import { spawnSync } from 'node:child_process';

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
export function videoFrames(file: string, start: number, frames: number, fps: number, region?: Region): Uint8Array[] {
  const r = spawnSync(
    'ffmpeg',
    [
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
    ],
    { maxBuffer: 1 << 28 },
  );
  if (r.status) throw new Error('ffmpeg: ' + r.stderr.toString().trim());
  const out: Uint8Array[] = [];
  for (let i = 0; i + W * H <= r.stdout.length; i += W * H) out.push(new Uint8Array(r.stdout.subarray(i, i + W * H)));
  return out;
}

/** Grey frames of still images (one per file). */
export function imageFrames(files: string[], region?: Region): Uint8Array[] {
  return files.map((f) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `${cropFilter(region)}scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'], {
      maxBuffer: 1 << 24,
    });
    if (r.status) throw new Error('ffmpeg: ' + r.stderr.toString().trim());
    return new Uint8Array(r.stdout);
  });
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
    rows: ref.map((s, i) => ({ f: i, reference: round(s), candidate: round(cand[i]) })),
  };
}

const round = (s: FrameStats): FrameStats => ({ ink: +s.ink.toFixed(4), cx: +s.cx.toFixed(3), cy: +s.cy.toFixed(3), edge: +s.edge.toFixed(2) });
