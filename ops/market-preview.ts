// What the Studio's market preview tab (studio/features/market-preview.tsx) draws for a component or a composition of
// MOGA Hub before anything is imported: a stage document and its tokens, as the stage takes them inline. Nothing goes
// into the open project, its history or its library.
// - A component: only the selected module gets a placement, using the publisher's own framing.
// - A composition of a bundle: the package is downloaded as a preview (?preview=1: no download counted) into a cache
//   under the MOGA home, one throwaway project per version, the composition and what it needs imported there as
//   hub_import would (its components, nested compositions, pictures), and its stage document read from that project.
//   Video and sound the Hub keeps apart are not downloaded: the document plays them from the Hub (…/file?preview=1).
// The cache keeps the KEEP versions used last and removes the rest.
import fs from 'node:fs';
import path from 'node:path';
import { readBuilds } from '../core/component-builds.ts';
import { marketDoc, previewTokens } from './market-component.ts';
import type { Doc } from '../core/types.ts';
import { importSource } from './source-packages.ts';
import { importPackage } from './packages.ts';
import { importBundle } from './bundles.ts';
import { download } from './download.ts';
import { hubBuilds, hubUrl, info, prebuild } from './hub.ts';
import { readAny, sha, SOURCE_COMPONENT, TAG, type AnyManifest } from './package-format.ts';
import { home } from './projects.ts';
import { MG, Project } from './project.ts';
import { mogaAgent } from './user-agent.ts';

/** How many package versions the cache keeps. */
export const KEEP = 8;
export const cacheRoot = () => path.join(home(), 'cache', 'market');

export type MarketStage = { kind: 'component' | 'composition'; name: string; doc: Doc; tokens: unknown; duration?: number };

/** A file of a version, as a preview asks for it (not counted as a download). */
const fileUrl = (hash: string, name: string) => `${hubUrl()}/v1/items/${hash}/media/${encodeURIComponent(name)}/file?preview=1`;

/** Every media path a document names (a picture's or a clip's src, a sound's), rewritten by `to`. */
function mapMedia(doc: unknown, to: (src: string) => string | null): unknown {
  if (Array.isArray(doc)) return doc.map((x) => mapMedia(x, to));
  if (!doc || typeof doc !== 'object') return doc;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) out[k] = k === 'src' && typeof v === 'string' ? (to(v) ?? v) : mapMedia(v, to);
  return out;
}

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

export async function marketStage(name: string, item: string): Promise<MarketStage> {
  const [kind, ...rest] = item.split(':');
  const what = rest.join(':');
  if ((kind !== 'component' && kind !== 'composition') || !what) throw new Error(`item is component:<tag> or composition:<name>, not "${item}"`);
  const pkg = await info(name);
  if (kind === 'component') {
    const r = await fetch(`${hubUrl()}/v1/builds/${pkg.hash}`, { headers: mogaAgent() });
    if (!r.ok) throw new Error(`the Hub has no preview of ${name} (${r.status})`);
    const builds = readBuilds(await r.json(), pkg.hash);
    const one = builds.items.find((i) => i.tag === what);
    if (!one) throw new Error(`${name} has no component "${what}"`);
    if (one.code === undefined) throw new Error(`${name}'s ${what} has no preview: ${one.error}`);
    const doc = marketDoc(one, pkg.hash);
    return { kind, name: what, doc, tokens: previewTokens(), ...(doc.meta?.duration !== undefined ? { duration: Number(doc.meta.duration) } : {}) };
  }
  const { p, dir } = await previewProject(pkg, item);
  // what it shows from the project's media/ is the bundle's media item of that name, played from the Hub
  const media = new Set((pkg.items ?? []).filter((i) => i.kind === 'media').map((i) => i.name));
  const doc = mapMedia(p.stageDoc(what), (src) => {
    const rel = src.replace(/^\//, '').replace(/^media\//, '');
    return src.replace(/^\//, '').startsWith('media/') && media.has(rel) && !fs.existsSync(path.join(dir, 'media', rel)) ? fileUrl(pkg.hash, rel) : null;
  }) as Doc;
  return { kind, name: what, doc, tokens: p.tokens(), duration: +MG.duration(p.compiled({ composition: what })).toFixed(3) };
}

type Package = Awaited<ReturnType<typeof info>>;
type MakePreview = (p: Project, m: AnyManifest, market: { tag: string; theme: 'light' | 'dark' }) => Promise<void>;
type Preview = { p: Project; dir: string; composition: string };
const pending = new Map<string, Promise<Preview>>();

/** A component is converted once per theme. Keep it separate from a bundle composition of the same name. */
export function previewProject(pkg: Package, item: string, theme?: string, make?: MakePreview): Promise<Preview> {
  const variant = theme === 'dark' ? 'dark' : 'light';
  const key = JSON.stringify([cacheRoot(), pkg.name, pkg.hash, item, variant, !!make]);
  const started = pending.get(key);
  if (started) return started;
  const result = prepare(pkg, item, variant, make).finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

async function prepare(pkg: Package, item: string, theme: 'light' | 'dark', make?: MakePreview): Promise<Preview> {
  const component = item.startsWith('component:');
  const composition = item.slice(item.indexOf(':') + 1);
  if (component && !SOURCE_COMPONENT.test(composition) && !TAG.test(composition)) throw new Error('invalid component name');
  const root = path.join(cacheRoot(), pkg.hash.slice(7, 23));
  // Source definitions share a pinned copy. Separate 0.x imports so conversions cannot overwrite a sibling's pages or package records.
  const owner = pkg.kind === 'source' ? JSON.stringify([pkg.name, 'preview-text-v1']) : JSON.stringify([pkg.name, item]);
  // converted for the engine (`make`), each theme in a copy of its own; else the stage's documents, read as they came
  const dir = make ? path.join(root, 'tsx-' + theme, sha(owner).slice(0, 16)) : root;
  if (!fs.existsSync(path.join(dir, 'moga.json'))) {
    for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: `${pkg.name} (market preview)` }, null, 2) + '\n');
  }
  const now = new Date();
  fs.utimesSync(root, now, now);
  const p = new Project(dir);
  const ready = fs.existsSync(path.join(dir, 'compositions', composition + '.tsx')) || (!component && p.list('compositions').includes(composition));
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
    if (manifest.kind === 'bundle') importBundle(p, bytes, { items: [item], replace: true, skipRemote: true });
    else if (manifest.kind === 'source' && component) importSource(p, bytes);
    else if (manifest.kind === 'component' && component) importPackage(p, bytes, { replace: true });
    else throw new Error(`${pkg.name} has no item ${item}`);
    if (component) {
      if (!make) throw new Error('component preview requires a placement');
      await make(p, manifest, { tag: composition, theme });
    }
  }
  prune(cacheRoot());
  return { p, dir, composition };
}
