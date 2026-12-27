// This test's process as the home's one serve, for the `moga mcp` it starts (ops/shared-serve.ts, mcp/door.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parseServe, SERVE_PROTOCOLS, type ServeInfo } from '../core/serve-info.ts';
import { openDoor } from '../mcp/door.ts';
import type { Context } from '../ops/context.ts';
import { holdFile } from '../ops/process-lock.ts';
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

/** Ends the serve that a `moga mcp` started for this MOGA home, and returns once it has gone. Until then it watches every
 * project it was asked about and may write there, so a test removes their folders after this. */
export function endServe(home = process.env.MOGA_HOME!): void {
  const file = path.join(home, 'serve', 'serve.json');
  const serve = fs.existsSync(file) ? parseServe(fs.readFileSync(file, 'utf8')) : null;
  if (!serve) return;
  process.kill(serve.pid, 'SIGTERM');
  // it gives the home up as the last thing it does; the wait blocks, since these tests' clock may stand still
  for (let k = 0; k < 500; k++) {
    const free = holdFile(path.join(home, 'serve', 'serve.lock'));
    if (free) return free();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  assert.fail(`the serve ${serve.pid} did not end`);
}
