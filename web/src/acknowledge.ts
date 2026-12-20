import { Unconfirmed } from '../../core/unconfirmed.ts';

export type Changes = Map<string, { revision: number; progress: { through: number } }>;
export type Mirror = {
  capture: (changes: Changes) => () => void;
  confirm: (changes: Changes, signal: AbortSignal) => Promise<boolean>;
};

// Only the reply expires. The mirror still owns the lock and may finish later.
export function acknowledgement(mirror: Mirror, limit = 15_000) {
  return async (result: unknown, changes: Changes) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const confirmed = await Promise.race([
        mirror.confirm(changes, controller.signal).catch(() => false),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), limit);
        }),
      ]);
      if (!confirmed) throw new Unconfirmed(result);
      return result;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
}

// Browser async contexts overlap across awaits. Serialize the outer writers only
// through their in-memory changes. Nested calls use the kernel directly and the
// next writer can start while the previous reply waits on storage.
export function captureEdits(capture: Mirror['capture']) {
  let tail = Promise.resolve();
  return async <T>(run: () => Promise<T>) => {
    const changes: Changes = new Map();
    const edit = tail.then(async () => {
      const done = capture(changes);
      try {
        return await run();
      } finally {
        done();
      }
    });
    tail = edit.then(
      () => {},
      () => {},
    );
    return { result: await edit, changes };
  };
}

export function outerRun<C>(
  operations: readonly { name: string; mutates?: boolean; writes?: boolean }[],
  run: (name: string, input: unknown, ctx: C) => Promise<unknown>,
  confirm: (result: unknown, changes: Changes) => Promise<unknown>,
  edit: ReturnType<typeof captureEdits>,
) {
  const writers = new Set(operations.filter((o) => o.mutates || o.writes).map((o) => o.name));
  return async (name: string, input: unknown, ctx: C) => {
    if (!writers.has(name)) return run(name, input, ctx);
    const { result, changes } = await edit(() => run(name, input, ctx));
    return confirm(result, changes);
  };
}
