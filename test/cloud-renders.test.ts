// Cloud renders (hub/renders.ts, ops/cloud-renders.ts): a video a render wrote, sent to a space so its people download
// it from any computer, by a person or an agent; counted in the quota, refused before its first chunk when it does not
// fit, downloaded by a signed link that lapses, deleted to give its room back. Against the Worker in this process.
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

async function person(id: string, name: string) {
  const token = `mh_${id}.${'0'.repeat(64)}`;
  await seedPerson(env, id, name, null);
  await seedSession(env, id, token, false);
  return token;
}
const ana = await person('user_ana', 'Ana');
const bo = await person('user_bo', 'Bo');
const as = (token: string) => (process.env.MOGA_HUB_TOKEN = token);
const run = (dir: string, name: string, input: Record<string, unknown> = {}, surface?: 'http'): Promise<any> =>
  registry.run(name, input, {
    ...createContext(dir),
    ...(surface ? { surface } : {}),
  });

const dir = tmpProject();
// a "video" a little over one chunk, so its download crosses a chunk's end
const CHUNK = 32 * 1024 * 1024;
const bytes = crypto.randomBytes(CHUNK + 4096);
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
fs.writeFileSync(path.join(dir, 'out', 'intro.mp4'), bytes);

let id = '';
let link = '';
test('cloud_render sends a render to the space and answers a download link', async () => {
  as(ana);
  const r = await run(dir, 'cloud_render', {
    file: 'out/intro.mp4',
    composition: 'teaser',
  });
  id = r.id;
  link = r.url;
  assert.match(id, /^or[a-z2-7]{20}$/);
  assert.equal(r.state, 'ready');
  assert.equal(r.by, 'agent', 'an operation over MCP or the CLI is the agent');
  assert.equal(r.composition, 'teaser');
  const list = await run(dir, 'cloud_renders');
  assert.equal(list.renders.length, 1);
  assert.equal(list.renders[0].size, bytes.length);
  assert.ok(list.used >= bytes.length, 'it counts toward the quota');
  assert.ok(!('secret' in list.renders[0]), 'the secret links are signed with never leaves the Hub');
});

test('the link downloads the whole file, and any range across chunks, with no sign-in', async () => {
  const whole = await fetch(link);
  assert.equal(whole.status, 200);
  assert.match(whole.headers.get('content-disposition') ?? '', /attachment; filename\*=UTF-8''intro\.mp4/);
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(bytes));
  const part = await fetch(link, {
    headers: { range: `bytes=${CHUNK - 10}-${CHUNK + 9}` },
  });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes ${CHUNK - 10}-${CHUNK + 9}/${bytes.length}`);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(CHUNK - 10, CHUNK + 10)));
  const forged = link.replace(/\.([0-9a-f]{64})$/, '.' + '0'.repeat(64));
  assert.equal((await fetch(forged)).status, 404, "a link not signed with the render's secret opens nothing");
  const lapsed = link.replace(/t=\d+\./, `t=${Date.now() - 1000}.`);
  assert.equal((await fetch(lapsed)).status, 410, 'a lapsed link says so');
});

test('a link lasts the hours asked for, an hour to 30 days', async () => {
  const week = await run(dir, 'cloud_render_link', { id, hours: 168 });
  const left = Date.parse(week.expires) - Date.now();
  assert.ok(left > 167 * 3_600_000 && left <= 168 * 3_600_000, 'a week');
  assert.equal((await fetch(week.url, { headers: { range: 'bytes=0-9' } })).status, 206);
  await assert.rejects(run(dir, 'cloud_render_link', { id, hours: 721 }));
});

test('another person sees none of it', async () => {
  as(bo);
  assert.equal((await run(dir, 'cloud_renders')).renders.length, 0);
  await assert.rejects(run(dir, 'cloud_render_link', { id }), /no such cloud render/);
  await assert.rejects(run(dir, 'cloud_render_delete', { id }), /no such cloud render/);
});

test("the Studio's own press is the person's", async () => {
  as(ana);
  fs.writeFileSync(path.join(dir, 'out', 'short.webm'), crypto.randomBytes(1000));
  const r = await run(dir, 'cloud_render', { file: 'out/short.webm' }, 'http');
  assert.equal(r.by, 'person');
  assert.equal(r.type, 'video/webm');
  await run(dir, 'cloud_render_delete', { id: r.id });
});

test('only a video a render writes goes up', async () => {
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello');
  await assert.rejects(run(dir, 'cloud_render', { file: 'notes.txt' }), /a cloud render is a video/);
});

test('a render that does not fit is refused before any chunk is sent', async () => {
  const before = (await run(dir, 'cloud_renders')).used;
  // a declared size past the quota: the Hub refuses the reservation
  const res = await fetch(`${url}/v1/me/renders`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${ana}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      name: 'huge.mp4',
      size: 2 * 1024 ** 3 - 1,
      sha256: 'sha256-' + 'a'.repeat(64),
      chunks: Array.from({ length: 64 }, (_, i) => 'sha256-' + i.toString(16).padStart(64, '0')),
    }),
  });
  assert.equal(res.status, 413);
  const b = (await res.json()) as { full: boolean; need: number };
  assert.ok(b.full && b.need > 0);
  assert.equal((await run(dir, 'cloud_renders')).used, before, 'nothing was taken');
  assert.equal((await run(dir, 'cloud_renders')).renders.length, 1);
});

test('deleting a cloud render gives its room back and its links stop', async () => {
  const r = await run(dir, 'cloud_render_delete', { id });
  assert.equal(r.deleted, true);
  const list = await run(dir, 'cloud_renders');
  assert.equal(list.renders.length, 0);
  assert.equal(list.used, 0);
  assert.equal((await fetch(link)).status, 404);
});
