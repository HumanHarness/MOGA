// A project opened from the web opens once its documents are in; its large media come after it (fetch_media).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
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
