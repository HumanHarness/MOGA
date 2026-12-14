// Media packages (FR1.2): pictures, video and sound packed for MOGA Hub's Marketplace (kind "media", package-format.ts),
// so a person or an agent finds a whoosh, a music bed or a texture by what it is and imports just that file. Packing
// takes a library folder's media (or files named one by one), measures each (media-info.ts), adds what a person said
// about it (set_media_info: use, loop, tempo, key, credit; library/media.json) and its description, and checks the
// licence: CC0, CC-BY or CC-BY-SA, a BY one with each file's author and source. A bundle's media items carry the same
// info, so they are found under the same types. Importing is a bundle's (bundles.ts importBundle).
import { bundleTags, folderContents, itemFiles } from './bundles.ts';
import { normaliseTags } from './tags.ts';
import { mediaItem } from './media-info.ts';
import { MEDIA_LICENSES } from './media-meta.ts';
import { hashesOf } from './packages.ts';
import { contentHash, MAX_MEDIA_BYTES, MAX_MEDIA_FILE, NAME, PREVIEWS, readAny, VERSION, zipPackage, type MediaManifest } from './package-format.ts';
import type { Project } from './project.ts';

type Files = Record<string, Uint8Array>;

export type MediaPackOptions = {
  name?: string;
  version: string;
  title?: string;
  description?: string;
  license?: string;
  /** What the Marketplace finds it by (tags.ts); what its files share most when not given. */
  tags?: string[];
  previews?: Files;
};

/** The media a library folder holds (and every folder below it), by their names under media/; colour looks are not. */
export function mediaIn(p: Project, folder: string): string[] {
  return folderContents(p, folder)
    .items.filter((i) => i.kind === 'media')
    .map((i) => i.name);
}

/** Packs media files into one media package (its bytes and manifest), checked as an import checks it. */
export async function packMedia(
  p: Project,
  names: string[],
  o: MediaPackOptions & { folder: string },
): Promise<{ bytes: Uint8Array; manifest: MediaManifest }> {
  const name = o.name ?? o.folder.split('/').at(-1)!.toLowerCase();
  if (!NAME.test(name))
    throw new Error(`invalid package name "${name}": give name (lowercase letters, digits and -, with an optional @scope/), e.g. ui-sounds`);
  if (!VERSION.test(o.version || '')) throw new Error(`invalid version "${o.version}": use major.minor.patch, e.g. 1.0.0`);
  const unique = [...new Set(names)].sort();
  if (!unique.length) throw new Error('no media to pack: file pictures, video or sound in the folder, or name them in files');
  const license = o.license ?? 'CC0-1.0';
  if (!(MEDIA_LICENSES as readonly string[]).includes(license)) throw new Error(`media are published under ${MEDIA_LICENSES.join(', ')} only`);
  const items = await Promise.all(unique.map((n) => mediaItem(p, n)));
  const files: Files = {};
  for (const i of items) Object.assign(files, itemFiles(p.dir, i));
  for (const [rel, b] of Object.entries(files))
    if (b.length > MAX_MEDIA_FILE) throw new Error(`${rel}: ${(b.length / 1048576).toFixed(1)} MB; a media file is at most ${MAX_MEDIA_FILE / 1048576} MB`);
  const total = Object.values(files).reduce((n, b) => n + b.length, 0);
  if (total > MAX_MEDIA_BYTES) throw new Error(`a package's media are at most ${MAX_MEDIA_BYTES / 1048576} MB together`);
  for (const n of Object.keys(o.previews ?? {})) if (!PREVIEWS.includes(n)) throw new Error(`unknown preview ${n}: give ${PREVIEWS.join(' and ')}`);
  const hashes = hashesOf(files);
  // each file with its tags here, and the package's: as given, else what its files share most
  const { items: tagged, tags: shared } = bundleTags(p, items);
  const tags = o.tags !== undefined ? normaliseTags(o.tags) : shared;
  const manifest: MediaManifest = {
    format: 1,
    kind: 'media',
    name,
    version: o.version,
    title: o.title ?? o.folder.split('/').at(-1)!,
    description: o.description ?? '',
    license,
    folder: o.folder,
    items: tagged.map((i, k) => ({ ...items[k]!, ...(i.tags ? { tags: i.tags } : {}) })),
    ...(tags.length ? { tags } : {}),
    files: hashes,
    hash: contentHash(hashes),
  };
  const bytes = zipPackage(manifest, files, o.previews);
  // read back as anyone importing it will: the licence, the credits and each file's info checked once more
  readAny(bytes);
  return { bytes, manifest };
}
