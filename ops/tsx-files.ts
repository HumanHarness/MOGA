// Which files of a project are its films in TSX: the compositions, and the parts written for each (`teaser/intro.tsx` for
// `teaser.tsx`, core/tsx-folders.ts). What reads or changes what is written in the films goes through every file; what
// lists, draws or compiles compositions, through the compositions.
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';
import { movedView } from './format-files.ts';

/** Every TSX file under compositions/, by path in the project. */
export function tsxFiles(dir: string): string[] {
  const root = path.join(dir, 'compositions');
  if (!fs.existsSync(root)) return [];
  // with those a view in an earlier format reads as having (format-files.ts)
  const view = movedView(dir);
  if (view) return Object.keys(view).filter(isTsxPath).sort();
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => `compositions/${f.split(path.sep).join('/')}`)
    .filter(isTsxPath)
    .sort();
}

/** The folder the parts of a file are in. */
export const partsFolder = (file: string) => file.slice(0, -'.tsx'.length);

/** Whether the folder the parts of a composition go in holds anything: one left empty (a change taken back) does not. */
export function hasParts(dir: string, rel: string): boolean {
  const folder = path.join(dir, partsFolder(rel));
  return fs.existsSync(folder) && fs.readdirSync(folder).length > 0;
}

/** Whether a file (by its whole path) is a part of the one its folder is named after, placed by nothing else. */
export const isPart = (file: string) => fs.existsSync(`${path.dirname(file)}.tsx`);

/** The project's compositions written in TSX, by path in the project. */
export const tsxCompositions = (dir: string): string[] => tsxFiles(dir).filter((f) => !isPart(path.join(dir, f)));
