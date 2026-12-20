import { Unconfirmed } from '../../core/unconfirmed.ts';

// Bound only the caller's wait. A slow close still owns the mirror lock until it settles.
export function acknowledgement(flush: () => Promise<void>, stored: () => boolean, limit = 15_000) {
  // Repeated edits behind a stuck Web Lock share one timer and one continuation.
  const waits = new WeakMap<Promise<void>, Promise<boolean>>();
  async function wait(pass: Promise<void>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        pass.then(stored),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), limit);
        }),
      ]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  return async (result: unknown) => {
    if (stored()) return result;
    // Each caller joins the mirror pass queued after its edit. flush coalesces these.
    const pass = flush();
    let confirmation = waits.get(pass);
    if (!confirmation) {
      confirmation = wait(pass);
      waits.set(pass, confirmation);
    }
    if (!(await confirmation) || !stored()) throw new Unconfirmed(result);
    return result;
  };
}

// Wrap only the registry handed to the web transports. Nested calls use the original
// registry, including calls through runOperation while the project lock is held.
export function outerRun<C>(
  operations: readonly { name: string; mutates?: boolean; writes?: boolean }[],
  run: (name: string, input: unknown, ctx: C) => Promise<unknown>,
  confirm: (result: unknown) => Promise<unknown>,
) {
  const writers = new Set(operations.filter((o) => o.mutates || o.writes).map((o) => o.name));
  return async (name: string, input: unknown, ctx: C) => {
    const result = await run(name, input, ctx);
    return writers.has(name) ? confirm(result) : result;
  };
}
