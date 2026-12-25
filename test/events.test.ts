// /api/events watches the whole project. Making footage stills fills a .part folder under out/ and removes it; when
// another process does that, the recursive watcher on Linux may try to list a folder already gone. That error has to
// stay inside the stream, not take the server down mid-chat.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { remoteWrites } from '../ops/live-sync.ts';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { createHandler, failed, listen } from '../server/http.ts';
import { jsonProject } from './helpers.ts';

test('folders that come and go under the project do not crash the live-update stream', async (t) => {
  const ctx = createContext(jsonProject());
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
  /** Writes compositions/<name>.json until the stream tells of it: FSEvents, behind on the thousands of changes the
   * footage stills made, may fold a single write into ones it already dropped. */
  const until = async (t: TestContext, name: string, seen: RegExp) => {
    const file = path.join(ctx.project.dir, 'compositions', `${name}.json`);
    let n = 0;
    await t.waitFor(
      () => {
        fs.writeFileSync(file, JSON.stringify({ n: n++ }));
        assert.match(events, seen);
      },
      { timeout: 20_000, interval: 250 },
    );
  };
  req.on('response', (res) => res.on('data', (d) => (events += d)));
  await new Promise((r) => req.once('response', r));
  // another process (the agent's own `moga` call) making footage stills, as ops/references.ts does: a .part folder
  // made, filled and removed again and again while this server watches
  const out = path.join(ctx.project.dir, 'out', 'footage', 'clip@30');
  fs.mkdirSync(out, { recursive: true });
  // the watch is live once it tells of a file written now: macOS's FSEvents starts late, and first tells of the
  // project's files copied just before, so one fixed pause is not enough there
  const told = (name: string) => new RegExp(`data: \\{"file":"compositions[\\\\/]+${name}\\.json"\\}`);
  await until(t, 'before', told('before'));
  const code = `const fs = require('fs'), p = require('path'), out = ${JSON.stringify(out)};
    for (let n = 0; n < 400; n++) {
      const t = fs.mkdtempSync(p.join(out, '.part-'));
      for (let f = 0; f < 5; f++) fs.writeFileSync(p.join(t, n + '-' + f + '.png'), '');
      fs.rmSync(t, { recursive: true });
    }`;
  await new Promise((r) => spawn(process.execPath, ['-e', code], { stdio: 'inherit' }).on('exit', r));
  // and the stream still tells the Studio about an edit after it
  await until(t, 'after', told('after'));
  assert.deepEqual(
    crashes.map((e) => e.message),
    [],
  );
});

test('a clip replaced under its name from outside MOGA is told, a copy still being made is not', async (t) => {
  const ctx = createContext(jsonProject());
  const srv = await listen(createHandler(ctx.project, { ctx }));
  const port = (srv.address() as { port: number }).port;
  const req = http.get(`http://127.0.0.1:${port}/api/events`);
  t.after(async () => {
    req.destroy();
    await ctx.renderer.close();
    srv.close();
  });
  let events = '';
  req.on('response', (res) => res.on('data', (d) => (events += d)));
  await new Promise((r) => req.once('response', r));
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(path.join(media, 'clip.mp4.part-123'), { recursive: true });
  let n = 0;
  await t.waitFor(
    () => {
      fs.writeFileSync(path.join(media, 'clip.mp4.part-123', 'chunk'), String(n));
      fs.writeFileSync(path.join(media, 'clip.mp4'), String(n++));
      assert.match(events, /data: \{"file":"media[\\/]+clip\.mp4"\}/);
    },
    { timeout: 20_000, interval: 250 },
  );
  assert.doesNotMatch(events, /part-123/);
});

test("a page's files written from outside MOGA are told, hidden ones are not", async (t) => {
  const ctx = createContext(jsonProject());
  const srv = await listen(createHandler(ctx.project, { ctx }));
  const port = (srv.address() as { port: number }).port;
  const req = http.get(`http://127.0.0.1:${port}/api/events`);
  t.after(async () => {
    req.destroy();
    await ctx.renderer.close();
    srv.close();
  });
  let events = '';
  req.on('response', (res) => res.on('data', (d) => (events += d)));
  await new Promise((r) => req.once('response', r));
  const page = path.join(ctx.project.dir, 'pages', 'ring');
  fs.mkdirSync(page, { recursive: true });
  let n = 0;
  await t.waitFor(
    () => {
      fs.writeFileSync(path.join(page, '.draft.html'), String(n));
      fs.writeFileSync(path.join(page, 'index.html'), `<p>${n}</p>`);
      fs.writeFileSync(path.join(page, 'scene.js'), `// ${n++}`);
      for (const file of ['index\\.html', 'scene\\.js']) assert.match(events, new RegExp(`data: \\{"file":"pages[\\\\/]+ring[\\\\/]+${file}"\\}`));
    },
    { timeout: 20_000, interval: 250 },
  );
  assert.doesNotMatch(events, /draft/);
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

test('a TSX composition reported by another device reaches Studio even without native notifications', async (t) => {
  const ctx = createContext(jsonProject());
  t.mock.method(fs, 'watch', () => Object.assign(new EventEmitter(), { close() {} }));
  const srv = await listen(createHandler(ctx.project, { ctx }));
  const port = (srv.address() as { port: number }).port;
  const req = http.get(`http://127.0.0.1:${port}/api/events`);
  let events = '';
  t.after(async () => {
    req.destroy();
    await ctx.renderer.close();
    srv.close();
  });
  await new Promise<void>((resolve, reject) => {
    req.once('error', reject);
    req.once('response', (res) => {
      res.on('data', (d) => (events += d));
      resolve();
    });
  });
  for (const send of remoteWrites) send(ctx.project.dir, ['compositions/edited.tsx', 'out/unused.tsx']);
  await t.waitFor(() => assert.match(events, /compositions[\\/]+edited\.tsx/), { timeout: 5000 });
  assert.doesNotMatch(events, /unused\.tsx/);
  if (process.platform !== 'darwin') return;

  const file = path.join(ctx.project.dir, 'compositions', 'outside.tsx');
  const heard = () => (events.match(/compositions[\\/]+outside\.tsx/g) ?? []).length;
  fs.writeFileSync(file, 'a');
  await t.waitFor(() => assert.ok(heard()), { timeout: 10000 });
  const created = heard();
  fs.writeFileSync(file, 'another change');
  await t.waitFor(() => assert.ok(heard() > created), { timeout: 10000 });
  const edited = heard();
  fs.unlinkSync(file);
  await t.waitFor(() => assert.ok(heard() > edited), { timeout: 10000 });
});

test('a stream with nothing to tell is still heard from within a minute, whether its project is there or gone', async (t) => {
  const ctx = createContext(jsonProject());
  const srv = await listen(createHandler(ctx.project, { ctx }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { port } = srv.address() as { port: number };
  const reqs: http.ClientRequest[] = [];
  t.after(async () => {
    for (const r of reqs) r.destroy();
    await ctx.renderer.close();
    srv.close();
  });
  const heard = () =>
    new Promise<() => string>((ok) => {
      let text = '';
      reqs.push(http.get(`http://127.0.0.1:${port}/api/events`, (res) => (res.on('data', (d) => (text += d)), ok(() => text))));
    });
  const there = await heard();
  fs.rmSync(ctx.project.dir, { recursive: true, force: true });
  const gone = await heard();
  for (const told of [there, gone]) {
    const before = told().length;
    t.mock.timers.tick(60_000);
    await t.waitFor(() => assert.match(told().slice(before), /^:$/m));
  }
});
