// Bytes as base64 and back, for the ways between two pages that only pass strings: the web version's preview and its
// Studio (runtime/app-fetch.ts, studio/features/stage-asks.ts), and the phone app and its engine page
// (web/src/engine.ts). Everything the preview reads goes through here, a frame of 2 to 4 MB every 33 ms while a kept
// film plays, so the browser does it whole: a script that takes the bytes one by one needs 60 to 150 ms for 3 MB, the
// browser's own `toBase64` and `fromBase64` about 1 ms.
// newer than TypeScript's own library: Chrome 140, Firefox 133, Safari 18.2
type Native = { toBase64?(): string };
type NativeFrom = { fromBase64?(s: string): Uint8Array<ArrayBuffer> };

export function toBase64(b: Uint8Array): string {
  const whole = (b as Native).toBase64;
  if (whole) return whole.call(b);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Throws for text that is not base64. */
export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const whole = (Uint8Array as NativeFrom).fromBase64;
  if (whole) return whole.call(Uint8Array, s);
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}
