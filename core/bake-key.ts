// What a baked stretch of film was baked from (runtime/baked.ts): the composition's document, the documents of the
// compositions nested in it, its tokens and the theme. Any edit changes the key, and the baked stretch is left unused
// until it is baked again. (A media file changed in place does not: the stage server's frame keys know file stamps,
// the page does not.) FNV-1a twice over, 16 hex digits: a fingerprint, not a secret.
import type { Compiled } from './types.ts';

export function bakeKey(c: Compiled, theme: string): string {
  const nested = Object.keys(c.nested ?? {})
    .sort()
    .map((k) => [k, c.nested![k]!.doc]);
  const s = JSON.stringify([c.doc, c.tokens, theme, nested]);
  let a = 0x811c9dc5,
    b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x5bd1e995);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
