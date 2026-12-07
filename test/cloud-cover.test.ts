// A cloud project's card shows the project's cover (project_cover's light picture): the first cloud save sends it, a
// save with the same cover sends nothing more, a new cover goes with the next save, and making the cover of a project
// already in the cloud sends it at once. Against the Worker in this process (hub/local.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { d1, r2, serve } from '../hub/local.ts';
import { type Env } from '../hub/worker.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { sendCover } from '../ops/cloud.ts';
import { COVER_FILE } from '../ops/projects.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const t = new Date().toISOString();
await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).bind('user_ana', 'Ana', t, t).run();
await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, ?, ?, ?)`)
  .bind(crypto.createHash('sha256').update('mh_ana').digest('hex'), 'user_ana', t, t)
  .run();
process.env.MOGA_HUB_TOKEN = 'mh_ana';

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));

/** A one-pixel PNG of one grey. */
function png(grey: number) {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, grey]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const setCover = (dir: string, grey: number) => {
  fs.mkdirSync(path.dirname(path.join(dir, COVER_FILE('light'))), { recursive: true });
  fs.writeFileSync(path.join(dir, COVER_FILE('light')), png(grey));
};
const coverOf = async (dir: string, id: string) =>
  ((await run(dir, 'cloud_projects')).projects as { id: string; cover?: string }[]).find((p) => p.id === id)?.cover;

test("a cloud save sends the project's cover once, and again when it changes", async () => {
  const dir = tmpProject();
  setCover(dir, 100);
  const { project } = await run(dir, 'cloud_save');
  const first = await coverOf(dir, project);
  assert.ok(first, 'the first save sends the cover');
  const r = await fetch(first!);
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png(100));

  // the same picture: nothing to send
  assert.equal(await sendCover(dir), false);
  await run(dir, 'cloud_save');
  assert.equal(await coverOf(dir, project), first);

  // a new picture goes with the next save
  setCover(dir, 200);
  await run(dir, 'cloud_save');
  const second = await coverOf(dir, project);
  assert.ok(second && second !== first);
});

test('a folder that is not in the cloud, or has no cover, sends nothing', async () => {
  const local = tmpProject();
  setCover(local, 50);
  assert.equal(await sendCover(local), false);
  const bare = tmpProject();
  const { project } = await run(bare, 'cloud_save');
  assert.equal(await coverOf(bare, project), undefined);
});
