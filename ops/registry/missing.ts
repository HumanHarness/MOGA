// Missing files and relinking them (FR1, ops/media-missing.ts): missing_media lists the files elements name that are
// not there, relink_media points one at another file (every element follows, by its id), and refetch_media downloads
// one again from MOGA Hub; missing_references and relink_reference do the same for a linked video moved on disk. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS.
import fs from 'node:fs';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { filePath, forget as forgetMedia, mediaTable, moved, resolveMedia, tsxSrc } from '../media-ids.ts';
import { followMoves, renameInFilms } from '../media-follow.ts';
import type { Reference } from '../references.ts';
import { rpcOperation, runOperation } from '../operation.ts';
import { reportTo } from '../download.ts';
import { missingMedia, refetchMedia, relinkMedia, type Replacement } from '../media-missing.ts';
import { tsxCompositionNames, tsxPlays } from '../media-used.ts';
import { MG } from '../project.ts';
import { TsxError } from '../tsx-format-reader.ts';
import type { Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { mutateComposition } from './editing.ts';
import { takeUpload } from './files.ts';
import { writeFileAtomic } from '../write-atomic.ts';

/** Every composition that still names a file by an old path names it by its new id instead. */
function rewriteIn(ctx: Context) {
  return (from: string, to: string) => {
    // a TSX file names it by its path
    const now = filePath(ctx.project.dir, to);
    renameInFilms(ctx.project.dir, [from], (name) => (name === from ? tsxSrc(ctx.project.dir, now) : undefined));
    for (const n of ctx.project.list('compositions')) {
      const d = ctx.project.get('compositions', n);
      if (!JSON.stringify(d).includes(JSON.stringify(from))) continue;
      mutateComposition(ctx, n, (doc) => {
        const swap = (v: unknown): unknown =>
          v === from
            ? to
            : Array.isArray(v)
              ? v.map(swap)
              : v && typeof v === 'object'
                ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]))
                : v;
        for (const { layer: l } of MG.docLayers(doc, false)) if (l.props) l.props = swap(l.props) as typeof l.props;
      });
    }
  };
}

/** The compositions in TSX that use the linked video at `file`. */
const filmsUsing = (dir: string, file: string) =>
  tsxCompositionNames(dir).filter((n) => {
    try {
      return tsxPlays(dir, n, file);
    } catch (e) {
      if (e instanceof TsxError) return false; // it does not parse: lint says so
      throw e;
    }
  });

/** The linked videos (absolute paths) a composition's video layers use. */
const clipsOf = (dir: string, d: Doc) =>
  MG.docLayers(resolveMedia(dir, d))
    .map((x) => x.layer)
    .filter((l) => l.type === 'video' && path.isAbsolute(String(l.props?.src)))
    .map((l) => path.resolve(String(l.props!.src)));

export const MISSING_OPERATIONS: Operation[] = [
  {
    name: 'missing_references',
    fr: 'FR1',
    description:
      'Linked videos (used where they are on disk, not copied) that are no longer there, moved or deleted, with the compositions whose video elements use each. Point the project at where one is now with relink_reference.',
    input: { type: 'object', properties: {} },
    run: (ctx) =>
      (ctx.project.config.references ?? [])
        .map((r) => path.resolve(ctx.project.dir, r))
        .filter((f) => !fs.existsSync(f))
        .map((f) => ({
          path: f,
          name: path.basename(f),
          compositions: [
            ...ctx.project.list('compositions').filter((n) => clipsOf(ctx.project.dir, ctx.project.get('compositions', n) as Doc).includes(f)),
            ...filmsUsing(ctx.project.dir, f),
          ],
        })),
  },
  {
    name: 'relink_reference',
    idempotent: true,
    fr: 'FR1',
    description:
      'A linked video was moved or renamed: from is the path the project knows it by, to where it is now (absolute). The link and every video element that used from now use to. Returns the video as search kind reference does.',
    mutates: true,
    input: {
      type: 'object',
      required: ['from', 'to'],
      properties: { from: { type: 'string', description: 'The old absolute path' }, to: { type: 'string', description: 'Where the video is now, absolute' } },
    },
    positional: ['from', 'to'],
    run: async (ctx, i) => {
      if (!path.isAbsolute(i.to)) throw new Error('to must be an absolute path');
      const from = path.resolve(i.from);
      if (!(ctx.project.config.references ?? []).some((r) => path.resolve(ctx.project.dir, r) === from)) throw new Error(`${i.from} is not a linked video`);
      // the id of the old path now names the new one, so layers that name it by id follow; to's own id goes
      const known = Object.entries(mediaTable(ctx.project.dir)).find(([, e]) => path.resolve(ctx.project.dir, e.path) === from)?.[0];
      const r = (await runOperation('link_reference', { path: path.resolve(i.to) }, ctx)) as Reference & { id: string; src: string };
      if (known && known !== r.id) {
        forgetMedia(ctx.project.dir, r.id);
        moved(ctx.project.dir, known, r.path);
        Object.assign(r, { id: known, src: tsxSrc(ctx.project.dir, r.path) });
      }
      const f = path.join(ctx.project.dir, 'moga.json');
      const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
      cfg.references = (cfg.references as string[]).filter((x) => path.resolve(ctx.project.dir, x) !== from);
      writeFileAtomic(f, JSON.stringify(cfg, null, 2) + '\n');
      ctx.project.config.references = cfg.references;
      for (const n of ctx.project.list('compositions'))
        if (clipsOf(ctx.project.dir, ctx.project.get('compositions', n) as Doc).includes(from))
          mutateComposition(ctx, n, (d) => {
            for (const { layer: l } of MG.docLayers(d, false))
              if (l.type === 'video' && path.isAbsolute(String(l.props?.src)) && path.resolve(String(l.props!.src)) === from) l.props!.src = r.path;
          });
      followMoves(ctx.project.dir);
      return r;
    },
  },
  rpcOperation('missing_media', {
    fr: 'FR1',
    description:
      'Files the project\'s elements name that are not there and not coming (offline footage, as an editor calls it: lost from the browser\'s storage, deleted or moved by hand, a linked video moved away): each with src (how elements name it, "media:<id>"), path (where it was), name, kind, bytes, linked (a video linked where it was), from (the MOGA Hub package it came in, when refetch_media can download it again) and uses (compositions with the ids of the elements that show it, and assets). Point one at a file with relink_media. Read-only.',
    run: (ctx) => missingMedia(ctx.project),
  }),
  rpcOperation('relink_media', {
    fr: 'FR1',
    description:
      'Point a missing file (missing_media) at another file, as an editor relinks offline footage: the file is brought in beside where the missing one was (a linked video given by path stays linked, at its new place) and keeps its id, so every element that showed it shows the new file and nothing else changes. media is the missing file ("media:<id>", its path or name); the replacement is path (an absolute path on this computer), data (base64) or upload (sent with upload_part), with name for data and upload. It must be the same kind (a picture for a picture). Given by path, the other missing files whose names are in that folder are relinked too, listed in also. Returns { src, id, path, name, also }.',
    mutates: true,
    positional: ['media', 'path'],
    run: (ctx, i) => {
      let r: Replacement;
      if (i.path) {
        if (!path.isAbsolute(i.path)) throw new Error('path must be absolute');
        r = { path: i.path };
      } else if (i.data || i.upload) {
        if (!i.name) throw new Error('name the file (name), with its extension');
        r = { bytes: i.upload ? takeUpload(i.upload, i.name) : Buffer.from(i.data!, 'base64'), name: i.name };
      } else throw new Error('give the file to use instead: path, data or upload');
      return relinkMedia(ctx.project, i.media, r, rewriteIn(ctx));
    },
  }),
  rpcOperation('refetch_media', {
    fr: 'FR1',
    writes: true,
    openWorld: true,
    description:
      'Download a missing file (missing_media, one with from) again from the MOGA Hub package it came in, or the project package the project was opened from, into the place it was: every element that showed it shows it again. A file that did not come from MOGA Hub is relinked to a file instead (relink_media). Returns { src, path }.',
    positional: ['media'],
    run: async (ctx, i) => {
      const got = await refetchMedia(ctx.project, i.media, reportTo(ctx));
      ctx.onChange?.({ op: 'refetch_media', input: i });
      return got;
    },
  }),
];
