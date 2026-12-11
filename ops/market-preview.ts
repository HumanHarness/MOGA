// What the Studio's market preview tab (studio/features/market-preview.tsx) draws for a component or a composition of
// MOGA Hub before anything is imported: a stage document and its tokens, as the stage takes them inline. Nothing goes
// into the open project, its history or its library.
// - A component: the Hub's own live preview of its package (GET /v1/stage/<hash>, hub/stage.ts): the document that
//   draws it framed as preview_component frames it, with its built code, its default props and its preview length.
// - A composition of a bundle: the package is downloaded as a preview (?preview=1: no download counted) into a cache
//   under the MOGA home, one throwaway project per version, the composition and what it needs imported there as
//   hub_import would (its components, nested compositions, pictures), and its stage document read from that project.
//   Video and sound the Hub keeps apart are not downloaded: the document plays them from the Hub (…/file?preview=1).
// The cache keeps the KEEP versions used last and removes the rest.
import fs from 'node:fs';
import path from 'node:path';
import type { Doc } from '../core/types.ts';
import { importBundle } from './bundles.ts';
import { download } from './download.ts';
import { hubUrl, info } from './hub.ts';
import { readAny } from './package-format.ts';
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
    const r = await fetch(`${hubUrl()}/v1/stage/${pkg.hash}`, { headers: mogaAgent() });
    if (!r.ok) throw new Error(`the Hub has no preview of ${name} (${r.status})`);
    const stage = (await r.json()) as { items: { tag: string; doc?: Doc; error?: string }[]; tokens: unknown };
    const one = stage.items.find((i) => i.tag === what);
    if (!one) throw new Error(`${name} has no component "${what}"`);
    if (!one.doc) throw new Error(`${name}'s ${what} has no preview: ${one.error ?? 'it does not build'}`);
    return {
      kind,
      name: what,
      doc: one.doc,
      tokens: stage.tokens,
      ...(one.doc.meta?.duration !== undefined ? { duration: Number(one.doc.meta.duration) } : {}),
    };
  }
  // a composition: imported into this version's own throwaway project, never the open one
  const dir = path.join(cacheRoot(), pkg.hash.slice(7, 23));
  if (!fs.existsSync(path.join(dir, 'moga.json'))) {
    for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: `${pkg.name} (market preview)` }, null, 2) + '\n');
  }
  const now = new Date();
  fs.utimesSync(dir, now, now);
  const p = new Project(dir);
  if (!p.list('compositions').includes(what)) {
    const bytes = await download(`${hubUrl()}/v1/blobs/${pkg.hash}?preview=1`, {
      label: `${pkg.name}@${pkg.version}`,
      key: `hub-preview-${pkg.hash.slice(7, 39)}`,
    });
    if (readAny(bytes).manifest.hash !== pkg.hash) throw new Error(`${name} came back as another version`);
    importBundle(p, bytes, { items: [item], replace: true, skipRemote: true });
  }
  prune(cacheRoot());
  // what it shows from the project's media/ is the bundle's media item of that name, played from the Hub
  const media = new Set((pkg.items ?? []).filter((i) => i.kind === 'media').map((i) => i.name));
  const doc = mapMedia(p.stageDoc(what), (src) => {
    const rel = src.replace(/^\//, '').replace(/^media\//, '');
    return src.replace(/^\//, '').startsWith('media/') && media.has(rel) && !fs.existsSync(path.join(dir, 'media', rel)) ? fileUrl(pkg.hash, rel) : null;
  }) as Doc;
  return { kind, name: what, doc, tokens: p.tokens(), duration: +MG.duration(p.compiled({ composition: what })).toFixed(3) };
}
