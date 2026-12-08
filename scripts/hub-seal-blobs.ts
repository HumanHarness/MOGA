// Seals what MOGA Hub's R2 bucket kept before the Hub had HUB_DATA_KEY (hub/at-rest.ts), page by page, until every object
// is sealed. It runs as MOGA: a person who runs the Hub signed in here (hub_sign_in; the Hub records who sealed them), or
// MOGA_HUB_TOKEN for a local Hub.
//
//   node scripts/hub-seal-blobs.ts [prefix]    seals with the key in use every object still plain or sealed with
//                                              HUB_DATA_KEY_OLD (or those under prefix, e.g. covers/), then wraps
//                                              again the chunks' data keys in every ledger shard (chunks are never
//                                              written again)
//   node scripts/hub-seal-blobs.ts --key-id    reads a key on stdin and prints its id, for HUB_DATA_KEY_ID
//
// Run it again any time: an object sealed with the key in use is passed over. Objects read the same before and after.
import fs from 'node:fs';
import { checkKey, keyId } from '../hub/at-rest.ts';
import { SHARDS } from '../hub/ledger.ts';
import { actAsMoga, authed, call } from '../ops/hub.ts';

if (process.argv.includes('--key-id')) {
  console.log(await keyId(checkKey(fs.readFileSync(0, 'utf8').trim())!));
  process.exit(0);
}
actAsMoga();
const prefix = process.argv[2] ?? '';
let cursor: string | null = '';
let seen = 0;
let sealed = 0;
do {
  const q = new URLSearchParams({ limit: '50', ...(prefix ? { prefix } : {}), ...(cursor ? { cursor } : {}) });
  const r: { seen: number; sealed: number; cursor: string | null } = await call(`/v1/admin/seal-blobs?${q}`, { method: 'POST', headers: authed() });
  seen += r.seen;
  sealed += r.sealed;
  cursor = r.cursor;
  console.log(`${seen} looked at, ${sealed} sealed`);
} while (cursor);
console.log(`done: ${sealed} of ${seen} objects were plain and are sealed now`);
let rekeyed = 0;
for (const shard of prefix && prefix !== 'chunks/' ? [] : SHARDS) {
  for (;;) {
    const r: { rekeyed: number; more: boolean } = await call(`/v1/admin/rekey-chunks?shard=${shard}`, { method: 'POST', headers: authed() });
    rekeyed += r.rekeyed;
    if (!r.more) break;
  }
}
console.log(`${rekeyed} chunk keys wrapped again with the key in use`);
