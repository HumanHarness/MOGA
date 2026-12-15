// The folder a source package owns in a project. Only the files the package format accepts can travel
// this way. Their exact bytes, including whitespace in JSON, are what the package hash covers.
export const NAME = /^(@[a-z0-9][a-z0-9-]{0,38}\/)?[a-z0-9][a-z0-9-]{0,63}$/;
/** What a package may hold, by extension: code, text, data, fonts and pictures. Video and sound never. */
const TEXT = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'css', 'html', 'md', 'txt', 'yml', 'yaml', 'glsl', 'vert', 'frag', 'wgsl', 'cube'];
export const BINARY = ['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'woff', 'woff2', 'ttf', 'otf'];
export const FILE_TYPES = [...TEXT, ...BINARY];
export const PACKAGE_BYTES = new RegExp('^packages/.+\\.(' + BINARY.join('|') + ')$', 'i');

/** A path from a project's root, checked using the same package name and file types as import_package. */
export function sourcePackageFile(rel: string): { name: string; path: string } | undefined {
  if (!rel.startsWith('packages/@') || /[\\:\0]/.test(rel)) return;
  const [, scope, key, ...parts] = rel.split('/');
  const name = scope + '/' + key;
  if (!NAME.test(name) || parts.some((p) => !p || p.startsWith('.') || p === 'node_modules')) return;
  const path = parts.join('/');
  if (FILE_TYPES.includes(/\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '')) return { name, path };
}

/** Tabs also merge at absolute paths. Treat package files as text there too. */
export const inPackage = (path: string) => sourcePackageFile(path.slice(path.indexOf('/packages/@') + 1));
