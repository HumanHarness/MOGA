// Who reaches a MOGA server on this computer (ops/local-guard.ts): the person's own clients reach everything; another
// site, or a frame of no origin, only what a stage page reads to draw; a name rebound to 127.0.0.1 nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { stagePath } from '../ops/local-guard.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
await registry.run(
  'put_composition',
  {
    name: 'film',
    tsx: 'export default (<Composition id="film" width={1920} height={1080} fps={30} duration={1}><Rect id="a" w={10} h={10} /></Composition>);',
  },
  ctx,
);
fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
fs.writeFileSync(path.join(ctx.project.dir, 'media', 'still.png'), 'png');
const { createHandler, listen } = await import('../server/http.ts');
const server = await listen(createHandler(ctx.project, { registry, ctx }));
const port = (server.address() as { port: number }).port;
test.after(() => server.close());

type Answer = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
};
/** A request with the headers a browser (or a native client, with none) would send. */
function ask(method: string, url: string, headers: Record<string, string> = {}, body?: string): Promise<Answer> {
  return new Promise((ok, fail) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: url,
        headers: { host: `127.0.0.1:${port}`, ...headers },
      },
      (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: b }));
      },
    );
    req.on('error', fail);
    req.end(body);
  });
}
const op = (name: string, input: object, headers: Record<string, string> = {}) =>
  ask('POST', `/api/ops/${name}`, { 'content-type': 'text/plain', ...headers }, JSON.stringify(input));
const listed = async () => ((await op('list_compositions', {})).body.match(/"name":"film"/g) ?? []).length;

test('a native client (no Origin) and a page served on loopback run operations', async () => {
  const native = await op('list_compositions', {});
  assert.equal(native.status, 200, native.body);
  assert.equal(native.headers['access-control-allow-origin'], undefined);
  const own = await op('list_compositions', {}, { origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin' });
  assert.equal(own.status, 200, own.body);
  // a dev build of the Studio on another loopback port
  const dev = await op('list_compositions', {}, { origin: 'http://localhost:5173', 'sec-fetch-site': 'same-site' });
  assert.equal(dev.status, 200, dev.body);
  assert.equal(dev.headers['access-control-allow-origin'], 'http://localhost:5173');
});

test('another site runs no operation, simple request or not, and reads nothing of the Studio', async () => {
  const site = {
    origin: 'https://example.com',
    'sec-fetch-site': 'cross-site',
  };
  for (const headers of [site, { origin: 'null', 'sec-fetch-site': 'cross-site' }]) {
    const removed = await op('remove', { kind: 'composition', id: 'film' }, headers);
    assert.equal(removed.status, 403, removed.body);
    assert.equal(removed.headers['access-control-allow-origin'], undefined);
    const preflight = await ask('OPTIONS', '/api/ops/remove', {
      ...headers,
      'access-control-request-method': 'POST',
    });
    assert.equal(preflight.status, 403);
    for (const url of ['/api/ops', '/api/events', '/files/x.mp4', '/', '/p/p0123456789/api/ops/remove'])
      assert.equal((await ask('GET', url, headers)).status, 403, url);
  }
  // a link, <img> or <form> from another site carries no Origin on GET, but says it is cross-site
  assert.equal(
    (
      await ask('GET', '/api/events', {
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'navigate',
      })
    ).status,
    403,
  );
  assert.equal(await listed(), 1, 'the composition is still there');
});

test('the sandboxed stage can load the NSH message bridge without exposing the Studio', async () => {
  const bridge = '/browser.2fc91c63b4/web-bridge.js';
  const frame = { 'sec-fetch-site': 'cross-site' };
  assert.equal(stagePath('GET', bridge), true);
  assert.equal(stagePath('HEAD', bridge), true);
  assert.equal((await ask('GET', bridge, { ...frame, origin: 'https://example.com' })).status, 403);
  assert.equal((await ask('POST', bridge, frame)).status, 403);
  for (const url of ['/browser.2fc91c63b4/runtime.js', '/browser.2fc91c63b4/web-bridge.js.map', '/browser.dev/web-bridge.js'])
    assert.equal((await ask('GET', url, frame)).status, 403, url);
});

test('a name rebound to 127.0.0.1 is refused, whatever it asks', async () => {
  for (const host of ['attacker.example', `attacker.example:${port}`, '127.0.0.1.nip.io'])
    assert.equal((await ask('POST', '/api/ops/list_compositions', { host, 'content-type': 'text/plain' }, '{}')).status, 403, host);
  assert.equal((await ask('GET', '/api/ops', { host: `localhost:${port}` })).status, 200);
});

test("a stage frame of no origin reads what it draws, and only from MOGA's stage files", async () => {
  const frame = { origin: 'null', 'sec-fetch-site': 'cross-site' };
  const doc = await ask('GET', '/api/engine-source?tsx=compositions/film.tsx', frame);
  assert.equal(doc.status, 200, doc.body);
  assert.equal(doc.headers['access-control-allow-origin'], '*');
  // a module script, a picture or clip with no crossorigin (no Origin), and the baked frames' preflight
  assert.equal((await ask('GET', '/runtime/engine-stage.html', frame)).status, 200);
  assert.equal((await ask('GET', '/media/still.png', { 'sec-fetch-site': 'cross-site' })).status, 200);
  const put = await ask('OPTIONS', '/baked/engine/k.rgba.z', {
    ...frame,
    'access-control-request-method': 'PUT',
  });
  assert.equal(put.status, 204);
  // a real site is never a stage page
  assert.equal(
    (
      await ask('GET', '/api/engine-source?tsx=compositions/film.tsx', {
        origin: 'https://example.com',
        'sec-fetch-site': 'cross-site',
      })
    ).status,
    403,
  );
});
