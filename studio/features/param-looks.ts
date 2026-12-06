// What an element's values look like on screen, worked out without drawing anything (test/param-looks.test.ts): each
// value's colour, and what the play bar's keyframe row holds at the playhead.

/** FNV-1a over a name's UTF-16 code units: the same name lands on the same number wherever it is listed. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Each value's colour label (one of `labels`, ui/labels.ts LABELS), by its name: a value keeps its colour when others
 * are added, removed or reordered. Two values of one element that land on the same label: the later in the list moves
 * to the next label not taken yet (in the labels' order, round to the start); past eight values, colours repeat. */
export function paramLooks<L extends string>(names: readonly string[], labels: readonly L[]): Record<string, L> {
  const used = new Set<L>();
  const out: Record<string, L> = {};
  for (const n of names) {
    let i = fnv1a(n) % labels.length;
    for (let k = 0; k < labels.length && used.has(labels[i]!); k++) i = (i + 1) % labels.length;
    used.add(labels[i]!);
    out[n] = labels[i]!;
  }
  return out;
}

/** One diamond on the keyframe row: a moment (seconds on the composition's clock, `frame` its frame), and the value it
 * stands for. `mine`: a keyframe of the value the row follows, in its colour; otherwise a moment only other values have
 * a keyframe at, small and muted. `names`: every value with a keyframe there, in the list's order. */
export type RowKey = { t: number; frame: number; name: string; names: string[]; mine: boolean; here: boolean };

/** The keyframe row at the playhead. `keyed`: the values with keyframes in the list's order, each with its keyframes'
 * moments. With a value picked, the row holds its keyframes alone; with none, it follows the value whose keyframe is
 * nearest the playhead (at one distance, the first in the list), its keyframes in its colour and the moments only
 * others have muted. One diamond per moment, never two. */
export function keyRow(
  keyed: readonly { name: string; ts: readonly number[] }[],
  picked: string | null,
  playhead: number,
  fps: number,
): { follows: string | null; keys: RowKey[] } {
  const frameOf = (t: number) => Math.round(t * fps);
  let follows: string | null = null;
  if (picked) follows = keyed.some((x) => x.name === picked) ? picked : null;
  else {
    let best = Infinity;
    for (const x of keyed)
      for (const t of x.ts) {
        const d = Math.abs(t - playhead);
        if (d < best - 1e-9) {
          best = d;
          follows = x.name;
        }
      }
  }
  const at = frameOf(playhead);
  const byFrame = new Map<number, RowKey>();
  for (const x of keyed) {
    if (picked && x.name !== picked) continue;
    for (const t of x.ts) {
      const f = frameOf(t);
      const k = byFrame.get(f);
      if (k) {
        if (!k.names.includes(x.name)) k.names.push(x.name);
        if (x.name === follows && !k.mine) Object.assign(k, { t, name: x.name, mine: true });
      } else byFrame.set(f, { t, frame: f, name: x.name, names: [x.name], mine: x.name === follows, here: f === at });
    }
  }
  return { follows, keys: [...byFrame.values()].sort((a, b) => a.t - b.t) };
}

/** How far (px) a press on a keyframe travels before it is a drag: less is a press. */
export const DRAG_PX = 4;

/** Where a keyframe dragged to `raw` (seconds) lands: on a whole frame, at least a frame after the value's keyframe
 * before it and a frame before the one after it (a keyframe never passes another), and inside `lo`–`hi`. `ts`: the
 * value's keyframes' moments; `t`: the dragged one's. */
export function keyDrag(ts: readonly number[], t: number, raw: number, fps: number, lo: number, hi: number): number {
  const f = Math.round(t * fps);
  const fs = ts.map((x) => Math.round(x * fps));
  const before = Math.max(Math.ceil(lo * fps - 1e-6), ...fs.filter((x) => x < f).map((x) => x + 1));
  const after = Math.min(Math.floor(hi * fps + 1e-6), ...fs.filter((x) => x > f).map((x) => x - 1));
  return Math.max(before, Math.min(after, Math.round(raw * fps))) / fps + 0;
}
