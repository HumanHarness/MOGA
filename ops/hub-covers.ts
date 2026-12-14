// What MOGA sends of a published package besides the package itself (DP14): its chosen cover, each item's cover, a
// media item's sound, frames and measurements, and a thumbnail of every cover (ops/thumb.ts), which a card shows instead
// of the 1920×1080 picture. Outside the package's hash, so they can come after it, and again.
import { readAny } from './package-format.ts';
import type { MediaInfo } from './media-meta.ts';
import { placeholderOf } from './placeholder.ts';
import { THUMB_WIDTH, thumbFile, thumbOf } from './thumb.ts';
import { authed, call, enc, owner, publish, type Published } from './hub.ts';

/** Makes a cover's thumbnail (ops/thumb.ts) and sends it to `p`; true when the Hub kept it. Never fails what it follows:
 * a cover it cannot read, or a Hub from before thumbnails, leaves the card showing the cover itself. */
export async function sendThumb(p: string, method: 'PUT' | 'POST', cover: Uint8Array): Promise<boolean> {
  try {
    const thumb = await thumbOf(cover);
    await call(p, { method, body: thumb as unknown as BodyInit, headers: { ...authed(), 'content-type': 'image/webp' } });
    return true;
  } catch {
    return false;
  }
}

/** Publishes a packed package (ops/hub.ts publish), then the thumbnail of each cover packed in it. */
export async function publishWithThumbs(bytes: Uint8Array, o: Parameters<typeof publish>[1] = {}): Promise<Published> {
  const r = await publish(bytes, o);
  await sendPackedThumbs(r.hash, bytes);
  return r;
}

/** Sends the thumbnail of each cover packed in a published package (`bytes`, as sent). */
export async function sendPackedThumbs(hash: string, bytes: Uint8Array): Promise<void> {
  for (const [file, b] of Object.entries(readAny(bytes).previews)) await sendThumb(`/v1/previews/${hash}/${thumbFile(file.replace(/\.png$/, ''))}`, 'PUT', b);
}

const placeholderHeader = async (image: Uint8Array): Promise<Record<string, string>> => {
  const p = await placeholderOf(image);
  return p ? { 'x-moga-placeholder': p } : {};
};

/** Sets the cover shown on one of your packages' cards (a PNG, JPEG or WebP, 16:9 looks best, up to 2 MB), or null to
 * go back to the covers packed with each version. */
export async function setCover(name: string, image: Uint8Array | null): Promise<{ name: string; cover: string | null }> {
  const headers = owner(image ? 'setting a cover' : 'resetting a cover');
  if (!image) return call(`/v1/packages/${enc(name)}/cover`, { method: 'DELETE', headers });
  const r = await call<{ name: string; cover: string | null }>(`/v1/packages/${enc(name)}/cover`, {
    method: 'POST',
    body: image as unknown as BodyInit,
    headers: { ...headers, 'content-type': 'application/octet-stream', ...(await placeholderHeader(image)) },
  });
  // its thumbnail is named after it: <cover without its type>.640.webp
  const key = r.cover && /\/v1\/(covers\/.+)\.[a-z]+$/.exec(r.cover)?.[1];
  if (key) await sendThumb(`/v1/${key}.${THUMB_WIDTH}.webp`, 'PUT', image);
  return r;
}

/** Sets the cover of one item a published version holds (a component's frame, a colour look on a chart): a PNG, shown
 * on the item's own card. The package's publisher (or MOGA) only. */
export async function setItemCover(hash: string, kind: string, name: string, theme: 'light' | 'dark', png: Uint8Array) {
  const at = `/v1/items/${hash}/${kind}/${encodeURIComponent(name)}`;
  const r = await call<{ package: string; version: string; previews?: Record<string, string> }>(`${at}/${theme}.png`, {
    method: 'POST',
    body: png as unknown as BodyInit,
    headers: { ...owner("setting an item's cover"), 'content-type': 'image/png', ...(await placeholderHeader(png)) },
  });
  // then its thumbnail, which a card shows instead
  await sendThumb(`${at}/${thumbFile(theme)}`, 'POST', png);
  return r;
}

/** A media item's previews the Hub keeps beside a published version (outside its hash): the sound to hear before
 * importing (audio, an .m4a) or a video's frames side by side to scrub (sprite, a JPEG). Its publisher (or MOGA) only. */
export function setItemMedia(hash: string, name: string, which: 'audio' | 'sprite', bytes: Uint8Array) {
  const file = which === 'audio' ? 'preview.m4a' : 'sprite.jpg';
  return call<{ package: string; version: string }>(`/v1/items/${hash}/media/${encodeURIComponent(name)}/${file}`, {
    method: 'POST',
    body: bytes as unknown as BodyInit,
    headers: { ...owner("setting a media item's preview"), 'content-type': which === 'audio' ? 'audio/mp4' : 'image/jpeg' },
  });
}

/** Says what a media item of a published version is, measured from its file (duration, size, frame rate, waveform),
 * for media published before packing measured them. Its publisher (or MOGA) only. */
export function setItemInfo(hash: string, name: string, info: MediaInfo) {
  return call<{ package: string; version: string; media?: MediaInfo }>(`/v1/items/${hash}/media/${encodeURIComponent(name)}/info`, {
    method: 'POST',
    body: JSON.stringify(info),
    headers: { ...owner("setting a media item's info"), 'content-type': 'application/json' },
  });
}

/** Sets the covers ops/item-covers.ts made for a published version's items: how many. */
export async function setItemCovers(hash: string, covers: { kind: string; name: string; theme: 'light' | 'dark'; png: Uint8Array }[]): Promise<number> {
  for (const c of covers) await setItemCover(hash, c.kind, c.name, c.theme, c.png);
  return covers.length;
}
