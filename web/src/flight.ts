// The web version's lint runs the rules that sample every frame (core/flight-lint.ts) in a worker (flight-worker.ts),
// so opening a long film never freezes the Studio while they work. Same findings; where the worker cannot start or
// the document cannot be sent, they run here as before.
import { flightIssues, setFlightRunner, type FlightFinding } from '../../core/flight-lint.ts';
import type { Compiled } from '../../core/types.ts';
import type { FlightReply } from './flight-worker.ts';

let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, { resolve: (f: FlightFinding[]) => void; reject: (e: Error) => void }>();

function start(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./flight-worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<FlightReply>) => {
    const p = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    if (e.data.found) p?.resolve(e.data.found);
    else p?.reject(new Error(e.data.error || 'flight lint failed'));
  };
  w.onerror = (e) => {
    for (const p of waiting.values()) p.reject(new Error(e.message || 'flight lint worker failed'));
    waiting.clear();
    worker = null;
  };
  return (worker = w);
}

export function runFlightInWorker() {
  if (typeof Worker === 'undefined') return;
  setFlightRunner((c: Compiled) =>
    new Promise<FlightFinding[]>((resolve, reject) => {
      const id = ++next;
      waiting.set(id, { resolve, reject });
      try {
        start().postMessage({ id, c });
      } catch (e) {
        waiting.delete(id);
        reject(e as Error);
      }
    }).catch(() => flightIssues(c)),
  );
}
