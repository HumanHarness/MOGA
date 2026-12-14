// Which targets are TSX compositions (compositions/<name>.tsx): what MOGA's engine draws, on the desktop
// (ops/engine-draw.ts, moga-gpu) and in the web version's tab (web/src/engine-draw.ts, its Wasm build).
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';
import type { Target } from './project.ts';

/** The TSX file a target names (a project path), or null: an asset, a language, or a composition in JSON. */
export function tsxTarget(dir: string, t: Target): string | null {
  if (!t.composition || t.asset || t.lang) return null;
  const rel = isTsxPath(t.composition) ? t.composition : `compositions/${t.composition}.tsx`;
  return fs.existsSync(path.join(dir, rel)) ? rel : null;
}
