// Work that is done does not wait for what it no longer needs: a browser let go ends on its own (ops/chromium.ts), and a
// server asking for any free port never gets one that pages and fetch refuse to open (ops/ports.ts).
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { ENDING, letGo } from '../ops/chromium.ts';
import { BAD_PORTS, listenFree } from '../ops/ports.ts';

test('a browser let go is told to end and not waited for, up to a few ending at once', async () => {
  const ends: (() => void)[] = [];
  let told = 0;
  const slow = { close: () => (told++, new Promise<void>((r) => ends.push(r))) };
  for (let k = 0; k < ENDING; k++) await letGo(slow);
  assert.equal(told, ENDING);
  // one more waits until any of them has ended
  let gone = false;
  const last = letGo(slow).then(() => (gone = true));
  await new Promise((r) => setImmediate(r));
  assert.equal(told, ENDING + 1);
  assert.equal(gone, false);
  ends[1]!();
  await last;
  for (const end of ends) end();
});

test('a browser that fails to close does not fail the render it drew', async () => {
  await letGo({ close: () => Promise.reject(new Error('already gone')) });
});

test('fetch refuses each bad port, and a server never gets one', async () => {
  for (const port of BAD_PORTS) {
    const e = (await fetch(`http://127.0.0.1:${port}/`).catch((e: unknown) => e)) as Error;
    assert.match(String(e.cause), /bad port/, String(port));
  }
  // the first port the system gives is said to be a bad one: the server moves on to another
  const bad = new Set<number>();
  const first = http.createServer();
  const seen: number[] = [];
  const real = first.address.bind(first);
  first.address = () => {
    const at = real() as { port: number };
    if (!seen.length) bad.add(at.port);
    seen.push(at.port);
    return at as ReturnType<typeof real>;
  };
  const port = await listenFree(first, '127.0.0.1', bad);
  assert.ok(!bad.has(port) && seen.length === 2, `${seen}`);
  first.close();
});
