// Changing the Hub's own key (HUB_DATA_KEY, at-rest.ts) in one go, with nothing ever cut off and every key kept
// (docs/decisions/hub.md#key-rotation). scripts/hub-rotate-key.ts drives it:
//
//   1. POST /v1/admin/keyring { next }  the Hub, with the key in use, writes the keyring for `next`: every key it opens
//      with, each wrapped with `next` (keyring/<next id>.json), and archives `next` itself, sealed to MOGA's offline
//      archive key (key-archive/<next id>.json, HUB_KEY_ARCHIVE_PUBLIC). Both are read back before it answers.
//   2. the script sets HUB_DATA_KEY = next and HUB_DATA_KEY_ID = its id (one Worker version).
//   3. the Hub with `next` opens every older key from its keyring, so all it kept still opens; the script then wraps
//      the chunks' data keys again and seals the rest again with `next` (seal-blobs, rekey-chunks).
//
// Nothing is ever removed: the Worker keeps every key it had through the keyring, and each key is archived for people.
// GET /v1/admin/key-id says which key the Hub uses and which it opens with.
import { audit } from './audit.ts';
import { fail, json, type Env } from './base.ts';
import { checkKey, keyId, ringAt, sealRing, type sealedR2 } from './at-rest.ts';
import { whoIs } from './who.ts';

const te = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const archiveAt = (id: string) => `key-archive/${id}.json`;

export type Archived = { id: string; at: string; epk: string; iv: string; ct: string };
/** The AES key an archive entry is sealed with: X25519 of the ephemeral and archive keys, hashed with both halves. */
async function archiveKey(shared: ArrayBuffer, epk: Uint8Array, pub: Uint8Array): Promise<CryptoKey> {
  const all = new Uint8Array(32 + epk.length + pub.length);
  all.set(new Uint8Array(shared));
  all.set(epk, 32);
  all.set(pub, 32 + epk.length);
  const k = await crypto.subtle.digest('SHA-256', concat(te.encode('moga/key-archive/v1\0'), all));
  return crypto.subtle.importKey('raw', k, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
const concat = (a: Uint8Array, b: Uint8Array) => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

/** A key sealed to the archive's public key (raw X25519, base64): only its private half, kept offline, opens it. */
export async function archive(key: string, publicKey: string): Promise<Archived> {
  const pub = unb64(publicKey);
  if (pub.length !== 32) throw new Error('HUB_KEY_ARCHIVE_PUBLIC is not a raw X25519 public key (32 bytes, base64)');
  const them = await crypto.subtle.importKey('raw', pub, { name: 'X25519' }, false, []);
  const eph = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const epk = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: them }, eph.privateKey, 256);
  const id = await keyId(key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(id) }, await archiveKey(shared, epk, pub), te.encode(key)),
  );
  return { id, at: new Date().toISOString(), epk: b64(epk), iv: b64(iv), ct: b64(ct) };
}

/** Opens an archive entry with the archive's private key (PKCS#8, base64): the key it holds. */
export async function unarchive(a: Archived, privateKey: string): Promise<string> {
  const priv = await crypto.subtle.importKey('pkcs8', unb64(privateKey), { name: 'X25519' }, true, ['deriveBits']);
  const jwk = await crypto.subtle.exportKey('jwk', priv);
  const pub = unb64(jwk.x!.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (jwk.x!.length % 4)) % 4));
  const epk = unb64(a.epk);
  const them = await crypto.subtle.importKey('raw', epk, { name: 'X25519' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: them }, priv, 256);
  const key = new TextDecoder().decode(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(a.iv), additionalData: te.encode(a.id) }, await archiveKey(shared, epk, pub), unb64(a.ct)),
  );
  if ((await keyId(key)) !== a.id) throw new Error(`archive ${a.id}: the key inside does not match its id`);
  return key;
}

/** A new archive key pair: the public half goes in HUB_KEY_ARCHIVE_PUBLIC, the private half offline only. */
export async function archivePair(): Promise<{ publicKey: string; privateKey: string }> {
  const k = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    publicKey: b64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))),
    privateKey: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey))),
  };
}

/** GET /v1/admin/key-id and POST /v1/admin/keyring (MOGA only); null for any other request. */
export async function keyringRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (u.pathname !== '/v1/admin/key-id' && u.pathname !== '/v1/admin/keyring') return null;
  const who = await whoIs(req, env);
  if (!who?.admin) return fail(403, 'only MOGA changes the Hub key');
  const r2 = env.BLOBS as ReturnType<typeof sealedR2>;
  if (u.pathname === '/v1/admin/key-id') {
    if (req.method !== 'GET') return fail(405, 'method not allowed');
    if (!r2.keysKnown) return json({ now: null, opens: [] }, 200, 'no-store');
    const k = await r2.keysKnown();
    return json({ now: k.now, opens: k.ids }, 200, 'no-store');
  }
  if (req.method !== 'POST') return fail(405, 'method not allowed');
  if (!env.HUB_KEY_ARCHIVE_PUBLIC) return fail(409, 'set HUB_KEY_ARCHIVE_PUBLIC first: a key is archived before it is used');
  const body = (await req.json().catch(() => ({}))) as { next?: string };
  let next: string;
  try {
    next = checkKey(body.next)!;
    if (!next) throw new Error('next: the new key');
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const known: { now: string | null; ids: string[]; keys: string[] } = r2.keysKnown ? await r2.keysKnown() : { now: null, ids: [], keys: [] };
  const id = await keyId(next);
  if (known.ids.includes(id)) return fail(409, `key ${id} was used before: make a new one`);
  // the Hub's bucket as it is: the keyring and the archive are sealed their own way, not with the key in use
  const raw = r2.bucket ?? env.BLOBS;
  const ring = await sealRing(next, known.keys);
  const kept = await archive(next, env.HUB_KEY_ARCHIVE_PUBLIC);
  await raw.put(ringAt(id), te.encode(ring), { httpMetadata: { contentType: 'application/json' } });
  await raw.put(archiveAt(id), te.encode(JSON.stringify(kept)), { httpMetadata: { contentType: 'application/json' } });
  // read back before anyone sets the key: what is not there is not relied on
  const back = await raw.get(ringAt(id));
  const backArchive = await raw.get(archiveAt(id));
  if (!back || !backArchive) return fail(500, 'the keyring or the archive did not read back');
  await audit(env, who, 'keyring', id, { from: known.now, carries: known.ids });
  return json({ next: id, from: known.now, carries: known.ids }, 200, 'no-store');
}
