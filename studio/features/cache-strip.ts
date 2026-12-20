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

const owners = new WeakMap<object, { close(): void }>();

export function closeCache(owner: object) {
  owners.get(owner)?.close();
}

// One batch in flight. A later snapshot replaces every place, even when empty.
// Recheck while paused so a completed write or a prune needs no redraw.
export function watchCache(
  seq: number,
  check: (names: string[], signal: AbortSignal) => Promise<string[]>,
  show: (value: CacheStrip | null) => void,
  owner?: object,
) {
  let closed = false;
  let latest: CacheBatch;
  let current: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let confirmed = new Set<string>();
  const publish = () => {
    const { fps, memory, names, from } = latest;
    show({ fps, memory, disk: names.flatMap((name, i) => (confirmed.has(name) ? [from + i] : [])) });
  };
  const refresh = () => {
    if (closed || current || !latest.names.length) return;
    clearTimeout(timer);
    const request = (current = new AbortController());
    const sent = latest;
    // Keep the verified overlap while a scroll is being checked. A timeout still
    // aborts the request and its rejection clears the sample.
    timer = setTimeout(() => request.abort(), 30_000);
    void check(sent.names, request.signal)
      .catch(() => [])
      .then((found) => {
        if (current !== request) return;
        current = undefined;
        clearTimeout(timer);
        const present = new Set(found);
        confirmed = new Set(latest.names.filter((name) => present.has(name)));
        publish();
        if (latest !== sent) refresh();
        else timer = setTimeout(refresh, 2000);
      });
  };
  const watch = {
    sample(batch: CacheBatch) {
      if (closed || seq !== batch.seq) return;
      latest = batch;
      confirmed = new Set(batch.names.filter((name) => confirmed.has(name)));
      publish();
      refresh();
    },
    close() {
      if (closed) return;
      closed = true;
      if (owner) owners.delete(owner);
      clearTimeout(timer);
      current?.abort();
      current = undefined;
      confirmed.clear();
      show(null);
    },
  };
  if (owner) {
    closeCache(owner);
    owners.set(owner, watch);
  }
  return watch;
}
