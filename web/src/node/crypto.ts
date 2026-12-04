// node:crypto in the browser (DP9): the hashes and random ids the operations use, synchronously.
import { sha256 } from '@noble/hashes/sha2.js';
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
export const randomBytes = (n: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
export const randomUUID = () => crypto.randomUUID();
export default { createHash, randomBytes, randomUUID };
