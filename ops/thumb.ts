// A cover's thumbnail: the picture again, 640 pixels wide, as a WebP. A Hub card shows a cover about 330 pixels wide,
// so the 1920×1080 PNG a package packs costs it 8 MB of memory once decoded and 200–700 KB to fetch; its thumbnail
// costs a twelfth of the memory and about 15 KB. The publisher's MOGA makes it when it sends a cover (ops/hub.ts) and
// the Hub keeps it beside the cover; the Hub makes none itself, so it stays a light Worker
// (docs/decisions/hub.md#thumbnails).
import { stillOf } from './media-read.ts';
import { readPng, type Pixels } from './png-work.ts';
import { THUMB_WIDTH } from './thumb-file.ts';
import { encodeWebp } from './webp.ts';

export { MAX_THUMB, THUMB_WIDTH, thumbFile } from './thumb-file.ts';
export { shrink } from './png-work.ts';

/** libwebp's quality: a cover's text stays sharp at a card's size. */
export const THUMB_QUALITY = 80;

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** A picture's pixels, at most `width` wide: a PNG read by ops/png-work.ts; anything else read (already shrunk) by
 * ops/media-read.ts first. */
const pixelsOf = async (bytes: Uint8Array, width: number): Promise<Pixels> =>
  readPng(isPng(bytes) ? bytes : await stillOf({ bytes }, { width: THUMB_WIDTH, format: 'png' }), width);

/** A picture's thumbnail (PNG, JPEG, WebP…), `width` wide (a Hub card's, or a Studio card's: ops/covers.ts) and never
 * wider than it was. */
export async function thumbOf(bytes: Uint8Array, width: number = THUMB_WIDTH): Promise<Uint8Array> {
  const p = await pixelsOf(bytes, width);
  return encodeWebp(new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length), p.width, p.height, THUMB_QUALITY);
}
