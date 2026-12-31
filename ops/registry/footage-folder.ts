// A folder of footage brought into the project (import_file with a folder's path): its videos are linked where they are,
// as one given by its own path is, and everything else in it is copied under media/<folder>/, its layout kept. What came
// in is filed in a library folder of the same name, as the person kept it on disk. A folder about a model or a page is
// copied whole (import-folder.ts): what is in it is loaded by path.
import fs from 'node:fs';
import path from 'node:path';
import type { ImportedFile } from '../../core/file-import-rpc.ts';
import type { Context } from '../context.ts';
import { changeConfig } from '../config-file.ts';
import { filesIn, modelIn } from '../kept-files.ts';
import { mediaTable, takeIn, tsxSrc } from '../media-ids.ts';
import { readAhead } from '../media-read.ts';
import { folderOf, folderPath, forgetGone, moveTo, type Item } from '../organize.ts';
import { mediaKind, probeReference } from '../references.ts';
import { relPath } from '../rel.ts';
import { prepareProxy } from '../proxy.ts';
import { isThere } from './file-bytes.ts';

/** What a camera or the system leaves beside footage, of no use in a film. */
const LEFT = /\.(lrf|thm|xmp|ini|db)$/i;
/** A page or a script: what is beside it is loaded by its path. */
const PAGE = /\.(html?|m?js|css|ts)$/i;

/** A folder on disk as a library folder's name, which is at most 64 characters. */
const named = (sub: string) =>
  sub
    .split(/[\\/]/)
    .map((x) => x.trim().slice(0, 64))
    .filter(Boolean)
    .join('/');

type FolderImport = Extract<ImportedFile, { kind: 'folder' }>;

/** The folder's files, when it is footage: it holds a video, and no model or page that needs the rest beside it. */
export function footageIn(from: string): string[] | undefined {
  const files = filesIn(from).filter((f) => !LEFT.test(f));
  return files.some((f) => mediaKind(f) === 'video') && !modelIn(files) && !files.some((f) => PAGE.test(f)) ? files : undefined;
}

/** Brings the files of a footage folder in, and answers each picture, video, sound and subtitle with what names it. A
 * video that cannot be read is answered in `unread`, and the rest come in. */
export async function importFootage(ctx: Context, from: string, files: string[], o: { replace?: boolean; folder?: string }): Promise<FolderImport> {
  const { project } = ctx;
  const { dir } = project;
  const name = path.basename(path.resolve(from));
  const top = folderPath([o.folder, named(name)].filter(Boolean).join('/'));
  const at = (f: string) => path.join(dir, 'media', name, f);
  const videos = files.filter((f) => mediaKind(f) === 'video');
  const rest = files.filter((f) => mediaKind(f) !== 'video');
  // another file of one of these names is refused before anything comes in
  const copy = o.replace ? rest : rest.filter((f) => !isThere(dir, relPath(dir, at(f)), path.join(from, f)));
  forgetGone(project);
  const known = new Set(Object.values(mediaTable(dir)).map((e) => e.path));

  const unread: string[] = [];
  const linked = new Map<string, string>();
  await readAhead(videos.map((f) => path.join(from, f)));
  for (const f of videos)
    try {
      linked.set(f, probeReference(dir, path.resolve(from, f)).path);
    } catch {
      unread.push(f);
    }
  if (linked.size) {
    const cfg = changeConfig(dir, (c) => (c.references = [...new Set([...(c.references ?? []), ...linked.values()])]));
    project.config.references = cfg.references;
  }
  for (const f of copy) {
    fs.mkdirSync(path.dirname(at(f)), { recursive: true });
    const tmp = `${at(f)}.part-${process.pid}`;
    await fs.promises.copyFile(path.join(from, f), tmp, fs.constants.COPYFILE_FICLONE);
    fs.renameSync(tmp, at(f));
  }

  const items: FolderImport['items'] = [];
  const filing = new Map<string, Item[]>();
  for (const f of files) {
    if (unread.includes(f)) continue;
    const video = linked.get(f);
    const p = video ?? relPath(dir, at(f));
    const { id } = (await takeIn(dir, p, video ? { original: path.join(from, f) } : undefined))!;
    if (video) prepareProxy(dir, p);
    const kind = mediaKind(f) ?? 'file';
    items.push({ kind, name: path.basename(f), path: p, id, src: tsxSrc(dir, p) });
    const item: Item = { kind: video ? 'reference' : 'media', name: p };
    // one the library had stays where the person filed it
    if (known.has(p) || folderOf(project, item)) continue;
    const sub = named(path.dirname(f));
    const folder = sub === '.' ? top : folderPath(`${top}/${sub}`);
    filing.set(folder, [...(filing.get(folder) ?? []), item]);
  }
  for (const [folder, its] of filing) moveTo(project, its, folder);
  return { kind: 'folder', name, path: path.resolve(from), folder: top, items, ...(unread.length ? { unread } : {}) };
}
