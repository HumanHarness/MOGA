// What the Studio sends an extension's panel (ops/panel/host.ts): one event at a time, in order. While one is on its way
// the pointer's samples gather in the next, so a slow answer loses no sample and never queues up frames. Kept free of the
// UI (test/panel-events.test.ts).
import type { PanelEvent } from '../../core/panel-rpc.ts';

type Input = Extract<PanelEvent, { kind: 'input' }>;
/** The most samples one event carries (core/panel-rpc.ts). */
const FULL = 512;

export function eventQueue(send: (e: PanelEvent) => Promise<unknown>) {
  const waiting: { e: PanelEvent; answered: Promise<void>; done: () => void }[] = [];
  let busy = false;
  let over = false;
  const joins = (a: PanelEvent | undefined, b: PanelEvent): a is Input =>
    a?.kind === 'input' && b.kind === 'input' && a.control === b.control && !b.first && (a.samples?.length ?? 0) + (b.samples?.length ?? 0) <= FULL;
  async function drain() {
    if (busy) return;
    busy = true;
    for (let w = waiting.shift(); w && !over; w = waiting.shift()) {
      await send(w.e).catch(() => {});
      w.done();
    }
    busy = false;
  }
  return {
    /** Resolves once the panel has answered it (or failed to). */
    push(e: PanelEvent): Promise<void> {
      if (over) return Promise.resolve();
      const last = waiting.at(-1)?.e;
      const add = () => {
        let done = () => {};
        const answered = new Promise<void>((resolve) => (done = resolve));
        waiting.push({ e, answered, done });
      };
      if (joins(last, e)) {
        const next = e as Input;
        // a slider's first value starts its take: only a pad's samples can be joined to it
        if (last.samples && next.samples) last.samples.push(...next.samples);
        else if (last.first) add();
        else Object.assign(last, { value: next.value, ms: next.ms });
      } else if (e.kind === 'playhead' && last?.kind === 'playhead') last.t = e.t;
      else add();
      const { answered } = waiting.at(-1)!;
      // not in the call: a panel is told what it opens with while it is being drawn
      void Promise.resolve().then(drain);
      return answered;
    },
    stop() {
      over = true;
      for (const w of waiting.splice(0)) w.done();
    },
  };
}
