// open_pack resolves a project link or imports a package into a new project before registering it.
import fs from 'node:fs';
import path from 'node:path';
import { Project } from '../project.ts';
import { home, initProject, openPack, openProject, type ProjectEntry } from '../projects.ts';
import { packageCompositions } from './package-compositions.ts';
import { importPackage } from '../packages.ts';
import { convertItem } from './convert-project.ts';
import { importBundle } from '../bundles.ts';
import { importSource } from '../source-packages.ts';
import { componentFolders, readAny } from '../package-format.ts';
import { openProjectPackage } from '../project-package.ts';
import { download } from '../download.ts';
import { openRemotePack } from '../open-link.ts';
import { addLater } from '../media-later.ts';
import { prebuild, keepBuilds } from '../hub.ts';

type OpenOptions = { url?: string; builds?: Record<string, string>; name?: string; convertReady?: () => Promise<void> };

/**
 * A package opened as a project of its own (the website's "Open in MOGA Studio"): a new project under the MOGA home
 * named after it, the package imported as hub_import would (recorded with url), and an editable TSX composition per
 * component. On the web the Hub's prebuilt 0.x modules supply the code for custom HTML pages. Only register a
 * project once every generated composition compiles.
 */
async function openPackage(bytes: Uint8Array, o: OpenOptions = {}): Promise<ProjectEntry & { later?: number }> {
  const { manifest: m, remote } = readAny(bytes);
  // a project package is a project already: it opens as itself
  if (m.kind === 'project') return openProjectPackage(bytes, o);
  if (m.kind === 'source' && !m.components.length)
    throw new Error(
      m.presets?.length
        ? `${m.name} is a preset, which a layer takes: import it into a project (import_package), then apply it (apply_preset)`
        : `${m.name} is a skill, which an agent reads in a project: import it into one (hub_import, or import_package)`,
    );
  if (componentFolders(m).length) await o.convertReady?.();
  const built = prebuild(bytes, o.builds);
  const proposed = (o.name || m.title || m.name).replace(/[\\/:*?"<>|]/g, '-').trim() || 'package';
  const base = /^\.+$/.test(proposed) ? 'package' : proposed;
  const root = path.join(home(), 'projects');
  let dir = path.join(root, base);
  for (let n = 2; fs.existsSync(dir); n++) dir = path.join(root, `${base}-${n}`);
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(dir);
  try {
    initProject(base, dir);
    const p = new Project(dir);
    // the Hub's copy of a bundle keeps its video and sound apart: the project opens with the rest, and they come after it
    // (fetch_media), each from its pieces on the Hub it was opened from
    const hub = o.url && /^https?:/.test(o.url) ? new URL(o.url).origin : '';
    const items = m.kind === 'bundle' || m.kind === 'media';
    const later = items && hub ? Object.keys(remote) : [];
    if (items && later.length) {
      const rest = m.items.filter((i) => !later.some((rel) => rel === `media/${i.name}`));
      if (rest.length) await importBundle(p, bytes, { url: o.url, items: rest.map((i) => `${i.kind}:${i.name}`), convert: convertItem(o.convertReady) });
      addLater(
        dir,
        later.map((rel) => ({ path: rel, size: remote[rel].size, from: { hub, package: m.hash, sha256: m.files[rel], chunks: remote[rel].chunks } })),
      );
    } else if (m.kind === 'source') importSource(p, bytes, { url: o.url });
    else if (items) await importBundle(p, bytes, { url: o.url, convert: convertItem(o.convertReady) });
    else importPackage(p, bytes, { url: o.url });
    keepBuilds(dir, built);
    await packageCompositions(p, m);
    return { ...openProject(dir), ...(later.length ? { later: later.length } : {}) };
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

/** What open_pack opens: a package as a project of its own (openPackage), anything else as a packed project. Given only a
 * url, it is downloaded from there: a .moga file is read in pieces where the server can (open-link.ts), so it opens
 * before its large media are in. */
export async function openFile(
  i: OpenOptions & {
    data?: string;
    path?: string;
    signal?: AbortSignal;
  },
): Promise<ProjectEntry & { later?: number }> {
  if (!i.data && !i.path && !i.url) throw new Error('give the bytes (data), where the file is (path) or its web address (url)');
  if (!i.data && !i.path) {
    const u = new URL(i.url!);
    if (!/^https?:$/.test(u.protocol)) throw new Error('url must be a web address (http or https)');
    // a Hub package is one file to import whole; a project file is read in pieces when the server allows
    if (!/\/v1\/blobs\//.test(u.pathname)) {
      const opened = await openRemotePack(i.url!, { name: i.name, signal: i.signal });
      if (opened) return opened;
    }
    return openBytes(await download(i.url!, { label: decodeURIComponent(u.pathname.split('/').pop() || u.hostname), signal: i.signal }), i);
  }
  return openBytes(new Uint8Array(i.data ? Buffer.from(i.data, 'base64') : fs.readFileSync(i.path!)), i);
}
async function openBytes(bytes: Uint8Array, i: OpenOptions): Promise<ProjectEntry> {
  try {
    readAny(bytes);
  } catch {
    return openPack(bytes, i.name);
  }
  return openPackage(bytes, i);
}
