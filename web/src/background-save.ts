import type { UIMessageChunk } from 'ai';
import type { Changes, Mirror } from './acknowledge.ts';

export const backgroundSave: {
  capture?: Mirror['capture'];
  confirm?: (result: unknown, changes: Changes) => Promise<unknown>;
} = {};

// A turn or job owns a receipt across awaits. Only its synchronous writes
// enter capture, so another operation can run while it waits for input.
export function saveBackground() {
  const changes: Changes = new Map();
  const { capture, confirm } = backgroundSave;
  return {
    write<T>(run: () => T): T {
      const done = capture?.(changes);
      try {
        return run();
      } finally {
        done?.();
      }
    },
    async finish(): Promise<boolean> {
      if (!capture || !confirm || !changes.size) return false;
      try {
        await confirm(undefined, changes);
        return true;
      } catch {
        return false;
      }
    },
  };
}

// A remote turn or steering message may also write in the opening operation.
// Begin immediately, even if nobody reads the stream.
export function confirmOpening(stream: ReadableStream<UIMessageChunk>, confirmation: Promise<unknown>) {
  const saved = confirmation.then(
    () => true,
    () => false,
  );
  let checked = false;
  async function report(controller: TransformStreamDefaultController<UIMessageChunk>) {
    if (checked) return;
    checked = true;
    if (!(await saved)) controller.enqueue({ type: 'data-unconfirmed', data: { applied: true, saved: false }, transient: true });
  }
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      async transform(chunk, controller) {
        if (chunk.type === 'data-unconfirmed') checked = true;
        if (chunk.type === 'finish' || chunk.type === 'error') await report(controller);
        controller.enqueue(chunk);
      },
      flush: report,
    }),
  );
}
