// The package format (FR1.2), on its own so the online library's edge service reads packages exactly as MOGA does:
// the manifest, the content hash and the checks a package passes before anything reads it. No disk, no project.
//   <name>-<version>.mogapkg  a zip:
//     moga-package.json       { format: 1, kind: "component", name, version, tag, title, description, license,
//                               files: { "<path in the component's folder>": "<sha256 hex>" }, hash: "sha256-<hex>" }
//     component/<path>        the component's folder as it was packed (component.tsx, schema.json, its own modules)
//     preview/<theme>.png     how it looks, light and dark (optional; not part of the hash: a picture of the code, not
//                             the code, so a new picture never makes a new version)
// A bundle is a library folder's worth of things in one package: { format: 1, kind: "bundle", name, version, title,
// description, license, folder, items: [{ kind: component | skill | rule | lut | token | media | composition, name }], files: { "<path in
// the project>": "<sha256 hex>" }, hash }, its files under bundle/ at the paths they take in a project
// (components/<tag>/…, skills/<name>/…, a code rule as lint/<id>.ts, a TASTE.md rule as taste/<id>.json, a colour look
// as media/luts/<name>.cube, a design token as tokens/<path>.json: its DTCG node, { $type, $value, … }, which an
// import adds to the project's own tokens file, a media file (footage, a sound, a still) as media/<path>, a composition
// as compositions/<name>/…: export_item's folder of it without its media and components, which are items beside it). A
// component package holds only code, text, data, fonts and pictures (FILE_TYPES); a bundle's media items may also be
// video or sound (MEDIA_TYPES). A media file is either in the zip (a package file passed by hand) or, as the Hub keeps
// it, outside: the manifest's remote lists it by its size and its CHUNK-sized pieces' hashes, fetched apart and checked
// against its hash in files (which the package hash covers, so where the bytes travel never changes the package).
// A project package is a whole project's compositions and what they need: { format: 1, kind: "project", name, version,
// title, description, license, compositions: [<name>, …] (the cover's first), files, remote?, hash }, its files under
// project/ at the paths they take in a project (moga.json, TASTE.md, compositions/…, components/…, media/…). It is
// never merged whole into a project: it opens as a new one (project-package.ts), or gives single items (project-items.ts).
// A media package is pictures, video and sound only: a bundle's shape ({ format: 1, kind: "media", …, folder, items,
// files, remote?, hash }) whose items are all media, its files under media-package/ at media/<path>, each item with
// what it is (media: type, use, duration, size, loop, credit…, media-meta.ts), under an open media licence. The Hub
// lists it only when asked (kind media), as a MOGA from before it refuses one.
// A source package is components in the engine's format (docs/decisions/tsx-format.md#refs): { format: 1, kind:
// "source", name, version, title, description, license, engine: "<the format version it is written in>", components:
// [<file name without .tsx>, …], tags?, files, hash }, its files under source/ at their paths in the package's folder
// (<component>.tsx, what they import, fonts.css); a preset shared as a file is one too, `presets` naming its
// <name>.layer.tsx, which a layer takes instead of placing. It is kept whole in a project's packages/<name>/ and imported there by
// name (`import Card from '@moga/motion/title-card.tsx'`), never copied into the project's own components; a SKILL.md
// at its top teaches an agent to use it. The Hub
// lists it only when asked (kind source), as a MOGA from before it refuses one.
import crypto from 'node:crypto';
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { NAME, FILE_TYPES } from '../core/source-package-file.ts';
import { TOKEN_TYPES } from '../core/types.ts';
import { LICENSES } from '../core/library.ts';
import { parseCube } from '../core/grade.ts';
import { COLOUR_CONFIG_EXT, COLOUR_DIR } from '../core/project-colour.ts';
import { checkMediaInfo, checkMediaLicence, mediaTypeOf, type MediaInfo } from './media-meta.ts';
import { normaliseTags } from './tags.ts';

export { NAME, FILE_TYPES };
export const EXT = '.mogapkg';
export const MANIFEST = 'moga-package.json';
export const PREFIX = 'component/';
export const BUNDLE_PREFIX = 'bundle/';
export const PROJECT_PREFIX = 'project/';
export const SOURCE_PREFIX = 'source/';
export const MEDIA_PACKAGE_PREFIX = 'media-package/';
/** The kinds of package, and the folder of the zip each keeps its files in. */
export const PACKAGE_KINDS = ['component', 'bundle', 'project', 'media', 'source'] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];
const prefixOf = (kind: PackageKind) =>
  kind === 'component'
    ? PREFIX
    : kind === 'bundle'
      ? BUNDLE_PREFIX
      : kind === 'media'
        ? MEDIA_PACKAGE_PREFIX
        : kind === 'source'
          ? SOURCE_PREFIX
          : PROJECT_PREFIX;
/** Video and sound a bundle's media item or a project's media may be (besides a picture). */
export const MEDIA_TYPES = ['mp4', 'webm', 'mov', 'm4v', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus'];
export const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg'];
const extOf = (rel: string) => /\.([^./]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '';
/** A media item's name: its path under media/ (footage/city-night.mp4), a video, sound or picture; not a colour look. */
export const MEDIA_NAME = /^(?!luts\/)(?:[A-Za-z0-9][\w .-]{0,79}\/){0,3}[A-Za-z0-9][\w .-]{0,119}$/;
export const isMediaName = (name: string) =>
  MEDIA_NAME.test(name) && !name.split('/').some((s) => s.endsWith('.') || s.endsWith(' ')) && [...MEDIA_TYPES, ...PICTURES].includes(extOf(name));
/** A media file's pieces, when it travels outside the zip: each at most CHUNK bytes (the Hub's cloud chunks). */
export const CHUNK = 32 * 1024 * 1024;
/** The most one media file may be, and all of a bundle's together. */
export const MAX_MEDIA_FILE = 256 * 1024 * 1024;
export const MAX_MEDIA_BYTES = 1024 * 1024 * 1024;
export const CHUNK_HASH = /^sha256-[0-9a-f]{64}$/;
export type Remote = Record<string, { size: number; chunks: string[] }>;
/** Refuses a file a package may not hold, naming it; media (a bundle's media/ file) may also be video or sound. */
/** A file of a project's colour configuration (ops/project-colour.ts): the config and the LUTs and CDLs it names, in
 * the formats OpenColorIO reads. Only a project package carries one; MOGA before #2003 refuses such a package. */
export const COLOUR_CONFIG_FILE = new RegExp(`^${COLOUR_DIR}/[^/]+/.+${COLOUR_CONFIG_EXT.source}`, 'i');
export function checkFileType(rel: string, media = false): void {
  const ext = extOf(rel);
  if (media && COLOUR_CONFIG_FILE.test(rel)) return;
  if (media && MEDIA_TYPES.includes(ext)) return;
  if (!FILE_TYPES.includes(ext))
    throw new Error(
      /^(mp4|mov|webm|mkv|avi|m4v|mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(ext)
        ? `${rel}: a package holds no video or sound outside a bundle's media items (media/…)`
        : `${rel}: a package holds code, text, data, fonts and pictures (${FILE_TYPES.join(', ')}), not .${ext || '(no extension)'}`,
    );
}
/** The kinds of thing a bundle carries, and where each lives in a project. */
export const BUNDLE_KINDS = ['component', 'skill', 'rule', 'lut', 'token', 'media', 'composition'] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];
/** What the Hub lists one by one: a bundle's kinds, and a layer package's layer (docs/decisions/hub.md#shared-layers). */
export const ITEM_KINDS = [...BUNDLE_KINDS, 'layer'] as const;
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const RULE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** A colour look's name: its file is media/luts/<name>.cube. */
export const LUT_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** A design token's name, its path in the tokens tree (iu.type.body): its file is tokens/<name>.json. */
export const TOKEN_NAME = /^(?=.{1,160}$)[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/;
/** The token types a bundle may carry: the ones a project's tokens file holds (ops/tokens.ts). */
export { TOKEN_TYPES } from '../core/types.ts';
/** Refuses a token file that is not one DTCG token of a known type, naming it. */
export function checkTokenNode(name: string, text: string): Record<string, unknown> {
  let n: unknown;
  try {
    n = JSON.parse(text);
  } catch {
    throw new Error(`token ${name}: tokens/${name}.json is not JSON`);
  }
  if (!n || typeof n !== 'object' || Array.isArray(n) || !('$value' in n))
    throw new Error(`token ${name}: tokens/${name}.json is not a token ({ $type, $value })`);
  const t = (n as { $type?: unknown }).$type;
  if (!(TOKEN_TYPES as readonly unknown[]).includes(t))
    throw new Error(`token ${name}: its $type is ${JSON.stringify(t)}, not one of ${TOKEN_TYPES.join(', ')}`);
  return n as Record<string, unknown>;
}
/** Which item a file of a bundle belongs to, from its path, or null when it belongs to none. */
export function itemOfPath(rel: string): { kind: BundleKind; name: string } | null {
  const s = rel.split('/');
  if (s[0] === 'components' && s.length >= 3 && TAG.test(s[1])) return { kind: 'component', name: s[1] };
  // a composition is export_item's folder of it (bundle-compositions.ts)
  if (s[0] === 'compositions' && s.length >= 3 && COMPOSITION_NAME.test(s[1])) return { kind: 'composition', name: s[1] };
  if (s[0] === 'skills' && s.length >= 3 && SKILL_NAME.test(s[1])) return { kind: 'skill', name: s[1] };
  if (s[0] === 'taste' && s.length === 2 && s[1].endsWith('.json') && RULE_ID.test(s[1].slice(0, -5))) return { kind: 'rule', name: s[1].slice(0, -5) };
  if (s[0] === 'media' && s[1] === 'luts' && s.length === 3 && s[2].endsWith('.cube') && LUT_NAME.test(s[2].slice(0, -5)))
    return { kind: 'lut', name: s[2].slice(0, -5) };
  if (s[0] === 'media' && isMediaName(s.slice(1).join('/'))) return { kind: 'media', name: s.slice(1).join('/') };
  if (s[0] === 'tokens' && s.length === 2 && s[1].endsWith('.json') && TOKEN_NAME.test(s[1].slice(0, -5))) return { kind: 'token', name: s[1].slice(0, -5) };
  if (s[0] === 'lint' && s.length === 2 && s[1].endsWith('.ts') && RULE_ID.test(s[1].slice(0, -3))) return { kind: 'rule', name: s[1].slice(0, -3) };
  return null;
}
export const PREVIEW = 'preview/';
export const PREVIEWS = ['light.png', 'dark.png'];
/** Big enough for a kit with a full CJK font, high-precision colour looks or many full-size pictures, small enough for
 * the Hub to read a package in one go inside its Worker's memory. */
export const MAX_BYTES = 32 * 1024 * 1024;
export const MAX_FILES = 500;
/** The most a package file itself may be: its files barely compress (fonts and pictures are compressed already), plus
 * its two covers. */
export const MAX_PACKAGE_BYTES = MAX_BYTES + 8 * 1024 * 1024;
export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
/** A custom element name: lowercase, at least one hyphen; moga- is MOGA's own. */
export const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const RESERVED = /^(moga-|annotation-xml$|color-profile$|font-face|missing-glyph$)/;
/** The element's source, in the order one is looked for (a folder has one). */
export const SOURCE_NAMES = ['component.tsx', 'component.ts', 'component.jsx', 'component.js'] as const;

/** The licences a package may carry (core/library.ts). */
export { LICENSES };
/** Of those, the ones whose terms follow the code into a project that copies it. */
export const COPYLEFT = new Set(['CC-BY-SA-4.0', 'MPL-2.0', 'LGPL-3.0-or-later', 'GPL-3.0-or-later']);

/** The licence as its SPDX id, or an error naming the ones a package may carry. */
export function checkLicense(license: string): string {
  const id = LICENSES.find((l) => l.toLowerCase() === license.trim().toLowerCase());
  if (!id) throw new Error(`licence "${license}" is not one the Hub takes: everything on it is free to use and change, so use one of ${LICENSES.join(', ')}`);
  return id;
}

export function checkTag(tag: string): void {
  if (!TAG.test(tag || '')) throw new Error(`invalid component name "${tag}": lowercase letters and digits with at least one hyphen, e.g. price-ticker`);
  if (RESERVED.test(tag)) throw new Error(`"${tag}" is reserved (moga- names are MOGA's own)`);
}

/** What an item shows, in words (descriptions.ts): carried in a manifest outside the hash, so the Marketplace and an
 * agent read what a thing is without downloading it, and an import writes it back where the project had none. */
export type Described = { text: string; spans?: { from: number; to: number; text: string }[] };
/** A described as a manifest may carry it: text up to 2,000 characters, at most 50 spans; anything else is dropped. */
export function checkDescribed(v: unknown): Described | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const d = v as { text?: unknown; spans?: unknown };
  const text = typeof d.text === 'string' ? d.text.trim().slice(0, 2000) : '';
  if (!text) return undefined;
  const spans = (Array.isArray(d.spans) ? d.spans : [])
    .filter(
      (m): m is { from: number; to: number; text: string } =>
        !!m && Number.isFinite(m.from) && Number.isFinite(m.to) && typeof m.text === 'string' && !!m.text.trim(),
    )
    .slice(0, 50)
    .map((m) => ({ from: +m.from, to: +m.to, text: m.text.trim().slice(0, 300) }));
  return { text, ...(spans.length ? { spans } : {}) };
}

export type BundleManifest = {
  format: 1;
  kind: 'bundle';
  name: string;
  version: string;
  title: string;
  description: string;
  license: string;
  /** The library folder it was packed from, and is filed in when imported. */
  folder: string;
  items: ManifestItem[];
  /** What the Marketplace finds it by (tags.ts): its own, else what its items share most. Outside the hash. */
  tags?: string[];
  /** Each file by the path it takes in a project, with the sha256 of its bytes. */
  files: Record<string, string>;
  /** Media files kept outside the zip (on the Hub): each by its size and its pieces' hashes, in order. */
  remote?: Remote;
  hash: string;
};

/** One item as a manifest lists it. A media item may say what it is (media), with a title and a description of its
 * own; none of it is in the content hash. */
export type ManifestItem = {
  kind: BundleKind;
  name: string;
  /** the tags it had where it was packed, put on it again where it is imported (tags.ts) */
  tags?: string[];
  title?: string;
  description?: string;
  media?: MediaInfo;
  /** What it shows, as describe said it where it was packed (text and spans; outside the hash). */
  described?: Described;
};

/** Pictures, video and sound in one package: a bundle's shape, every item media. */
export type MediaManifest = Omit<BundleManifest, 'kind'> & { kind: 'media' };
/** The packages a project imports item by item. */
export type ItemsManifest = BundleManifest | MediaManifest;
export type AnyManifest = Manifest | ItemsManifest | ProjectManifest | SourceManifest;

/** Components in the engine's format, kept whole in a project's packages/<name>/ and imported there by name. */
export type SourceManifest = {
  format: 1;
  kind: 'source';
  /** @scope/name, as a composition imports it */
  name: string;
  version: string;
  title: string;
  description: string;
  license: string;
  /** The version of the format its files are written in (moga.json's "format"). */
  engine: string;
  /** Its components, each the file <name>.tsx at the package's top. */
  components: string[];
  /** Its presets (docs/decisions/tsx-format.md#presets), each the file <name>.layer.tsx at the package's top. */
  presets?: string[];
  /** A layer's video and sound kept outside the zip by the Hub, as a bundle's media are. */
  remote?: Remote;
  /** What the Marketplace finds it by (tags.ts). Outside the hash. */
  tags?: string[];
  /** Each file by its path in the package's folder, with the sha256 of its bytes. */
  files: Record<string, string>;
  hash: string;
};
/** A source package's component: the file name a composition imports, without .tsx. */
export const SOURCE_COMPONENT = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** The skill that teaches an agent to use a source package, at its top: read from there as one of the project's
 * (agent/skills.ts), so it comes and goes with the package. */
export const SOURCE_SKILL = 'SKILL.md';
/** What a preset's file ends with, in a project and in a package. */
export const PRESET_EXT = '.layer.tsx';
/** The format versions a source package may say it is written in. */
export const FORMAT_VERSION = /^\d+\.\d+$/;

export type ProjectManifest = {
  format: 1;
  kind: 'project';
  name: string;
  version: string;
  title: string;
  description: string;
  license: string;
  /** Its compositions by name, the one its cover shows first. */
  compositions: string[];
  /** What the Marketplace finds it by (tags.ts). Outside the hash. */
  tags?: string[];
  /** Each file by its path in the project, with the sha256 of its bytes. */
  files: Record<string, string>;
  /** Media files kept outside the zip (on the Hub), as a bundle's. */
  remote?: Remote;
  hash: string;
};
/** A composition's name, as its file is compositions/<name>.json. */
export const COMPOSITION_NAME = /^[\w-][\w .-]{0,119}$/;
/** What a project package never holds, by its first folder: renders, chats, the version history, golden frames, the
 * documents a person brought, and anything hidden. Its library holds only how things are filed and media ids. */
export function projectPathKept(rel: string): boolean {
  const s = rel.split('/');
  if (['out', 'chats', 'history', 'golden', 'documents', 'node_modules'].includes(s[0])) return false;
  if (s[0] === 'library') return s.length === 2 && (s[1] === 'folders.json' || s[1] === 'media.json');
  return true;
}

/** What a public link may show besides the work itself (hub/shares.ts), each left out unless its owner ticks it. */
export const SHARE_PARTS = ['chats', 'history', 'documents', 'feedback'] as const;
export type SharePart = (typeof SHARE_PARTS)[number];
/** Which part of a project a file is, as a public link sees it: the work (always shown), a part its owner may tick, or
 * null for what is never shown (renders, golden frames, anything hidden, half-written or made on one computer). */
export function sharePartOf(rel: string): 'work' | SharePart | null {
  const s = rel.split('/');
  const name = s.at(-1)!;
  if (s.some((x) => x.startsWith('.') || x === 'node_modules') || /\.(part|lock)$/.test(name) || /^(Thumbs\.db|desktop\.ini)$/.test(name)) return null;
  if (s[0] === 'out' || s[0] === 'golden') return null;
  if (s[0] === 'chats') return 'chats';
  if (s[0] === 'history') return 'history';
  if (s[0] === 'documents') return 'documents';
  if (s[0] === 'library' && !projectPathKept(rel)) return 'feedback';
  return 'work';
}

const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/;
/** moga.json as others may read it: without the paths of its owner's computer (linked codebases, references outside it). */
export function portableConfigOf(c: Record<string, unknown>): Record<string, unknown> {
  const out = { ...c };
  delete out.codebases;
  // how this project's own files are sealed in its cloud (ops/seal.ts) says nothing to anyone else's copy
  delete out.e2ee;
  if (Array.isArray(out.references)) {
    out.references = (out.references as unknown[]).filter((r) => typeof r === 'string' && !ABSOLUTE.test(r));
    if (!(out.references as string[]).length) delete out.references;
  }
  return out;
}

export type Manifest = {
  format: 1;
  kind: 'component';
  /** lowercase, with an optional @scope/: @m3e/shape-morph */
  name: string;
  /** semver: 1.2.0 */
  version: string;
  /** The tag it was packed as, and is imported as unless asked otherwise. */
  tag: string;
  title: string;
  description: string;
  license: string;
  /** What the Marketplace finds it by (tags.ts), put on the component where it is imported. Outside the hash. */
  tags?: string[];
  /** What the component shows, as describe said it (outside the hash). */
  described?: Described;
  /** Each file in the component's folder, by its path there, with the sha256 of its bytes. */
  files: Record<string, string>;
  /** sha256 of every path and file hash together (contentHash): the one value that names this content. */
  hash: string;
};
export const sha = (b: Uint8Array | string) => crypto.createHash('sha256').update(b).digest('hex');

/** The hash of a set of files: their paths and the hashes of their bytes, in path order. Packing and checking a
 * folder here use the same function, so an unchanged folder hashes to its package's hash. */
export function contentHash(files: Record<string, string>): string {
  const lines = Object.keys(files)
    .sort()
    .map((p) => `${p}\0${files[p]}\n`)
    .join('');
  return 'sha256-' + sha(lines);
}

/** The file name a package is written as: @acme/price-ticker 1.0.0 → acme-price-ticker-1.0.0.mogapkg */
export const fileName = (m: Pick<Manifest, 'name' | 'version'>) => `${m.name.replace(/^@/, '').replace('/', '-')}-${m.version}${EXT}`;

/** Reads a package and checks it is whole and what it says: every file listed, none added, each hash and the
 * content hash as written. Anything else is refused before a byte reaches a project. */
export function readPackage(bytes: Uint8Array): { manifest: Manifest; files: Record<string, Uint8Array>; previews: Record<string, Uint8Array> } {
  const r = readAny(bytes);
  if (r.manifest.kind === 'project') throw new Error('this package is a whole project; open it as a new project with open_pack or hub_import');
  if (r.manifest.kind !== 'component') throw new Error('this package is a bundle (several things from a folder); import it with import_package or hub_import');
  return r as { manifest: Manifest; files: Record<string, Uint8Array>; previews: Record<string, Uint8Array> };
}

/** Reads a component package or a bundle, checked whole as readPackage says. */
export function readAny(bytes: Uint8Array): {
  manifest: AnyManifest;
  files: Record<string, Uint8Array>;
  previews: Record<string, Uint8Array>;
  /** The media files its manifest lists that are outside the zip, to fetch by their pieces (fillRemote). */
  remote: Remote;
} {
  let entries: Record<string, Uint8Array>;
  // the sizes a zip declares are checked before anything is inflated, so a small file cannot unpack into a huge one
  let declared = 0,
    declaredMedia = 0,
    count = 0;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        // a bundle's or a project's video and sound have a budget of their own; everything else, the package's
        const media =
          [BUNDLE_PREFIX, PROJECT_PREFIX, MEDIA_PACKAGE_PREFIX, SOURCE_PREFIX].some((x) => f.name.startsWith(`${x}media/`)) &&
          MEDIA_TYPES.includes(extOf(f.name));
        if (media) declaredMedia += f.originalSize;
        else declared += f.originalSize;
        count++;
        if (declared > MAX_PACKAGE_BYTES || declaredMedia > MAX_MEDIA_BYTES || count > MAX_FILES + 3) throw new Error('too large');
        return true;
      },
    });
  } catch (e) {
    if ((e as Error).message === 'too large') throw new Error(`the package holds more than ${MAX_BYTES / 1048576} MB or ${MAX_FILES} files`);
    throw new Error('not a MOGA package: it is not a zip file');
  }
  const raw = entries[MANIFEST];
  if (!raw) throw new Error(`not a MOGA package: it has no ${MANIFEST}`);
  let m: AnyManifest;
  try {
    m = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error(`not a MOGA package: ${MANIFEST} is not JSON`);
  }
  if (m.format !== 1) throw new Error(`this package is format ${JSON.stringify(m.format)}; this MOGA reads format 1 (update MOGA)`);
  if (!(PACKAGE_KINDS as readonly unknown[]).includes(m.kind))
    throw new Error(
      `this package holds a ${JSON.stringify((m as { kind: unknown }).kind)}; this MOGA imports components, bundles, projects, media and source packages`,
    );
  if (!NAME.test(m.name || '') || !VERSION.test(m.version || '')) throw new Error('the package has no valid name and version');
  if (m.kind === 'component') checkTag(m.tag);
  // tags are words to find it by, never part of its content: whatever a manifest says is read as tags.ts writes them
  if (m.tags !== undefined) m.tags = normaliseTags(m.tags);
  if ((m.kind === 'bundle' || m.kind === 'media') && Array.isArray(m.items))
    for (const i of m.items)
      if (i && typeof i === 'object') {
        if (i.tags !== undefined) i.tags = normaliseTags(i.tags);
        if (i.described !== undefined) i.described = checkDescribed(i.described);
      }
  if (m.kind === 'component' && m.described !== undefined) m.described = checkDescribed(m.described);
  const prefix = prefixOf(m.kind);
  if (!m.files || typeof m.files !== 'object') throw new Error('the package lists no files');
  const files: Record<string, Uint8Array> = {};
  const previews: Record<string, Uint8Array> = {};
  for (const [key, b] of Object.entries(entries)) {
    if (key === MANIFEST || key.endsWith('/')) continue;
    if (key.startsWith(PREVIEW)) {
      const name = key.slice(PREVIEW.length);
      if (!PREVIEWS.includes(name)) throw new Error(`the package holds an unknown preview: ${key}`);
      previews[name] = b;
      continue;
    }
    if (!key.startsWith(prefix)) throw new Error(`the package holds a file outside its ${m.kind}: ${key}`);
    const rel = key.slice(prefix.length);
    if (!rel || rel.startsWith('/') || rel.split('/').some((s) => s === '..' || s === '' || s.startsWith('.')) || rel.includes('\\'))
      throw new Error(`the package holds a file with an unsafe path: ${key}`);
    if (!(rel in m.files)) throw new Error(`the package holds ${rel}, which its manifest does not list`);
    checkFileType(rel, m.kind !== 'component' && rel.startsWith('media/'));
    if (sha(b) !== m.files[rel]) throw new Error(`${rel} is not the file the package was made with (its hash differs)`);
    files[rel] = b;
  }
  const remote: Remote = {};
  for (const rel of Object.keys(m.files)) {
    if (files[rel]) continue;
    const r = m.kind !== 'component' ? m.remote?.[rel] : undefined;
    if (!r) throw new Error(`the package lists ${rel} but does not hold it`);
    checkFileType(rel, rel.startsWith('media/'));
    if (!rel.startsWith('media/') || !Number.isSafeInteger(r.size) || r.size <= 0 || !Array.isArray(r.chunks))
      throw new Error(`${rel}: only a media file may be kept outside the package, by its size and pieces`);
    if (r.chunks.length !== Math.ceil(r.size / CHUNK) || !r.chunks.every((c) => CHUNK_HASH.test(c)))
      throw new Error(`${rel}: its pieces do not match its size`);
    remote[rel] = { size: r.size, chunks: [...r.chunks] };
  }
  const isMedia = (rel: string) => m.kind !== 'component' && rel.startsWith('media/') && !rel.startsWith('media/luts/') && !COLOUR_CONFIG_FILE.test(rel);
  const code = Object.entries(files).reduce((n, [rel, b]) => n + (isMedia(rel) ? 0 : b.length), 0);
  if (code > MAX_BYTES || Object.keys(m.files).length > MAX_FILES)
    throw new Error(`the package holds more than ${MAX_BYTES / 1048576} MB or ${MAX_FILES} files`);
  const media = Object.keys(m.files)
    .filter(isMedia)
    .map((rel) => files[rel]?.length ?? remote[rel]!.size);
  if (media.some((n) => n > MAX_MEDIA_FILE)) throw new Error(`a media file is at most ${MAX_MEDIA_FILE / 1048576} MB`);
  if (media.reduce((a, b) => a + b, 0) > MAX_MEDIA_BYTES) throw new Error(`a package's media are at most ${MAX_MEDIA_BYTES / 1048576} MB together`);
  if (contentHash(m.files) !== m.hash) throw new Error('the package hash does not match its files');
  if (m.kind === 'project') {
    checkProject(m, files);
    return { manifest: m, files, previews, remote };
  }
  if (m.kind === 'source') {
    checkSource(m, files, remote);
    return { manifest: m, files, previews, remote };
  }
  if (m.kind === 'bundle' || m.kind === 'media') {
    checkBundle(m, files, remote);
    return { manifest: m, files, previews, remote };
  }
  if (!SOURCE_NAMES.some((s) => files[s])) throw new Error(`the package has no ${SOURCE_NAMES.join(', ')}`);
  if (!files['schema.json']) throw new Error('the package has no schema.json');
  return { manifest: m, files, previews, remote };
}

/** Each component a package holds as its own [tag, the prefix of its files]: a component package's one, a bundle's
 * components; a project's none (it is listed whole: no live preview or registry item of its own). */
export function componentFolders(m: AnyManifest): [string, string][] {
  if (m.kind === 'component') return [[m.tag, '']];
  return m.kind === 'bundle' ? m.items.filter((i) => i.kind === 'component').map((i) => [i.name, `components/${i.name}/`]) : [];
}

/** A media file's pieces' hashes, CHUNK bytes each (the last shorter), as the Hub's chunks are named. */
export function piecesOf(b: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += CHUNK) out.push('sha256-' + sha(b.subarray(i, Math.min(b.length, i + CHUNK))));
  return out;
}

/** A bundle or a project package zipped as packing writes it: the manifest, its files under bundle/ or project/ (media
 * stored, not deflated: they are compressed already) and its covers. */
export function zipPackage(
  m: ItemsManifest | ProjectManifest | SourceManifest,
  files: Record<string, Uint8Array>,
  previews: Record<string, Uint8Array> = {},
): Uint8Array {
  const entries: Zippable = { [MANIFEST]: new TextEncoder().encode(JSON.stringify(m, null, 2) + '\n') };
  const prefix = prefixOf(m.kind);
  for (const rel of Object.keys(files).sort()) entries[prefix + rel] = MEDIA_TYPES.includes(extOf(rel)) ? [files[rel], { level: 0 }] : files[rel];
  for (const [n, b] of Object.entries(previews)) entries[PREVIEW + n] = b;
  return zipSync(entries, { level: 6, mtime: new Date(1980, 0, 2) });
}

/** A bundle or a project package as the Hub keeps it: its media files out of the zip, listed in remote by their pieces,
 * and those files apart, to send as chunks. The package hash is the same. A component package, or one with no media in
 * its zip, comes back as it was. */
export function splitMedia(bytes: Uint8Array): { bytes: Uint8Array; media: Record<string, Uint8Array> } {
  const { manifest: m, files, previews, remote } = readAny(bytes);
  if (m.kind === 'component') return { bytes, media: {} };
  const media = Object.fromEntries(Object.entries(files).filter(([rel]) => rel.startsWith('media/') && MEDIA_TYPES.includes(extOf(rel))));
  if (!Object.keys(media).length) return { bytes, media };
  const kept = Object.fromEntries(Object.entries(files).filter(([rel]) => !media[rel]));
  const all: Remote = { ...remote, ...Object.fromEntries(Object.entries(media).map(([rel, b]) => [rel, { size: b.length, chunks: piecesOf(b) }])) };
  return { bytes: zipPackage({ ...m, remote: all }, kept, previews), media };
}

/** A bundle or project package whose remote media were fetched, whole again: each piece and each file checked against its hash. */
export function joinMedia(bytes: Uint8Array, pieces: (rel: string, i: number, hash: string) => Uint8Array): Uint8Array {
  const { manifest: m, files, previews, remote } = readAny(bytes);
  if (m.kind === 'component' || !Object.keys(remote).length) return bytes;
  const all = { ...files };
  for (const [rel, r] of Object.entries(remote)) {
    const parts = r.chunks.map((h, i) => {
      const b = pieces(rel, i, h);
      if ('sha256-' + sha(b) !== h) throw new Error(`${rel}: a piece is not the one the package lists (its hash differs)`);
      return b;
    });
    const b = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    parts.reduce((at, x) => (b.set(x, at), at + x.length), 0);
    if (b.length !== r.size || sha(b) !== m.files[rel]) throw new Error(`${rel} is not the file the package was made with (its hash differs)`);
    all[rel] = b;
  }
  const { remote: _gone, ...rest } = m;
  return zipPackage(rest, all, previews);
}

/** A project package holds a project: its moga.json, the compositions it lists, and nothing a project package leaves out. */
function checkSource(m: SourceManifest, files: Record<string, Uint8Array>, remote: Remote): void {
  if (!m.name.startsWith('@')) throw new Error(`a source package is named @scope/name, as a composition imports it: ${m.name}`);
  if (typeof m.engine !== 'string' || !FORMAT_VERSION.test(m.engine))
    throw new Error('the package does not say which format version it is written in (engine)');
  if (!Array.isArray(m.components) || (m.presets !== undefined && !Array.isArray(m.presets))) throw new Error('the package does not list its components');
  if (!m.components.length && !m.presets?.length && !files[SOURCE_SKILL]) throw new Error('the package lists no components and carries no skill');
  for (const c of m.components) {
    if (typeof c !== 'string' || !SOURCE_COMPONENT.test(c))
      throw new Error(`invalid component name ${JSON.stringify(c)}: lowercase letters, digits and hyphens`);
    if (!files[`${c}.tsx`]) throw new Error(`the package lists the component ${c} but holds no ${c}.tsx`);
  }
  for (const c of m.presets ?? []) {
    if (typeof c !== 'string' || !SOURCE_COMPONENT.test(c)) throw new Error(`invalid preset name ${JSON.stringify(c)}: lowercase letters, digits and hyphens`);
    if (!files[`${c}${PRESET_EXT}`]) throw new Error(`the package lists the preset ${c} but holds no ${c}${PRESET_EXT}`);
  }
  // A layer's video and sound sit under media/, kept apart on the Hub as a bundle's are.
  for (const rel of Object.keys(remote))
    if (!files[rel] && !MEDIA_TYPES.includes(extOf(rel))) throw new Error(`${rel}: only video and sound are kept outside a source package`);
}

function checkProject(m: ProjectManifest, files: Record<string, Uint8Array>): void {
  if (!files['moga.json']) throw new Error('the project package has no moga.json');
  try {
    const c = JSON.parse(new TextDecoder().decode(files['moga.json']));
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error();
  } catch {
    throw new Error("the project package's moga.json is not a JSON object");
  }
  if (!Array.isArray(m.compositions) || !m.compositions.length) throw new Error('the project package lists no compositions');
  if (new Set(m.compositions).size !== m.compositions.length) throw new Error('the project package lists a composition twice');
  for (const c of m.compositions) {
    if (typeof c !== 'string' || !COMPOSITION_NAME.test(c)) throw new Error(`invalid composition name ${JSON.stringify(c)}`);
    // a composition is a document (.json) or TSX (.tsx, docs/decisions/tsx-format.md)
    if (!(`compositions/${c}.json` in m.files) && !(`compositions/${c}.tsx` in m.files))
      throw new Error(`the project package lists composition ${c} but has no compositions/${c}.json or .tsx`);
  }
  for (const rel of Object.keys(m.files)) if (!projectPathKept(rel)) throw new Error(`a project package never holds ${rel}`);
}

/** A bundle's items and files agree: each file belongs to a listed item, each item has what it needs. */
function checkBundle(m: ItemsManifest, files: Record<string, Uint8Array>, remote: Remote): void {
  if (!Array.isArray(m.items) || !m.items.length) throw new Error('the bundle lists no items');
  if (m.kind === 'media') {
    if (m.items.some((i) => i.kind !== 'media')) throw new Error('a media package holds pictures, video and sound only');
    checkMediaLicence(m.license, m.items);
  }
  for (const i of m.items) {
    if (i.media !== undefined) {
      if (i.kind !== 'media') throw new Error(`${i.kind} ${i.name}: only a media item says what media it is`);
      checkMediaInfo(i.name, i.media);
    }
    if (i.title !== undefined && (typeof i.title !== 'string' || i.title.length > 200)) throw new Error(`${i.name}: title is at most 200 characters`);
    if (i.description !== undefined && (typeof i.description !== 'string' || i.description.length > 2000))
      throw new Error(`${i.name}: description is at most 2000 characters`);
  }
  const listed = new Set(m.items.map((i) => `${i.kind}:${i.name}`));
  if (listed.size !== m.items.length) throw new Error('the bundle lists an item twice');
  for (const i of m.items)
    if (!BUNDLE_KINDS.includes(i.kind)) throw new Error(`the bundle holds a ${JSON.stringify(i.kind)}; this MOGA imports ${BUNDLE_KINDS.join(', ')}`);
  for (const rel of [...Object.keys(files), ...Object.keys(remote)]) {
    const it = itemOfPath(rel);
    if (!it || !listed.has(`${it.kind}:${it.name}`)) throw new Error(`the bundle holds ${rel}, which belongs to none of its items`);
  }
  for (const i of m.items) {
    const has = (f: string) => !!files[f];
    if (i.kind === 'component') {
      checkTag(i.name);
      if (!SOURCE_NAMES.some((s) => has(`components/${i.name}/${s}`))) throw new Error(`${i.name}: the bundle has no ${SOURCE_NAMES.join(', ')} for it`);
      if (!has(`components/${i.name}/schema.json`)) throw new Error(`${i.name}: the bundle has no schema.json for it`);
    } else if (i.kind === 'skill') {
      if (!has(`skills/${i.name}/SKILL.md`)) throw new Error(`skill ${i.name}: the bundle has no SKILL.md for it`);
    } else if (i.kind === 'lut') {
      if (!has(`media/luts/${i.name}.cube`)) throw new Error(`look ${i.name}: the bundle has no media/luts/${i.name}.cube for it`);
      try {
        parseCube(new TextDecoder().decode(files[`media/luts/${i.name}.cube`]));
      } catch (e) {
        throw new Error(`look ${i.name}: ${(e as Error).message}`);
      }
    } else if (i.kind === 'media') {
      if (!isMediaName(i.name)) throw new Error(`invalid media name ${i.name}`);
      if (!has(`media/${i.name}`) && !remote[`media/${i.name}`]) throw new Error(`media ${i.name}: the bundle has no media/${i.name} for it`);
    } else if (i.kind === 'token') {
      if (!TOKEN_NAME.test(i.name)) throw new Error(`invalid token name ${i.name}`);
      if (!has(`tokens/${i.name}.json`)) throw new Error(`token ${i.name}: the bundle has no tokens/${i.name}.json for it`);
      checkTokenNode(i.name, new TextDecoder().decode(files[`tokens/${i.name}.json`]));
    } else if (i.kind === 'composition') {
      if (!COMPOSITION_NAME.test(i.name)) throw new Error(`invalid composition name ${JSON.stringify(i.name)}`);
      // JSON in a package published before compositions were TSX
      if (!has(`compositions/${i.name}/compositions/${i.name}.tsx`) && !has(`compositions/${i.name}/compositions/${i.name}.json`))
        throw new Error(`composition ${i.name}: the bundle has no compositions/${i.name}/compositions/${i.name}.tsx for it`);
    } else if (has(`lint/${i.name}.ts`) === has(`taste/${i.name}.json`))
      throw new Error(`rule ${i.name}: the bundle holds it as neither or both of lint/${i.name}.ts (code) and taste/${i.name}.json (TASTE.md)`);
  }
}

/** One thing a package holds, as the Hub lists it on its own: a bundle's item, or a component package's component. */
export type PackageItem = {
  kind: BundleKind | 'layer';
  name: string;
  title: string;
  description: string;
  /** what the Marketplace finds it by */
  tags?: string[];
  /** a token's $type and $value (a plain value only), so a listing can draw it: a colour as a swatch */
  type?: string;
  value?: string;
  /** the covers the Hub keeps for it beside the package (hub/items.ts), by theme: light, dark */
  previews?: string[];
  /** a media item: what it is (media-meta.ts), and its file's sha256 */
  media?: MediaInfo;
  sha256?: string;
  /** a media item's previews the Hub keeps beside the package: a sound to hear (audio), a video's frames (sprite) */
  audio?: true;
  sprite?: true;
  /** a layer: how long it plays and at what frame rate (its meta.preview) */
  layer?: { duration: number; fps: number };
};

/** One line of a skill's front matter, without its quotes ('' when it has none). */
function frontMatter(text: string, key: 'name' | 'description'): string {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const line = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(front)?.[1] ?? '';
  return line
    .trim()
    .replace(/^["']|["']$/g, '')
    .slice(0, 500);
}

/** The skill a source package carries (SOURCE_SKILL), by the name it goes by in a project: its own, else the
 * package's. Undefined when it carries none. */
export function skillHead(m: Pick<SourceManifest, 'name'>, file: Uint8Array | undefined): { name: string; description: string } | undefined {
  if (!file) return undefined;
  const text = new TextDecoder().decode(file);
  const name = frontMatter(text, 'name');
  return { name: SKILL_NAME.test(name) ? name : m.name.split('/').at(-1)!, description: frontMatter(text, 'description') };
}

/** A source package's component as the Hub lists it: a layer, with its length and frame rate (its meta.preview, which
 * pack_layer writes as JSON) and its package's title when it is the package's one layer. */
function layerItem(m: SourceManifest, name: string, file: Uint8Array | undefined): PackageItem {
  const src = file ? new TextDecoder().decode(file) : '';
  let preview: { duration?: unknown; fps?: unknown } = {};
  try {
    preview = JSON.parse(/^export const meta = (\{.*\});$/m.exec(src)?.[1] ?? '{}').preview ?? {};
  } catch {
    // written as more than JSON: the engine's defaults
  }
  const duration = typeof preview.duration === 'number' && preview.duration > 0 && preview.duration <= 86400 ? preview.duration : 2;
  const fps = typeof preview.fps === 'number' && preview.fps >= 1 && preview.fps <= 240 ? preview.fps : 30;
  const one = m.components.length === 1;
  // one of a pack's: the first sentence of the comment its file opens with, as the engine's library writes them
  const said = (/^(?:\/\/[^\n]*\n)+/.exec(src)?.[0] ?? '')
    .replace(/^\/\/\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^<[\w-]+>(?: \([^)]*\))?:\s*/, '');
  const words = /^.*?[.!?。](?=\s|$)/.exec(said)?.[0] ?? said;
  return { kind: 'layer', name, title: one ? m.title : name, description: one ? m.description : words.slice(0, 500), layer: { duration, fps } };
}

/** What a package holds, item by item, with the title and description each gives itself: a component's schema.json,
 * a skill's SKILL.md front matter, a rule's reason, a token's $description. Read from the checked files, no disk. */
export function itemsOf(m: AnyManifest, files: Record<string, Uint8Array>): PackageItem[] {
  // a project is listed whole, never item by item; a source package by its components (their file names)
  if (m.kind === 'project') return [];
  // a source package's components are layers: a layer package's one, or an official pack's each (its own clock), beside
  // the skill that says how to use them
  if (m.kind === 'source') {
    const skill = skillHead(m, files[SOURCE_SKILL]);
    return [...m.components.map((c) => layerItem(m, c, files[`${c}.tsx`])), ...(skill ? [{ kind: 'skill' as const, title: skill.name, ...skill }] : [])];
  }
  const text = (rel: string) => (files[rel] ? new TextDecoder().decode(files[rel]) : '');
  const json = (rel: string): Record<string, unknown> => {
    try {
      const v = JSON.parse(text(rel));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 500) : '');
  const list: ManifestItem[] = m.kind === 'component' ? [{ kind: 'component', name: m.tag }] : m.items;
  return list.map((i) => {
    let title = '',
      description = '',
      extra: Pick<PackageItem, 'type' | 'value' | 'media' | 'sha256'> = {};
    if (i.kind === 'component') {
      const s = json(m.kind === 'component' ? 'schema.json' : `components/${i.name}/schema.json`);
      [title, description] = [str(s.title), str(s.description)];
    } else if (i.kind === 'skill') {
      description = frontMatter(text(`skills/${i.name}/SKILL.md`), 'description');
    } else if (i.kind === 'rule') {
      const r = json(`taste/${i.name}.json`);
      description = str(r.because) || str(/description:\s*(['"`])(.*?)\1/.exec(text(`lint/${i.name}.ts`))?.[2]);
    } else if (i.kind === 'media') {
      const ext = extOf(i.name);
      title = i.name
        .split('/')
        .at(-1)!
        .replace(/\.[^.]+$/, '');
      description = ['mp4', 'webm', 'mov', 'm4v'].includes(ext) ? 'video' : MEDIA_TYPES.includes(ext) ? 'sound' : 'picture';
      // what its packer said it is, and called it
      title = str(i.title) || title;
      description = str(i.description) || description;
      // the file's own hash, so the same file in two packages (a pack and the pack of all) is listed once
      // what it is: as its packer said, else at least its type from its name (a bundle packed without ffmpeg, or before
      // media said what they are), so it is listed and drawn as what it is
      const type = mediaTypeOf(i.name);
      const media = i.media ?? (type ? { type } : undefined);
      extra = { ...(media ? { media } : {}), ...(m.files[`media/${i.name}`] ? { sha256: m.files[`media/${i.name}`] } : {}) };
    } else if (i.kind === 'composition') {
      const meta = json(`compositions/${i.name}/compositions/${i.name}.json`).meta as Record<string, unknown> | undefined;
      [title, description] = [str(i.title) || str(meta?.title), str(i.description) || str(meta?.description)];
    } else if (i.kind === 'token') {
      const t = json(`tokens/${i.name}.json`);
      const value = typeof t.$value === 'string' || typeof t.$value === 'number' ? String(t.$value).slice(0, 200) : '';
      description = str(t.$description) || [str(t.$type), value].filter(Boolean).join(' · ');
      extra = { ...(str(t.$type) ? { type: str(t.$type) } : {}), ...(value ? { value } : {}) };
    }
    // what describe said of it, where it was packed, says more than the file itself (a media file's is only its kind)
    const said = m.kind === 'component' ? m.described : (i as { described?: Described }).described;
    const tags = m.kind === 'component' ? m.tags : (i as { tags?: string[] }).tags;
    return {
      kind: i.kind,
      name: i.name,
      title: title || i.name,
      description: said ? said.text.slice(0, 500) : description,
      ...(tags?.length ? { tags } : {}),
      ...extra,
    };
  });
}
