// A serve's HTTP address has a key in it (server/serve-key.ts, docs/decisions/shared-serve.md#door): whoever has none is
// answered nothing of a person's. Requests are made up from a seed too: SEED=7 STEPS=20000 node scripts/tests.ts fast
// test/serve-key.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { onThisComputer, parseServe, withoutKey } from '../core/serve-info.ts';
import { createContext } from '../ops/context.ts';
import { stagePath } from '../ops/local-guard.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { keyed, serveKey } from '../server/serve-key.ts';
import { atRoot } from '../runtime/stage-root.ts';
import { tmpProject } from './helpers.ts';
import { seeded } from './large-project.ts';

const SEED = Number(process.env.SEED ?? 2410);
const STEPS = Number(process.env.STEPS ?? 3000);
const key = serveKey();

/** What the serve behind the key is asked, or null when it is not reached. */
function reached(method: string, url: string): string | null {
  let got: string | null = null;
  const req = { method, url } as IncomingMessage;
  let status = 0;
  const res = { writeHead: (s: number) => ((status = s), res), end: () => res } as unknown as ServerResponse;
  keyed(key, (r) => (got = r.url!))(req, res);
  assert.equal(status, got === null ? 403 : 0);
  return got;
}

test('the key is one for a MOGA home, and only its user can read it', () => {
  assert.equal(serveKey(), key);
  const file = path.join(process.env.MOGA_HOME!, 'serve', 'key');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
});

test('an address with the key leads where it did without one, a project under it too', () => {
  assert.equal(reached('GET', `/k/${key}`), '/');
  assert.equal(reached('GET', `/k/${key}?a=1`), '/?a=1');
  assert.equal(reached('POST', `/k/${key}/p/p0123456789/mcp`), '/p/p0123456789/mcp');
  // what a stage's frame may read is told by the path behind the key (ops/local-guard.ts)
  assert.ok(stagePath('GET', `/k/${key}/p/p0123456789/media/a.png`));
  assert.ok(!stagePath('POST', `/k/${key}/api/ops/info`));
});

test('the stage finds its own routes behind the key and the project', () => {
  const root = `http://127.0.0.1:8790/k/${key}/p/p0123456789/`;
  assert.equal(atRoot('/media/a.png', root), `${root}media/a.png`);
  assert.equal(atRoot('/api/pages', root), `${root}api/pages`);
});

test('an address on this computer is known with its key and without; one elsewhere is not', () => {
  for (const at of ['http://127.0.0.1:8790', 'http://localhost:8790', 'http://[::1]:8790'])
    for (const url of [at, `${at}/k/${key}`]) assert.ok(onThisComputer(url), url);
  for (const at of ['https://trymoga.app', 'http://192.168.1.4:8790', 'http://127.0.0.1.example.com:8790', 'http://127.0.0.1@example.com'])
    for (const url of [at, `${at}/k/${key}`]) assert.ok(!onThisComputer(url), url);
});

test('an address is written to the log without its key', () => {
  assert.ok(!withoutKey(`http://127.0.0.1:8790/k/${key}/p/x`).includes(key));
});

test('no request without the key reaches more than the files MOGA ships', () => {
  const random = seeded(SEED);
  const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
  const wrong = [key.slice(1), key.toUpperCase(), key + '0', '0'.repeat(32), key.slice(0, 31) + (key.endsWith('0') ? '1' : '0'), ''];
  const parts = [
    'engine',
    'pkg',
    'library',
    'node_modules',
    'three',
    '@fontsource',
    '..',
    '.',
    '%2e%2e',
    '%2E.',
    '%2f',
    '..%2f',
    '\\..',
    '',
    'api',
    'ops',
    'info',
    'media',
    'files',
    'mcp',
    'k',
    'p',
    'p0123456789',
    'serve',
  ];
  let shipped = 0;
  for (let i = 0; i < STEPS; i++) {
    const url =
      (random() < 0.4 ? `/k/${pick(wrong)}` : '') +
      pick(['', '/engine/pkg', '/engine/library', '/node_modules/three']) +
      Array.from({ length: 1 + Math.floor(random() * 6) }, () => '/' + pick(parts)).join('') +
      pick(['', '?x=/engine/pkg/', '#/engine/pkg/a']);
    const method = pick(['GET', 'GET', 'POST', 'PUT', 'HEAD']);
    if (/^\/k\/[0-9a-f]{32}(?=[/?]|$)/.exec(url)?.[0] === `/k/${key}`) continue;
    let got: string | null;
    try {
      got = reached(method, url);
    } catch (e) {
      throw new Error(`SEED=${SEED} step ${i}: ${method} ${url}: ${(e as Error).message}`);
    }
    if (got === null) continue;
    shipped++;
    // where the handler takes it: the path with its dots resolved, then decoded
    const at = path.posix.normalize(decodeURIComponent(new URL(got, 'http://x').pathname));
    assert.match(at, /^\/(engine\/(pkg|library)|node_modules\/(@fontsource|three|mediabunny))\//, `SEED=${SEED} step ${i}: ${method} ${url} reaches ${at}`);
    assert.equal(method, 'GET');
  }
  assert.ok(shipped > 0);
});

test('whatever address is asked for, it is answered', async (t) => {
  const project = new Project(tmpProject());
  const own = createHandler(project, { registry, ctx: createContext(project.dir) });
  const srv = await listen(
    keyed(
      key,
      withProjects(own, () => own),
    ),
  );
  t.after(() => srv.close());
  const { port } = srv.address() as net.AddressInfo;
  /** The status of the answer to a request with this very address, which no client would send as it is. */
  const status = (url: string) =>
    new Promise<number>((ok, fail) => {
      let text = '';
      const socket = net.connect(port, '127.0.0.1', () => socket.write(`GET ${url} HTTP/1.1\r\nhost: 127.0.0.1\r\nconnection: close\r\n\r\n`));
      socket.setTimeout(5000, () => socket.destroy(new Error(`no answer to ${url}`)));
      socket.on('data', (d) => (text += d)).on('error', fail);
      socket.on('close', () => ok(Number(/^HTTP\/1\.1 (\d+)/.exec(text)?.[1])));
    });
  const random = seeded(SEED);
  const pick = <T>(of: readonly T[]) => of[Math.floor(random() * of.length)]!;
  const parts = [
    '/',
    '//',
    '/\\',
    '[',
    ']',
    '%',
    '%2f',
    '%zz',
    ':',
    '@',
    'x',
    ':99999',
    'http://',
    '*',
    '?',
    '#',
    'media/',
    'files/',
    'baked/pages/',
    'engine/pkg/',
  ];
  for (let i = 0; i < 400; i++) {
    const tail = Array.from({ length: Math.floor(random() * 5) }, () => pick(parts)).join('');
    const url = pick(['', '/', '//', '//evil', 'http://[', `/k/${key}`, `/k/${key}/`, `/k/${key}//`, `/k/${key}/p/p0123456789/`]) + tail || '/';
    const said = await status(url);
    assert.ok(said >= 200, `SEED=${SEED} step ${i}: ${url} is answered ${said}`);
    if (!url.startsWith(`/k/${key}`))
      assert.ok(said === 403 || said === 400 || url.startsWith('/engine/pkg/'), `SEED=${SEED} step ${i}: ${url} without the key: ${said}`);
  }
});

test('a serve that says no key is not a serve of ours', () => {
  const info = { pid: 1, started: '', url: 'http://127.0.0.1:8790', channel: '', version: '1.0.0', protocols: [1], from: '/' };
  assert.equal(parseServe(JSON.stringify(info)), null);
  assert.ok(parseServe(JSON.stringify({ ...info, url: `${info.url}/k/${key}` })));
});
