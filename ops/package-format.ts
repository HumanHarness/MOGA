// The package format (FR1.2), on its own so the online library's edge service reads packages exactly as MOGA does:
// the manifest, the content hash and the checks a package passes before anything reads it. No disk, no project.
//   <name>-<version>.mogapkg  a zip:
//     moga-package.json       { format: 1, kind: "component", name, version, tag, title, description, license,
//                               files: { "<path in the component's folder>": "<sha256 hex>" }, hash: "sha256-<hex>" }
//     component/<path>        the component's folder as it was packed (component.tsx, schema.json, its own modules)
//     preview/<theme>.png     how it looks, light and dark (optional; not part of the hash: a picture of the code, not
//                             the code, so a new picture never makes a new version)
// A bundle is a library folder's worth of things in one package: { format: 1, kind: "bundle", name, version, title,
// description, license, folder, items: [{ kind: component | skill | rule | lut | token, name }], files: { "<path in
// the project>": "<sha256 hex>" }, hash }, its files under bundle/ at the paths they take in a project
// (components/<tag>/…, skills/<name>/…, a code rule as lint/<id>.ts, a TASTE.md rule as taste/<id>.json, a colour look
// as media/luts/<name>.cube, a design token as tokens/<path>.json: its DTCG node, { $type, $value, … }, which an
// import adds to the project's own tokens file). Either kind holds only code, text, data, fonts and pictures
// (FILE_TYPES): never video or sound.
import crypto from 'node:crypto';
import { unzipSync } from 'fflate';
import { parseCube } from '../core/grade.ts';

export const EXT = '.mogapkg';
export const MANIFEST = 'moga-package.json';
export const PREFIX = 'component/';
export const BUNDLE_PREFIX = 'bundle/';
/** What a package may hold, by extension: code, text, data, fonts and pictures. Video and sound never. */
// code and text, pictures, fonts
export const FILE_TYPES = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'css', 'html', 'md', 'txt', 'yml', 'yaml', 'glsl', 'vert', 'frag', 'wgsl', 'cube']
  .concat(['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'])
  .concat(['woff', 'woff2', 'ttf', 'otf']);
/** Refuses a file a package may not hold, naming it. */
export function checkFileType(rel: string): void {
  const ext = /\.([^./]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '';
  if (!FILE_TYPES.includes(ext))
    throw new Error(
      /^(mp4|mov|webm|mkv|avi|m4v|mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(ext)
        ? `${rel}: a package holds no video or sound (pictures, code and text only)`
        : `${rel}: a package holds code, text, data, fonts and pictures (${FILE_TYPES.join(', ')}), not .${ext || '(no extension)'}`,
    );
}
/** The kinds of thing a bundle carries, and where each lives in a project. */
export const BUNDLE_KINDS = ['component', 'skill', 'rule', 'lut', 'token'] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const RULE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** A colour look's name: its file is media/luts/<name>.cube. */
export const LUT_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** A design token's name, its path in the tokens tree (iu.type.body): its file is tokens/<name>.json. */
export const TOKEN_NAME = /^(?=.{1,160}$)[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/;
/** The token types a bundle may carry: the ones a project's tokens file holds (ops/tokens.ts). */
export const TOKEN_TYPES = ['color', 'dimension', 'number', 'fontFamily', 'duration', 'spring', 'cubicBezier'] as const;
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
  if (s[0] === 'skills' && s.length >= 3 && SKILL_NAME.test(s[1])) return { kind: 'skill', name: s[1] };
  if (s[0] === 'taste' && s.length === 2 && s[1].endsWith('.json') && RULE_ID.test(s[1].slice(0, -5))) return { kind: 'rule', name: s[1].slice(0, -5) };
  if (s[0] === 'media' && s[1] === 'luts' && s.length === 3 && s[2].endsWith('.cube') && LUT_NAME.test(s[2].slice(0, -5)))
    return { kind: 'lut', name: s[2].slice(0, -5) };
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
export const NAME = /^(@[a-z0-9][a-z0-9-]{0,38}\/)?[a-z0-9][a-z0-9-]{0,63}$/;
export const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
/** A custom element name: lowercase, at least one hyphen; moga- is MOGA's own. */
export const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const RESERVED = /^(moga-|annotation-xml$|color-profile$|font-face|missing-glyph$)/;
/** The element's source, in the order one is looked for (a folder has one). */
export const SOURCE_NAMES = ['component.tsx', 'component.ts', 'component.jsx', 'component.js'] as const;

export function checkTag(tag: string): void {
  if (!TAG.test(tag || '')) throw new Error(`invalid component name "${tag}": lowercase letters and digits with at least one hyphen, e.g. price-ticker`);
  if (RESERVED.test(tag)) throw new Error(`"${tag}" is reserved (moga- names are MOGA's own)`);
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
  items: { kind: BundleKind; name: string }[];
  /** Each file by the path it takes in a project, with the sha256 of its bytes. */
  files: Record<string, string>;
  hash: string;
};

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
  const r = readAny(bytes);
  if (r.manifest.kind !== 'component') throw new Error('this package is a bundle (several things from a folder); import it with import_package or hub_import');
  return r as { manifest: Manifest; files: Record<string, Uint8Array>; previews: Record<string, Uint8Array> };
}

/** Reads a component package or a bundle, checked whole as readPackage says. */
export function readAny(bytes: Uint8Array): {
  manifest: Manifest | BundleManifest;
  files: Record<string, Uint8Array>;
  previews: Record<string, Uint8Array>;
} {
  let entries: Record<string, Uint8Array>;
  // the sizes a zip declares are checked before anything is inflated, so a small file cannot unpack into a huge one
  let declared = 0,
    count = 0;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        declared += f.originalSize;
        count++;
        if (declared > MAX_PACKAGE_BYTES || count > MAX_FILES + 3) throw new Error('too large');
        return true;
      },
    });
  } catch (e) {
    if ((e as Error).message === 'too large') throw new Error(`the package holds more than ${MAX_BYTES / 1048576} MB or ${MAX_FILES} files`);
    throw new Error('not a MOGA package: it is not a zip file');
  }
  const raw = entries[MANIFEST];
  if (!raw) throw new Error(`not a MOGA package: it has no ${MANIFEST}`);
  let m: Manifest | BundleManifest;
  try {
    m = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error(`not a MOGA package: ${MANIFEST} is not JSON`);
  }
  if (m.format !== 1) throw new Error(`this package is format ${JSON.stringify(m.format)}; this MOGA reads format 1 (update MOGA)`);
  if (m.kind !== 'component' && m.kind !== 'bundle')
    throw new Error(`this package holds a ${JSON.stringify((m as { kind: unknown }).kind)}; this MOGA imports components and bundles`);
  if (!NAME.test(m.name || '') || !VERSION.test(m.version || '')) throw new Error('the package has no valid name and version');
  if (m.kind === 'component') checkTag(m.tag);
  const prefix = m.kind === 'component' ? PREFIX : BUNDLE_PREFIX;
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
    checkFileType(rel);
    if (sha(b) !== m.files[rel]) throw new Error(`${rel} is not the file the package was made with (its hash differs)`);
    files[rel] = b;
  }
  for (const rel of Object.keys(m.files)) if (!files[rel]) throw new Error(`the package lists ${rel} but does not hold it`);
  const size = Object.values(files).reduce((n, b) => n + b.length, 0);
  if (size > MAX_BYTES || Object.keys(files).length > MAX_FILES) throw new Error(`the package holds more than ${MAX_BYTES / 1048576} MB or ${MAX_FILES} files`);
  if (contentHash(m.files) !== m.hash) throw new Error('the package hash does not match its files');
  if (m.kind === 'bundle') {
    checkBundle(m, files);
    return { manifest: m, files, previews };
  }
  if (!SOURCE_NAMES.some((s) => files[s])) throw new Error(`the package has no ${SOURCE_NAMES.join(', ')}`);
  if (!files['schema.json']) throw new Error('the package has no schema.json');
  return { manifest: m, files, previews };
}

/** A bundle's items and files agree: each file belongs to a listed item, each item has what it needs. */
function checkBundle(m: BundleManifest, files: Record<string, Uint8Array>): void {
  if (!Array.isArray(m.items) || !m.items.length) throw new Error('the bundle lists no items');
  const listed = new Set(m.items.map((i) => `${i.kind}:${i.name}`));
  if (listed.size !== m.items.length) throw new Error('the bundle lists an item twice');
  for (const i of m.items)
    if (!BUNDLE_KINDS.includes(i.kind)) throw new Error(`the bundle holds a ${JSON.stringify(i.kind)}; this MOGA imports ${BUNDLE_KINDS.join(', ')}`);
  for (const rel of Object.keys(files)) {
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
    } else if (i.kind === 'token') {
      if (!TOKEN_NAME.test(i.name)) throw new Error(`invalid token name ${i.name}`);
      if (!has(`tokens/${i.name}.json`)) throw new Error(`token ${i.name}: the bundle has no tokens/${i.name}.json for it`);
      checkTokenNode(i.name, new TextDecoder().decode(files[`tokens/${i.name}.json`]));
    } else if (has(`lint/${i.name}.ts`) === has(`taste/${i.name}.json`))
      throw new Error(`rule ${i.name}: the bundle holds it as neither or both of lint/${i.name}.ts (code) and taste/${i.name}.json (TASTE.md)`);
  }
}

/** One thing a package holds, as the Hub lists it on its own: a bundle's item, or a component package's component. */
export type PackageItem = {
  kind: BundleKind;
  name: string;
  title: string;
  description: string;
  /** a token's $type and $value (a plain value only), so a listing can draw it: a colour as a swatch */
  type?: string;
  value?: string;
  /** the covers the Hub keeps for it beside the package (hub/items.ts), by theme: light, dark */
  previews?: string[];
};

/** What a package holds, item by item, with the title and description each gives itself: a component's schema.json,
 * a skill's SKILL.md front matter, a rule's reason, a token's $description. Read from the checked files, no disk. */
export function itemsOf(m: Manifest | BundleManifest, files: Record<string, Uint8Array>): PackageItem[] {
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
  const list = m.kind === 'component' ? [{ kind: 'component' as const, name: m.tag }] : m.items;
  return list.map((i) => {
    let title = '',
      description = '',
      token: { type?: string; value?: string } = {};
    if (i.kind === 'component') {
      const s = json(m.kind === 'component' ? 'schema.json' : `components/${i.name}/schema.json`);
      [title, description] = [str(s.title), str(s.description)];
    } else if (i.kind === 'skill') {
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text(`skills/${i.name}/SKILL.md`))?.[1] ?? '';
      description = str(/^description:\s*(.*)$/m.exec(front)?.[1]?.replace(/^["']|["']$/g, ''));
    } else if (i.kind === 'rule') {
      const r = json(`taste/${i.name}.json`);
      description = str(r.because) || str(/description:\s*(['"`])(.*?)\1/.exec(text(`lint/${i.name}.ts`))?.[2]);
    } else if (i.kind === 'token') {
      const t = json(`tokens/${i.name}.json`);
      const value = typeof t.$value === 'string' || typeof t.$value === 'number' ? String(t.$value).slice(0, 200) : '';
      description = str(t.$description) || [str(t.$type), value].filter(Boolean).join(' · ');
      token = { ...(str(t.$type) ? { type: str(t.$type) } : {}), ...(value ? { value } : {}) };
    }
    return { kind: i.kind, name: i.name, title: title || i.name, description, ...token };
  });
}
