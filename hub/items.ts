// The Hub's items (DP14): what each listed package holds, one by one, so the market lists a bundle's components,
// skills, rules, colour looks and tokens on their own and a person imports just one (hub_import items). Each version's
// items are worked out when it is published (ops/package-format.ts itemsOf, versions.items); a component package
// holds its one component, the whole package. A source package's components are layers (kind layer, listed only when
// asked for by that kind, so a MOGA from before layers never sees one), each imported with its whole package.
//
//   GET /v1/items?q=&kind=&type=&use=&media=&sort=&limit=&offset=
//                                                 in the order their packages rank (then by kind and name), each with
//                                                 its package's card; kind narrows it; words match the item's name,
//                                                 title or description, or its package's name or title
//                                                 (a component also carries its install and module URLs, registry.ts).
//                                                 With no kind, a media package's items only with media=1: a MOGA from
//                                                 before media packages cannot import one. type (image, video, audio)
//                                                 and use (music, sfx, …) narrow media items, a bundle's too
//   GET|POST /v1/items/<hash>/media/<name>/preview.m4a | sprite.jpg   a media item's sound to hear, a video's frames
//   GET  /v1/items/<hash>/<kind>/<name>/<light|dark>.png   one item's cover (a component's frame, a colour look on a chart)
//   POST /v1/items/<hash>/<kind>/<name>/<light|dark>.png   sets it: a PNG body up to 2 MB, x-moga-placeholder its
//                                                 ThumbHash; the package's publisher or MOGA. Outside the hash, as a
//                                                 package's covers are, so a version published before can get them
//   GET|POST /v1/items/<hash>/<kind>/<name>/<light|dark>.640.webp   that cover 640 pixels wide, as a card shows it
//                                                 (ops/thumb.ts): a WebP up to 256 KB, sent after the cover; a new
//                                                 cover drops it. Cached for good: thumbs' URLs name their content (?v=)
import { checkMediaInfo, MEDIA_EXTENSIONS, MEDIA_FILE_TYPES, MEDIA_USES, mediaTypeOf, type MediaInfo } from '../ops/media-meta.ts';
import { BUNDLE_KINDS, CHUNK, isMediaName, ITEM_KINDS, type PackageItem } from '../ops/package-format.ts';
import { itemUrl } from './registry.ts';
import { cors, fail, hexBytes, imageType, json, MAX_COVER, OWNER, type Env, type Who } from './base.ts';
import { MAX_THUMB, thumbFile } from '../ops/thumb-file.ts';
import { may } from './who.ts';
import { card, ORDER, rankedJoin, RANKINGS, RISING_FLOOR, type Ranking } from './listing.ts';

/** A media item's type in SQL: as its manifest says, else from its name's extension (a bundle's media packed before
 * media said what they are, or without ffmpeg), so the type filters find it. */
const TYPE_OF = `coalesce(json_extract(j.value, '$.media.type'), CASE ${Object.entries(MEDIA_EXTENSIONS)
  .map(([t, exts]) => `WHEN ${exts.map((e) => `lower(json_extract(j.value, '$.name')) LIKE '%.${e}'`).join(' OR ')} THEN '${t}'`)
  .join(' ')} END)`;

export async function items(env: Env, u: URL): Promise<Response> {
  const q = (u.searchParams.get('q') ?? '').trim().toLowerCase();
  const kind = u.searchParams.get('kind') ?? '';
  if (kind && !(ITEM_KINDS as readonly string[]).includes(kind)) return fail(400, `kind is one of ${ITEM_KINDS.join(', ')}`);
  const sort = (u.searchParams.get('sort') ?? 'updated') as Ranking;
  if (!RANKINGS.includes(sort)) return fail(400, `sort is one of ${RANKINGS.join(', ')}`);
  const type = u.searchParams.get('type') ?? '';
  if (type && !(MEDIA_FILE_TYPES as readonly string[]).includes(type)) return fail(400, `type is one of ${MEDIA_FILE_TYPES.join(', ')}`);
  const use = u.searchParams.get('use') ?? '';
  const uses = [...new Set(Object.values(MEDIA_USES).flat())] as string[];
  if (use && !uses.includes(use)) return fail(400, `use is one of ${uses.join(', ')}`);
  const media = u.searchParams.get('media') === '1' ? '1' : '';
  const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0);
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const r = rankedJoin(sort);
  const f = (k: string) => `lower(coalesce(json_extract(j.value, '$.${k}'), '')) LIKE ? ESCAPE '\\'`;
  const { results } = await env.DB.prepare(
    `SELECT p.*, v.hash, v.size, v.previews, v.placeholders, v.thumbs, v.manifest, ${OWNER}${r.cols}, j.value AS item
     FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest
     JOIN json_each(coalesce(v.items, '[]')) j
     LEFT JOIN users u ON u.id = p.owner
     ${r.join}
     WHERE p.latest IS NOT NULL AND p.listed = 1 AND p.visibility = 'public' AND (? = '' OR json_extract(j.value, '$.kind') = ?)
       AND (? != '' OR ? = '1' OR p.kind != 'media')
       AND (p.kind != 'source' OR ? = 'layer')
       AND (? = '' OR ${TYPE_OF} = ?) AND (? = '' OR json_extract(j.value, '$.media.use') = ?)
       AND (? = '' OR ${f('name')} OR ${f('title')} OR ${f('description')} OR ${f('tags')} OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.title) LIKE ? ESCAPE '\\')
       ${sort === 'rising' ? 'AND coalesce(d.recent, 0) >= ? AND coalesce(d.recent, 0) > coalesce(d.earlier, 0)' : ''}
     ORDER BY ${ORDER[sort]}, p.name, j.key LIMIT ? OFFSET ?`,
  )
    .bind(
      ...r.binds,
      kind,
      kind,
      kind,
      media,
      kind,
      type,
      type,
      use,
      use,
      q,
      like,
      like,
      like,
      like,
      like,
      like,
      ...(sort === 'rising' ? [RISING_FLOOR] : []),
      limit,
      offset,
    )
    .all();
  return json({
    sort,
    items: results.map((row) => {
      const it = withType(JSON.parse(String(row.item)) as Item);
      // the whole package when it is this one component (its covers are the package's); otherwise one of a bundle's items
      const pkg = card(row, u.origin);
      // a layer package is imported whole too: its layer and what it reads
      const whole = row.kind === 'component' || row.kind === 'source';
      const own = itemOut(it as Item, String(row.hash), u.origin);
      // a component installs and imports outside MOGA too (registry.ts): its shadcn item and its ES module
      const outside =
        it.kind === 'component'
          ? {
              install: itemUrl(u.origin, String(row.name), String(row.kind), it.name),
              module: itemUrl(u.origin, String(row.name), String(row.kind), it.name)
                .replace('/r/', '/m/')
                .replace(/\.json$/, '.js'),
            }
          : {};
      return {
        ...own,
        ...(whole && !own.previews ? { previews: pkg.previews, ...(pkg.thumbs ? { thumbs: pkg.thumbs } : {}) } : {}),
        ...outside,
        whole,
        package: pkg,
      };
    }),
  });
}

/** An item as versions.items keeps it: with its covers' placeholders and thumbnails (each theme's ?v=). */
type Item = PackageItem & { placeholders?: Record<string, string>; thumbs?: Record<string, string> };

/** A media item says at least what type of file it is: its manifest's, else its name's. */
export const withType = (it: Item): Item => {
  if (it.kind !== 'media' || it.media?.type) return it;
  const type = mediaTypeOf(it.name);
  return type ? { ...it, media: { ...it.media, type } } : it;
};

/** An item as the Hub shows it: its covers, a media item's sound and frames as addresses (none when it has none),
 * the covers' placeholders beside them. */
export function itemOut(item: Item, hash: string, origin: string) {
  const it = withType(item);
  const { previews, placeholders, thumbs, audio, sprite, ...rest } = it;
  const at = (file: string) => `${origin}/v1/items/${hash}/${it.kind}/${encodeURIComponent(it.name)}/${file}`;
  return {
    ...rest,
    ...(previews?.length ? { previews: Object.fromEntries(previews.map((t) => [t, at(`${t}.png`)])) } : {}),
    ...(placeholders && Object.keys(placeholders).length ? { placeholders } : {}),
    // the covers 640 pixels wide as WebP, for a card; none for one published before them
    ...(thumbs && Object.keys(thumbs).length
      ? { thumbs: Object.fromEntries(Object.entries(thumbs).map(([t, v]) => [t, `${at(thumbFile(t))}?v=${v}`])) as { light?: string; dark?: string } }
      : {}),
    ...(audio ? { audio: at(PREVIEW_FILES.audio) } : {}),
    ...(sprite ? { sprite: at(PREVIEW_FILES.sprite) } : {}),
    // the file itself, whole, for use outside MOGA
    ...(it.kind === 'media' ? { file: at('file') } : {}),
  };
}

/** A media item's previews, by what each is, and the file it is kept as. */
const PREVIEW_FILES = { audio: 'preview.m4a', sprite: 'sprite.jpg' } as const;
/** A sound to hear or a strip of frames is small: at most this. */
export const MAX_MEDIA_PREVIEW = 512 * 1024;
type PreviewFile = 'light.png' | 'dark.png' | 'light.640.webp' | 'dark.640.webp' | (typeof PREVIEW_FILES)[keyof typeof PREVIEW_FILES];
const TYPES: Record<PreviewFile, string> = {
  'light.png': 'image/png',
  'dark.png': 'image/png',
  'light.640.webp': 'image/webp',
  'dark.640.webp': 'image/webp',
  'preview.m4a': 'audio/mp4',
  'sprite.jpg': 'image/jpeg',
};

/** /v1/items/<hash>/<kind>/<name>/<light|dark>.png, or a media item's preview.m4a or sprite.jpg, parsed; null for
 * anything else. A media item's name is its path under media/ (sfx/whoosh/whoosh-fast-01.ogg). */
export function itemPreviewPath(pathname: string): { hash: string; kind: string; name: string; file: PreviewFile } | null {
  const m = /^\/v1\/items\/(sha256-[0-9a-f]{64})\/([a-z]+)\/([^/]+)\/(light\.png|dark\.png|light\.640\.webp|dark\.640\.webp|preview\.m4a|sprite\.jpg)$/.exec(
    pathname,
  );
  if (!m) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[3]);
  } catch {
    return null;
  }
  const file = m[4] as PreviewFile;
  if (!(BUNDLE_KINDS as readonly string[]).includes(m[2])) return null;
  if (m[2] === 'media' ? !isMediaName(name) : !/^[\w.-]{1,100}$/.test(name)) return null;
  if (m[2] !== 'media' && file !== 'light.png' && file !== 'dark.png' && !file.endsWith('.webp')) return null;
  return { hash: m[1], kind: m[2], name, file };
}

const previewKey = (p: { hash: string; kind: string; name: string; file: string }) => `previews/${p.hash}/items/${p.kind}/${p.name}/${p.file}`;

export async function itemPreview(env: Env, req: Request, p: NonNullable<ReturnType<typeof itemPreviewPath>>): Promise<Response> {
  const o = await env.BLOBS.get(previewKey(p));
  if (!o) return fail(404, 'no such preview');
  const b = await o.arrayBuffer();
  // replaceable (outside the hash), so an hour, as a package's covers; a thumbnail's URL names its content (?v=), so for
  // good; a sound plays from where it is asked
  const cache = p.file.endsWith('.webp') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  const head = { 'content-type': TYPES[p.file], 'cache-control': cache, 'accept-ranges': 'bytes', ...cors };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    const from = range[1] ? Number(range[1]) : Math.max(0, b.byteLength - Number(range[2]));
    const to = range[1] && range[2] ? Math.min(Number(range[2]), b.byteLength - 1) : b.byteLength - 1;
    if (from > to || from >= b.byteLength) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${b.byteLength}`, ...cors } });
    return new Response(b.slice(from, to + 1), { status: 206, headers: { ...head, 'content-range': `bytes ${from}-${to}/${b.byteLength}` } });
  }
  return new Response(b, { headers: head });
}

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
/** An MPEG-4 file (an .m4a): its first box is ftyp. */
const isMp4 = (b: Uint8Array) => b.length > 8 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp';

/** Sets one item's cover, or a media item's sound to hear or video frames: only the package's publisher, or MOGA (a
 * backfill for packages published before). */
export async function setItemPreview(env: Env, req: Request, who: Who, p: NonNullable<ReturnType<typeof itemPreviewPath>>): Promise<Response> {
  const v = await env.DB.prepare(`SELECT v.name, v.version, v.items, p.owner FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? LIMIT 1`)
    .bind(p.hash)
    .first<{ name: string; version: string; items: string | null; owner: string | null }>();
  if (!v) return fail(404, `no package version ${p.hash}`);
  if (!may(who, String(v.owner))) return fail(403, `${v.name} belongs to someone else`);
  const list = JSON.parse(v.items ?? '[]') as Item[];
  const it = list.find((x) => x.kind === p.kind && x.name === p.name);
  if (!it) return fail(404, `${v.name}@${v.version} has no ${p.kind} ${p.name}`);
  const b = new Uint8Array(await req.arrayBuffer());
  if (p.file === 'preview.m4a' || p.file === 'sprite.jpg') {
    if (b.length > MAX_MEDIA_PREVIEW) return fail(413, `a media preview is at most ${MAX_MEDIA_PREVIEW / 1024} KB`);
    const type = withType(it).media?.type;
    if (p.file === 'preview.m4a' ? !isMp4(b) || type !== 'audio' : !JPEG.every((x, k) => b[k] === x) || type !== 'video')
      return fail(400, p.file === 'preview.m4a' ? "a sound's preview is an .m4a (AAC in MPEG-4)" : "a video's frames are one JPEG");
    await env.BLOBS.put(previewKey(p), b, { httpMetadata: { contentType: TYPES[p.file] } });
    if (p.file === 'preview.m4a') it.audio = true;
    else it.sprite = true;
  } else if (p.file.endsWith('.webp')) {
    const theme = p.file.split('.')[0]!;
    if (!it.previews?.includes(theme)) return fail(409, `${p.name} has no ${theme} cover`);
    if (b.length > MAX_THUMB || imageType(b) !== 'webp') return fail(400, `a thumbnail is a WebP of at most ${MAX_THUMB / 1024} KB`);
    await env.BLOBS.put(previewKey(p), b, { httpMetadata: { contentType: 'image/webp' } });
    it.thumbs = { ...it.thumbs, [theme]: (await hexBytes(b)).slice(0, 12) };
  } else {
    const theme = p.file.replace('.png', '');
    if (b.length > MAX_COVER) return fail(413, 'a cover is at most 2 MB');
    if (!PNG.every((x, k) => b[k] === x)) return fail(400, "an item's cover is a PNG");
    await env.BLOBS.put(previewKey(p), b, { httpMetadata: { contentType: 'image/png' } });
    it.previews = [...new Set([...(it.previews ?? []), theme])].sort().reverse();
    const ph = req.headers.get('x-moga-placeholder');
    const { [theme]: _, ...others } = it.placeholders ?? {};
    it.placeholders = ph && /^[A-Za-z0-9+/=]{1,200}$/.test(ph) ? { ...others, [theme]: ph } : others;
    if (!Object.keys(it.placeholders).length) delete it.placeholders;
    // its thumbnail was of the old cover: none until one of the new one comes
    if (it.thumbs) {
      const { [theme]: _old, ...rest } = it.thumbs;
      if (Object.keys(rest).length) it.thumbs = rest;
      else delete it.thumbs;
    }
  }
  // every version with this content holds the same items
  await env.DB.prepare(`UPDATE versions SET items = ? WHERE hash = ?`).bind(JSON.stringify(list), p.hash).run();
  return json({ package: v.name, version: v.version, ...itemOut(it, p.hash, new URL(req.url).origin) }, 200, 'no-store');
}

/** The items a new version holds, keeping the previews the Hub already has for each when an earlier version had the
 * same content: its title, description and media info are outside the hash and may have changed. */
export function refreshedItems(before: string | null, now: PackageItem[]): Item[] {
  const had = new Map((JSON.parse(before ?? '[]') as Item[]).map((it) => [`${it.kind}:${it.name}`, it]));
  return now.map((it) => {
    const old = had.get(`${it.kind}:${it.name}`);
    if (!old) return it;
    const { previews, placeholders, thumbs, audio, sprite } = old;
    return {
      ...it,
      ...(previews ? { previews } : {}),
      ...(placeholders ? { placeholders } : {}),
      ...(thumbs ? { thumbs } : {}),
      ...(audio ? { audio } : {}),
      ...(sprite ? { sprite } : {}),
    };
  });
}

/** The R2 keys of a version's item covers and media previews, to delete with it. */
export const itemPreviewKeys = (hash: string, items: string | null) =>
  (JSON.parse(items ?? '[]') as Item[]).flatMap((it) =>
    [
      ...(it.previews ?? []).flatMap((theme) => [`${theme}.png`, thumbFile(theme)]),
      ...(it.audio ? [PREVIEW_FILES.audio] : []),
      ...(it.sprite ? [PREVIEW_FILES.sprite] : []),
    ].map((file) => previewKey({ hash, kind: it.kind, name: it.name, file })),
  );

const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

/** /v1/items/<hash>/media/<name>/file: one media file of a listed version, whole, parsed; null for anything else. */
export function mediaFilePath(pathname: string): { hash: string; name: string } | null {
  const m = /^\/v1\/items\/(sha256-[0-9a-f]{64})\/media\/([^/]+)\/file$/.exec(pathname);
  if (!m) return null;
  try {
    const name = decodeURIComponent(m[2]);
    return isMediaName(name) ? { hash: m[1], name } : null;
  } catch {
    return null;
  }
}

/** One media file of a listed version, its pieces streamed one after another as the whole file, so an agent or a page
 * outside MOGA takes just that sound or picture. It counts a download of its package (count), unless it is only seen
 * or heard before importing (`?preview=1`, as the Studio's Marketplace asks) or a later part of a file already started.
 * It answers a byte range (`Range: bytes=a-b`, 206, `bytes=0-` included), which a video player asks for to start or seek: WebKit plays no
 * video from a server without. The pieces are CHUNK bytes each, the last one shorter, so a range reads only the
 * pieces it covers. */
export async function mediaFile(env: Env, req: Request, p: NonNullable<ReturnType<typeof mediaFilePath>>, count: (name: string) => void): Promise<Response> {
  const v = await env.DB.prepare(
    `SELECT v.name, v.manifest FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? AND v.state IN ('listed', 'pending') AND p.listed = 1 LIMIT 1`,
  )
    .bind(p.hash)
    .first<{ name: string; manifest: string }>();
  if (!v) return fail(404, 'no such package, or it is off the Hub');
  const m = JSON.parse(v.manifest) as { remote?: Record<string, { size: number; chunks: string[] }> };
  const r = m.remote?.[`media/${p.name}`];
  if (!r) return fail(404, `no media ${p.name} kept apart in this package (import it with MOGA)`);
  const file = p.name.split('/').pop()!;
  const head = {
    'content-type': MIME[p.name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream',
    'content-disposition': `inline; filename="${file.replace(/"/g, '')}"`,
    'cache-control': 'public, max-age=31536000, immutable',
    'accept-ranges': 'bytes',
    ...cors,
  };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  let from = 0;
  let to = r.size - 1;
  if (asked && (asked[1] || asked[2])) {
    from = asked[1] ? Number(asked[1]) : Math.max(0, r.size - Number(asked[2]));
    to = asked[1] && asked[2] ? Math.min(Number(asked[2]), r.size - 1) : r.size - 1;
    if (from > to || from >= r.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${r.size}`, ...cors } });
  }
  if (from === 0 && new URL(req.url).searchParams.get('preview') !== '1') count(v.name);
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      for (let k = Math.floor(from / CHUNK); k <= Math.floor(to / CHUNK) && k < r.chunks.length; k++) {
        const at = k * CHUNK;
        const offset = Math.max(0, from - at);
        const length = Math.min(CHUNK, to + 1 - at) - offset;
        const o = await env.BLOBS.get(`chunks/${r.chunks[k]!.slice(7)}`, { range: { offset, length } });
        if (!o) return c.error(new Error(`a piece of ${p.name} is missing`));
        c.enqueue(new Uint8Array(await o.arrayBuffer()));
      }
      c.close();
    },
  });
  // Any range asked for is answered 206, the whole file too (`bytes=0-`, a video player's first request): Chromium
  // takes a 200 to mean the server cannot seek, and its player then cannot be dragged.
  const part = !!asked || from !== 0 || to !== r.size - 1;
  return new Response(body, {
    status: part ? 206 : 200,
    headers: { ...head, 'content-length': String(to - from + 1), ...(part ? { 'content-range': `bytes ${from}-${to}/${r.size}` } : {}) },
  });
}

/** /v1/items/<hash>/media/<name>/info, parsed; null for anything else. */
export function mediaInfoPath(pathname: string): { hash: string; name: string } | null {
  const m = /^\/v1\/items\/(sha256-[0-9a-f]{64})\/media\/([^/]+)\/info$/.exec(pathname);
  if (!m) return null;
  try {
    const name = decodeURIComponent(m[2]);
    return isMediaName(name) ? { hash: m[1], name } : null;
  } catch {
    return null;
  }
}

/** Says what a media item of a published version is, measured from its file: its duration, size, frame rate and
 * waveform (and its use, when it has none), for media published before packing measured them. Outside the hash, as its
 * previews are; what its publisher said (use, loop, credit…) stays. Its publisher, or MOGA. */
export async function setItemInfo(env: Env, req: Request, who: Who, p: NonNullable<ReturnType<typeof mediaInfoPath>>): Promise<Response> {
  const v = await env.DB.prepare(`SELECT v.name, v.version, v.items, p.owner FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? LIMIT 1`)
    .bind(p.hash)
    .first<{ name: string; version: string; items: string | null; owner: string | null }>();
  if (!v) return fail(404, `no package version ${p.hash}`);
  if (!may(who, String(v.owner))) return fail(403, `${v.name} belongs to someone else`);
  const list = JSON.parse(v.items ?? '[]') as Item[];
  const it = list.find((x) => x.kind === 'media' && x.name === p.name);
  if (!it) return fail(404, `${v.name}@${v.version} has no media ${p.name}`);
  let given: MediaInfo;
  try {
    given = checkMediaInfo(p.name, await req.json());
  } catch (e) {
    return fail(400, (e as Error).message);
  }
  const { duration, width, height, fps, peaks, use } = given;
  const measured = Object.fromEntries(Object.entries({ duration, width, height, fps, peaks }).filter(([, x]) => x !== undefined));
  it.media = { ...withType(it).media!, ...measured, ...(it.media?.use || !use ? {} : { use }) };
  await env.DB.prepare(`UPDATE versions SET items = ? WHERE hash = ?`).bind(JSON.stringify(list), p.hash).run();
  return json({ package: v.name, version: v.version, ...itemOut(it, p.hash, new URL(req.url).origin) }, 200, 'no-store');
}
