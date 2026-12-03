// node:async_hooks in the browser (DP9): AsyncLocalStorage, which the project lock (ops/history.ts) and the guard on
// documents changed outside MOGA (ops/disk-guard.ts) keep their state in. No browser carries a value across awaits yet
// (TC39 AsyncContext), so here a store holds from the moment `run` starts until what it returned settles, and anything
// that runs meanwhile sees it. That keeps what the operations rely on: an operation that runs another one inside its
// change, after an await, finds the lock already held instead of waiting on itself forever. The tab is one process,
// so there is no other process for the lock to keep out.
export class AsyncLocalStorage<T> {
  // the runs not finished yet, latest last; a run that settles leaves wherever it is
  #runs: { store: T }[] = [];

  getStore(): T | undefined {
    return this.#runs.at(-1)?.store;
  }

  run<R>(store: T, fn: (...args: unknown[]) => R, ...args: unknown[]): R {
    const entry = { store };
    this.#runs.push(entry);
    const leave = () => {
      const i = this.#runs.lastIndexOf(entry);
      if (i >= 0) this.#runs.splice(i, 1);
    };
    let out: R;
    try {
      out = fn(...args);
    } catch (e) {
      leave();
      throw e;
    }
    if (out && typeof (out as { then?: unknown }).then === 'function') (out as unknown as PromiseLike<unknown>).then(leave, leave);
    else leave();
    return out;
  }

  exit<R>(fn: (...args: unknown[]) => R, ...args: unknown[]): R {
    const runs = this.#runs;
    this.#runs = [];
    try {
      return fn(...args);
    } finally {
      this.#runs = runs;
    }
  }

  disable(): void {
    this.#runs = [];
  }
}

export default { AsyncLocalStorage };
