export type CacheBatch = { seq: number; fps: number; from: number; memory: number[]; names: string[] };
export type CacheStrip = { fps: number; memory: number[]; disk: number[] };

// Sorted whole frames to half-open spans in composition coordinates. The ruler scrolls both lanes together.
export function spans(frames: number[], fps: number, length: number, x: (t: number) => number) {
  const runs: { from: number; to: number }[] = [];
  for (const f of frames) {
    if (f / fps >= length) break;
    const last = runs.at(-1);
    if (last?.to === f) last.to++;
    else runs.push({ from: f, to: f + 1 });
  }
  return runs.map(({ from, to }) => ({ left: x(from / fps), width: x(Math.min(length, to / fps)) - x(from / fps) }));
}

// One batch in flight. A later snapshot replaces every place, even when empty.
// Recheck while paused so a completed write or a prune needs no redraw.
export function watchCache(seq: number, check: (names: string[], signal: AbortSignal) => Promise<string[]>, show: (value: CacheStrip | null) => void) {
  let closed = false;
  let current: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let confirmed = new Set<string>();
  let expires = 0;
  const cancel = () => {
    clearTimeout(timer);
    current?.abort();
    current = undefined;
  };
  const sample = (batch: CacheBatch) => {
    if (closed || seq !== batch.seq) return;
    cancel();
    const { names, from, fps, memory } = batch;
    if (Date.now() >= expires) confirmed.clear();
    confirmed = new Set(names.filter((name) => confirmed.has(name)));
    const publish = () => show({ fps, memory, disk: names.flatMap((name, i) => (confirmed.has(name) ? [from + i] : [])) });
    publish();
    if (!names.length) {
      confirmed.clear();
      return;
    }
    const request = (current = new AbortController());
    timer = setTimeout(() => {
      if (current === request) {
        confirmed.clear();
        sample(batch);
      }
    }, 2000);
    void check(names, request.signal)
      .catch(() => [])
      .then((found) => {
        if (current !== request) return;
        clearTimeout(timer);
        const present = new Set(found);
        confirmed = new Set(names.filter((name) => present.has(name)));
        expires = Date.now() + 2000;
        publish();
        timer = setTimeout(() => sample(batch), 2000);
      });
  };
  return {
    sample,
    close() {
      closed = true;
      cancel();
      confirmed.clear();
      show(null);
    },
  };
}
