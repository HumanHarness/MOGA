// Filing the library (DP6): folders, as an editor files a project panel, and tags, short words a person or the agent
// puts on an item so the library filters by them and the Marketplace finds it once published (ops/organize.ts keeps
// both, ops/tags.ts says how a tag is written). Part of the operation registry: ops/registry.ts lists these in
// OPERATIONS at their place.
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { exclusive } from '../history.ts';
import * as hub from '../hub.ts';
import type { Project } from '../project.ts';
import { keepDescribedTags, readDescriptions, writeDescription } from '../descriptions.ts';
import { describedAs, describedOf, tagReader } from '../item-tags.ts';
import { folderOf, folderPath, forgetGone, KINDS, makeFolder, moveTo, removeFolder, renameFolder, tag, tagged, type Item, type Kind } from '../organize.ts';
import { mediaTable } from '../media-ids.ts';
import { AGENT_TAGS, normaliseTags, packageTags, TAG_MAX, TAGS_PER_ITEM } from '../tags.ts';
import { bundleTags, contentsOf, folderContents } from '../bundles.ts';

import { PACKAGE_TAGS } from '../../core/library-rpc.ts';
export { TAGS_INPUT } from '../../core/library-rpc.ts';

export const FILING_OPERATIONS: Operation[] = [
  {
    name: 'folder',
    fr: 'FR1',
    description:
      'File the project library in folders, as an editor files a project panel. folder is a path, levels split by / ("片头/卡片"). With items ({ kind, name }: kind composition, asset, reference by its path, template or example by its id), file them there ("" takes them back to the top; a new folder is made). With to, rename or move the folder with everything under it. With neither, make it. search with folder shows what is in one.',
    mutates: true,
    idempotent: true,
    input: {
      type: 'object',
      required: ['folder'],
      properties: {
        folder: {
          type: 'string',
          description: 'Folder path, levels split by /',
        },
        items: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['kind', 'name'],
            properties: {
              kind: { enum: [...KINDS] },
              name: { type: 'string' },
            },
          },
        },
        to: { type: 'string', description: 'Its new path' },
      },
    },
    run: (ctx, i) => {
      if (i.items) return moveTo(ctx.project, i.items as Item[], i.folder);
      if (i.to !== undefined) return { folder: renameFolder(ctx.project, i.folder, i.to) };
      return { folder: makeFolder(ctx.project, i.folder) };
    },
  },
  rpcOperation('make_folder', {
    fr: 'FR1',
    description: 'Make a folder in the project library (a path: "片头/卡片" makes both levels). move_to_folder puts items in it; search with folder shows it.',
    mutates: true,
    positional: ['folder'],
    run: (ctx, i) => ({ folder: makeFolder(ctx.project, i.folder) }),
  }),
  rpcOperation('move_to_folder', {
    idempotent: true,
    fr: 'FR1',
    description:
      'File items in a folder ("" takes them back to the top; a new folder is made). Items are {kind, name}: kind composition, asset, reference (its path), template or example (its id).',
    mutates: true,
    run: (ctx, i) => moveTo(ctx.project, i.items, i.folder),
  }),
  rpcOperation('rename_folder', {
    fr: 'FR1',
    description: 'Rename or move a folder, with everything filed under it ("片头" to "开场", or "卡片" to "片头/卡片").',
    mutates: true,
    run: (ctx, i) => ({ folder: renameFolder(ctx.project, i.folder, i.to) }),
  }),
  rpcOperation('remove_folder', {
    destructive: true,
    fr: 'FR1',
    description: 'Remove a folder and the folders inside it. Nothing is deleted: what was filed there moves up to its parent.',
    mutates: true,
    positional: ['folder'],
    run: (ctx, i) => removeFolder(ctx.project, i.folder),
  }),
  rpcOperation('tag', {
    idempotent: true,
    fr: 'FR1',
    description: `Tag library items, so the library filters by them (browse tag) and, once published, the Marketplace finds them by them. Items are {kind, name} as browse lists them. add puts tags on, remove takes them off, set replaces them all. A tag is a short word or two in any language (spaces become -, Latin letters lowercase, at most ${TAG_MAX} characters); an item keeps at most ${TAGS_PER_ITEM}. Answers each item's tags.`,
    mutates: true,
    run: (ctx, i) => {
      const tags = tag(ctx.project, i.items, {
        set: i.set,
        add: i.add,
        remove: i.remove,
      });
      // a tag its description gave goes too when it is taken off, or left out of set
      const gone = normaliseTags(i.remove, Infinity);
      if (gone.length || i.set !== undefined)
        for (const it of i.items) {
          const d = describedAs(ctx.project, it);
          if (d) keepDescribedTags(ctx.project, d, (t) => !gone.includes(t) && (i.set === undefined || tags[`${it.kind}:${it.name}`]!.includes(t)));
        }
      return {
        tags: withTags(
          ctx.project,
          i.items.map((it) => ({ ...it, tags: [] as string[] })),
        ).map((r) => ({ kind: r.kind, name: r.name, tags: r.tags })),
      };
    },
  }),
];

/** Each of this project's rows with its tags: the ones it carries (a mark's phrases) and the item's own (item-tags.ts),
 * and the text of its description. A row of another project is left as it is. */
export function withTags<R extends { kind: string; name: string; tags: string[]; project?: unknown; described?: string }>(p: Project, rows: R[]): R[] {
  const tagsOf = tagReader(p);
  const said = readDescriptions(p);
  for (const r of rows) {
    if (r.project) continue;
    r.tags = [...new Set([...r.tags, ...tagsOf(r)])];
    // and what describe said of it, to read and change beside its tags
    const ref = describedAs(p, r);
    if (ref && said[ref]) r.described = said[ref].text;
  }
  return rows;
}

/** The tags of this project's rows filed in a folder or below it (all of them at the top), of some kinds, most used
 * first, each with how many rows carry it: the library's tag chips. */
export function tagCounts(
  rows: { kind: string; folder: string; tags: string[]; project?: unknown }[],
  at = '',
  kinds?: string[],
): { tag: string; count: number }[] {
  const n = new Map<string, number>();
  for (const r of rows)
    if (!r.project && (!at || r.folder === at || r.folder.startsWith(at + '/')) && (!kinds?.length || kinds.includes(r.kind)))
      for (const t of r.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Puts an operation's tags on the item it made or changed (added to the ones it has). */
export function tagMade(p: Project, kind: Kind, name: string, tags: unknown): void {
  const add = normaliseTags(tags, AGENT_TAGS);
  if (add.length) tag(p, [{ kind, name }], { add });
}

export { PACKAGE_TAGS };

/** What a package of a component, a folder or the whole project would be found by, before anyone changes it: the
 * publish dialog starts from it. */
export const PACKAGE_TAGS_OPERATION: Operation = rpcOperation('package_tags', {
  fr: 'FR1',
  description:
    "The tags a package would carry by default (what hub_publish and pack_* put in it without tags), and for a component what describe said of it (description): a component's own, the tags a folder's (or the picked items') share most, or for the whole project the tags of its library, most used first. Reads only.",
  run: (ctx, i) => {
    if (i.tag) {
      const it = { kind: 'component', name: i.tag };
      const d = describedOf(ctx.project, it);
      return { tags: tagReader(ctx.project)(it), ...(d ? { description: d.text } : {}) };
    }
    if (i.folder) return { tags: bundleTags(ctx.project, folderContents(ctx.project, i.folder).items).tags };
    if (i.items) return { tags: bundleTags(ctx.project, contentsOf(ctx.project, i.items as Item[]).items).tags };
    if (i.whole_project) return { tags: packageTags([], Object.values(tagged(ctx.project))) };
    throw new Error('give tag (a component), folder, items or whole_project: true');
  },
});

/** Say in words what a thing shows (descriptions.ts); a package carries it, and the Marketplace reads it. */
export const DESCRIBE_OPERATION = rpcOperation('describe', {
  writes: true,
  idempotent: true,
  fr: 'FR1',
  description:
    'Say in words what a picture, video, sound, component, motion preset, asset or composition shows, so search finds it by those words and later turns read them instead of looking again. Write one right after you look at something with none (look says so): what is in it (subject, setting, colours, mood, any words on screen), and for a video or sound spans of what happens when. A file or component that changes after is flagged stale. Empty text removes it; lookup and search return it.',
  positional: ['ref', 'text'],
  run: (ctx, i) => exclusive(ctx.project, () => writeDescription(ctx.project, i.ref, i)),
});

/** Describes and tags a media file just brought in, as import_file was asked to: the answer without its "not described
 * yet" hint once it is described, undefined when nothing was said of it. */
export function aboutImported<R extends { kind: string | null; path: string; id: string }>(
  p: Project,
  r: R,
  i: { description?: string; tags?: unknown },
): R | undefined {
  if (i.tags) tagMade(p, r.kind === 'video' ? 'reference' : 'media', r.path, i.tags);
  if (!i.description?.trim()) return undefined;
  writeDescription(p, `media:${r.id}`, { text: i.description });
  return r;
}

/** The Marketplace's hot tags, from MOGA Hub. */
export const HOT_TAGS_OPERATION: Operation = rpcOperation('hub_hot_tags', {
  openWorld: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "MOGA Hub's hot tags (no sign-in): the tags the most listed packages carry, lifted by their downloads in the last 30 days, each carried by at least 2 packages, with how many (packages) and their downloads. kind as hub_search (none: components and bundles; all: every kind). Narrow a search to one with hub_search { tag }.",
  run: (_ctx, i) => hub.hotTags(i.limit ?? 12, i.kind),
});

/** The library item a file became (import_file's answer): a picture, a sound or any other file under media/ by its
 * path, a video as a reference, anything else by its name. */
function itemImported(r: { kind: string; name: string; path: string }): Item | undefined {
  if (r.kind === 'video') return { kind: 'reference', name: r.path };
  if (r.kind === 'image' || r.kind === 'audio' || r.kind === 'subtitle' || r.kind === 'lut' || r.kind === 'file') return { kind: 'media', name: r.path };
  return (KINDS as readonly string[]).includes(r.kind) ? { kind: r.kind as Kind, name: r.name } : undefined;
}

/** import_file with folder: what came in is filed in that library folder (made when it is new), as files a person adds
 * to a message or a note go to its 反馈 folder. Only what is new to the library: a file already there (the same bytes
 * dropped again, which import as the file already there) stays where the person filed it. */
export function filingImports<I extends { folder?: string }, R>(run: (ctx: Context, i: I) => Promise<R>): (ctx: Context, i: I) => Promise<R> {
  return async (ctx, i) => {
    // checked first: a folder that cannot be made must not leave the file in at the top
    const folder = i.folder ? folderPath(i.folder) : '';
    if (folder) forgetGone(ctx.project);
    const known = folder ? new Set(Object.keys(mediaTable(ctx.project.dir))) : undefined;
    const got = await run(ctx, i);
    if (!known) return got;
    for (const r of [got].flat() as { kind: string; name: string; path: string; id?: string }[]) {
      const it = r && itemImported(r);
      if (!it || (r.id && known.has(r.id)) || folderOf(ctx.project, it)) continue;
      moveTo(ctx.project, [it], folder);
    }
    return got;
  };
}
