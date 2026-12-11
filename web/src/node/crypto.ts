// node:crypto in the browser (DP9): the hashes and random ids the operations use, synchronously.
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { gcm } from '@noble/ciphers/aes.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Buffer } from 'buffer';

const ALGS = { sha256, sha1 } as const;
export function createHash(alg: string) {
  const h = ALGS[alg as keyof typeof ALGS];
  if (!h) throw new Error(`hash ${alg} is not available in the browser`);
  const parts: Uint8Array[] = [];
  const api = {
    update(v: string | Uint8Array) {
      parts.push(typeof v === 'string' ? new TextEncoder().encode(v) : v);
      return api;
    },
    digest(enc?: string) {
      const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) all.set(p, (o += p.length) - p.length);
      const out = h(all);
      if (enc === 'hex') return bytesToHex(out);
      // base64 by btoa, not the buffer polyfill: its 6.x has no base64url ("Unknown encoding: base64url" on a Hub import)
      if (enc === 'base64' || enc === 'base64url') {
        const b64 = btoa(String.fromCharCode(...out));
        return enc === 'base64' ? b64 : b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      }
      return Buffer.from(out);
    },
  };
  return api;
}
const bytesOf = (v: string | Uint8Array) => (typeof v === 'string' ? new TextEncoder().encode(v) : v);
const joined = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) all.set(p, (o += p.length) - p.length);
  return all;
};

/** HMAC-SHA-256, as ops/seal.ts derives its keys. */
export function createHmac(alg: string, key: Uint8Array) {
  if (alg !== 'sha256') throw new Error(`hmac ${alg} is not available in the browser`);
  const parts: Uint8Array[] = [];
  const api = {
    update(v: string | Uint8Array) {
      parts.push(bytesOf(v));
      return api;
    },
    digest() {
      return Buffer.from(hmac(sha256, key, joined(parts)));
    },
  };
  return api;
}

/** AES-256-GCM, synchronously, as ops/seal.ts seals and opens a project's chunks: everything is sealed or opened at
 * final(), the shape Node's cipher has for the calls seal.ts makes. */
function gcmOf(alg: string, key: Uint8Array, iv: Uint8Array, decrypt: boolean) {
  if (alg !== 'aes-256-gcm') throw new Error(`cipher ${alg} is not available in the browser`);
  const parts: Uint8Array[] = [];
  let aad: Uint8Array | undefined;
  let tag: Uint8Array | undefined;
  return {
    setAAD(a: Uint8Array) {
      aad = a;
    },
    setAuthTag(t: Uint8Array) {
      tag = t;
    },
    getAuthTag: () => Buffer.from(tag!),
    update(v: Uint8Array) {
      parts.push(v);
      return Buffer.alloc(0);
    },
    final() {
      const c = gcm(key, iv, aad);
      if (decrypt) return Buffer.from(c.decrypt(joined([...parts, tag!])));
      const out = c.encrypt(joined(parts));
      tag = out.subarray(out.length - 16);
      return Buffer.from(out.subarray(0, out.length - 16));
    },
  };
}
export const createCipheriv = (alg: string, key: Uint8Array, iv: Uint8Array) => gcmOf(alg, key, iv, false);
export const createDecipheriv = (alg: string, key: Uint8Array, iv: Uint8Array) => gcmOf(alg, key, iv, true);

export const randomBytes = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
export const randomUUID = () => crypto.randomUUID();
export default { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, randomUUID };
