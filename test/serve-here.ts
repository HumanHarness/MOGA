// This test's process as the home's one serve, for the `moga mcp` it starts (ops/shared-serve.ts, mcp/door.ts).
import http from 'node:http';
import { SERVE_PROTOCOLS, type ServeInfo } from '../core/serve-info.ts';
import { openDoor } from '../mcp/door.ts';
import type { Context } from '../ops/context.ts';
import { takeServe } from '../ops/shared-serve.ts';
import { serveKey } from '../server/serve-key.ts';

/** Serves until the function it answers is called. */
export async function serveHere(contextOf: (dir: string) => Context): Promise<() => void> {
  const held = takeServe()!;
  const door = await openDoor(contextOf);
  let info: ServeInfo;
  const srv = http.createServer((_req, res) => res.end(JSON.stringify(info)));
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/k/${serveKey()}`;
  info = { pid: process.pid, started: new Date().toISOString(), url, channel: door.channel, version: '0.0.0', protocols: SERVE_PROTOCOLS, from: '/' };
  held.publish(info);
  return () => {
    door.close();
    srv.close();
    held.release();
  };
}
