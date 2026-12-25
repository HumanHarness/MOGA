// A component or a composition of MOGA Hub as the engine's source, for the Studio's preview of it before it is
// imported (studio/features/market-stage.tsx, GET /api/engine-source?package=): the item in its throwaway project under
// the cache (ops/market-preview.ts), converted there as an older project's composition is.
import { sha } from './package-format.ts';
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

// Only this reviewed self-contained page can run in a Marketplace preview. Its scripts
// never navigate. CSP alone cannot prevent a frame navigating itself. Recheck on regeneration.
export function marketDevice(dir: string) {
  const bytes = folderFiles(sourceDir(dir, '@moga/product-ui'))['pages/device-3d.html'];
  const html = bytes && new TextDecoder().decode(bytes).replaceAll('\r\n', '\n');
  return html && sha(html) === '9c3313b060671767d1315ea6a87606be001547ea7d074fd762b59a7533d8e802' ? html : undefined;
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
): Promise<{ source: EngineFiles; deviceHtml?: string; dir: string; publicHash?: string; fonts?: ReturnType<typeof marketFonts> }> {
  const [kind, ...rest] = item.split(':');
  const what = rest.join(':');
  if ((kind !== 'component' && kind !== 'composition') || !what) throw new Error(`item is component:<tag> or composition:<name>, not "${item}"`);
  // Home can ask before the first project operation has loaded the web tab's TSX reader.
  const [pkg] = await Promise.all([info(name), loadFormat()]);
  const { p, dir, composition } = await previewProject(pkg, item, theme, packageCompositions);
  if (kind === 'component')
    return {
      source: sourceFiles(path.join(dir, 'compositions', composition + '.tsx')),
      dir,
      ...(pkg.kind === 'source' && pkg.visibility === 'public' && pkg.listed ? { publicHash: pkg.hash } : {}),
      deviceHtml: pkg.kind === 'source' && pkg.name === '@moga/product-ui' && what === 'device-3d' ? marketDevice(dir) : undefined,
      fonts: pkg.kind === 'source' ? marketFonts(dir, pkg.name) : undefined,
    };
  // a composition still in JSON is converted in its throwaway project, as the project a person makes of it is when opened
  const file = path.join(dir, 'compositions', `${composition}.tsx`);
  if (!fs.existsSync(file)) await convertProject({ project: p }, { theme: theme === 'dark' ? 'dark' : 'light' });
  return { source: sourceFiles(file), dir };
}
