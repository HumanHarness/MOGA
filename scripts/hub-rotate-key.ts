// Changes MOGA Hub's own key (HUB_DATA_KEY, hub/at-rest.ts) in one go, archiving every key and cutting nothing off
// (docs/decisions/hub.md#key-rotation, hub/keyring.ts). Runs as MOGA (a person who runs the Hub signed in here, or
// MOGA_HUB_TOKEN for a local Hub) with MOGA_CLOUDFLARE_API_TOKEN for the Worker's secrets.
//
//   node scripts/hub-rotate-key.ts                 a new key: archived and carried in a keyring first, then set, then
//                                                  everything sealed with it (the first key too, on a Hub with none)
//   node scripts/hub-rotate-key.ts --leaked        the same, and the chunks' own copies of their sealing written again,
//                                                  so nothing in R2 opens with the key that leaked
//   node scripts/hub-rotate-key.ts --uat           the UAT Hub (hub/wrangler.uat.jsonc, MOGA_HUB_URL to point at it)
//   node scripts/hub-rotate-key.ts --archive-pair <file>   a new archive key pair: the private half written to <file>
//                                                  (put it in MOGA's password manager, then delete the file), the
//                                                  public half printed for HUB_KEY_ARCHIVE_PUBLIC in wrangler.jsonc
//   node scripts/hub-rotate-key.ts --recover <entry.json> <private file>   prints the key an archive entry holds
//                                                  (key-archive/<id>.json in the Hub's bucket)
//
// The new key is never printed or written anywhere but the Worker's secrets, its keyring and its archive entry.
// Safe to run again after a stop at any step: a key set is never taken away, and sealing again passes over what is done.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { archivePair, unarchive, type Archived } from '../hub/keyring.ts';
import { SHARDS } from '../hub/ledger.ts';
import { actAsMoga, authed, call } from '../ops/hub.ts';

const arg = (name: string) => process.argv.includes(name);
const after = (name: string, n = 1) => process.argv[process.argv.indexOf(name) + n];

if (arg('--archive-pair')) {
  const file = after('--archive-pair');
  if (!file) throw new Error('--archive-pair <file>: where to write the private half');
  const p = await archivePair();
  fs.writeFileSync(file, p.privateKey + '\n', { mode: 0o600, flag: 'wx' });
  console.log(`private half written to ${file}: put it in MOGA's password manager (two people), then delete the file`);
  console.log(`HUB_KEY_ARCHIVE_PUBLIC=${p.publicKey}`);
  process.exit(0);
}
if (arg('--recover')) {
  const entry = JSON.parse(fs.readFileSync(after('--recover'), 'utf8')) as Archived;
  console.log(await unarchive(entry, fs.readFileSync(after('--recover', 2), 'utf8').trim()));
  process.exit(0);
}

const token = process.env.MOGA_CLOUDFLARE_API_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error('MOGA_CLOUDFLARE_API_TOKEN: the token that may set the Hub Worker secrets');
const config = path.join(import.meta.dirname, '..', 'hub', arg('--uat') ? 'wrangler.uat.jsonc' : 'wrangler.jsonc');
actAsMoga();
const post = <T>(p: string, body?: unknown) =>
  call<T>(p, { method: 'POST', headers: { ...authed(), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
type KeyId = { now: string | null; opens: string[] };
const keyIdNow = () => call<KeyId>('/v1/admin/key-id', { headers: authed() });

// 1. the key in use, and every key the Hub opens with now: all must still open after
const before = await keyIdNow();
console.log(before.now ? `in use: ${before.now}; opens ${before.opens.join(', ')}` : 'this Hub has no key yet: its first');

// 2. a new key, carried in a keyring with every key before it and archived, both read back by the Hub
const next = crypto.randomBytes(32).toString('base64');
const ring = await post<{ next: string; carries: string[] }>('/v1/admin/keyring', { next });
console.log(`new key ${ring.next}: archived, keyring carries ${ring.carries.length} key(s)`);

// 3. set: the key and its id together, as one version of the Worker
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-key-'));
const file = path.join(dir, 'secrets.json');
try {
  fs.writeFileSync(file, JSON.stringify({ HUB_DATA_KEY: next, HUB_DATA_KEY_ID: ring.next }), { mode: 0o600 });
  execFileSync('npx', ['wrangler', 'secret', 'bulk', file, '--config', config], { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_API_TOKEN: token } });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. wait until the Hub uses it, and check it still opens with every key it opened with before
let now: KeyId = before;
for (let i = 0; i < 60 && now.now !== ring.next; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  now = await keyIdNow().catch(() => now);
}
if (now.now !== ring.next) throw new Error(`the Hub still uses ${now.now} after two minutes: run this again later (nothing is lost)`);
const lost = before.opens.filter((id) => !now.opens.includes(id));
if (lost.length) throw new Error(`the Hub no longer opens ${lost.join(', ')}: put HUB_DATA_KEY back from the archive (${before.now})`);
console.log(`the Hub uses ${now.now} and opens ${now.opens.join(', ')}`);

// 5. everything sealed with the new key: chunks' data keys in the ledger first, then the rest (and, after a leak, the
// chunks' own copies of their sealing)
let rekeyed = 0;
for (const shard of SHARDS)
  for (;;) {
    const r = await post<{ rekeyed: number; more: boolean }>(`/v1/admin/rekey-chunks?shard=${shard}`);
    rekeyed += r.rekeyed;
    if (!r.more) break;
  }
let cursor: string | null = '';
let sealed = 0;
let copied = 0;
do {
  const q = new URLSearchParams({ limit: '50', ...(arg('--leaked') ? { copies: '1' } : {}), ...(cursor ? { cursor } : {}) });
  const r: { sealed: number; copied?: number; cursor: string | null } = await post(`/v1/admin/seal-blobs?${q}`);
  sealed += r.sealed;
  copied += r.copied ?? 0;
  cursor = r.cursor;
} while (cursor);
console.log(`done: ${rekeyed} chunk keys wrapped again, ${sealed} objects sealed again${arg('--leaked') ? `, ${copied} chunk copies written again` : ''}`);
console.log('rooms seal their values with the new key the next time each is opened');
