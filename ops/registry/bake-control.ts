import { fitStops } from '../../core/fit-keys.ts';
import { recordingSource } from '../../core/performance-keys.ts';
import { inlineTarget, mappedTime } from '../../core/tool-panel.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { Stop } from '../../core/tsx-values.ts';
import { controlTracks, type ControlTrack } from '../tsx-compile.ts';
import { prepareTsxAttrs, readTsx } from '../tsx-nodes.ts';
import { createHash } from 'node:crypto';

type Input = {
  path: string;
  element: string;
  control: number;
  before?: string;
  perFrame?: boolean;
  tolerances?: Record<string, number>;
};

// A hold extends until the next change. Drop repeated samples without turning a step into a ramp.
function holds({ values, offset }: ControlTrack, fps: number, perFrame: boolean) {
  const stops: Stop[] = [];
  for (const [i, value] of values.entries()) {
    if (perFrame || !i || value !== values[i - 1]) stops.push({ at: mappedTime(offset + i / fps), value, ease: 'hold' });
  }
  return stops;
}

// Split at rests and turns so the fit cannot move a landing or a peak. Keep single-frame steps as holds.
function fitted({ values, offset }: ControlTrack, fps: number, tolerance: number) {
  const stops: Stop[] = [];
  const add = (i: number, ease: Stop['ease']) => {
    stops.push({ at: mappedTime(offset + i / fps), value: values[i], ease });
  };
  for (let i = 0; i < values.length - 1;) {
    const first = i;
    const direction = Math.sign(values[i + 1] - values[i]);
    i++;
    if (!direction) continue;
    while (i + 1 < values.length && Math.sign(values[i + 1] - values[i]) === direction) i++;
    if (i === first + 1) {
      if (!stops.length) add(0, 'hold');
      add(i, 'hold');
      continue;
    }
    if (!stops.length || stops.at(-1)!.at !== mappedTime(offset + first / fps)) add(first, 'hold');
    const run = values.slice(first, i + 1).map((v, k) => ({ t: k / fps, v }));
    const fit = fitStops(run, 0, run.length - 1, (t) => values[first + Math.round(t * fps)], fps, { tolerance, smooth: false });
    for (let k = 1; k < fit.kept.length; k++) add(first + fit.kept[k], fit.stops[k].ease as number[]);
  }
  return stops;
}

export async function bakePlan(dir: string, input: Input) {
  const { path: file, element, control, tolerances = {}, perFrame = false } = input;
  if (perFrame && Object.keys(tolerances).length) throw Error('Choose perFrame or tolerances');
  const { text, tree } = readTsx(dir, file);
  const sampled = await controlTracks(dir, file, element, text);
  const { fps, tracks } = sampled;
  const before = createHash('sha256')
    .update(JSON.stringify([file, sampled.sources, element, control, perFrame, Object.entries(tolerances).sort()]))
    .digest('hex');
  if (input.before !== undefined && input.before !== before) throw Error('Control target changed');
  if (inlineTarget(file, tree, element, control)?.binding?.owner === undefined) throw Error('Choose an independent composition or layer control');
  if (!tracks.length) throw Error('No linked expressions to bake');
  for (const key of Object.keys(tolerances)) if (!tracks.some((t) => t.attr === key)) throw Error('No linked attribute ' + key);
  const root = tree.root[0]!;
  const seen = new Set<string>();
  const channels = tracks.map((track) => {
    // Compiler paths omit the composition id. Qualify them before looking up repeated node ids.
    const full = root.id + '/' + track.element;
    const found = findElement(tree, full);
    if ('why' in found || found.path.slice(1).join('/') !== track.element || !Object.hasOwn(found.el.attrs, track.attr))
      throw Error('Missing or ambiguous control destination');
    const parent = root.children.find((e) => e.id === found.path[1]);
    if (
      !parent ||
      !(found.path.length === 2 || (found.path.length === 3 && parent.tag === 'Layer' && found.el.attrs.start === undefined)) ||
      [parent, found.el].some((e) => ['time', 'fps', 'speed', 'offset'].some((k) => e.attrs[k] !== undefined))
    )
      throw Error('Cannot bake on a remapped clock');
    const key = JSON.stringify([found.path, track.attr]);
    if (seen.has(key)) throw Error('Ambiguous control destination');
    seen.add(key);
    const tolerance = tolerances[track.attr] ?? 0;
    const exact = holds(track, fps, perFrame);
    // The greedy fit can take quadratic work. Longer channels keep exact holds.
    const limited = tolerance > 0 && track.values.length > 512;
    const fit = !limited && tolerance > 0 ? fitted(track, fps, tolerance) : [];
    const stops = fit.length && fit.length < exact.length ? fit : exact;
    return { track, full, tolerance, exact, stops, fallback: limited };
  });

  for (let pass = 0; pass < 2; pass++) {
    const edit = prepareTsxAttrs(dir, file, (_, base) => {
      if (base !== text) throw Error('Control target changed');
      return channels.map(({ full, track, stops }) => ({ element: full, attr: track.attr, value: recordingSource(stops).value }));
    });
    const checked = sampled.verify(edit.text);
    let retry = false;
    const targets = channels.map((channel, index) => {
      const { track, tolerance, stops, exact, fallback } = channel;
      const { element, attr, first, values } = track;
      const actual = checked[index];
      if (actual.first !== first || actual.values.length !== values.length) throw Error('Control window changed');
      let maxError = 0,
        worstFrame = first;
      for (let i = 0; i < values.length; i++) {
        const error = Math.abs(values[i] - actual.values[i]);
        if (error > maxError) {
          maxError = error;
          worstFrame = first + i;
        }
      }
      if (maxError > tolerance) {
        if (stops === exact) throw Error(`Cannot preserve ${element}.${attr} at frame ${worstFrame}`);
        channel.stops = exact;
        channel.fallback = true;
        retry = true;
      }
      return { element, attr, keys: stops.length, sampled: values.length, first, maxError, worstFrame, fallback };
    });
    if (!retry)
      return {
        preview: { before, fps, targets },
        write() {
          sampled.checkCurrent();
          return edit.write();
        },
      };
  }
  throw Error('Cannot verify control keys');
}
