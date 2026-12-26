// Which targets are TSX compositions (compositions/<name>.tsx): what MOGA's engine draws, on the desktop
// (ops/engine-draw.ts, moga-gpu) and in the web version's tab (web/src/engine-draw.ts, its Wasm build).
import fs from 'node:fs';
import path from 'node:path';
import { coded } from '../core/error-code.ts';
import { isTsxPath } from '../core/tsx-tree.ts';
import type { Project } from './project.ts';
import { tsxCompositions } from './tsx-files.ts';

/** The TSX file a target names (a project path), or null: an asset, or a composition in JSON. */
export function tsxTarget(dir: string, t: { composition?: string | undefined; asset?: string | undefined }): string | null {
  if (!t.composition || t.asset) return null;
  const rel = isTsxPath(t.composition) ? t.composition : `compositions/${t.composition}.tsx`;
  return fs.existsSync(path.join(dir, rel)) ? rel : null;
}

/** tsxTarget of a composition by name, which must be there. */
export function needComposition(dir: string, composition: string): string {
  const rel = tsxTarget(dir, { composition });
  if (!rel) throw coded('composition/missing', { name: composition }, missing(dir, composition));
  return rel;
}

/** Why there is no such composition, with what there is: a model often names an element instead. */
function missing(dir: string, name: string): string {
  const there = tsxCompositions(dir).map((f) => f.slice('compositions/'.length, -'.tsx'.length));
  const holder = there.find((n) => fs.readFileSync(path.join(dir, 'compositions', `${n}.tsx`), 'utf8').includes(` id="${name}"`));
  const said = holder ? `; "${name}" is an element of composition "${holder}" (pass composition "${holder}", element "${name}")` : '';
  const list = there.length ? `The compositions: ${there.slice(0, 20).join(', ')}${there.length > 20 ? ', …' : ''}` : 'The project has no compositions';
  return `no composition "${name}"${said}. ${list}`;
}

/** The language the engine is asked to draw a target in (`locales/<lang>.json`), or none for the one it is written in.
 * One the project has no translations for is refused. */
export function drawnLang(project: Project, lang: string | undefined): string | undefined {
  if (!lang || lang === project.sourceLang) return undefined;
  project.needLang(lang);
  return lang;
}
