// Project packages (FR1.2): a whole project's compositions and what they need, packed as one package (kind "project",
// package-format.ts) for MOGA Hub's market, and opened as a new project of its own, never merged into one.
// Packing takes the project's documents (moga.json without this computer's paths, TASTE.md, its tokens, compositions,
// assets, locales), its own components, skills, code rules and colour looks, how its library files them, and the media
// its compositions use. It leaves out, and says so: renders, chats, the version history, golden frames, documents,
// judgements and feedback, media no composition uses, and files a package cannot hold. Opening checks every hash first,
// writes the files into a new folder under the MOGA home and records where they came from in moga.json "from"; the
// copy is the opener's own, and the package is never read again.
import { COLOUR_DIR, colourSettingOf } from '../core/project-colour.ts';
import fs from 'node:fs';
import path from 'node:path';
import { hashesOf } from './packages.ts';
import {
  checkFileType,
  checkLicense,
  COMPOSITION_NAME,
  contentHash,
  MAX_BYTES,
  MAX_FILES,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILE,
  MEDIA_TYPES,
  NAME,
  PREVIEWS,
  projectPathKept,
  portableConfigOf,
  readAny,
  VERSION,
  zipPackage,
  type ProjectManifest,
} from './package-format.ts';
import { downloadRefused, type Project } from './project.ts';
import { tagged } from './organize.ts';
import { normaliseTags, packageTags } from './tags.ts';
import { openFiles, type ProjectEntry } from './projects.ts';
import { mediaUsed } from './media-used.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { mediaNamed } from '../core/tsx-values.ts';
import { addLater } from './media-later.ts';
import { coded } from '../core/error-code.ts';

type Files = Record<string, Uint8Array>;
export type Skipped = { path: string; why: string };

const extOf = (rel: string) => /\.([^./]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '';
/** A file under media/ that is footage, a sound or a still, not a colour look or a colour configuration. */
const isMediaFile = (rel: string) => rel.startsWith('media/') && !rel.startsWith('media/luts/') && !rel.startsWith(COLOUR_DIR + '/');

/** Why a project package leaves a file out, or null when it takes it. used: the media its compositions use. */
function whyLeftOut(rel: string, used: Set<string>): string | null {
  const top = rel.split('/')[0];
  if (top === 'out') return 'renders are made again where it is opened';
  if (top === 'chats') return 'chats stay with the project';
  if (top === 'history' || top === 'golden') return 'the version history and golden frames stay with the project';
  if (top === 'documents') return 'documents a person brought stay with the project';
  if (top === 'library' && !projectPathKept(rel)) return "the library's feedback, examples and judgements stay with the project";
  const name = rel.split('/').at(-1)!;
  if (
    !projectPathKept(rel) ||
    rel.split('/').some((s) => s.startsWith('.') || s === 'node_modules') ||
    /\.(part|lock)$/.test(name) ||
    /^(Thumbs\.db|desktop\.ini)$/.test(name)
  )
    return 'hidden or made on this computer';
  if (isMediaFile(rel) && !used.has(rel)) return 'no composition uses it';
  if (rel.startsWith(COLOUR_DIR + '/') && !used.has(rel)) return "not part of the project's colour configuration (project_colour)";
  try {
    checkFileType(rel, rel.startsWith('media/'));
  } catch (e) {
    return (e as Error).message.replace(`${rel}: `, '');
  }
  return null;
}

/** moga.json as a package carries it: without the paths of this computer (linked codebases, references outside it). */
function portableConfig(dir: string): Uint8Array {
  const c = portableConfigOf(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')) as Record<string, unknown>);
  return new TextEncoder().encode(JSON.stringify(c, null, 2) + '\n');
}

/** The compositions written in TSX (compositions/<name>.tsx), by name. */
const tsxCompositionNames = (dir: string) =>
  fs.existsSync(path.join(dir, 'compositions'))
    ? fs
        .readdirSync(path.join(dir, 'compositions'))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => f.slice(0, -4))
        .sort()
    : [];

/** The media files a TSX composition names that the project holds. Every composition is read, so those it imports
 * bring their own. */
const tsxMediaUsed = (dir: string, name: string) =>
  mediaNamed(tsxReader().tree(fs.readFileSync(path.join(dir, 'compositions', `${name}.tsx`), 'utf8')).root).filter((m) =>
    fs.statSync(path.join(dir, m), { throwIfNoEntry: false })?.isFile(),
  );

/** What a project package of this project would hold (by path), its compositions (the cover's first), and what it
 * leaves out with why. */
export function projectContents(p: Project, cover?: string): { files: Record<string, string>; compositions: string[]; skipped: Skipped[] } {
  // JSON and TSX compositions alike: a project written in TSX lists, counts and opens every one (issue #1879)
  const json = p.list('compositions');
  const all = [...json, ...tsxCompositionNames(p.dir).filter((n) => !json.includes(n))];
  if (!all.length) throw new Error('the project has no compositions to publish');
  const first = cover ?? all[0];
  if (!all.includes(first)) throw coded('composition/missing', { name: first }, `no composition "${first}": the project has ${all.slice(0, 20).join(', ')}`);
  const bad = all.find((c) => !COMPOSITION_NAME.test(c));
  if (bad) throw new Error(`composition "${bad}" has a name a package cannot carry: rename it (letters, digits, spaces, ., _ and -)`);
  const used = new Set<string>();
  for (const c of all) {
    try {
      for (const m of json.includes(c) ? mediaUsed(p, { composition: c }) : tsxMediaUsed(p.dir, c)) used.add(m);
    } catch (e) {
      throw new Error(`composition "${c}" does not read, so what it uses is unknown: ${(e as Error).message}`);
    }
  }
  // the project's colour configuration travels whole: the config and every file in its folder (project-colour.ts)
  const colour = colourSettingOf(p.config);
  if (colour) {
    const dir = path.posix.dirname(colour.config);
    const add = (d: string) => {
      for (const e of fs.readdirSync(path.join(p.dir, ...d.split('/')), { withFileTypes: true }))
        if (e.isDirectory()) add(`${d}/${e.name}`);
        else used.add(`${d}/${e.name}`);
    };
    if (fs.existsSync(path.join(p.dir, ...dir.split('/')))) add(dir);
  }
  const files: Record<string, string> = {};
  const skipped: Skipped[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(p.dir, abs).split(path.sep).join('/');
      if (e.isDirectory()) {
        // whole folders a package never takes are said once, not file by file
        const why = ['out', 'chats', 'history', 'golden', 'documents', 'node_modules', '.git'].includes(rel) ? whyLeftOut(`${rel}/x`, used) : null;
        if (why) skipped.push({ path: `${rel}/`, why });
        else if (!e.name.startsWith('.')) walk(abs);
      } else if (e.isFile()) {
        const why = whyLeftOut(rel, used);
        if (why) skipped.push({ path: rel, why });
        else files[rel] = abs;
      }
    }
  };
  walk(p.dir);
  return { files, compositions: [first, ...all.filter((c) => c !== first)], skipped };
}

export type ProjectPackOptions = {
  name?: string;
  version: string;
  title?: string;
  description?: string;
  license?: string;
  /** The composition its cover shows (default the first) */
  composition?: string;
  /** What the Marketplace finds it by (tags.ts); its library's tags, most used first, when not given. */
  tags?: string[];
  previews?: Files;
};

/** The package name a project gets when none is given: its name in lowercase letters, digits and hyphens. */
export const defaultName = (p: Project) =>
  p.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

/** Packs the whole project into one package (its bytes, manifest and what it left out), checked as opening checks it. */
export function packProjectPackage(p: Project, o: ProjectPackOptions): { bytes: Uint8Array; manifest: ProjectManifest; skipped: Skipped[] } {
  const refused = downloadRefused(p.config.view);
  if (refused) throw new Error(refused);
  const name = o.name ?? defaultName(p);
  if (!NAME.test(name))
    throw new Error(`invalid package name "${name}": give name (lowercase letters, digits and -, with an optional @scope/), e.g. launch-film`);
  if (!VERSION.test(o.version || '')) throw new Error(`invalid version "${o.version}": use major.minor.patch, e.g. 1.0.0`);
  const { files: where, compositions, skipped } = projectContents(p, o.composition);
  const files: Files = {};
  for (const [rel, abs] of Object.entries(where)) files[rel] = rel === 'moga.json' ? portableConfig(p.dir) : new Uint8Array(fs.readFileSync(abs));
  const media = Object.entries(files).filter(
    ([rel]) => isMediaFile(rel) && MEDIA_TYPES.concat(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg']).includes(extOf(rel)),
  );
  const size = Object.entries(files).reduce((n, [rel, b]) => n + (isMediaFile(rel) ? 0 : b.length), 0);
  if (Object.keys(files).length > MAX_FILES) throw new Error(`${Object.keys(files).length} files; a package holds at most ${MAX_FILES}`);
  if (size > MAX_BYTES) throw new Error(`${(size / 1048576).toFixed(1)} MB besides its media; a package holds at most ${MAX_BYTES / 1048576} MB`);
  for (const [rel, b] of media)
    if (b.length > MAX_MEDIA_FILE) throw new Error(`${rel}: ${(b.length / 1048576).toFixed(1)} MB; a media file is at most ${MAX_MEDIA_FILE / 1048576} MB`);
  const total = media.reduce((n, [, b]) => n + b.length, 0);
  if (total > MAX_MEDIA_BYTES)
    throw new Error(`its compositions use ${(total / 1048576).toFixed(0)} MB of media; a package's media are at most ${MAX_MEDIA_BYTES / 1048576} MB together`);
  for (const n of Object.keys(o.previews ?? {})) if (!PREVIEWS.includes(n)) throw new Error(`unknown preview ${n}: give ${PREVIEWS.join(' and ')}`);
  const hashes = hashesOf(files);
  const tags = o.tags !== undefined ? normaliseTags(o.tags) : packageTags([], Object.values(tagged(p)));
  const manifest: ProjectManifest = {
    format: 1,
    kind: 'project',
    name,
    version: o.version,
    title: o.title ?? p.name,
    description: o.description ?? '',
    license: checkLicense(o.license ?? 'MIT'),
    compositions,
    ...(tags.length ? { tags } : {}),
    files: hashes,
    hash: contentHash(hashes),
  };
  const bytes = zipPackage(manifest, files, o.previews);
  readAny(bytes);
  return { bytes, manifest, skipped };
}

/** Where a project opened from a package came from, kept in its moga.json "from". */
export type PackageOrigin = { package: string; version: string; hash: string; title: string; license: string; url?: string };

/**
 * Opens a project package as a new project under the MOGA home (named after it, or `name`; a taken name gets -2),
 * every file checked first. The Hub's copy keeps its video and sound apart: the project opens with the rest and they
 * come after it (fetch_media), each from its pieces on the Hub it came from (url).
 */
export function openProjectPackage(bytes: Uint8Array, o: { url?: string; name?: string } = {}): ProjectEntry & { later?: number; from: PackageOrigin } {
  const { manifest: m, files, remote } = readAny(bytes);
  if (m.kind !== 'project') throw new Error('this package is not a project; import it into one with import_package or hub_import');
  const hub = o.url && /^https?:/.test(o.url) ? new URL(o.url).origin : '';
  const later = Object.keys(remote);
  if (later.length && !hub) throw new Error('this is the Hub copy, its video and sound kept apart; open it from the Hub (hub_import)');
  const from: PackageOrigin = {
    package: m.name,
    version: m.version,
    hash: m.hash,
    title: m.title,
    license: m.license,
    ...(o.url ? { url: o.url } : {}),
  };
  const entry = openFiles(files, (o.name || m.title || m.name).replace(/[\\/:*?"<>|]/g, '-').trim() || 'project', (dir) => {
    const file = path.join(dir, 'moga.json');
    const c = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    fs.writeFileSync(file, JSON.stringify({ ...c, from }, null, 2) + '\n');
    for (const sub of ['compositions', 'assets', 'media']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    if (later.length)
      addLater(
        dir,
        later.map((rel) => ({ path: rel, size: remote[rel].size, from: { hub, package: m.hash, sha256: m.files[rel], chunks: remote[rel].chunks } })),
      );
  });
  return { ...entry, ...(later.length ? { later: later.length } : {}), from };
}
