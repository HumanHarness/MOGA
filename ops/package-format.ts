// The package format (FR1.2), on its own so the online library's edge service reads packages exactly as MOGA does:
// the manifest, the content hash and the checks a package passes before anything reads it. No disk, no project.
//   <name>-<version>.mogapkg  a zip:
//     moga-package.json       { format: 1, kind: "component", name, version, tag, title, description, license,
//                               files: { "<path in the component's folder>": "<sha256 hex>" }, hash: "sha256-<hex>" }
//     component/<path>        the component's folder as it was packed (component.tsx, schema.json, its own modules)
//     preview/<theme>.png     how it looks, light and dark (optional; not part of the hash: a picture of the code, not
//                             the code, so a new picture never makes a new version)
import crypto from 'node:crypto';
import { unzipSync } from 'fflate';

export const EXT = '.mogapkg';
export const MANIFEST = 'moga-package.json';
export const PREFIX = 'component/';
export const PREVIEW = 'preview/';
export const PREVIEWS = ['light.png', 'dark.png'];
/** Big enough for a component with its own modules and a few pictures, small enough to read in one go. */
export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_FILES = 200;
export const NAME = /^(@[a-z0-9][a-z0-9-]{0,38}\/)?[a-z0-9][a-z0-9-]{0,63}$/;
export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
/** A custom element name: lowercase, at least one hyphen; m3e- belongs to the kit. */
export const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const RESERVED = /^(m3e-|moga-|annotation-xml$|color-profile$|font-face|missing-glyph$)/;
/** The element's source, in the order one is looked for (a folder has one). */
export const SOURCE_NAMES = ['component.tsx', 'component.ts', 'component.jsx', 'component.js'] as const;

export function checkTag(tag: string): void {
  if (!TAG.test(tag || '')) throw new Error(`invalid component name "${tag}": lowercase letters and digits with at least one hyphen, e.g. price-ticker`);
  if (RESERVED.test(tag)) throw new Error(`"${tag}" is reserved (m3e- names are the kit's)`);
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
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('not a MOGA package: it is not a zip file');
  }
  const raw = entries[MANIFEST];
  if (!raw) throw new Error(`not a MOGA package: it has no ${MANIFEST}`);
  let m: Manifest;
  try {
    m = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error(`not a MOGA package: ${MANIFEST} is not JSON`);
  }
  if (m.format !== 1) throw new Error(`this package is format ${JSON.stringify(m.format)}; this MOGA reads format 1 (update MOGA)`);
  if (m.kind !== 'component') throw new Error(`this package holds a ${JSON.stringify(m.kind)}; this MOGA imports components`);
  if (!NAME.test(m.name || '') || !VERSION.test(m.version || '')) throw new Error('the package has no valid name and version');
  checkTag(m.tag);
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
    if (!key.startsWith(PREFIX)) throw new Error(`the package holds a file outside its component: ${key}`);
    const rel = key.slice(PREFIX.length);
    if (!rel || rel.startsWith('/') || rel.split('/').some((s) => s === '..' || s === '' || s.startsWith('.')) || rel.includes('\\'))
      throw new Error(`the package holds a file with an unsafe path: ${key}`);
    if (!(rel in m.files)) throw new Error(`the package holds ${rel}, which its manifest does not list`);
    if (sha(b) !== m.files[rel]) throw new Error(`${rel} is not the file the package was made with (its hash differs)`);
    files[rel] = b;
  }
  for (const rel of Object.keys(m.files)) if (!files[rel]) throw new Error(`the package lists ${rel} but does not hold it`);
  if (contentHash(m.files) !== m.hash) throw new Error('the package hash does not match its files');
  if (!SOURCE_NAMES.some((s) => files[s])) throw new Error(`the package has no ${SOURCE_NAMES.join(', ')}`);
  if (!files['schema.json']) throw new Error('the package has no schema.json');
  return { manifest: m, files, previews };
}
