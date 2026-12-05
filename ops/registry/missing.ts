// Missing files and relinking them (FR1, ops/media-missing.ts): missing_media lists the files elements name that are
// not there, relink_media points one at another file (every element follows, by its id), and refetch_media downloads
// one again from MOGA Hub. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS.
import path from 'node:path';
import { reportTo } from '../download.ts';
import { missingMedia, refetchMedia, relinkMedia, type Replacement } from '../media-missing.ts';
import { MG } from '../project.ts';
import type { Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { mutateComposition } from './editing.ts';
import { takeUpload } from './files.ts';

/** Every composition that still names a file by an old path names it by its new id instead. */
function rewriteIn(ctx: Context) {
  return (from: string, to: string) => {
    for (const n of ctx.project.list('compositions')) {
      const d = ctx.project.get('compositions', n);
      if (!JSON.stringify(d).includes(JSON.stringify(from))) continue;
      mutateComposition(ctx, n, (doc) => {
        const swap = (v: unknown): unknown =>
          v === from ? to : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v;
        for (const { layer: l } of MG.docLayers(doc, false)) if (l.props) l.props = swap(l.props) as typeof l.props;
      });
    }
  };
}

export const MISSING_OPERATIONS: Operation[] = [
  {
    name: 'missing_media',
    fr: 'FR1',
    description:
      'Files the project\'s elements name that are not there and not coming (offline footage, as an editor calls it: lost from the browser\'s storage, deleted or moved by hand, a linked video moved away): each with src (how elements name it, "media:<id>"), path (where it was), name, kind, bytes, linked (a video linked where it was), from (the MOGA Hub package it came in, when refetch_media can download it again) and uses (compositions with the ids of the elements that show it, and assets). Point one at a file with relink_media. Read-only.',
    input: { type: 'object', properties: {} },
    run: (ctx) => missingMedia(ctx.project),
  },
  {
    name: 'relink_media',
    fr: 'FR1',
    description:
      'Point a missing file (missing_media) at another file, as an editor relinks offline footage: the file is brought in beside where the missing one was (a linked video given by path stays linked, at its new place) and keeps its id, so every element that showed it shows the new file and nothing else changes. media is the missing file ("media:<id>", its path or name); the replacement is path (an absolute path on this computer), data (base64) or upload (sent with upload_part), with name for data and upload. It must be the same kind (a picture for a picture). Given by path, the other missing files whose names are in that folder are relinked too, listed in also. Returns { src, id, path, name, also }.',
    mutates: true,
    input: {
      type: 'object',
      required: ['media'],
      properties: {
        media: { type: 'string', description: 'The missing file: its src ("media:<id>"), path or name' },
        path: { type: 'string', description: 'The file to use instead, absolute' },
        data: { type: 'string', description: 'Or its bytes, base64 (give name)' },
        upload: { type: 'string', description: 'Or the id of a file sent with upload_part (give name)' },
        name: { type: 'string', description: 'The file name, with its extension, for data or upload' },
      },
    },
    positional: ['media', 'path'],
    run: (ctx, i) => {
      let r: Replacement;
      if (i.path) {
        if (!path.isAbsolute(i.path)) throw new Error('path must be absolute');
        r = { path: i.path };
      } else if (i.data || i.upload) {
        if (!i.name) throw new Error('name the file (name), with its extension');
        r = { bytes: i.upload ? takeUpload(i.upload, i.name) : Buffer.from(i.data, 'base64'), name: i.name };
      } else throw new Error('give the file to use instead: path, data or upload');
      return relinkMedia(ctx.project, i.media, r, rewriteIn(ctx));
    },
  },
  {
    name: 'refetch_media',
    fr: 'FR1',
    writes: true,
    openWorld: true,
    description:
      'Download a missing file (missing_media, one with from) again from the MOGA Hub package it came in, or the project package the project was opened from, into the place it was: every element that showed it shows it again. A file that did not come from MOGA Hub is relinked to a file instead (relink_media). Returns { src, path }.',
    input: {
      type: 'object',
      required: ['media'],
      properties: { media: { type: 'string', description: 'The missing file: its src ("media:<id>"), path or name' } },
    },
    positional: ['media'],
    run: async (ctx, i) => {
      const got = await refetchMedia(ctx.project, i.media, reportTo(ctx));
      ctx.onChange?.({ op: 'refetch_media', input: i });
      return got;
    },
  },
];
