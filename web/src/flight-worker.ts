// The rules that sample every frame of a film (core/flight-lint.ts), off the tab's thread: seconds of work on a long
// film, which the Studio sharing the thread would otherwise wait out frozen (flight.ts).
import { flightIssues, type FlightFinding } from '../../core/flight-lint.ts';
import type { Compiled } from '../../core/types.ts';

export type FlightAsk = { id: number; c: Compiled };
export type FlightReply = { id: number; found?: FlightFinding[]; error?: string };

self.onmessage = (e: MessageEvent<FlightAsk>) => {
  const { id, c } = e.data;
  let reply: FlightReply;
  try {
    reply = { id, found: flightIssues(c) };
  } catch (err) {
    reply = { id, error: String((err as Error)?.message ?? err) };
  }
  (self as unknown as Worker).postMessage(reply);
};
