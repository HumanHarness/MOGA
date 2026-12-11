// The files of one stretch for the current document. A null entry is an exact frame still to paint.
export type PreviewFrames = {
  second: number;
  segment: string;
  fps: number;
  width: number;
  height: number;
  files: (string | null)[];
  missing?: Record<number, string>;
};

export function frameCoverage(parts: readonly PreviewFrames[], ram?: ReadonlySet<string>) {
  const ranges: { from: number; to: number }[] = [];
  for (const part of [...parts].sort((a, b) => a.second - b.second)) {
    const first = part.second * part.fps;
    for (const [i, file] of part.files.entries()) {
      if (!file && !ram?.has(part.missing?.[i] ?? '')) continue;
      const from = (first + i) / part.fps;
      const to = (first + i + 1) / part.fps;
      const last = ranges.at(-1);
      if (last?.to === from) last.to = to;
      else ranges.push({ from, to });
    }
  }
  return ranges;
}

/** A progress report can overlap a one-frame capture. Keep its file only while the expected content identity matches. */
export function mergeFramePart(next: PreviewFrames, previous?: PreviewFrames): PreviewFrames {
  if (previous?.segment !== next.segment) return next;
  return { ...next, files: next.files.map((file, i) => file ?? (next.missing?.[i] === previous.files[i] ? previous.files[i]! : null)) };
}
