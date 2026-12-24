// A stream held open that may say nothing for a long time (the live updates, the app's hold on the serve) is given a
// comment line every fifteen seconds, as the server-sent events standard advises: what is in between drops a
// connection it takes for dead. On macOS that is the app's own `fetch`, whose NSURLSession gives up after a minute
// of silence, and what is told while it connects again is missed.
import type { ServerResponse } from 'node:http';

export const BEAT_MS = 15_000;
/** Keeps `res` alive until it closes. A reader of events skips the comment. */
export function keepAlive(res: ServerResponse, every = BEAT_MS) {
  const beat = setInterval(() => res.write(':\n\n'), every);
  res.on('close', () => clearInterval(beat));
}
