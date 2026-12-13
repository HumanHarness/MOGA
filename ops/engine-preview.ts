// What the Studio's preview through the engine loads (docs/decisions/gpu-engine.md, "The Studio's preview through the
// engine"): a composition converted to the engine's source, as an engine export converts it (ops/engine-render.ts), with
// every file it imports, by path, as the Wasm engine's `loadFiles` reads them.
import fs from 'node:fs';
import path from 'node:path';
import type { Compiled } from '../core/types.ts';
import { engineSource, type Tune } from './engine-render.ts';
import type { Target } from './project.ts';

export type EngineFiles = { entry: string; files: Record<string, string> } | { skipped: string };

const IMPORT = /^\s*import\s+[\w$]+\s+from\s+["']([^"']+)["']/gm;

/** The source at `file` and each file it imports in turn, keyed by absolute path with forward slashes (the engine
 * resolves an import against the importing file's path). */
export function sourceFiles(file: string): { entry: string; files: Record<string, string> } {
  const key = (f: string) => path.resolve(f).split(path.sep).join('/');
  const files: Record<string, string> = {};
  const walk = (f: string) => {
    const k = key(f);
    if (k in files || !fs.existsSync(f)) return;
    const text = fs.readFileSync(f, 'utf8');
    files[k] = text;
    for (const m of text.matchAll(IMPORT)) if (m[1]!.startsWith('.')) walk(path.resolve(path.dirname(f), m[1]!));
  };
  walk(file);
  return { entry: key(file), files };
}

/** A composition's engine source, or why the engine cannot draw it exactly (the preview then keeps the DOM stage). */
export function enginePreview(dir: string, composition: string, compiled: Compiled, theme?: string, tune?: Tune | null): EngineFiles {
  const target: Target = { composition };
  const made = engineSource({ dir, target, compiled, theme, tune });
  return 'skipped' in made ? made : sourceFiles(made.file);
}

/** Each element the preview can pick, by id, with the group it is in: what the engine page names when it answers
 * `pick`, `hit` and `follow` (the engine's marks carry every id it drew, its own groups' too). */
export function pickable(compiled: Compiled): Record<string, string> {
  return Object.fromEntries(compiled.groups.flatMap((g) => g.layers.map((l) => [l.id, g.id])));
}

/** The packs' stylesheets of faces (engine/library/<pack>/fonts.css), as the stage server serves them, beside the
 * stage's own (which the page reads from runtime/stage.html). */
export function packSheets(): string[] {
  const library = path.resolve(import.meta.dirname, '../engine/library');
  if (!fs.existsSync(library)) return [];
  return fs
    .readdirSync(library)
    .sort()
    .filter((d) => fs.existsSync(path.join(library, d, 'fonts.css')))
    .map((d) => `/engine/library/${d}/fonts.css`);
}
