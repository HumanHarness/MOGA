// End-to-end encryption of a project's files on MOGA Hub (docs/decisions/sync.md#e2ee): a project whose moga.json says
// `e2ee` sends its media (live sync) and every file but moga.json (cloud saves) to the Hub sealed, so neither the Hub nor
// anyone who runs it can read them. The key never leaves the person's devices.
//
//   account key   32 random bytes, kept on each device in the MOGA home (e2ee.json, mode 600), never sent anywhere.
//                 Its recovery code is the key itself, written in Crockford base32 with a checksum: a new device takes
//                 it with e2ee_unlock. Lose every device and the code, and the sealed files are lost: MOGA cannot open them.
//   project key   HMAC(account key, salt): the salt is random per project, in moga.json `e2ee` beside the account key's
//                 fingerprint, so every copy of the project knows which key opens it.
//   chunk         each piece of a file (CHUNK bytes, the last shorter) is AES-256-GCM under its own key, HMAC(project
//                 key, file sha256 and the piece's index), with a zero nonce: one key only ever seals one plaintext, so
//                 the same file in the same project seals to the same bytes and is sent once, while the same file in
//                 another project, or another person's, seals to other bytes (the Hub cannot tell who holds a file).
//                 A sealed piece is SEAL_OVERHEAD bytes longer (the GCM tag) and is named on the Hub by the sha256 of
//                 its sealed bytes, which the Hub checks as it checks any chunk.
//
// A file's pointer (its size, the sha256 of its plain bytes, its chunks) says nothing of sealing: a copy fetching it
// takes the chunks as they come when their bytes hash to the file's sha256 (sent before the project was sealed),
// and otherwise opens them with the project key, the GCM tag rejecting anything else. The sha256 of the plain bytes
// stays on the Hub with the pointer until the documents are sealed too (sync.md#e2ee, later).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** How many bytes sealing adds to each chunk (the AES-GCM tag). */
export const SEAL_OVERHEAD = 16;
/** A project's sealing, as this device holds it: id names the key (fingerprint.salt), key seals and opens its chunks. */
export type Seal = { id: string; key: Uint8Array };
/** What moga.json says of a sealed project: the account key's fingerprint and the project's salt. */
export type E2ee = { key: string; salt: string };

const LABEL = 'moga/e2ee/v1';
const hmac = (key: Uint8Array, ...parts: string[]) => new Uint8Array(crypto.createHmac('sha256', key).update(parts.join('\0')).digest());
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

/** The account key's fingerprint: 16 hex digits naming it in moga.json and in what e2ee answers (not the key). */
export const fingerprint = (secret: Uint8Array) => hex(hmac(secret, LABEL, 'fingerprint')).slice(0, 16);

// ——— the account key on this device ———

const keyFile = () => path.join(home(), 'e2ee.json');
type KeyFile = { format: 1; secret: string; created: string };

/** This device's account key, or null when it has none (e2ee_setup makes one, e2ee_unlock brings one). */
export function deviceKey(): Uint8Array | null {
  try {
    const f = JSON.parse(fs.readFileSync(keyFile(), 'utf8')) as KeyFile;
    const b = Buffer.from(f.secret, 'base64url');
    return b.length === 32 ? new Uint8Array(b) : null;
  } catch {
    return null;
  }
}
export function saveDeviceKey(secret: Uint8Array) {
  if (secret.length !== 32) throw new Error('an account key is 32 bytes');
  fs.mkdirSync(home(), { recursive: true });
  const f: KeyFile = { format: 1, secret: Buffer.from(secret).toString('base64url'), created: new Date().toISOString() };
  writeFileAtomic(keyFile(), JSON.stringify(f, null, 2), { mode: 0o600 });
  for (const fn of keySaved) fn();
}
/** Who hears that this process put a key on the device (e2ee_setup, e2ee_unlock): live sync's copies holding media for it
 * (live-sealed.ts KeyWait). A key put there by another process is found at their next retry. */
export const keySaved = new Set<() => void>();
export const newAccountKey = () => new Uint8Array(crypto.randomBytes(32));

// ——— the recovery code: the key in Crockford base32, two checksum bytes after it, in groups of five ———

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const check = (secret: Uint8Array) => new Uint8Array(crypto.createHash('sha256').update(secret).digest()).subarray(0, 2);

export function recoveryCode(secret: Uint8Array): string {
  const bytes = new Uint8Array([...secret, ...check(secret)]);
  let bits = 0;
  let acc = 0;
  let out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += B32[(acc << (5 - bits)) & 31];
  return out.match(/.{1,5}/g)!.join('-');
}

/** The account key a recovery code writes; throws when it is mistyped (its checksum does not match). */
export function fromRecoveryCode(code: string): Uint8Array {
  const clean = code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  const bytes: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error(`the recovery code has a letter it never uses: "${ch}"`);
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bytes.push((acc >> (bits - 8)) & 255);
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  }
  if (bytes.length !== 34) throw new Error('a recovery code is 55 letters and digits (11 groups of 5)');
  const secret = new Uint8Array(bytes.slice(0, 32));
  const sum = check(secret);
  if (sum[0] !== bytes[32] || sum[1] !== bytes[33]) throw new Error('the recovery code is mistyped (its checksum does not match)');
  return secret;
}

// ——— a project's sealing ———

/** What a project's moga.json says of sealing, or undefined when it is not sealed. */
export function projectE2ee(dir: string): E2ee | undefined {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as { e2ee?: Partial<E2ee> };
    const e = c.e2ee;
    return e && typeof e.key === 'string' && typeof e.salt === 'string' ? { key: e.key, salt: e.salt } : undefined;
  } catch {
    return undefined;
  }
}

/** The id of a project's sealing (Seal id): what a cached chunk list says it was named under. */
export const sealId = (e: E2ee) => `${e.key}.${e.salt}`;

export function sealWith(secret: Uint8Array, e: E2ee): Seal {
  return { id: sealId(e), key: hmac(secret, LABEL, 'project', e.salt) };
}

/** The sealing of the project in dir: null when it is not sealed; throws when it is and this device cannot seal or open
 * its files (no account key here, or another one), since sending them plain would undo what the project asked for. */
export function sealOf(dir: string): Seal | null {
  const e = projectE2ee(dir);
  if (!e) return null;
  const secret = deviceKey();
  if (!secret) throw new Error('this project is end-to-end encrypted and this device has no key for it: enter the recovery code with e2ee_unlock');
  if (fingerprint(secret) !== e.key)
    throw new Error(
      `this project is end-to-end encrypted with another key (${e.key}) than this device's (${fingerprint(secret)}): enter its recovery code with e2ee_unlock`,
    );
  return sealWith(secret, e);
}

/** sealOf, or null when this device cannot open the project's files (reading what comes in: a file that is sealed then
 * says so as it arrives, openFile). */
export function trySealOf(dir: string): Seal | null {
  try {
    return sealOf(dir);
  } catch {
    return null;
  }
}

const IV = new Uint8Array(12);
const chunkKey = (seal: Seal, sha256: string, index: number) => hmac(seal.key, LABEL, 'chunk', sha256.replace(/^sha256-/, ''), String(index));
const aad = (sha256: string, index: number) => Buffer.from(`${LABEL}\0${sha256.replace(/^sha256-/, '')}\0${index}`);

/** The index-th piece of the file whose plain bytes hash to sha256, sealed. */
export function sealChunk(seal: Seal, sha256: string, index: number, plain: Uint8Array): Uint8Array {
  const c = crypto.createCipheriv('aes-256-gcm', chunkKey(seal, sha256, index), IV);
  c.setAAD(aad(sha256, index));
  return new Uint8Array(Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]));
}

/** A sealed piece opened; throws when it was not sealed by this key for this place in this file. */
export function openChunk(seal: Seal, sha256: string, index: number, sealed: Uint8Array): Uint8Array {
  if (sealed.length < SEAL_OVERHEAD) throw new Error('a sealed chunk is shorter than its tag');
  const d = crypto.createDecipheriv('aes-256-gcm', chunkKey(seal, sha256, index), IV);
  d.setAAD(aad(sha256, index));
  d.setAuthTag(sealed.subarray(sealed.length - SEAL_OVERHEAD));
  return new Uint8Array(Buffer.concat([d.update(sealed.subarray(0, sealed.length - SEAL_OVERHEAD)), d.final()]));
}

/** A file's bytes from its chunks as the Hub sent them: as they came when they hash to the file's sha256 (sent before
 * the project was sealed), else opened with seal. Throws when neither gives the file. */
export function openFile(parts: Uint8Array[], f: { size: number; sha256: string }, seal: Seal | null | undefined, rel: string): Uint8Array {
  const plain = Buffer.concat(parts);
  const sum = (b: Uint8Array) => 'sha256-' + crypto.createHash('sha256').update(b).digest('hex');
  if (plain.length === f.size && sum(plain) === f.sha256) return plain;
  if (seal && plain.length === f.size + parts.length * SEAL_OVERHEAD) {
    let opened: Uint8Array;
    try {
      opened = Buffer.concat(parts.map((p, i) => openChunk(seal, f.sha256, i, p)));
    } catch {
      throw new Error(`${rel} is end-to-end encrypted with a key this device does not have`);
    }
    if (opened.length === f.size && sum(opened) === f.sha256) return opened;
  }
  if (!seal && plain.length === f.size + parts.length * SEAL_OVERHEAD)
    throw new Error(`${rel} is end-to-end encrypted and this device has no key for it: enter the recovery code with e2ee_unlock`);
  throw new Error(`${rel} did not arrive whole; open it again`);
}
