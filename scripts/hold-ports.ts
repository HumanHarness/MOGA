// Keeps the ports fetch refuses (ops/ports.ts) out of a test run: this process listens on them while the tests run, so
// a test server asking for any free port is never given one. Servers MOGA starts choose another by themselves; the
// tests' own stand-ins (a fake Hub, a fake model service) ask the system directly. On a computer whose dynamic ports
// start at 1024 (Windows can be set so) a run of the fast tests opens enough servers to reach port 6000, and every
// test of that file then failed with "bad port".
import net from 'node:net';
import { BAD_PORTS } from '../ops/ports.ts';

/** Takes each bad port that is free. One in use already is one no test can be given. */
export async function holdBadPorts(): Promise<void> {
  await Promise.all(
    [...BAD_PORTS].map(
      (port) =>
        new Promise<void>((done) => {
          const s = net.createServer((c) => c.destroy());
          s.once('error', () => done());
          s.listen({ port, host: '127.0.0.1', exclusive: true }, () => done());
          s.unref(); // held only as long as something else keeps this process running
        }),
    ),
  );
}
