// A folder brought into the project (import_file with a folder's path). A folder of code is a codebase, linked where it
// is; any other folder, such as a 3D model with its textures, is copied whole under media/, keeping its layout, so the
// model's relative paths to its textures still hold when a code layer loads it from /media/<folder>/<file>.
import fs from 'node:fs';
import path from 'node:path';
import type { ImportedFile } from '../../core/file-import-rpc.ts';
import { filesIn, modelIn } from '../kept-files.ts';
import { awaited, broughtIn, idOf, tsxSrc } from '../media-ids.ts';
import { halfCopy, relPath } from '../rel.ts';
import { sameBytes } from './file-bytes.ts';

/** What marks a folder as a project's source: linked as a codebase, never copied. */
const CODE_MARKS = ['package.json', '.git', 'Cargo.toml', 'pyproject.toml', 'go.mod'];

export const isCodebase = (dir: string) => CODE_MARKS.some((m) => fs.existsSync(path.join(dir, m)));

/** A codebase as import_file answers it, from what link_codebase returned. */
export const codebaseOf = (c: unknown): ImportedFile => {
  const { name, path: p } = c as { name: string; path: string };
  return { kind: 'codebase', name, path: p };
};

/** An old folder a replace moved aside and never finished swapping (<name>.old-<pid>), back in its place when nothing
 * took it; one left beside a finished swap is removed. */
function putBack(to: string) {
  const parent = path.dirname(to);
  const base = path.basename(to);
  for (const e of fs.existsSync(parent) ? fs.readdirSync(parent) : []) {
    if (!(e.startsWith(base + '.old-') && halfCopy(e))) continue;
    const aside = path.join(parent, e);
    if (fs.existsSync(to)) fs.rmSync(aside, { recursive: true, force: true });
    else fs.renameSync(aside, to);
  }
}

/** Copies a folder under media/<its name>/ and answers its main file (a model, else its largest file) with the folder
 * and how many files it holds. The same folder again is the one already there; another of that name is refused unless
 * replace. Each file gets its id, so an element still finds it after the folder is moved. */
export async function importFolder(dir: string, from: string, replace = false): Promise<ImportedFile> {
  const name = path.basename(path.resolve(from));
  if (!/^[^/\\\0]{1,128}$/.test(name) || name.startsWith('.')) throw new Error(`not a folder name: ${name}`);
  const files = filesIn(from);
  if (!files.length) throw new Error(`${name} holds no files`);
  const to = path.join(dir, 'media', name);
  putBack(to);
  const rel = relPath(dir, to);
  const same = () => {
    const there = filesIn(to);
    return there.length === files.length && there.every((f, k) => f === files[k] && sameBytes(path.join(to, f), path.join(from, f)));
  };
  if (!replace && !fs.existsSync(to) && files.some((f) => awaited(dir, path.join(to, f), path.join(from, f))))
    throw new Error(`${rel} exists already, still on its way here (replace=true to replace it)`);
  if (!fs.existsSync(to) || (!same() && replace)) {
    if (fs.existsSync(to) && !replace) throw new Error(`${rel} exists already (replace=true to replace it)`);
    // copied beside its place and swapped in whole, so a stopped copy never leaves half a model; on a disk that
    // clones files (APFS, Btrfs, ReFS) each copy is instant and takes no space
    const tmp = `${to}.part-${process.pid}`;
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      await fs.promises.copyFile(path.join(from, f), path.join(tmp, f), fs.constants.COPYFILE_FICLONE);
    }
    // the old folder goes aside before the copy takes its place, and only then away: a stop between the two leaves
    // the old one aside, put back by the next import (putBack), so an id never names a file that is gone
    // (formal/note-files: IdsResolve)
    const aside = `${to}.old-${process.pid}`;
    if (fs.existsSync(to)) fs.renameSync(to, aside);
    fs.renameSync(tmp, to);
    fs.rmSync(aside, { recursive: true, force: true });
  } else if (!same()) throw new Error(`${rel} exists already (replace=true to replace it)`);
  const size = (f: string) => fs.statSync(path.join(to, f)).size;
  const main = modelIn(files) ?? [...files].sort((a, b) => size(b) - size(a))[0]!;
  for (const f of files) broughtIn(dir, relPath(dir, path.join(to, f)));
  const p = relPath(dir, path.join(to, main));
  const id = idOf(dir, p)!;
  return { kind: 'file', name: path.basename(main), path: p, id, src: tsxSrc(dir, p), folder: rel, files: files.length };
}
