// transcribe as a job people and agents share (ops/registry/transcribe.ts): it fetches the speech model by itself and
// says so, one file asked for twice is one job, and the library marks what is written down. The model is 240 MB, so a
// server that never ends its answer, or refuses, stands in for the place it is fetched from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { transcriptPath, transcriptText } from '../core/transcript.ts';
import type { LibraryListing } from '../core/library.ts';
import { createContext, type Context } from '../ops/context.ts';
import { fingerprint, idOf } from '../ops/media-ids.ts';
import { registry } from '../ops/registry.ts';
import type { Job } from '../ops/render-jobs.ts';
import { fetchModel } from '../ops/speech-job.ts';
import { tmpProject } from './helpers.ts';

/** Where the model comes from, for one test. */
async function mirror(t: { after: (f: () => void) => void }, answer: http.RequestListener) {
  const server = http.createServer(answer).listen(0);
  await new Promise((r) => server.once('listening', r));
  const had = process.env.MOGA_SPEECH_MIRROR;
  process.env.MOGA_SPEECH_MIRROR = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  t.after(() => {
    if (had === undefined) delete process.env.MOGA_SPEECH_MIRROR;
    else process.env.MOGA_SPEECH_MIRROR = had;
    server.closeAllConnections();
    server.close();
  });
}
function project(t: { after: (f: () => void) => void }) {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'talk.wav'), 'RIFF talk');
  return dir;
}
const ask = (ctx: Context, input: object = {}) => registry.run('transcribe', { media: 'media/talk.wav', background: true, ...input }, ctx) as Promise<Job>;

test('a file asked for twice is one job both windows follow, and either stops it', async (t) => {
  await mirror(t, (_, res) => void res.writeHead(200, { 'content-length': '1000' }).write('a'));
  const dir = project(t);
  const a = { ...createContext(dir), surface: 'http' as const };
  const b = { ...createContext(dir), surface: 'http' as const };
  const one = await ask(a);
  const two = await ask(b, { media: 'media:' + idOf(dir, 'media/talk.wav') });
  assert.equal(two.id, one.id);
  assert.deepEqual(one.input, { media: 'media:' + idOf(dir, 'media/talk.wav'), src: 'media/talk.wav' });
  const ended = new Promise<Job>((done) => a.renderer.on('job', (j) => j.status !== 'running' && done(j)));
  await b.renderer.cancel(two.id);
  assert.equal((await ended).status, 'cancelled');
  // it is over: the next ask starts again
  const three = await ask(a);
  assert.notEqual(three.id, one.id);
  await a.renderer.cancel(three.id);
});

test('a model that cannot be fetched fails the job with why, and the file can be asked for again', async (t) => {
  await mirror(t, (_, res) => void res.writeHead(404).end());
  const dir = project(t);
  const ctx = { ...createContext(dir), surface: 'http' as const };
  const job = await ctx.renderer.wait((await ask(ctx)).id);
  assert.equal(job.status, 'failed');
  assert.match(job.error!, /404/);
  assert.notEqual((await ask(ctx)).id, job.id);
  await Promise.all(ctx.renderer.list().map((j) => ctx.renderer.wait(j.id)));
});

test('everything asked for meanwhile waits for one download, which one of them leaving does not stop', async (t) => {
  const bytes = crypto.randomBytes(4000);
  const open: http.ServerResponse[] = [];
  let heard!: () => void;
  const some = new Promise<void>((r) => (heard = r));
  let asked = 0;
  await mirror(t, (_, res) => {
    asked++;
    res.writeHead(200, { 'content-length': String(bytes.length) }).write(bytes.subarray(0, 1000));
    open.push(res);
    heard();
  });
  const name = `try-${crypto.randomUUID()}.bin`;
  const files = [{ name, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
  const leaving = new AbortController();
  const told: [number, number][] = [];
  const first = fetchModel(leaving.signal, () => {}, files as never);
  const second = fetchModel(new AbortController().signal, (done, total) => void told.push([done, total]), files as never);
  await some;
  leaving.abort(new Error('stopped'));
  await assert.rejects(first, /stopped/);
  open[0]!.end(bytes.subarray(1000));
  await second;
  assert.equal(asked, 1);
  assert.deepEqual(told.at(-1), [4000, 4000]);
});

test('the library marks a file once what it says is written down', async (t) => {
  const dir = project(t);
  const ctx = createContext(dir);
  const row = async () => ((await registry.run('browse', {}, ctx)) as LibraryListing).items.find((r) => r.name === 'media/talk.wav')!;
  assert.equal((await row()).transcript, undefined);
  const id = idOf(dir, 'media/talk.wav')!;
  const { hash } = fingerprint(path.join(dir, 'media', 'talk.wav'));
  fs.mkdirSync(path.join(dir, 'transcripts'));
  const written = { version: 1, media: id, hash, duration: 1, lang: 'en', by: 'test', made: '', segments: [{ start: 0, end: 1 }], words: [] };
  fs.writeFileSync(path.join(dir, transcriptPath(id)), JSON.stringify(written));
  assert.equal((await row()).transcript, true);
  // and transcribe answers it at once, with no job
  assert.deepEqual(await ask(ctx), {
    media: `media:${id}`,
    file: transcriptPath(id),
    lang: 'en',
    duration: 1,
    segments: 1,
    words: 0,
    by: 'test',
  });
});

test('speech too quiet to write down is said with the transcript, for the part of the file asked about', async (t) => {
  const dir = project(t);
  const ctx = createContext(dir);
  const id = idOf(dir, 'media/talk.wav')!;
  const { hash } = fingerprint(path.join(dir, 'media', 'talk.wav'));
  fs.mkdirSync(path.join(dir, 'transcripts'));
  const quiet = [
    { start: 1, end: 3 },
    { start: 8, end: 9 },
  ];
  const written = { version: 1, media: id, hash, duration: 10, lang: 'en', by: 'test', made: '', segments: [], words: [], quiet };
  fs.writeFileSync(path.join(dir, transcriptPath(id)), JSON.stringify(written));
  const said = (await ask(ctx)) as unknown as { quiet?: unknown };
  assert.deepEqual(said.quiet, [
    [1, 3],
    [8, 9],
  ]);
  const part = (await registry.run('transcript', { media: 'media/talk.wav', from: 5 }, ctx)) as { quiet?: unknown };
  assert.deepEqual(part.quiet, [[8, 9]]);
  const none = (await registry.run('transcript', { media: 'media/talk.wav', from: 4, to: 6 }, ctx)) as { quiet?: unknown };
  assert.equal('quiet' in none, false);
});

test('a transcript is written out with spaces between words, not between Chinese or Japanese characters', () => {
  assert.equal(transcriptText(['Hello,', 'world.']), 'Hello, world.');
  assert.equal(transcriptText(['你', '好，', '世', '界。']), '你好，世界。');
  assert.equal(transcriptText(['用', 'MOGA', 'Studio', '剪']), '用MOGA Studio剪');
});
