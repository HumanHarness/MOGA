import { parentPort, workerData } from 'node:worker_threads';
import { formula_samples, initSync, key_values } from '../engine/format/dist/full/moga_format.js';
import bytes from '../engine/format/dist/full/moga_format_bytes.js';
import { fitStops } from '../core/fit-keys.ts';
import { replaceNumericRange } from '../core/performance-keys.ts';
import { mappedTime } from '../core/tool-panel.ts';
import { setAttr } from '../core/tsx-attr.ts';
import { printTree } from '../core/tsx-tree.ts';
import type { Stop } from '../core/tsx-values.ts';
import { withMeta } from './tsx-meta.ts';
import { keysDigest, units, type Attr, type Candidate, type Job, type Report } from './key-script.ts';

function generate(job: Job): Candidate {
  const { script, entry, files, fps, start, frames, from, to, input, target, base } = job;
  const attrs = Object.keys(script.outputs) as Attr[];
  const read = (text: string): Record<Attr, number[]> =>
    JSON.parse(
      key_values(entry, JSON.stringify({ ...files, [entry]: text }), script.element.split('/').slice(1).join('/'), JSON.stringify(attrs), start, frames),
    );
  const old = read(files[entry]);
  const channels = attrs.map((attr) => {
    const { expr, tolerance } = script.outputs[attr]!;
    let samples: Float64Array;
    try {
      samples = formula_samples(expr, JSON.stringify(script.params), fps, from, to);
    } catch (e) {
      throw Error(`${script.id}.${attr}: ${(e as Error).message}`);
    }
    const [low, high] =
      attr === 'opacity' ? [0, 1] : attr === 'scale' ? [0, 100] : attr === 'scaleX' || attr === 'scaleY' ? [-1e4, 1e4] : [-Infinity, Infinity];
    const invalid = samples.findIndex((v) => v < low || v > high);
    if (invalid !== -1) throw Error(`${script.id}.${attr} out of range at frame ${from + invalid}`);
    const raw: Stop[] = Array.from(samples, (value, i) => ({ at: mappedTime((from + i) / fps), value, ease: 'hold' }));
    let stops = raw;
    if (tolerance > 0 && samples.length >= 3) {
      // The greedy search can take quadratic work. Bound the run before allocating its memo.
      if (samples.length > 512) throw Error('Fit at most 512 frames per output or use tolerance 0');
      const run = Array.from(samples, (v, i) => ({ t: (from + i) / fps, v }));
      const fit = fitStops(run, 0, run.length - 1, (t) => samples[Math.round(t * fps) - from], fps, { tolerance, smooth: false });
      stops = fit.stops.map(({ t, v, ease }, i) => ({ at: mappedTime(t), value: Number(v), ease: i ? (ease as number[]) : 'hold' }));
    }
    return { attr, samples, raw, stops, tolerance, low, high };
  });
  // Verify the printed composition, including both seams and every frame outside the requested interval.
  for (let pass = 0; pass < 2; pass++) {
    let tree = job.tree;
    const outputs: Record<string, { base: number; digest: string }> = {};
    for (const { attr, stops } of channels) {
      const src = replaceNumericRange(`{${base[attr]}}`, mappedTime(from / fps), mappedTime(to / fps), stops);
      outputs[attr] = { base: base[attr], digest: keysDigest(src) };
      const edit = setAttr(tree, script.element, attr, src);
      if (!edit.ok) throw Error(edit.why);
      tree = edit.tree;
    }
    const saved = { ...script, lastApplied: { input, target, outputs } };
    const keyScripts = job.scripts.map((s) => (s.id === script.id ? saved : s));
    const text = printTree(withMeta(tree, { keyScripts }));
    if (Buffer.byteLength(text) > 4 * 1024 * 1024) throw Error('Candidate exceeds 4 MiB');
    const now = read(text);
    const targets: Report[] = [];
    let retry = false;
    for (const channel of channels) {
      const { attr, samples, raw, stops, tolerance, low, high } = channel;
      let maxError = 0,
        worstFrame = from,
        maxChange = 0;
      for (let frame = 0; frame < frames; frame++) {
        const v = now[attr][frame],
          prev = old[attr][frame];
        if (!Number.isFinite(v) || !Number.isFinite(prev)) throw Error(`${attr}: invalid value at frame ${frame}`);
        if (frame < from || frame >= to) {
          if (v !== prev) throw Error(`${attr}: changed outside range at frame ${frame}`);
          continue;
        }
        maxChange = Math.max(maxChange, Math.abs(prev - v));
        const error = v < low || v > high ? Infinity : Math.abs(v - samples[frame - from]);
        if (error > maxError) {
          maxError = error;
          worstFrame = frame;
        }
      }
      if (maxError > tolerance) {
        if (stops === raw) throw Error(`${attr}: exceeds tolerance at frame ${worstFrame}`);
        channel.stops = raw;
        retry = true;
      }
      targets.push({
        attr,
        unit: units[attr],
        sampled: samples.length,
        fitted: stops.length,
        maxError,
        worstFrame,
        maxChange,
        fallback: stops === raw && tolerance > 0 && samples.length >= 3,
      });
    }
    if (!retry) return { text, targets };
  }
  throw Error('Failed to verify candidate');
}

initSync({ module: Buffer.from(bytes, 'base64') });
parentPort!.postMessage(generate(workerData));
