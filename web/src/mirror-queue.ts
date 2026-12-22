// A deadline detaches only its own listener, even if a pass never settles.
function pass() {
  const listeners = new Set<() => void>();
  return {
    wait(signal?: AbortSignal) {
      return new Promise<void>((resolve) => {
        const done = () => {
          listeners.delete(done);
          signal?.removeEventListener('abort', done);
          resolve();
        };
        listeners.add(done);
        signal?.addEventListener('abort', done);
      });
    },
    resolve() {
      for (const done of listeners) done();
    },
  };
}
type Pass = ReturnType<typeof pass>;

// One origin lock. While it is held, new projects may join it. A project's
// next pass can only claim its paths after the previous pass finishes.
export function mirrorQueue(
  lock: (run: () => Promise<void>) => Promise<void>,
  prepare: () => Promise<(project: string) => Promise<void>>,
  settled: (active: boolean) => void,
) {
  const queued = new Map<string, Pass>();
  const active = new Map<string, Pass>();
  let running = false;
  let pump: (() => void) | undefined;

  async function drain() {
    const run = await prepare();
    await new Promise<void>((finish) => {
      pump = () => {
        for (const [project, next] of queued) {
          if (active.has(project)) continue;
          queued.delete(project);
          active.set(project, next);
          void run(project).finally(() => {
            active.delete(project);
            settled(active.size > 0);
            next.resolve();
            pump!();
          });
        }
        if (!active.size) {
          pump = undefined;
          finish();
        }
      };
      pump();
    });
  }

  function start() {
    if (running) return;
    running = true;
    void Promise.resolve()
      .then(() => lock(drain))
      .catch((err) => {
        console.warn('[moga] mirror unavailable', err);
        for (const p of queued.values()) p.resolve();
        queued.clear();
        settled(false);
      })
      .finally(() => {
        running = false;
        if (queued.size) start();
      });
  }

  return {
    active,
    enqueue(project: string, signal?: AbortSignal | false) {
      const p = queued.get(project) ?? pass();
      queued.set(project, p);
      const done = signal === false ? undefined : p.wait(signal);
      if (pump) pump();
      else start();
      return done;
    },
  };
}
