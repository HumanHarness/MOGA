// A free port a page and fetch can open. Browsers and Node's fetch refuse some ports whatever listens there (the Fetch
// standard's "bad ports": 6000 is X11's, 5060 SIP's), and a system can hand one out when a program asks for any free
// port: Windows does when its dynamic range starts low (netsh int ipv4 show dynamicport tcp; 1024 on BEAR-PC). The
// server then runs, and every request to it fails with "bad port".
import type { Server } from 'node:net';

/** The Fetch standard's bad ports a system can hand out (those from 1024 up): https://fetch.spec.whatwg.org/#port-blocking */
export const BAD_PORTS: ReadonlySet<number> = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

/** Listens on a free port that is not a bad one, and gives it. */
export function listenFree(server: Server, host = '127.0.0.1', bad: ReadonlySet<number> = BAD_PORTS): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    const ask = () =>
      server.listen(0, host, () => {
        const { port } = server.address() as { port: number };
        // the system hands out another one next: it does not give the one just closed again at once
        if (bad.has(port)) return void server.close(ask);
        server.off('error', reject);
        resolve(port);
      });
    ask();
  });
}
