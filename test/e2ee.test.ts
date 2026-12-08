// End-to-end encryption of a project's files in the cloud (ops/seal.ts, docs/decisions/sync.md#e2ee): the recovery key,
// sealing and opening chunks (in Node and through the browser's node:crypto), and a sealed project saved, opened and
// pulled through the Worker in this process (hub/local.ts), whose R2 never holds a readable byte of it.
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
import * as seal from '../ops/seal.ts';
import * as web from '../web/src/node/crypto.ts';
import { tmpProject } from './helpers.ts';
import { STUDIO_ONLY } from '../agent/toolset.ts';
import { redact } from '../core/log.ts';

const laptopHome = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const desktopHome = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HOME = laptopHome;
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const t = new Date().toISOString();
const token = 'mh_ana';
await env.DB.prepare(`INSERT INTO users (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).bind('user_ana', 'Ana', t, t).run();
await env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, created_at, used_at) VALUES (?, ?, ?, ?)`)
  .bind(crypto.createHash('sha256').update(token).digest('hex'), 'user_ana', t, t)
  .run();
process.env.MOGA_HUB_TOKEN = token;

const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));
const write = (dir: string, rel: string, bytes: string | Uint8Array) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), bytes);
};
/** Every object R2 keeps, as one buffer, to look for a file's readable bytes in. */
async function everything(): Promise<Buffer> {
  const all: Buffer[] = [];
  for (const k of bucket.keys()) all.push(Buffer.from(await (await bucket.get(k))!.arrayBuffer()));
  return Buffer.concat(all);
}

test('the recovery key writes the account key back, and a mistyped one is refused', () => {
  const k = seal.newAccountKey();
  const code = seal.recoveryCode(k);
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.deepEqual(seal.fromRecoveryCode(code), k);
  assert.deepEqual(seal.fromRecoveryCode(code.toLowerCase().replace(/-/g, ' ')), k, 'case, spaces and dashes do not matter');
  const typo = code.slice(0, 7) + (code[7] === 'A' ? 'B' : 'A') + code.slice(8);
  assert.throws(() => seal.fromRecoveryCode(typo), /mistyped/);
  assert.throws(() => seal.fromRecoveryCode(code.slice(0, 20)), /55 letters/);
});

test('a chunk seals the same way twice in one project, another way in another, and opens only with its key and place', () => {
  const k = seal.newAccountKey();
  const a = seal.sealWith(k, { key: seal.fingerprint(k), salt: 'aa' });
  const b = seal.sealWith(k, { key: seal.fingerprint(k), salt: 'bb' });
  const plain = new TextEncoder().encode('footage');
  const sha = 'sha256-' + crypto.createHash('sha256').update(plain).digest('hex');
  const one = seal.sealChunk(a, sha, 0, plain);
  assert.equal(one.length, plain.length + seal.SEAL_OVERHEAD);
  assert.deepEqual(seal.sealChunk(a, sha, 0, plain), one, 'deterministic: sent once');
  assert.notDeepEqual(seal.sealChunk(b, sha, 0, plain), one, 'another project seals it otherwise');
  assert.ok(!Buffer.from(one).includes(Buffer.from('footage')));
  assert.deepEqual(seal.openChunk(a, sha, 0, one), plain);
  assert.throws(() => seal.openChunk(b, sha, 0, one));
  assert.throws(() => seal.openChunk(a, sha, 1, one), 'a chunk moved to another place does not open');
  const bent = new Uint8Array(one);
  bent[0] ^= 1;
  assert.throws(() => seal.openChunk(a, sha, 0, bent), 'a changed byte does not open');
});

test("the browser's node:crypto seals and opens exactly as Node's", () => {
  const key = crypto.randomBytes(32);
  const iv = new Uint8Array(12);
  const aad = Buffer.from('aad');
  const plain = crypto.randomBytes(1000);
  const n = crypto.createCipheriv('aes-256-gcm', key, iv);
  n.setAAD(aad);
  const node = Buffer.concat([n.update(plain), n.final(), n.getAuthTag()]);
  const w = web.createCipheriv('aes-256-gcm', key, iv);
  w.setAAD(aad);
  const browser = Buffer.concat([w.update(plain), w.final(), w.getAuthTag()]);
  assert.deepEqual(browser, node);
  const d = web.createDecipheriv('aes-256-gcm', key, iv);
  d.setAAD(aad);
  d.setAuthTag(node.subarray(node.length - 16));
  assert.deepEqual(Buffer.concat([d.update(node.subarray(0, node.length - 16)), d.final()]), plain);
  assert.deepEqual(web.createHmac('sha256', key).update('a').update('b').digest(), crypto.createHmac('sha256', key).update('ab').digest());
});

test('the key and its recovery key are for the person only: no agent tool, and hidden in the log', () => {
  for (const op of ['e2ee_status', 'e2ee_setup', 'e2ee_unlock', 'e2ee_project']) assert.ok(STUDIO_ONLY.has(op), op);
  assert.equal((redact({ recovery_key: 'X' }) as { recovery_key: string }).recovery_key, '[redacted]');
});

const laptop = tmpProject();
const footage = crypto.randomBytes(200_000);
const marker = Buffer.from('a readable note only Ana should see');
let recovery = '';
let cloudId = '';

test('an encrypted project needs a key on the device, and saves to the cloud with nothing readable in R2', async () => {
  await assert.rejects(run(laptop, 'e2ee_project', { on: true }), /e2ee_setup/);
  const made = await run(laptop, 'e2ee_setup');
  assert.ok(made.made);
  recovery = made.recovery_key;
  assert.equal((await run(laptop, 'e2ee_setup')).recovery_key, recovery, 'asking again shows the same recovery key');
  const on = await run(laptop, 'e2ee_project', { on: true });
  assert.deepEqual(on.project, { encrypted: true, key: made.key, unlocked: true });
  write(laptop, 'media/footage.bin', footage);
  write(laptop, 'notes.md', marker);
  const saved = await run(laptop, 'cloud_save');
  cloudId = saved.project;
  const r2bytes = await everything();
  assert.ok(!r2bytes.includes(marker), 'the note is not readable in R2');
  assert.ok(!r2bytes.includes(footage.subarray(5000, 5064)), 'nor the footage');
  assert.ok(r2bytes.includes(Buffer.from('"e2ee"')), 'moga.json goes plain: it says how the rest is sealed');
  assert.equal((await run(laptop, 'cloud_save')).uploaded, 0, 'sealed the same way again: nothing more is sent');
});

test('another device opens it only with the recovery key, and pulls what the first saves', async () => {
  process.env.MOGA_HOME = desktopHome;
  try {
    await assert.rejects(run(laptop, 'cloud_open', { id: cloudId }), /e2ee_unlock/);
    await assert.rejects(
      run(laptop, 'e2ee_unlock', { recovery_key: recovery.slice(0, 7) + (recovery[7] === 'A' ? 'B' : 'A') + recovery.slice(8) }),
      /mistyped/,
    );
    assert.ok((await run(laptop, 'e2ee_unlock', { recovery_key: recovery })).key);
    const opened = await run(laptop, 'cloud_open', { id: cloudId });
    assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'media/footage.bin')), footage);
    assert.deepEqual(fs.readFileSync(path.join(opened.dir, 'notes.md')), marker);

    process.env.MOGA_HOME = laptopHome;
    write(laptop, 'notes.md', 'changed on the laptop');
    await run(laptop, 'cloud_save');
    process.env.MOGA_HOME = desktopHome;
    const pulled = await run(opened.dir, 'cloud_pull');
    assert.deepEqual(pulled.updated, ['notes.md']);
    assert.equal(fs.readFileSync(path.join(opened.dir, 'notes.md'), 'utf8'), 'changed on the laptop');
  } finally {
    process.env.MOGA_HOME = laptopHome;
  }
});

test('a public link is refused while the project is encrypted, and turning it off sends plain again', async () => {
  await assert.rejects(run(laptop, 'cloud_share'), /end-to-end encrypted/);
  const off = await run(laptop, 'e2ee_project', { on: false });
  assert.deepEqual(off.project, { encrypted: false });
  await run(laptop, 'cloud_save');
  assert.ok((await everything()).includes(Buffer.from('changed on the laptop')), 'off: its files go readable, as before');
});
