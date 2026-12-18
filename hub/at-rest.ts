// What the Hub keeps, encrypted with its own key (HUB_DATA_KEY, a Worker secret) before R2 or a room's storage holds it:
// a copy of the bucket or of a room's storage reads as noise without that key (docs/decisions/hub.md#at-rest). The Hub
// itself still reads everything, so this is not end-to-end encryption (ops/seal.ts is): it protects what leaks or is
// copied away from Cloudflare's storage, not what the running Hub is asked for.
//
// R2: envelope encryption. Each write gets its own random data key (AES-256-CTR, so an object keeps its size and a
// ranged read decrypts on its own); the data key, wrapped with HUB_DATA_KEY (AES-256-GCM, bound to the object's key), is
// kept in the object's metadata. Changing HUB_DATA_KEY wraps the data keys again and never re-encrypts the bytes. Content-addressed objects keep their names: the same
// bytes still make the same chunk, and dedup goes on. Objects written before the key are read as they are, until the
// Hub writes them again (sealOld, POST /v1/admin/seal-blobs).
// The key can change: the new one goes in HUB_DATA_KEY and the one before in HUB_DATA_KEY_OLD. Writes use the new key,
// reads take either (each sealed thing names its key's id), and sealOld wraps again what the old one wrapped.
// A room's storage: AES-256-GCM per value, bound to the value's key; plain values from before are sealed as read.
import { audit } from './audit.ts';
import { fail, json, type Env, type R2 } from './base.ts';
import { chunkKey, chunkRow, rekeyChunks, SHARDS, staleKeys, type ChunkKey } from './ledger.ts';
import { whoIs } from './who.ts';

const LABEL = 'moga/hub-at-rest/v1';
const te = new TextEncoder();
const td = new TextDecoder();

type Meta = Record<string, string>;
/** What the wrapper needs of R2 beyond base.ts's R2: each object's own metadata, and a listing to find plain ones. */
export type RawR2 = R2 & {
  list?(o: { prefix?: string; cursor?: string; limit?: number; include?: string[] }): Promise<{
    objects: { key: string; customMetadata?: Meta }[];
    truncated: boolean;
    cursor?: string;
  }>;
};

/** A value worked out once and kept across requests. Kept as the value, never as its promise: a Worker refuses to settle
 * a promise one request made in another (handle_cross_request_promise_resolution), so a kept promise fails every later
 * request that awaits it. */
export function once<T>(make: () => Promise<T>): () => Promise<T> {
  let v: { ok: T } | undefined;
  return async () => (v ??= { ok: await make() }).ok;
}
const masters = new Map<string, CryptoKey>();
const master = async (secret: string) => {
  const kept = masters.get(secret);
  if (kept) return kept;
  const k = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  masters.set(secret, k);
  return k;
};
const derive = async (secret: string, ...parts: string[]) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await master(secret), te.encode([LABEL, ...parts].join('\0'))));
const aes = async (secret: string, name: 'AES-CTR' | 'AES-GCM', ...parts: string[]) =>
  crypto.subtle.importKey('raw', await derive(secret, ...parts), { name }, false, ['encrypt', 'decrypt']);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** A short, public name for a key, kept beside what it sealed, so a Hub given another key says so instead of reading
 * noise. */
export const keyId = async (secret: string) => hex((await derive(secret, 'kid')).slice(0, 8));

/** A HUB_DATA_KEY strong enough to keep: at least 32 characters (`openssl rand -base64 32`). */
export function checkKey(secret: string | undefined): string | null {
  if (!secret) return null;
  if (secret.length < 32) throw new Error('HUB_DATA_KEY is too short: make one with `openssl rand -base64 32`');
  return secret;
}

/** The key the Hub seals with now, and the ones before it that it still opens with while what they sealed is sealed
 * again (HUB_DATA_KEY_OLD, comma-separated). */
export type DataKeys = {
  now: string;
  old: string[];
  /** HUB_DATA_KEY_ID: the id `now` must have */
  id?: string;
  /** the bucket holding the keyring: every key before `now`, wrapped with it (keyring.ts) */
  ring?: Pick<R2, 'get'>;
};
/** The Hub's keys from its environment. HUB_DATA_KEY_ID (a plain var, kept in wrangler.jsonc) names the key the Hub
 * must have: a deploy that lost the secret, or was given another key, fails loudly instead of writing plain or with a
 * key nobody kept, so nothing already sealed is cut off by mistake. */
export function dataKeys(env: { HUB_DATA_KEY?: string; HUB_DATA_KEY_OLD?: string; HUB_DATA_KEY_ID?: string; BLOBS?: Pick<R2, 'get'> }): DataKeys | null {
  const now = checkKey(env.HUB_DATA_KEY);
  const old = (env.HUB_DATA_KEY_OLD ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => checkKey(k)!);
  if (!now && old.length) throw new Error('HUB_DATA_KEY_OLD is set without HUB_DATA_KEY');
  if (!now && env.HUB_DATA_KEY_ID) throw new Error(`HUB_DATA_KEY is missing: this Hub seals with key ${env.HUB_DATA_KEY_ID} (HUB_DATA_KEY_ID)`);
  return now ? { now, old, ...(env.HUB_DATA_KEY_ID ? { id: env.HUB_DATA_KEY_ID } : {}), ...(env.BLOBS ? { ring: env.BLOBS } : {}) } : null;
}

/** Each key by its id, the one in use first. */
async function byId(keys: DataKeys): Promise<{ now: string; keys: Map<string, string> }> {
  const m = new Map<string, string>();
  const now = await keyId(keys.now);
  if (keys.id && keys.id !== now) throw new Error(`HUB_DATA_KEY is key ${now}, not ${keys.id} (HUB_DATA_KEY_ID): put the kept key back`);
  const ring = keys.ring ? await ringOf(keys.ring, keys.now, now) : [];
  for (const k of [keys.now, ...keys.old, ...ring]) m.set(await keyId(k), k);
  return { now, keys: m };
}

/** Where the keys before the one with this id are kept, wrapped with it. */
export const ringAt = (id: string) => `keyring/${id}.json`;
type Ring = { id: string; keys: { kid: string; iv: string; ct: string }[] };
/** Every key in `keys`, wrapped with `next` (each bound to its own id), as keyring.ts writes it. */
export async function sealRing(next: string, keys: string[]): Promise<string> {
  const k = await aes(next, 'AES-GCM', 'ring');
  const out: Ring = { id: await keyId(next), keys: [] };
  for (const key of keys) {
    const kid = await keyId(key);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(kid) }, k, te.encode(key)));
    out.keys.push({ kid, iv: b64(iv), ct: b64(ct) });
  }
  return JSON.stringify(out);
}
async function openRing(now: string, text: string): Promise<string[]> {
  const ring = JSON.parse(text) as Ring;
  const k = await aes(now, 'AES-GCM', 'ring');
  const out: string[] = [];
  for (const e of ring.keys) {
    const key = td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv), additionalData: te.encode(e.kid) }, k, unb64(e.ct)));
    if ((await keyId(key)) !== e.kid) throw new Error(`keyring ${ring.id}: key ${e.kid} does not match its id`);
    out.push(key);
  }
  return out;
}
// a keyring is written before its key is set and never changes after: read once per key and kept (as keys, never as a
// promise: see once)
const rings = new Map<string, string[]>();
async function ringOf(r2: Pick<R2, 'get'>, now: string, id: string): Promise<string[]> {
  const kept = rings.get(id);
  if (kept) return kept;
  const o = await r2.get(ringAt(id));
  const keys = o ? await openRing(now, td.decode(await o.arrayBuffer())) : [];
  rings.set(id, keys);
  return keys;
}

const BLOCK = 16;
/** AES-CTR over bytes that start `at` bytes into the object (at a block's start). */
async function ctr(key: CryptoKey, nonce: Uint8Array, at: number, bytes: Uint8Array): Promise<Uint8Array> {
  if (!bytes.length) return bytes;
  const counter = new Uint8Array(BLOCK);
  counter.set(nonce, 0);
  new DataView(counter.buffer).setBigUint64(8, BigInt(at / BLOCK));
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, bytes as Uint8Array<ArrayBuffer>));
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Decrypts a body read from `from` (a block's start), dropping the first `skip` bytes, as it streams: a 32 MB chunk is
 * never held whole. */
function opening(key: CryptoKey, nonce: Uint8Array, from: number, skip: number): TransformStream<Uint8Array, Uint8Array> {
  let at = from;
  let held = new Uint8Array(0);
  let drop = skip;
  const out = (c: TransformStreamDefaultController<Uint8Array>, b: Uint8Array) => {
    const cut = Math.min(drop, b.length);
    drop -= cut;
    if (b.length > cut) c.enqueue(b.subarray(cut));
  };
  return new TransformStream({
    async transform(piece, c) {
      const all = new Uint8Array(held.length + piece.length);
      all.set(held);
      all.set(piece, held.length);
      const whole = all.length - (all.length % BLOCK);
      held = all.slice(whole);
      if (!whole) return;
      out(c, await ctr(key, nonce, at, all.subarray(0, whole)));
      at += whole;
    },
    async flush(c) {
      if (held.length) out(c, await ctr(key, nonce, at, held));
    },
  });
}

const wrapIv = 12;
/** A data key wrapped with HUB_DATA_KEY for the object `k` (it opens for that object only). */
async function wrapKey(secret: string, k: string, dek: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(wrapIv));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(k) }, await aes(secret, 'AES-GCM', 'kek'), dek as Uint8Array<ArrayBuffer>),
  );
  const out = new Uint8Array(wrapIv + ct.length);
  out.set(iv);
  out.set(ct, wrapIv);
  return b64(out);
}
async function unwrapRaw(secret: string, k: string, wrapped: string): Promise<Uint8Array> {
  const b = unb64(wrapped);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b.subarray(0, wrapIv), additionalData: te.encode(k) },
      await aes(secret, 'AES-GCM', 'kek'),
      b.subarray(wrapIv),
    ),
  );
}
const unwrapKey = async (secret: string, k: string, wrapped: string) =>
  crypto.subtle.importKey('raw', (await unwrapRaw(secret, k, wrapped)) as Uint8Array<ArrayBuffer>, { name: 'AES-CTR' }, false, ['encrypt', 'decrypt']);

/** Seals with the key in use each of these objects that R2 holds plain, and wraps again the data key of each one an
 * older key wrapped (its bytes copied as they are); how many it changed. */
type SealOld = (keys: string[]) => Promise<number>;
/** What sealedR2 adds: sealing again (copies: a chunk's own copy of its sealing too, after a key leaked), the id of the
 * key in use (what is sealed with anything else is old), every key it opens with, R2 as it is (for the keyring), and
 * wrapping again the data keys of a ledger shard's chunks; how many it wrapped. */
export type Sealing = {
  sealOld: SealOld;
  copies: SealOld;
  keyNow: () => Promise<string>;
  keysKnown: () => Promise<{ now: string; ids: string[]; keys: string[] }>;
  bucket: RawR2;
  rekey?: (shard: string, limit: number) => Promise<number>;
};
/** What the Hub keeps outside its sealing: the keyring and the archive, each sealed its own way (keyring.ts). */
export const UNSEALED = /^(keyring|key-archive)\//;

/** Where a chunk's sealing is kept (the chunk ledger, ledger.ts), so changing the Hub's key rewrites ledger rows and
 * never the chunks themselves. */
export type ChunkKeys = {
  key(hash: string, proposed: ChunkKey): Promise<ChunkKey>;
  row(hash: string): Promise<ChunkKey | null>;
  stale(shard: string, kid: string, limit: number): Promise<(ChunkKey & { hash: string })[]>;
  rekey(shard: string, rows: (ChunkKey & { hash: string; was: string })[]): Promise<unknown>;
};
/** The chunk ledger as ChunkKeys; none without its binding (R2 keeps each chunk's sealing alone). */
export function ledgerKeys(env: Env): ChunkKeys | undefined {
  if (!env.LEDGERS) return undefined;
  return {
    key: (hash, proposed) => chunkKey(env, hash, proposed),
    row: async (hash) => {
      const r = await chunkRow(env, hash);
      return r?.dek ? { dek: r.dek, kid: String(r.kid), nonce: String(r.nonce) } : null;
    },
    stale: (shard, kid, limit) => staleKeys(env, shard, kid, limit),
    rekey: (shard, rows) => rekeyChunks(env, shard, rows),
  };
}
const chunkOf = (k: string) => {
  const h = /^chunks\/([0-9a-f]{64})$/.exec(k)?.[1];
  return h ? `sha256-${h}` : null;
};

/** env.BLOBS as the Hub uses it, sealing every write and opening every read. Without a key, R2 as it is. */
export function sealedR2(r2: RawR2, keys: DataKeys | null, chunks?: ChunkKeys): RawR2 & Partial<Sealing> {
  if (!keys) return r2;
  // a wrong key fails each read and write that asks for it, not the Worker
  const ids = once(() => byId(keys));
  const sealed = async (k: string, v: Uint8Array, o?: Parameters<R2['put']>[2]) => {
    const { now, keys: known } = await ids();
    let dek: Uint8Array = crypto.getRandomValues(new Uint8Array(32));
    let seal: ChunkKey = { dek: await wrapKey(keys.now, k, dek), kid: now, nonce: b64(crypto.getRandomValues(new Uint8Array(8))) };
    const hash = chunks && chunkOf(k);
    if (hash) {
      // a chunk is sealed as the ledger says: the first upload's key, so the same bytes always seal the same
      const kept = await chunks.key(hash, seal);
      if (kept.dek !== seal.dek) {
        const secret = known.get(kept.kid);
        if (!secret) throw new Error(`chunk ${hash} was sealed with another HUB_DATA_KEY (${kept.kid})`);
        dek = await unwrapRaw(secret, k, kept.dek);
        seal = kept;
      }
    }
    const key = await crypto.subtle.importKey('raw', dek as Uint8Array<ArrayBuffer>, { name: 'AES-CTR' }, false, ['encrypt']);
    const bytes = await ctr(key, unb64(seal.nonce), 0, v);
    // a chunk keeps a copy of its sealing beside it too: should its ledger row ever be lost, a key kept from then opens it
    const meta = { sealed: 'v1', ...seal, ...(hash ? { in: 'ledger' } : {}) };
    return r2.put(k, bytes, { ...o, customMetadata: { ...o?.customMetadata, ...meta } });
  };
  // a binding's methods live on its prototype: each is named, none spread
  const wrapped: RawR2 & Sealing = {
    ...(r2.head ? { head: (k: string) => r2.head!(k) } : {}),
    ...(r2.list ? { list: (o: Parameters<NonNullable<RawR2['list']>>[0]) => r2.list!(o) } : {}),
    delete: (keys) => r2.delete(keys),
    put: sealed,
    async get(k, o) {
      // a ranged read starts at a block's start, so the counter is known: the bytes before the asked offset are dropped
      const want = o?.range;
      const from = want ? want.offset - (want.offset % BLOCK) : 0;
      const skip = want ? want.offset - from : 0;
      const got = await r2.get(k, want ? { range: { offset: from, ...(want.length !== undefined ? { length: want.length + skip } : {}) } } : undefined);
      if (!got) return null;
      const m = got.customMetadata;
      if (m?.sealed !== 'v1') {
        // written before the key: read as it is
        if (!skip) return got;
        return { size: got.size, customMetadata: m, arrayBuffer: async () => (await got.arrayBuffer()).slice(skip) };
      }
      // a chunk's data key as the ledger has it now (wrapped again since, maybe); its own copy if the ledger has none
      const hash = m.in === 'ledger' && chunks ? chunkOf(k) : null;
      const kept = (hash && (await chunks!.row(hash))) || { dek: m.dek!, kid: m.kid! };
      const secret = (await ids()).keys.get(kept.kid);
      if (!secret) throw new Error(`R2 ${k} was sealed with another HUB_DATA_KEY (${kept.kid})`);
      const key = await unwrapKey(secret, k, kept.dek);
      const nonce = unb64(m.nonce!);
      // R2's body can be read once, as a stream or as bytes: neither is touched until the caller picks one
      const out = {
        size: got.size,
        customMetadata: m,
        httpMetadata: got.httpMetadata,
        arrayBuffer: async () => (await ctr(key, nonce, from, new Uint8Array(await got.arrayBuffer()))).slice(skip).buffer as ArrayBuffer,
      };
      if ('body' in got) Object.defineProperty(out, 'body', { enumerable: true, get: () => got.body!.pipeThrough(opening(key, nonce, from, skip)) });
      return out;
    },
    keyNow: async () => (await ids()).now,
    keysKnown: async () => {
      const { now, keys: m } = await ids();
      return { now, ids: [...m.keys()], keys: [...m.values()] };
    },
    bucket: r2,
    async copies(names) {
      // a chunk's own copy of its sealing, wrapped with the key it was written with, is written again with the ledger's
      // wrapping now: after a key leaked, no copy in R2 opens with it
      if (!chunks) return 0;
      let n = 0;
      const { now } = await ids();
      for (const k of names) {
        const hash = chunkOf(k);
        const o = hash ? await r2.get(k) : null;
        const m = o?.customMetadata;
        if (!o || !hash || m?.in !== 'ledger' || m.kid === now) continue;
        const row = await chunks.row(hash);
        if (!row || row.kid !== now) continue;
        await r2.put(k, new Uint8Array(await o.arrayBuffer()), { httpMetadata: o.httpMetadata, customMetadata: { ...m, dek: row.dek, kid: row.kid } });
        n++;
      }
      return n;
    },
    ...(chunks
      ? {
          async rekey(shard: string, limit: number) {
            const { now, keys: known } = await ids();
            const stale = await chunks.stale(shard, now, limit);
            const rows = [];
            for (const r of stale) {
              const secret = known.get(r.kid);
              if (!secret) throw new Error(`chunk ${r.hash} was sealed with another HUB_DATA_KEY (${r.kid})`);
              const k = `chunks/${r.hash.slice(7)}`;
              rows.push({ hash: r.hash, nonce: r.nonce, kid: now, dek: await wrapKey(keys.now, k, await unwrapRaw(secret, k, r.dek)), was: r.dek });
            }
            if (rows.length) await chunks.rekey(shard, rows);
            return rows.length;
          },
        }
      : {}),
    async sealOld(names) {
      let n = 0;
      const { now, keys: known } = await ids();
      for (const k of names) {
        const o = await r2.get(k);
        const m = o?.customMetadata;
        // a chunk's data key is wrapped again in the ledger (rekey), never by writing the chunk again
        if (!o || m?.kid === now || (m?.in === 'ledger' && chunks)) continue;
        if (m?.sealed !== 'v1') {
          await sealed(k, new Uint8Array(await o.arrayBuffer()), { httpMetadata: o.httpMetadata, customMetadata: m });
        } else {
          // only the data key is wrapped again: the bytes stay as they are
          const old = known.get(m.kid!);
          if (!old) throw new Error(`R2 ${k} was sealed with another HUB_DATA_KEY (${m.kid})`);
          const dek = await unwrapRaw(old, k, m.dek!);
          await r2.put(k, new Uint8Array(await o.arrayBuffer()), {
            httpMetadata: o.httpMetadata,
            customMetadata: { ...m, kid: now, dek: await wrapKey(keys.now, k, dek) },
          });
        }
        n++;
      }
      return n;
    },
  };
  return wrapped;
}

/** POST /v1/admin/seal-blobs[?prefix=&cursor=&limit=] (MOGA only): seals up to `limit` (50) of R2's objects that are
 * still plain or sealed with an older key, from `cursor` on; answers how many and where to go on (null when the bucket is done). null for any other
 * request. scripts/hub-seal-blobs.ts runs it to the end. */
export async function sealRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/seal-blobs') return null;
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who?.admin) return fail(403, 'only MOGA seals what the Hub keeps');
  const r2 = env.BLOBS as ReturnType<typeof sealedR2>;
  if (!r2.sealOld || !r2.keyNow || !r2.list) return fail(409, 'this Hub has no HUB_DATA_KEY');
  const limit = Math.min(200, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const page = await r2.list({
    prefix: u.searchParams.get('prefix') ?? undefined,
    cursor: u.searchParams.get('cursor') || undefined,
    limit,
    include: ['customMetadata'],
  });
  const now = await r2.keyNow();
  const stale = page.objects.filter((o) => o.customMetadata?.kid !== now && !UNSEALED.test(o.key));
  const sealed = await r2.sealOld(stale.filter((o) => o.customMetadata?.in !== 'ledger').map((o) => o.key));
  // copies=1 (after a key leaked): chunks' own copies of their sealing too, once the ledger has wrapped them again
  const copied = u.searchParams.get('copies') === '1' ? await r2.copies!(stale.filter((o) => o.customMetadata?.in === 'ledger').map((o) => o.key)) : 0;
  if (sealed || copied) await audit(env, who, 'seal', 'blobs', { sealed, copied });
  return json({ seen: page.objects.length, sealed, copied, cursor: page.truncated ? (page.cursor ?? null) : null }, 200, 'no-store');
}

/** POST /v1/admin/rekey-chunks?shard=<2 hex digits>[&limit=] (MOGA only): wraps again with the key in use up to
 * `limit` (200) data keys of that ledger shard's chunks sealed with an older one; answers how many, and whether more are
 * left. null for any other request. scripts/hub-seal-blobs.ts runs it over every shard. */
export async function rekeyRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/rekey-chunks') return null;
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who?.admin) return fail(403, 'only MOGA wraps the Hub keys again');
  const r2 = env.BLOBS as ReturnType<typeof sealedR2>;
  if (!r2.rekey) return fail(409, 'this Hub has no HUB_DATA_KEY or chunk ledger');
  const shard = u.searchParams.get('shard') ?? '';
  if (!SHARDS.includes(shard)) return fail(400, 'shard: two hex digits');
  const limit = Math.min(500, Math.max(1, Number(u.searchParams.get('limit')) || 200));
  const rekeyed = await r2.rekey(shard, limit);
  if (rekeyed) await audit(env, who, 'rekey', `ledger/${shard}`, { rekeyed });
  return json({ rekeyed, more: rekeyed === limit }, 200, 'no-store');
}

/** A room's storage as Room (room.ts) uses it: the project (f:), its change log (l:), agent asks (a:) and the values it
 * replaced and keeps (k:, room-kept.ts) sealed, each
 * value bound to its own key; the rest (its name, revision, owner, who was seen) kept as they are. */
type Storage = {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(o: { prefix: string; start?: string }): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  deleteAll(): Promise<void>;
};
type Box = { moga_sealed: 1; kid: string; iv: Uint8Array; data: Uint8Array };
const SEALS = /^[flak]:/;
const isBox = (v: unknown): v is Box => !!v && typeof v === 'object' && (v as Box).moga_sealed === 1;

export function sealedStorage<S extends Storage>(s: S, keys: DataKeys | null): S {
  // without the key, nothing is sealed, but what was sealed is refused: a room never hands its copies a sealed box
  // a room lives across requests: what it works out once is kept as a value (once)
  const ids = keys ? once(() => byId(keys)) : null;
  const roomKey = new Map<string, CryptoKey>();
  const keyOf = async (secret: string) => {
    const kept = roomKey.get(secret);
    if (kept) return kept;
    const k = await aes(secret, 'AES-GCM', 'room');
    roomKey.set(secret, k);
    return k;
  };
  const stale = async (v: unknown) => !!ids && (!isBox(v) || v.kid !== (await ids()).now);
  const seal = async (k: string, v: unknown): Promise<unknown> => {
    if (!keys || !ids || !SEALS.test(k) || v === undefined) return v;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(k) }, await keyOf(keys.now), te.encode(JSON.stringify(v))),
    );
    return { moga_sealed: 1, kid: (await ids()).now, iv, data } satisfies Box;
  };
  const open = async (k: string, v: unknown): Promise<unknown> => {
    if (!isBox(v)) return v;
    const secret = ids && (await ids()).keys.get(v.kid);
    if (!secret) throw new Error(`room value ${k} was sealed with another HUB_DATA_KEY (${v.kid})`);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: v.iv as Uint8Array<ArrayBuffer>, additionalData: te.encode(k) },
      await keyOf(secret),
      v.data as Uint8Array<ArrayBuffer>,
    );
    return JSON.parse(td.decode(plain));
  };
  return {
    get: async <T>(k: string) => (await open(k, await s.get(k))) as T | undefined,
    async list<T>(o: { prefix: string; start?: string }) {
      const out = new Map<string, T>();
      const again: Record<string, unknown> = {};
      for (const [k, v] of await s.list<unknown>(o)) {
        const value = await open(k, v);
        out.set(k, value as T);
        if (SEALS.test(k) && (await stale(v))) again[k] = await seal(k, value);
      }
      // what a room kept before the key, or sealed with an older one, is sealed with the key in use the first time it is read
      if (Object.keys(again).length) await s.put(again);
      return out;
    },
    async put(entries: Record<string, unknown>) {
      const sealed: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(entries)) sealed[k] = await seal(k, v);
      await s.put(sealed);
    },
    delete: (keys: string[]) => s.delete(keys),
    deleteAll: () => s.deleteAll(),
  } as S;
}
