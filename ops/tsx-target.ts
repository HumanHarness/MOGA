// Which targets are TSX compositions (compositions/<name>.tsx): what MOGA's engine draws, on the desktop
// (ops/engine-draw.ts, moga-gpu) and in the web version's tab (web/src/engine-draw.ts, its Wasm build).
import fs from 'node:fs';
import path from 'node:path';
import { isTsxPath } from '../core/tsx-tree.ts';
import type { Project } from './project.ts';

/** What is asked of a composition, an asset or a component still in JSON. */
export const JSON_NOT_DRAWN =
  'This is still in the JSON format, which MOGA no longer draws. Convert the project to TSX with convert_project (opening it in MOGA does that too).';
export const notDrawn = () => Promise.reject(new Error(JSON_NOT_DRAWN));

/** The TSX file a target names (a project path), or null: an asset, or a composition in JSON. */
export function tsxTarget(dir: string, t: { composition?: string | undefined; asset?: string | undefined }): string | null {
  if (!t.composition || t.asset) return null;
  const rel = isTsxPath(t.composition) ? t.composition : `compositions/${t.composition}.tsx`;
  return fs.existsSync(path.join(dir, rel)) ? rel : null;
}

/** The language the engine is asked to draw a target in (`locales/<lang>.json`), or none for the one it is written in.
 * One the project has no translations for is refused. */
export function drawnLang(project: Project, lang: string | undefined): string | undefined {
  if (!lang || lang === project.sourceLang) return undefined;
  project.needLang(lang);
  return lang;
}
