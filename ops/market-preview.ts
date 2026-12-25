// The throwaway project a component or a composition of MOGA Hub is drawn from before anything is imported
// (ops/market-source.ts): nothing goes into the open project, its history or its library. The package is downloaded as a
// preview (?preview=1: no download counted) into a cache under the MOGA home, one folder per version, the item and what it
// needs imported there as hub_import would and converted for the engine, each theme in a copy of its own.
// The cache keeps the KEEP versions used last and removes the rest.
import fs from 'node:fs';
import path from 'node:path';
import { importSource } from './source-packages.ts';
import { importPackage } from './packages.ts';
import type { Convert } from './bundle-compositions.ts';
import { importBundle } from './bundles.ts';
import { download } from './download.ts';
import { hubBuilds, hubUrl, info, prebuild } from './hub.ts';
import { readAny, sha, SOURCE_COMPONENT, TAG, type AnyManifest } from './package-format.ts';
import { home } from './projects.ts';
import { Project } from './project.ts';

/** How many package versions the cache keeps. */
export const KEEP = 8;
export const cacheRoot = () => path.join(home(), 'cache', 'market');

/** Keeps the KEEP versions touched last, removes the others (each a folder this cache made). */
function prune(root: string) {
  if (!fs.existsSync(root)) return;
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[0-9a-f]{16}$/.test(d.name))
    .map((d) => ({ dir: path.join(root, d.name), at: fs.statSync(path.join(root, d.name)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const d of dirs.slice(KEEP)) fs.rmSync(d.dir, { recursive: true, force: true });
}

type Package = Awaited<ReturnType<typeof info>>;
type MakePreview = (p: Project, m: AnyManifest, market: { tag: string; theme: 'light' | 'dark' }) => Promise<void>;
type Preview = { p: Project; dir: string; composition: string };
const pending = new Map<string, Promise<Preview>>();

/** A component is converted once per theme. Keep it separate from a bundle composition of the same name. */
export function previewProject(pkg: Package, item: string, theme: string | undefined, make: MakePreview, convert: Convert): Promise<Preview> {
  const variant = theme === 'dark' ? 'dark' : 'light';
  const key = JSON.stringify([cacheRoot(), pkg.name, pkg.hash, item, variant]);
  const started = pending.get(key);
  if (started) return started;
  const result = prepare(pkg, item, variant, make, convert).finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

async function prepare(pkg: Package, item: string, theme: 'light' | 'dark', make: MakePreview, convert: Convert): Promise<Preview> {
  const component = item.startsWith('component:');
  const composition = item.slice(item.indexOf(':') + 1);
  if (component && !SOURCE_COMPONENT.test(composition) && !TAG.test(composition)) throw new Error('invalid component name');
  const root = path.join(cacheRoot(), pkg.hash.slice(7, 23));
  // Source definitions share a pinned copy. Separate 0.x imports so conversions cannot overwrite a sibling's pages or package records.
  const owner = pkg.kind === 'source' ? JSON.stringify([pkg.name, 'preview-text-v1']) : JSON.stringify([pkg.name, item]);
  const dir = path.join(root, 'tsx-' + theme, sha(owner).slice(0, 16));
  if (!fs.existsSync(path.join(dir, 'moga.json'))) {
    for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: `${pkg.name} (market preview)` }, null, 2) + '\n');
  }
  const now = new Date();
  fs.utimesSync(root, now, now);
  const p = new Project(dir);
  const ready = fs.existsSync(path.join(dir, 'compositions', composition + '.tsx'));
  if (!ready) {
    const bytes = await download(`${hubUrl()}/v1/blobs/${pkg.hash}?preview=1`, {
      label: `${pkg.name}@${pkg.version}`,
      key: `hub-preview-${pkg.hash.slice(7, 39)}`,
      // on screen (the market's preview), behind what a person imports
      priority: 'soon',
    });
    const { manifest } = readAny(bytes);
    if (manifest.hash !== pkg.hash || manifest.name !== pkg.name) throw new Error(`${pkg.name} came back as another version`);
    // where MOGA cannot bundle (the web version) a component in TypeScript draws from the Hub's build of it
    prebuild(bytes, await hubBuilds(hubUrl(), bytes));
    if (manifest.kind === 'bundle') await importBundle(p, bytes, { items: [item], replace: true, skipRemote: true, convert });
    else if (manifest.kind === 'source' && component) importSource(p, bytes);
    else if (manifest.kind === 'component' && component) importPackage(p, bytes, { replace: true });
    else throw new Error(`${pkg.name} has no item ${item}`);
    if (component) await make(p, manifest, { tag: composition, theme });
  }
  prune(cacheRoot());
  return { p, dir, composition };
}
