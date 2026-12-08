// Seals what MOGA Hub's R2 bucket kept before the Hub had HUB_DATA_KEY (hub/at-rest.ts), page by page, until every object
// is sealed. It runs as MOGA: a person who runs the Hub signed in here (hub_sign_in; the Hub records who sealed them), or
// MOGA_HUB_TOKEN for a local Hub.
//
//   node scripts/hub-seal-blobs.ts [prefix]    seals every plain object (or those under prefix, e.g. chunks/)
//
// Run it again any time: a sealed object is passed over. Objects read the same before and after.
import { actAsMoga, authed, call } from '../ops/hub.ts';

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
