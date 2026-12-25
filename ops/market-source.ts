// A component or a composition of MOGA Hub as the engine's source, for the Studio's preview of it before it is
// imported (studio/features/market-stage.tsx, GET /api/engine-source?package=): the item in its throwaway project under
// the cache (ops/market-preview.ts), converted there as an older project's composition is.
import fs from 'node:fs';
import { loadFormat } from './format-load.ts';
import { folderFiles } from './packages.ts';
import { sourceDir } from './source-packages.ts';
import path from 'node:path';
import { packageCompositions } from './registry/package-compositions.ts';
import { sourceFiles, type EngineFiles } from './engine-preview.ts';
import { convertProject } from './registry/convert-project.ts';
import { info } from './hub.ts';
import { previewProject } from './market-preview.ts';

/** How large an item's page files may be together to go to its preview in the web version. */
const PAGES = 64 * 1024 * 1024;

/** The files an item's `<Html>` pages can read in the web version, by path in base64: its preview project's pages/ and its
 * packages' own. The preview's frame reaches no project, so it is handed these and nothing else (runtime/engine-pages.ts). */
function pageFilesOf(dir: string, source: EngineFiles): Record<string, string> | undefined {
  if (!('files' in source) || !Object.values(source.files).some((text) => /<Html\b/.test(text))) return undefined;
  const out: Record<string, string> = {};
  let bytes = 0;
  for (const under of ['pages', 'packages', 'media', 'assets']) {
    const root = path.join(dir, under);
    if (!fs.existsSync(root)) continue;
    for (const [file, data] of Object.entries(folderFiles(root))) {
      if (/\.tsx?$/.test(file)) continue;
      if ((bytes += data.length) > PAGES) throw new Error(`the pages of this item are over ${PAGES / 1024 / 1024} MB together: import it to see it`);
      out[`${under}/${file}`] = Buffer.from(data).toString('base64');
    }
  }
  return out;
}

/** The sandbox cannot read the preview project. Send only fonts in the verified package, never
 * resolve a path supplied by its CSS against the open project or the network. */
function marketFonts(dir: string, name: string) {
  const root = sourceDir(dir, name);
  const sheet = path.join(root, 'fonts.css');
  if (!fs.existsSync(sheet)) return undefined;
  const fonts = Object.entries(folderFiles(root)).filter(([file]) => /\.(woff2|otf|ttf)$/i.test(file));
  return { css: fs.readFileSync(sheet, 'utf8'), files: Object.fromEntries(fonts.map(([file, bytes]) => [file, Buffer.from(bytes).toString('base64')])) };
}

/** The item's engine source, or why the engine cannot draw it, with the throwaway project's folder (the clips and
 * pictures it names). A component that builds its own DOM comes as a page the engine shows (`<Html>`, docs/decisions/
 * gpu-engine.md, "Browser content"). */
export async function marketSource(
  name: string,
  item: string,
  theme?: string,
): Promise<{ source: EngineFiles; pages?: Record<string, string>; dir: string; publicHash?: string; fonts?: ReturnType<typeof marketFonts> }> {
  const [kind, ...rest] = item.split(':');
  const what = rest.join(':');
  if ((kind !== 'component' && kind !== 'composition') || !what) throw new Error(`item is component:<tag> or composition:<name>, not "${item}"`);
  // Home can ask before the first project operation has loaded the web tab's TSX reader.
  const [pkg] = await Promise.all([info(name), loadFormat()]);
  const { p, dir, composition } = await previewProject(pkg, item, theme, packageCompositions);
  if (kind === 'component') {
    const source = sourceFiles(path.join(dir, 'compositions', composition + '.tsx'));
    return {
      source,
      dir,
      ...(pkg.kind === 'source' && pkg.visibility === 'public' && pkg.listed ? { publicHash: pkg.hash } : {}),
      pages: pageFilesOf(dir, source),
      fonts: pkg.kind === 'source' ? marketFonts(dir, pkg.name) : undefined,
    };
  }
  // a composition still in JSON is converted in its throwaway project, as the project a person makes of it is when opened
  const file = path.join(dir, 'compositions', `${composition}.tsx`);
  if (!fs.existsSync(file)) await convertProject({ project: p }, { theme: theme === 'dark' ? 'dark' : 'light' });
  const source = sourceFiles(file);
  return { source, dir, pages: pageFilesOf(dir, source) };
}
