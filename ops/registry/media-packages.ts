// Media packages: pictures, video and sound packed for MOGA Hub's Marketplace (kind "media", ops/media-package.ts),
// what a person says about a file before it goes (set_media_info), and the previews the Hub keeps for each media item
// once published: a cover, a video's frames, a sound to hear. Part of the operation registry (DP6), listed with the
// other package operations (packages.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from '../context.ts';
import { PACKAGE_TAGS } from './library-filing.ts';
import type { Operation } from '../operation.ts';
import { setItemCover, setItemMedia } from '../hub-covers.ts';
import { givenOf, idOf, MEDIA_REF, mediaTable, pathOf, setGiven, type MediaGiven } from '../media-ids.ts';
import { mediaCredits } from '../media-import.ts';
import { mediaPreviews } from '../media-info.ts';
import { checkMediaInfo, MEDIA_LICENSES, MEDIA_USES, mediaTypeOf, type MediaInfo } from '../media-meta.ts';
import { mediaIn, packMedia } from '../media-package.ts';
import { marketStage } from '../market-preview.ts';
import { folderPath } from '../organize.ts';
import { fileName, isMediaName } from '../package-format.ts';

const USES = [...new Set(Object.values(MEDIA_USES).flat())];

/** A media file named as a person or the agent may: media/x.ogg, /media/x.ogg or x.ogg (its path under media/). */
const underMedia = (f: string) => f.replace(/^\/?media\//, '');

/** Sends each media item's previews to the Hub for a published version: a picture's or a video's cover (light and
 * dark alike), a video's frames, a sound to hear. Anything that cannot be made is a warning, never a failure. */
export async function publishMediaPreviews(ctx: Context, hash: string, items: { kind: string; name: string; media?: MediaInfo }[], warnings: string[]) {
  let sent = 0;
  for (const it of items) {
    if (it.kind !== 'media') continue;
    const file = path.join(ctx.project.dir, 'media', ...it.name.split('/'));
    try {
      const p = mediaPreviews(file, it.media ?? { type: mediaTypeOf(it.name)! });
      if (p.cover) for (const theme of ['light', 'dark'] as const) await setItemCover(hash, 'media', it.name, theme, p.cover);
      if (p.audio) await setItemMedia(hash, it.name, 'audio', p.audio);
      if (p.sprite) await setItemMedia(hash, it.name, 'sprite', p.sprite);
      if (p.cover || p.audio || p.sprite) sent++;
      else warnings.push(`${it.name} has no preview on the Hub: ffmpeg could not read it`);
    } catch (e) {
      warnings.push(`${it.name} has no preview on the Hub: ${(e as Error).message}`);
    }
  }
  return sent;
}

/** Packs media into out/packages (or `to`) and says what it holds. */
export function packMediaFile(ctx: Context, i: Record<string, any>) {
  if (!!i.folder === !!i.files?.length) throw new Error('give folder (a library folder whose media to pack) or files (media/… paths), one of them');
  const names: string[] = i.folder ? mediaIn(ctx.project, i.folder) : (i.files as string[]).map(underMedia);
  const folder = i.folder ? folderPath(i.folder) : (i.title ?? i.name?.split('/').at(-1) ?? 'media');
  if (!folder) throw new Error('name the folder whose media to pack');
  const { bytes, manifest } = packMedia(ctx.project, names, { ...i, version: i.version, folder } as Parameters<typeof packMedia>[2]);
  const dir = i.to ? path.resolve(ctx.project.dir, i.to) : path.join(ctx.outDir, 'packages');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, fileName(manifest));
  fs.writeFileSync(file, bytes);
  const { files: _files, ...m } = manifest;
  return { file, bytes: bytes.length, ...m };
}

export const MEDIA_PACKAGE_OPERATIONS: Operation[] = [
  {
    name: 'market_preview',
    openWorld: true,
    fr: 'FR1',
    description:
      "What a component or a composition of MOGA Hub looks like before importing it, read-only: its stage document and tokens, as the Studio's market preview tab draws them (item component:<tag> or composition:<name>, as hub_items lists them). A component's is the Hub's own live preview; a composition's is read from a throwaway copy of its package under the MOGA home's cache (the last 8 versions kept), its video and sound played from the Hub. Nothing comes into this project; hub_import brings it in. Counts no download.",
    input: {
      type: 'object',
      required: ['name', 'item'],
      properties: {
        name: { type: 'string', description: 'The package, e.g. @moga/transitions' },
        item: { type: 'string', description: 'component:<tag> or composition:<name>' },
      },
    },
    positional: ['name', 'item'],
    run: (_ctx, i) => marketStage(i.name, i.item),
  },
  {
    name: 'set_media_info',
    mutates: true,
    fr: 'FR1',
    description:
      "Say what a media file of the project is, for the Marketplace and for finding it: use (sound: music, sfx, voice, ambience; video: footage, loop, overlay; picture: photo, illustration, texture, icon, background), loop (music: { start, end } seconds that repeat seamlessly), bpm, key, and credit (who made it: author, source address, title, license), which a CC-BY or CC-BY-SA media package needs for every file. Each field given replaces the one before; null removes it. What is measured (duration, size, frame rate, waveform) is not set here: packing reads it from the file. Kept with the file's id in library/media.json, so it follows the file when it moves.",
    input: {
      type: 'object',
      required: ['media'],
      properties: {
        media: { type: 'string', description: 'The file: media:<id>, or its path (media/sfx/whoosh.ogg)' },
        use: { type: ['string', 'null'], enum: [...USES, null] },
        loop: {
          type: ['object', 'null'],
          properties: { start: { type: 'number' }, end: { type: 'number' } },
          required: ['start', 'end'],
        },
        bpm: { type: ['number', 'null'] },
        key: { type: ['string', 'null'] },
        credit: {
          type: ['object', 'null'],
          properties: {
            author: { type: 'string' },
            source: { type: 'string', description: 'The http(s) address it came from' },
            title: { type: 'string' },
            license: { type: 'string', enum: [...MEDIA_LICENSES] },
          },
        },
      },
    },
    positional: ['media'],
    run: (ctx, i) => {
      const ref = String(i.media);
      const id = MEDIA_REF.exec(ref)?.[1] ?? idOf(ctx.project.dir, ref.replace(/^media:/, ''));
      const at = id ? pathOf(ctx.project.dir, id) : undefined;
      if (!id || !at) throw new Error(`${ref} is not a file of this project (search kind media lists them)`);
      const name = underMedia(at);
      if (!isMediaName(name)) throw new Error(`${at} is not a picture, video or sound under media/`);
      const patch: { [K in keyof MediaGiven]?: MediaGiven[K] | null } = {};
      for (const k of ['use', 'loop', 'bpm', 'key', 'credit'] as const) if (i[k] !== undefined) (patch as Record<string, unknown>)[k] = i[k];
      // checked as a package checks it, so a wrong value is said now rather than when publishing
      const after: Record<string, unknown> = { ...givenOf(ctx.project.dir, id) };
      for (const [k, v] of Object.entries(patch))
        if (v === null) delete after[k];
        else after[k] = v;
      checkMediaInfo(name, { type: mediaTypeOf(name), ...after });
      return { media: `media:${id}`, path: at, info: setGiven(ctx.project.dir, id, patch) };
    },
  },
  {
    name: 'media_credits',
    fr: 'FR1',
    description:
      'The credit lines for the project\'s media: every file that names who made it (set_media_info credit, or brought in from a package that said) or came under a licence that asks for credit (CC-BY, CC-BY-SA), as "Title by Author (source), licence", ready to put under a video or in its description. Reads only.',
    input: { type: 'object', properties: {} },
    run: (ctx) => ({ credits: mediaCredits(ctx.project, mediaTable(ctx.project.dir)) }),
  },
  {
    name: 'pack_media',
    writes: true,
    fr: 'FR1',
    description:
      "Pack pictures, video and sound into one media package for MOGA Hub's Marketplace (kind media, a .mogapkg) at out/packages/<name>-<version>.mogapkg (or in `to`): a library folder's media (folder, and every folder below it) or files named one by one (files: media/… paths). Each file goes with what it is, measured from it (type, duration, width, height, frame rate, a sound's waveform), what set_media_info says (use, loop, bpm, key, credit) and its description (describe), so the Marketplace lists it under 图片, 视频, 音乐 or 音效 and search finds it by its words. license is CC0-1.0 (default), CC-BY-4.0 or CC-BY-SA-4.0; a BY licence needs credit.author and credit.source on every file. A file is at most 256 MB, 1 GB together. name defaults to the folder's name. Publish it with hub_publish { media: true }.",
    input: {
      type: 'object',
      required: ['version'],
      properties: {
        folder: { type: 'string', description: 'A library folder whose media to pack' },
        files: { type: 'array', items: { type: 'string' }, description: 'Media files to pack instead of a folder: media/… paths' },
        version: { type: 'string', description: 'e.g. 1.0.0' },
        name: { type: 'string', description: 'Package name, e.g. @acme/ui-sounds' },
        title: { type: 'string' },
        description: { type: 'string' },
        license: { type: 'string', default: 'CC0-1.0', enum: [...MEDIA_LICENSES] },
        tags: PACKAGE_TAGS,
        to: { type: 'string', description: 'The folder to write it in (default out/packages)' },
      },
    },
    positional: ['folder', 'version'],
    run: (ctx, i) => packMediaFile(ctx, i),
  },
];
