// /api/events watches the whole project. Making footage stills fills a .part folder under out/ and removes it; when
// another process does that, the recursive watcher on Linux may try to list a folder already gone. That error has to
// stay inside the stream, not take the server down mid-chat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { createHandler, failed, listen } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

test('folders that come and go under the project do not crash the live-update stream', async (t) => {
  const ctx = createContext(tmpProject());
  const srv = await listen(createHandler(ctx.project, { ctx }));
  const crashes: Error[] = [];
  const onCrash = (e: Error) => crashes.push(e);
  process.on('uncaughtException', onCrash);
  const port = (srv.address() as { port: number }).port;
  const req = http.get(`http://127.0.0.1:${port}/api/events`);
  t.after(async () => {
    req.destroy();
    process.off('uncaughtException', onCrash);
    await ctx.renderer.close();
    srv.close();
  });
  let events = '';
  req.on('response', (res) => res.on('data', (d) => (events += d)));
  await new Promise((r) => req.once('response', r));
  // another process (the agent's own `moga` call) making footage stills, as ops/references.ts does: a .part folder
  // made, filled and removed again and again while this server watches
  const out = path.join(ctx.project.dir, 'out', 'footage', 'clip@30');
  fs.mkdirSync(out, { recursive: true });
  await new Promise((r) => setTimeout(r, 100));
  const code = `const fs = require('fs'), p = require('path'), out = ${JSON.stringify(out)};
    for (let n = 0; n < 400; n++) {
      const t = fs.mkdtempSync(p.join(out, '.part-'));
      for (let f = 0; f < 5; f++) fs.writeFileSync(p.join(t, n + '-' + f + '.png'), '');
      fs.rmSync(t, { recursive: true });
    }`;
  await new Promise((r) => spawn(process.execPath, ['-e', code], { stdio: 'inherit' }).on('exit', r));
  // and the stream still tells the Studio about an edit after it
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'after.json'), '{}');
  await t.waitFor(() => assert.match(events, /data: \{"file":"compositions[\\/]+after\.json"\}/), { timeout: 5000 });
  assert.deepEqual(
    crashes.map((e) => e.message),
    [],
  );
});

test('a request that fails after its answer began is cut off, not answered twice (which would end the server)', async () => {
  const srv = await listen((req, res) => {
    if (req.url === '/late') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('part');
    }
    failed(res, 500, new Error('broke'), 'r1');
  });
  const port = (srv.address() as { port: number }).port;
  const get = (p: string) =>
    new Promise<{ code: number; body: string; cut: boolean }>((resolve) => {
      http
        .get({ host: '127.0.0.1', port, path: p }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('error', () => {});
          res.on('close', () => resolve({ code: res.statusCode!, body, cut: !res.complete }));
        })
        // cut before its head reached the client
        .on('error', () => resolve({ code: 0, body: '', cut: true }));
    });
  const early = await get('/early');
  assert.equal(early.code, 500);
  assert.deepEqual(JSON.parse(early.body), { ok: false, error: 'broke', ref: 'r1' });
  const late = await get('/late');
  assert.equal(late.cut, true);
  // the server still answers
  assert.equal((await get('/early')).code, 500);
  srv.closeAllConnections();
  srv.close();
});
