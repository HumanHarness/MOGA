// What an export is made from, and the words it is refused in when that is no longer there (ops/export-run.ts): the same
// for moga-gpu's exports (ops/engine-draw.ts) and the tab's (web/src/engine-draw.ts).
import fs from 'node:fs';
import path from 'node:path';
import { coded } from '../core/error-code.ts';
import { sourceFiles } from './engine-preview.ts';
import type { Run, Sources } from './export-run.ts';
import { srcFile } from './media-ids.ts';
import { FONTS_DIR } from './project-fonts.ts';
import { compileTsx } from './tsx-compile.ts';

const RESTART = 'render again with unfinished: "restart" to start over';

/** A composition's files as the engine is to read them, by absolute path, and the folder they are all under. */
export function sourcesOf(dir: string, rel: string, lang?: string): Sources {
  const { entry, files } = sourceFiles(path.join(dir, rel), undefined, lang);
  const keys = Object.keys(files).map((f) => path.resolve(f));
  let top = path.dirname(keys[0]!);
  while (keys.some((k) => path.relative(top, k).startsWith('..')) && path.dirname(top) !== top) top = path.dirname(top);
  return { entry, files, root: top };
}

/** The files a composition draws and sounds that are not its source: what its elements name, everything in the folder of
 * a page, the project's fonts and the view's config. */
export async function mediaOf(dir: string, rel: string, o: { lang?: string; view?: { config?: string } }): Promise<string[]> {
  const { composition, diagnostics, files = [] } = await compileTsx(dir, rel, undefined, o.lang);
  if (!composition) throw new Error(`the engine cannot draw it: ${diagnostics.map((d) => d.message).join('; ')}`);
  const under = (at: string): string[] =>
    fs
      .readdirSync(at, { withFileTypes: true, recursive: true })
      .filter((x) => x.isFile())
      .map((x) => path.join(x.parentPath, x.name))
      // not what is hidden there: a repository's own files, the parts of an export
      .filter(
        (f) =>
          !path
            .relative(at, f)
            .split(path.sep)
            .some((n) => n.startsWith('.')),
      );
  const named = files
    .filter(({ name }) => name && !/^(https?|data|blob):/i.test(name))
    .flatMap(({ name }) => {
      const file = srcFile(dir, name);
      if (/\.html?$/i.test(file)) return fs.existsSync(file) ? under(path.dirname(file)) : [file];
      return fs.statSync(file, { throwIfNoEntry: false })?.isDirectory() ? under(file) : [file];
    });
  const fonts = path.join(dir, FONTS_DIR);
  const all = [...named, ...(fs.existsSync(fonts) ? under(fonts) : []), ...(o.view?.config ? [o.view.config] : [])];
  return [...new Set(all)];
}

/** Refuses to go on with an export whose rest would not match what is made of it. `now`: what its composition says, the
 * first file it uses that is not as it was, and the engine that would draw the rest; `asItWas`: whoever asked wants it of
 * the composition as it was. */
export function goesOn(run: Run, now: { source: string; asItWas: boolean; media: string | undefined; engine: string }): void {
  if (run.source !== now.source && !now.asItWas)
    throw coded(
      'export/changed',
      {},
      `there is an unfinished export of this from before the composition changed: render again with unfinished: "continue" to finish it as it was then, or ${RESTART} from the composition as it is now`,
    );
  if (now.media)
    throw coded(
      'export/inputs',
      { name: path.basename(now.media) },
      `the unfinished export cannot go on: ${now.media} has changed or is gone since it began; ${RESTART}`,
    );
  if (run.engine !== now.engine)
    throw coded('export/engine', {}, `the unfinished export cannot go on: it was begun with another version of MOGA's engine; ${RESTART}`);
}

/** The encoder here writes another stream than the parts that are made. */
export const otherEncoder = (said: string) =>
  coded('export/engine', {}, `the unfinished export cannot go on: its picture was made by another encoder or GPU (${said}); ${RESTART}`);

/** Why an export stops short of its end, and how much its disk lacks. */
export function noRoom(out: string, short: number): Error {
  const gb = `${Math.max(0.1, short / 1e9).toFixed(1)} GB`;
  return coded(
    'export/disk',
    { short: String(short) },
    `the disk of ${out} is ${gb} short of what this export needs. What is done is kept: free that much and render it again to go on`,
  );
}
