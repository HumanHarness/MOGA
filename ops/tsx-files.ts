// Which files of a project are TSX compositions: what the read operations, the colour checks and new compositions look
// through.
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';

/** The project's TSX compositions, by path in the project. */
export function tsxFiles(dir: string): string[] {
  const root = path.join(dir, 'compositions');
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => `compositions/${f.split(path.sep).join('/')}`)
    .filter(isTsxPath)
    .sort();
}
