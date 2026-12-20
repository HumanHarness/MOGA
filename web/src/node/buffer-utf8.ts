// The tab's Buffer (the `buffer` package Node's polyfills bring) reads and writes UTF-8 in JavaScript, a code point at a
// time: a 6 MB composition read as text took most of a second, and MOGA in the tab reads its files as text all the
// time (memfs's readFileSync(…, 'utf8'), JSON, TSX). The browser's own TextDecoder and TextEncoder do the same in
// native code. Only UTF-8 goes through them; every other encoding is the package's own.
import { Buffer } from 'buffer';

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const encoder = new TextEncoder();
const utf8 = (encoding: unknown) => encoding === undefined || (typeof encoding === 'string' && /^utf-?8$/i.test(encoding));

const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, encoding?: string, start?: number, end?: number) {
  if (!utf8(encoding)) return toString.call(this, encoding as BufferEncoding, start, end);
  // bounds as the package takes them (slowToString): clamped to the buffer, nothing when they cross
  const from = start === undefined || start < 0 ? 0 : start;
  const to = end === undefined || end > this.length ? this.length : end;
  return to <= from ? '' : decoder.decode(this.subarray(from, to));
};

const from = Buffer.from as (...a: unknown[]) => Buffer;
Buffer.from = function (value: unknown, encodingOrOffset?: unknown, length?: unknown) {
  if (typeof value === 'string' && utf8(encodingOrOffset)) {
    const bytes = encoder.encode(value);
    return from.call(Buffer, bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return from.call(Buffer, value, encodingOrOffset, length);
} as typeof Buffer.from;
