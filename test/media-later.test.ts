// A project opened from the web opens once its documents are in; its large media come after it (fetch_media).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { operation } from '../ops/operation.ts';
import { cancelDownload, downloadEvents, downloadGroup, tuning, type Download } from '../ops/download.ts';
import { recent } from '../core/log.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { crc32 } from '../ops/media-later.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>, c = ctx): Promise<any> => registry.run(name, input, c);

// a clip large enough to come later, a picture small enough to come with the project
const clip = crypto.randomBytes(600 * 1024);
const icon = crypto.randomBytes(4 * 1024);
fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
fs.writeFileSync(path.join(ctx.project.dir, 'media', 'clip.mp4'), clip);
fs.writeFileSync(path.join(ctx.project.dir, 'media', 'icon.png'), icon);

let file = '';
const asked: string[] = [];
let ranges = true;
const server = http.createServer((req, res) => {
  const bytes = fs.readFileSync(file);
  asked.push(`${req.method} ${req.headers.range ?? ''}`);
  const m = ranges ? /^bytes=(\d+)-(\d+)?$/.exec(req.headers.range ?? '') : null;
  if (m) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : bytes.length - 1;
    res.writeHead(206, { 'content-length': b - a + 1, 'content-range': `bytes ${a}-${b}/${bytes.length}` });
    return res.end(req.method === 'HEAD' ? undefined : bytes.subarray(a, b + 1));
  }
  res.writeHead(200, { 'content-length': bytes.length });
  res.end(req.method === 'HEAD' ? undefined : bytes);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

test('crc32 is the zip one', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a .moga on a server that sends parts opens with its documents; its clip comes with fetch_media', async () => {
  file = (await run('pack_project', {})).file;
  asked.length = 0;
  const opened = await run('open_pack', { url: `${base}/sample.moga` });
  assert.equal(opened.later, 1);
  // no request asked for the whole file
  assert.ok(
    asked.every((a) => a.startsWith('HEAD') || /bytes=\d+-\d+$/.test(a)),
    asked.join('\n'),
  );
  assert.ok(fs.existsSync(path.join(opened.dir, 'moga.json')));
  assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'media', 'icon.png')), icon);
  assert.ok(!fs.existsSync(path.join(opened.dir, 'media', 'clip.mp4')));
  const there = createContext(opened.dir);
  assert.deepEqual(await run('fetch_media', { list: true }, there), [{ path: 'media/clip.mp4', size: clip.length, kind: 'video' }]);
  const got = await run('fetch_media', {}, there);
  assert.deepEqual(got, [{ kind: 'video', name: 'clip.mp4', path: 'media/clip.mp4' }]);
  assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'media', 'clip.mp4')), clip);
  assert.deepEqual(await run('fetch_media', { list: true }, there), []);
  // its download was listed by what it brings, as the Studio follows it
  assert.ok((await run('downloads', {}, there)).some((d: any) => d.url === 'later:media/clip.mp4' && d.status === 'done'));
});

test('fetch_media keeps a named background zip entry queued until cancelled', async () => {
  file = (await run('pack_project', {})).file;
  const opened = await run('open_pack', { url: base + '/queued.moga' });
  const there = createContext(opened.dir);
  const slots = tuning.background;
  const events: Download[] = [];
  const hear = (d: Download) => {
    if (d.url !== 'later:media/clip.mp4') return;
    events.push(d);
    if (d.status === 'queued') cancelDownload(d.id);
  };
  downloadEvents.on('download', hear);
  try {
    tuning.background = 0;
    await assert.rejects(run('fetch_media', { path: 'media/clip.mp4', background: true }, there), /cancelled/);
    assert.ok(events.some((d) => d.status === 'queued' && d.received === 0));
    assert.equal(events.at(-1)?.status, 'cancelled');
    await run('fetch_media', { path: 'media/clip.mp4' }, there);
    assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'media/clip.mp4')), clip);
  } finally {
    tuning.background = slots;
    downloadEvents.off('download', hear);
    await there.renderer.close();
  }
});

test('a server that cannot send parts: the whole file, everything in at once', async () => {
  ranges = false;
  try {
    const opened = await run('open_pack', { url: `${base}/sample.moga` });
    assert.equal(opened.later, undefined);
    assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'media', 'clip.mp4')), clip);
    assert.deepEqual(await run('fetch_media', { list: true }, createContext(opened.dir)), []);
  } finally {
    ranges = true;
  }
});

test('a damaged clip is refused and stays to come', async () => {
  const opened = await run('open_pack', { url: `${base}/sample.moga` });
  const there = createContext(opened.dir);
  const list = path.join(opened.dir, 'library', 'media-later.json');
  const later = JSON.parse(fs.readFileSync(list, 'utf8'));
  later[0].from.crc = (later[0].from.crc + 1) >>> 0;
  fs.writeFileSync(list, JSON.stringify(later));
  await assert.rejects(run('fetch_media', { path: 'media/clip.mp4' }, there), /damaged/);
  assert.ok(!fs.existsSync(path.join(opened.dir, 'media', 'clip.mp4')));
  assert.equal((await run('fetch_media', { list: true }, there)).length, 1);
  await assert.rejects(run('fetch_media', { path: 'media/nope.mp4' }, there), /not coming/);
});

test('fetch_media and downloads preserve their HTTP branches and project scope', async (t) => {
  const opened = await run('open_pack', { url: base + '/sample.moga' });
  const there = createContext(opened.dir);
  t.after(() => there.renderer.close());
  const handler = (c: typeof ctx) => createHandler(c.project, { registry, ctx: c });
  const http = await listen(withProjects(handler(ctx), () => handler(there)));
  t.after(() => {
    http.close();
  });
  const root = 'http://127.0.0.1:' + (http.address() as AddressInfo).port;
  const at = root + '/p/p0000000001';
  const plain = (where: string, name: string, input?: object) =>
    fetch(where + '/api/ops/' + name, { method: 'POST', body: JSON.stringify(input) }).then((r) => r.json());
  const file = 'media/clip.mp4';
  const pending = { path: file, size: clip.length, kind: 'video' };
  const spec = operation('fetch_media');
  assert.deepEqual(spec.positional, ['path']);
  assert.ok(spec.writes && spec.openWorld && !spec.mutates);
  const downloads = operation('downloads');
  assert.ok(downloads.writes && !downloads.openWorld && !downloads.mutates && !downloads.positional);
  assert.deepEqual(await plain(at, 'fetch_media', { list: true, path: 'ignored', extra: true }), { ok: true, result: [pending] });
  assert.deepEqual(await plain(root, 'fetch_media', { list: true }), { ok: true, result: [] });
  const cli = async (...args: string[]) =>
    JSON.parse((await promisify(execFile)(process.execPath, ['cli/moga.ts', ...args, '--project', opened.dir, '--json'])).stdout);
  assert.deepEqual(await cli('fetch_media', '--list'), [pending]);
  assert.deepEqual(await cli('fetch_media', file), [{ kind: 'video', name: 'clip.mp4', path: file }]);
  assert.deepEqual(await plain(at, 'fetch_media'), { ok: true, result: [] });
  assert.deepEqual(await cli('downloads'), []);

  const group = (project?: string) => downloadGroup('later:' + file, file, clip.length, { project });
  const mine = group(there.project.dir),
    other = group(ctx.project.dir),
    shared = downloadGroup('open.moga', 'open.moga', null);
  t.after(() => {
    mine.end();
    other.end();
    shared.end();
  });
  const list = await (await requestOperation(at, 'downloads', {})).json();
  assert.ok(list.ok);
  assert.deepEqual(
    list.result.filter((d) => d.status === 'downloading').map((d) => d.id),
    [mine.id, shared.id],
  );
  assert.deepEqual(await plain(at, 'downloads', { cancel: '', extra: true }), list);
  const stopped = await plain(at, 'downloads', { cancel: mine.id });
  assert.deepEqual(
    stopped.result,
    list.result.find((d) => d.id === mine.id),
  );
  assert.ok(mine.signal.aborted && !other.signal.aborted && !shared.signal.aborted);
  for (const [name, input] of [
    ['downloads', { cancel: 'absent' }],
    ['fetch_media', { list: 'not-a-boolean' }],
  ] as const) {
    const error = await plain(at, name, input);
    assert.equal(error.ok, false);
    assert.match(error.ref, /^E-/);
    assert.ok(recent().some((e) => e.ev === 'op.' + name && e.surface === 'http' && e.ref === error.ref));
  }
});
