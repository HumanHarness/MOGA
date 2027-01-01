// What a project package holds that another project can use, one by one (docs/decisions/hub.md#project-packages): its
// compositions, media, colour looks and skills. hub_import <name> without items opens the whole project as a new one;
// with items it takes just those into the open project. They are packed out of the project as the library would bundle
// them (ops/bundles.ts), each composition with the media, components, packages and compositions it uses, and come in as
// that bundle does: recorded in moga.json bundles under the project package's name and version.
import fs from 'node:fs';
import path from 'node:path';
import { filedAs, packFolder } from './bundles.ts';
import { compositionNeeds, unpacked, type Convert } from './bundle-compositions.ts';
import { mediaTypeOf, type MediaFileType } from './media-meta.ts';
import { itemOfPath, readAny, type BundleKind, type ProjectManifest, type Remote } from './package-format.ts';
import { Project } from './project.ts';

export type ProjectItem = {
  kind: BundleKind;
  name: string;
  title: string;
  description: string;
  media?: { type: MediaFileType };
  file?: string;
  audio?: string;
};
/** The kinds taken one by one: a component comes with the composition that uses it. */
const TAKEN: readonly BundleKind[] = ['composition', 'media', 'lut', 'skill'];
const keyOf = (i: { kind: string; name: string }) => `${i.kind}:${i.name}`;

/** What a project package lists one by one, its compositions first (the cover's before the others). `at`: the address
 * of a media file the Hub keeps apart, to see or hear it there. */
export function projectItems(m: Pick<ProjectManifest, 'compositions' | 'files'> & { remote?: Remote }, at?: (name: string) => string): ProjectItem[] {
  const out = new Map<string, ProjectItem>();
  const add = (i: ProjectItem) => !out.has(keyOf(i)) && out.set(keyOf(i), i);
  for (const name of m.compositions) add({ kind: 'composition', name, title: name, description: '' });
  for (const rel of Object.keys(m.files).sort()) {
    const it = itemOfPath(rel);
    if (!it || it.kind === 'composition' || !TAKEN.includes(it.kind)) continue;
    const type = it.kind === 'media' ? mediaTypeOf(it.name) : undefined;
    const file = type && at && m.remote?.[rel] ? at(it.name) : undefined;
    const title = it.name
      .split('/')
      .at(-1)!
      .replace(/\.[^.]+$/, '');
    add({ ...it, title, description: '', ...(type ? { media: { type } } : {}), ...(file ? { file, ...(type === 'audio' ? { audio: file } : {}) } : {}) });
  }
  return [...out.values()];
}

/** The items asked for, each "<kind>:<name>" or a name only one item has. */
function pick(m: ProjectManifest, asked: string[]): ProjectItem[] {
  const all = projectItems(m);
  return asked.map((a) => {
    const hit = all.filter((i) => keyOf(i) === a || i.name === a);
    if (hit.length === 1) return hit[0]!;
    if (hit.length) throw new Error(`${m.name} has more than one item named ${a} (${hit.map(keyOf).join(', ')}); give it as <kind>:<name>`);
    throw new Error(`${m.name} has no item ${a}; it holds ${all.map(keyOf).join(', ')}`);
  });
}

/** Of the media the Hub keeps apart, what these items use: their own files, and those of every composition they place. */
function usedApart(p: Project, items: { kind: BundleKind; name: string }[], remote: Remote): string[] {
  const seen = new Set<string>();
  const queue = [...items];
  for (let i = queue.shift(); i; i = queue.shift()) {
    if (seen.has(keyOf(i))) continue;
    seen.add(keyOf(i));
    if (i.kind === 'composition') queue.push(...(compositionNeeds(p, i.name)?.items ?? []));
  }
  return Object.keys(remote).filter((rel) => {
    const it = itemOfPath(rel);
    return it && seen.has(keyOf(it));
  });
}

/** A project package's items asked for, as a bundle (its bytes) with what they use, for importBundle. `media` brings
 * the files the Hub keeps apart: only those the items use are asked for. */
export async function takeItems(
  bytes: Uint8Array,
  asked: string[],
  o: { convert?: Convert; media?: (rels: string[]) => Promise<Record<string, Uint8Array>> } = {},
): Promise<Uint8Array> {
  const { manifest: m, files, remote } = readAny(bytes);
  if (m.kind !== 'project') throw new Error(`${m.name} is not a project package`);
  const items = pick(m, asked);
  const inJson = items.filter((i) => i.kind === 'composition' && !files[`compositions/${i.name}.tsx`]);
  // a file kept apart stands empty until what uses it is known
  const apart = Object.fromEntries(Object.keys(remote).map((rel) => [rel, new Uint8Array()]));
  return unpacked({ ...files, ...apart }, async (dir) => {
    const project = new Project(dir);
    const fetched = async (rels: string[]) => {
      if (!rels.length) return;
      if (!o.media) throw new Error('this is the Hub copy, its video and sound kept apart; import it from the Hub (hub_import)');
      for (const [rel, b] of Object.entries(await o.media(rels))) fs.writeFileSync(path.join(dir, ...rel.split('/')), b);
    };
    if (inJson.length) {
      // published before compositions were TSX: converting one reads its media
      if (!o.convert) throw new Error(`compositions ${inJson.map((i) => i.name).join(', ')} are in JSON, and nothing here converts them`);
      await fetched(Object.keys(remote));
      for (const i of inJson) await o.convert(project, i.name);
    } else await fetched(usedApart(project, items, remote));
    const packed = await packFolder(
      project,
      { items: items.map(filedAs) },
      { name: m.name, version: m.version, title: m.title, description: m.description, license: m.license, tags: m.tags ?? [] },
    );
    const left = packed.skipped.filter((s) => items.some((i) => keyOf(i) === keyOf(s)));
    if (left.length) throw new Error(left.map((s) => `${s.kind} ${s.name} cannot be taken on its own: ${s.why}`).join('; '));
    return packed.bytes;
  });
}
