// Finding files to bring in, and sending large ones (FR1): find_media looks on this computer; the Studio sends a file a
// few MB at a time (upload_part), so the person sees its bytes go in and no request holds a whole video as text, then
// import_file (upload=<id>) takes the whole file. Part of the operation registry (DP6): ops/registry.ts lists these in
// OPERATIONS at their place.
import { attachedPicture } from '../attached-picture.ts';
import { cachedFrames } from '../engine-baked.ts';
import { sourceUses } from './source-uses.ts';
import os from 'node:os';
import path from 'node:path';
import { rpcOperation, type Operation } from '../operation.ts';
import { findMedia, listMedia } from '../references.ts';
import { colourAt, idOf, MEDIA_REF, pathOf, setColour, withColour } from '../media-ids.ts';
import { inputSpace } from '../project-colour.ts';
import { lookOf } from '../input-look.ts';
import { mediaTypeOf } from '../media-meta.ts';
import { CONFIG_SPACE, configSpaceOf, interpretation, INTERPRETATION_IDS, INTERPRETATIONS } from '../../core/colour-interpretations.ts';
import { looksLog, measure } from '../../core/log-hint.ts';
import { cameraMaker } from '../camera-metadata.ts';
import { codesOf } from '../media-read.ts';
import { reportTo } from '../download.ts';
import { fetchLater, kindOf, mediaLater } from '../media-later.ts';
import { mediaStates } from '../media-state.ts';
import { liveBring, liveMedia } from '../live-sync.ts';
import { mediaUsed } from '../media-used.ts';
import { TSX_OPERATIONS } from './tsx.ts';
import { CAMERA_OPERATIONS } from './tsx-camera.ts';
import { CAMERA_MOVE_OPERATIONS } from './tsx-camera-moves.ts';
import { SPEED_OPERATIONS } from './tsx-speed.ts';
import { COLOUR_CONFIG_OPERATIONS } from './colour-config.ts';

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

type Sent = { name?: string; data?: string; upload?: string; path?: string; attached?: boolean };
/** What an import brings in: the bytes of a file sent in parts, and for a picture attached to a message or a note its
 * smaller copy in place of the file given (ops/attached-picture.ts). */
export async function takeSent<T extends Sent>(dir: string, given: T): Promise<{ i: T; sent?: Uint8Array }> {
  const sent = given.upload ? takeUpload(given.upload, given.name) : undefined;
  const small = given.attached ? await attachedPicture(dir, given, sent) : null;
  if (!small) return { i: given, sent };
  return { i: { ...given, name: small.name, path: undefined, data: undefined, upload: small.name }, sent: small.bytes };
}

export const FILE_OPERATIONS: Operation[] = [
  rpcOperation('list_media', {
    fr: 'FR1',
    description:
      "Pictures, sounds and subtitle files under media/ (videos are search kind reference): path in the project (media/…), id (an element's src, a message or a note names it as media:<id>, which holds when the file moves), name, kind and size in bytes. These are what a person @-mentions by name in the Studio.",
    run: (ctx) => listMedia(ctx.project.dir).map((m) => ({ ...withColour(ctx.project.dir, m), id: idOf(ctx.project.dir, m.path) })),
  }),
  rpcOperation('interpret_media', {
    mutates: true,
    fr: 'FR1',
    description: `Say what a video or picture was recorded in when its file does not say, as an editor's "interpret footage" does: a camera's Log curve and gamut built into MOGA (colour: ${INTERPRETATION_IDS.join(', ')}), or, in a project with a colour configuration (set_project_colour), one of its colour spaces as ocio:<space> (its name, an alias or a role; inspect_colour_config lists them). Camera Log footage is tagged as plain BT.709 or not at all, so it draws flat and grey until it is interpreted; then previews, stills, renders and exports use it by default. A Video or Image layer may override it with logPreset (the same values), logEnabled and logStrength. The engine reads the footage once, from the camera's codes when the space is a camera's, into the film's colour, and a <Grade> or the maker's LUT works on its whole range. colour null goes by the file's own tags again. Kept with the file's id in library/media.json (a linked video too), so it follows the file when it moves. Returns the file, its path and its interpretation (name: the camera and curve, or the config's space).`,
    positional: ['media', 'colour'],
    run: async (ctx, i) => {
      const ref = String(i.media);
      const id = MEDIA_REF.exec(ref)?.[1] ?? idOf(ctx.project.dir, ref.replace(/^media:/, ''));
      const at = id ? pathOf(ctx.project.dir, id) : undefined;
      if (!id || !at) throw new Error(`${ref} is not a file of this project (search kind media or reference lists them)`);
      const type = mediaTypeOf(at);
      if (type !== 'video' && type !== 'image') throw new Error(`${at} is not a video or a picture: only they are recorded in a colour`);
      const asked = i.colour === null || i.colour === undefined ? null : String(i.colour);
      const space = configSpaceOf(asked ?? undefined);
      if (space !== undefined) {
        // the config's own name for it, checked before anything is written
        const name = await inputSpace(ctx.project, space);
        const colour = CONFIG_SPACE + name;
        setColour(ctx.project.dir, id, colour);
        return { media: `media:${id}`, path: at, colour, name };
      }
      const it = asked === null ? undefined : interpretation(asked);
      if (asked !== null && !it)
        throw new Error(
          `no colour interpretation ${asked}: one of ${INTERPRETATION_IDS.join(', ')}, or ocio:<space> for a space of the project's colour configuration`,
        );
      setColour(ctx.project.dir, id, asked);
      return { media: `media:${id}`, path: at, colour: asked, ...(it ? { name: `${it.maker} ${it.name}` } : {}) };
    },
  }),
  rpcOperation('colour_hint', {
    fr: 'FR1',
    description: `Whether a video looks like camera Log footage that its file does not name, for a person to choose its interpretation (interpret_media): a few frames read as code values, with lifted blacks, highlights under SDR white, flat colours and no flat graphics. Only a hint: the picture cannot tell one Log curve from another, nor Log from a flat grade, so this never sets an interpretation. Returns looksLog, why (what decided it), measured (black: the lowest 1 % of Y′ as code / 1023; white: the highest 1 %; chroma: 90 % of chroma's distance from neutral; flat: the largest share of samples on one code), colour (its interpretation now, if any), maker (the camera's maker when its metadata names one) and candidates (the colour interpretations, the maker's first). Read-only.`,
    positional: ['media'],
    run: async (ctx, i) => {
      const ref = String(i.media);
      const id = MEDIA_REF.exec(ref)?.[1] ?? idOf(ctx.project.dir, ref.replace(/^media:/, ''));
      const at = id ? pathOf(ctx.project.dir, id) : undefined;
      if (!id || !at) throw new Error(`${ref} is not a file of this project (search kind media or reference lists them)`);
      if (mediaTypeOf(at) !== 'video') throw new Error(`${at} is not a video: only a video's frames are read for Log`);
      const file = path.resolve(ctx.project.dir, at);
      const measured = measure(await codesOf(file));
      const maker = cameraMaker(file);
      const colour = colourAt(ctx.project.dir, at);
      const candidates = [...INTERPRETATIONS].sort((a, b) => Number(b.maker === maker) - Number(a.maker === maker)).map((x) => x.id);
      return { media: `media:${id}`, path: at, ...looksLog(measured), measured, ...(colour ? { colour } : {}), ...(maker ? { maker } : {}), candidates };
    },
  }),
  rpcOperation('media_look', {
    fr: 'FR1',
    description:
      "How a video or picture of the project is drawn in its colour interpretation, for a page that draws its frames itself (the web version's reference preview): key (what its stills are kept under), camera (a video is read as code values over 1023) and, for a space of the project's colour configuration, cube (a 3D LUT as .cube text from those values to linear sRGB light; a built-in interpretation's is found by its key). null when the file has none, or names a space the config no longer has. Read-only.",
    positional: ['media'],
    run: async (ctx, i) => {
      const ref = String(i.media);
      const id = MEDIA_REF.exec(ref)?.[1] ?? idOf(ctx.project.dir, ref.replace(/^media:/, ''));
      const at = id ? pathOf(ctx.project.dir, id) : undefined;
      if (!id || !at) throw new Error(`${ref} is not a file of this project (search kind media or reference lists them)`);
      const look = await lookOf(ctx.project.dir, colourAt(ctx.project.dir, at));
      return look ? { key: look.key, camera: look.camera, ...(look.cube ? { cube: look.cube } : {}) } : null;
    },
  }),
  ...COLOUR_CONFIG_OPERATIONS,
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
        : fetchLater(ctx.project.dir, { only: i.path, background: i.background, ...reportTo(ctx) }).then(
            (got) => (got.length && ctx.onChange?.({ op: 'fetch_media', input: i }), got),
          );
    },
  }),
  rpcOperation('source_uses', {
    fr: 'FR1',
    description:
      'List each placement of one media file by composition and element. Includes literal TSX sources with their node when applicable. Skips unreadable compositions.',
    positional: ['path'],
    run: (ctx, i) => sourceUses(ctx.project, i.path),
  }),
  rpcOperation('cached_frames', {
    fr: 'FR1',
    description: 'Which of up to 256 native preview frame files have been verified on disk so far (repeat to continue), without changing their eviction order.',
    run: (ctx, i) => cachedFrames(ctx.project.dir, i.names, ctx.signal),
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
