// Finding files to bring in, and sending large ones (FR1): find_media looks on this computer; the Studio sends a file a
// few MB at a time (upload_part), so the person sees its bytes go in and no request holds a whole video as text, then
// import_file (upload=<id>) takes the whole file. Part of the operation registry (DP6): ops/registry.ts lists these in
// OPERATIONS at their place.
import { sourceUses } from './source-uses.ts';
import os from 'node:os';
import { rpcOperation, type Operation } from '../operation.ts';
import { findMedia, listMedia } from '../references.ts';
import { colourAt, idOf, MEDIA_REF, pathOf, setColour } from '../media-ids.ts';
import { mediaTypeOf } from '../media-meta.ts';
import { interpretation, INTERPRETATION_IDS } from '../../core/colour-interpretations.ts';
import { reportTo } from '../download.ts';
import { fetchLater, kindOf, mediaLater } from '../media-later.ts';
import { mediaStates } from '../media-state.ts';
import { liveBring, liveMedia } from '../live-sync.ts';
import { mediaUsed } from '../media-used.ts';
import { TSX_OPERATIONS } from './tsx.ts';
import { CAMERA_OPERATIONS } from './tsx-camera.ts';
import { CAMERA_MOVE_OPERATIONS } from './tsx-camera-moves.ts';
import { SPEED_OPERATIONS } from './tsx-speed.ts';

/** The library's rows for compositions written in TSX (browse). */
export { tsxRows } from './tsx.ts';

/** Files sent in parts, until import_file takes them. */
const uploads = new Map<string, { parts: Buffer[]; bytes: number; at: number }>();
/** An upload nobody finished is dropped after this long. */
const UPLOAD_TTL = 10 * 60 * 1000;

/** A file sent in parts, whole, taken out of what is waiting. */
export function takeUpload(id: string, name?: string): Buffer {
  const u = uploads.get(id);
  if (!u) throw new Error(`no upload ${id}: send it with upload_part first`);
  if (!name) throw new Error('name the file sent in parts (name)');
  uploads.delete(id);
  return Buffer.concat(u.parts);
}

export const FILE_OPERATIONS: Operation[] = [
  rpcOperation('list_media', {
    fr: 'FR1',
    description:
      "Pictures, sounds and subtitle files under media/ (videos are search kind reference): path in the project (media/…), id (an element's src, a message or a note names it as media:<id>, which holds when the file moves), name, kind and size in bytes. These are what a person @-mentions by name in the Studio.",
    run: (ctx) =>
      listMedia(ctx.project.dir).map((m) => {
        const colour = colourAt(ctx.project.dir, m.path);
        return { ...m, id: idOf(ctx.project.dir, m.path), ...(colour ? { colour } : {}) };
      }),
  }),
  {
    name: 'interpret_media',
    mutates: true,
    fr: 'FR1',
    description: `Say what a video or picture was recorded in when its file does not say: a camera's Log curve and gamut (colour: ${INTERPRETATION_IDS.join(', ')}), as an editor's "interpret footage" does. Camera Log footage is tagged as plain BT.709 or not at all, so it draws flat and grey until it is interpreted; then every preview, render and export decodes it from the camera's codes into the film's colour, and a <Grade> or the maker's LUT works on its whole range. colour null goes by the file's own tags again. Kept with the file's id in library/media.json (a linked video too), so it follows the file when it moves. Returns the file, its path and its interpretation.`,
    input: {
      type: 'object',
      required: ['media', 'colour'],
      properties: {
        media: { type: 'string', description: "The file: media:<id>, its path under media/, or a linked video's path" },
        colour: { type: ['string', 'null'], enum: [...INTERPRETATION_IDS, null], description: 'A colour interpretation, or null for its own tags' },
      },
    },
    positional: ['media', 'colour'],
    run: (ctx, i) => {
      const ref = String(i.media);
      const id = MEDIA_REF.exec(ref)?.[1] ?? idOf(ctx.project.dir, ref.replace(/^media:/, ''));
      const at = id ? pathOf(ctx.project.dir, id) : undefined;
      if (!id || !at) throw new Error(`${ref} is not a file of this project (search kind media or reference lists them)`);
      const type = mediaTypeOf(at);
      if (type !== 'video' && type !== 'image') throw new Error(`${at} is not a video or a picture: only they are recorded in a colour`);
      const colour = i.colour === null || i.colour === undefined ? null : String(i.colour);
      const it = colour === null ? undefined : interpretation(colour);
      if (colour !== null && !it) throw new Error(`no colour interpretation ${colour}: one of ${INTERPRETATION_IDS.join(', ')}`);
      setColour(ctx.project.dir, id, colour);
      return { media: `media:${id}`, path: at, colour, ...(it ? { name: `${it.maker} ${it.name}` } : {}) };
    },
  },
  {
    name: 'find_media',
    fr: 'FR1',
    description:
      'Look for footage, pictures, music or voice files on this computer, to bring in with import_file (path). Searches a folder (default: the home folder) and its subfolders, newest first; query keeps files whose name or folder holds every word; kind keeps one kind. Each result has its absolute path, size in bytes, when it changed, and for videos and sounds their length in seconds, for videos and pictures their width and height.',
    input: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Absolute path of the folder to search (default: the home folder)' },
        query: { type: 'string', description: 'Words the file name or its folders must contain, e.g. "beach drone"' },
        kind: { type: 'string', enum: ['video', 'image', 'audio', 'subtitle'] },
        limit: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
      },
    },
    positional: ['query'],
    run: (_ctx, i) => findMedia(i.dir || os.homedir(), { query: i.query, kind: i.kind, limit: i.limit }),
  },
  rpcOperation('fetch_media', {
    writes: true,
    openWorld: true,
    fr: 'FR1',
    description:
      'The media files still to come into this project (one opened from the web: open_pack url, cloud_open later; or, in the web version, a live-synced file left in the cloud, brought with path): with list, each with path and size, downloading nothing; else downloads them (only path, when given) one after another, each resumed, retried and checked, listed in downloads as later:<path> while it comes. Answers what came in (kind, name, path). Until a file is in, the elements that show it are blank.',
    positional: ['path'],
    run: async (ctx, i) => {
      // a file live sync left in the cloud (the web version keeps another device's media there until it needs them)
      const rel = i.path?.replace(/^\//, '');
      if (!i.list && rel && liveMedia(ctx.project.dir).away?.[rel] !== undefined)
        return (await liveBring(ctx.project.dir, rel)) ? [{ kind: kindOf(rel), name: rel.split('/').pop()!, path: rel }] : [];
      return i.list
        ? mediaLater(ctx.project.dir).map((x) => ({ path: x.path, size: x.size, kind: kindOf(x.path) }))
        : fetchLater(ctx.project.dir, { only: i.path, ...reportTo(ctx) }).then((got) => (got.length && ctx.onChange?.({ op: 'fetch_media', input: i }), got));
    },
  }),
  rpcOperation('source_uses', {
    fr: 'FR1',
    description:
      'List each placement of one media file by composition and element. Includes literal TSX sources with their node when applicable. Skips unreadable compositions.',
    positional: ['path'],
    run: (ctx, i) => sourceUses(ctx.project, i.path),
  }),
  rpcOperation('media_state', {
    fr: 'FR1',
    description:
      'Where media files stand, and whether the preview can show them now: each with path, kind, phase (ready: in the project; coming: still to come from the web it was opened from; downloading: on its way, received of size bytes; failed: its last download failed, with error, and fetch_media tries again; elsewhere: its bytes are only on another device, with only {from: that device, why: over-quota (the cloud space was full; need: the bytes short), kept (kept off the cloud) or paused}, and it goes up by itself once it can; missing: named by an element but not in the project, not coming and on no other device) and preview (plays: drawn now; waits: drawn once it arrives; none: failed, elsewhere, missing, or a format MOGA does not read). composition or asset: the media it uses (nested compositions and assets included); path: one file; nothing: every file still to come. Read-only.',
    positional: ['composition'],
    run: (ctx, i) => {
      const dir = ctx.project.dir;
      if (i.path) return mediaStates(dir, [i.path]);
      if (i.asset) return mediaStates(dir, mediaUsed(ctx.project, { asset: i.asset }));
      if (i.composition) return mediaStates(dir, mediaUsed(ctx.project, { composition: i.composition }));
      return mediaStates(dir);
    },
  }),
  rpcOperation('upload_part', {
    fr: 'FR1',
    description:
      'Send a large file in parts before import_file takes it, so the sender can show how far it has got: each part is the next bytes in base64 at offset (the bytes sent so far), under an id the sender picks; then import_file with upload=<id> and name brings the whole file in. Parts are kept in memory until then (an upload left for 10 minutes is dropped). Returns { upload, bytes } (bytes received so far).',
    run: (_ctx, i) => {
      const now = Date.now();
      for (const [id, u] of uploads) if (now - u.at > UPLOAD_TTL) uploads.delete(id);
      const u = uploads.get(i.upload) ?? { parts: [], bytes: 0, at: now };
      if (i.offset !== u.bytes) throw new Error(`upload ${i.upload} has ${u.bytes} bytes; this part starts at ${i.offset}`);
      const part = Buffer.from(i.data, 'base64');
      u.parts.push(part);
      u.bytes += part.length;
      u.at = now;
      uploads.set(i.upload, u);
      return { upload: i.upload, bytes: u.bytes };
    },
  }),
  // compositions written in TSX, read and edited by their layers' nodes
  ...TSX_OPERATIONS,
  ...CAMERA_OPERATIONS,
  ...CAMERA_MOVE_OPERATIONS,
  ...SPEED_OPERATIONS,
];
