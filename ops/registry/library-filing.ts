// Filing the library (DP6): folders, as an editor files a project panel, and tags, short words a person or the agent
// puts on an item so the library filters by them and the Marketplace finds it once published (ops/organize.ts keeps
// both, ops/tags.ts says how a tag is written). Part of the operation registry: ops/registry.ts lists these in
// OPERATIONS at their place.
import type { Operation } from '../operation.ts';
import * as hub from '../hub.ts';
import type { Project } from '../project.ts';
import { keepDescribedTags } from '../descriptions.ts';
import { describedAs, tagReader } from '../item-tags.ts';
import { KINDS, makeFolder, moveTo, removeFolder, renameFolder, tag, tagged, type Item, type Kind } from '../organize.ts';
import { AGENT_TAGS, normaliseTags, packageTags, TAG_MAX, TAGS_PER_ITEM } from '../tags.ts';
import { bundleTags, contentsOf, folderContents } from '../bundles.ts';

const ITEMS = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['kind', 'name'],
    properties: { kind: { enum: [...KINDS] }, name: { type: 'string' } },
  },
} as const;
const TAGS = { type: 'array', items: { type: 'string' } } as const;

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
  {
    name: 'make_folder',
    fr: 'FR1',
    description: 'Make a folder in the project library (a path: "片头/卡片" makes both levels). move_to_folder puts items in it; search with folder shows it.',
    mutates: true,
    input: {
      type: 'object',
      required: ['folder'],
      properties: {
        folder: {
          type: 'string',
          description: 'Folder path, levels split by /',
        },
      },
    },
    positional: ['folder'],
    run: (ctx, i) => ({ folder: makeFolder(ctx.project, i.folder) }),
  },
  {
    name: 'move_to_folder',
    idempotent: true,
    fr: 'FR1',
    description:
      'File items in a folder ("" takes them back to the top; a new folder is made). Items are {kind, name}: kind composition, asset, reference (its path), template or example (its id).',
    mutates: true,
    input: {
      type: 'object',
      required: ['items', 'folder'],
      properties: {
        folder: { type: 'string' },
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
      },
    },
    run: (ctx, i) => moveTo(ctx.project, i.items as Item[], i.folder),
  },
  {
    name: 'rename_folder',
    fr: 'FR1',
    description: 'Rename or move a folder, with everything filed under it ("片头" to "开场", or "卡片" to "片头/卡片").',
    mutates: true,
    input: {
      type: 'object',
      required: ['folder', 'to'],
      properties: { folder: { type: 'string' }, to: { type: 'string' } },
    },
    run: (ctx, i) => ({ folder: renameFolder(ctx.project, i.folder, i.to) }),
  },
  {
    name: 'remove_folder',
    destructive: true,
    fr: 'FR1',
    description: 'Remove a folder and the folders inside it. Nothing is deleted: what was filed there moves up to its parent.',
    mutates: true,
    input: {
      type: 'object',
      required: ['folder'],
      properties: { folder: { type: 'string' } },
    },
    positional: ['folder'],
    run: (ctx, i) => removeFolder(ctx.project, i.folder),
  },
  {
    name: 'tag',
    idempotent: true,
    fr: 'FR1',
    description: `Tag library items, so the library filters by them (browse tag) and, once published, the Marketplace finds them by them. Items are {kind, name} as browse lists them. add puts tags on, remove takes them off, set replaces them all. A tag is a short word or two in any language (spaces become -, Latin letters lowercase, at most ${TAG_MAX} characters); an item keeps at most ${TAGS_PER_ITEM}. Answers each item's tags.`,
    mutates: true,
    input: {
      type: 'object',
      required: ['items'],
      properties: { items: ITEMS, add: TAGS, remove: TAGS, set: TAGS },
    },
    run: (ctx, i) => {
      const tags = tag(ctx.project, i.items as Item[], {
        set: i.set,
        add: i.add,
        remove: i.remove,
      });
      // a tag its description gave goes too when it is taken off, or left out of set
      const gone = normaliseTags(i.remove, Infinity);
      if (gone.length || i.set !== undefined)
        for (const it of i.items as Item[]) {
          const d = describedAs(ctx.project, it);
          if (d) keepDescribedTags(ctx.project, d, (t) => !gone.includes(t) && (i.set === undefined || tags[`${it.kind}:${it.name}`]!.includes(t)));
        }
      return {
        tags: withTags(
          ctx.project,
          (i.items as Item[]).map((it) => ({ ...it, tags: [] as string[] })),
        ).map((r) => ({ kind: r.kind, name: r.name, tags: r.tags })),
      };
    },
  },
];

/** Each of this project's rows with its tags: the ones it carries (a rule's severity, a mark's phrases) and the item's
 * own (item-tags.ts). A row of another project is left as it is. */
export function withTags<R extends { kind: string; name: string; tags: string[]; project?: unknown }>(p: Project, rows: R[]): R[] {
  const tagsOf = tagReader(p);
  for (const r of rows) if (!r.project) r.tags = [...new Set([...r.tags, ...tagsOf(r)])];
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

/** The optional tags an operation that makes or changes an item takes from the agent. */
export const TAGS_INPUT = {
  type: 'array',
  items: { type: 'string' },
  description: 'Optional: 1-3 short English tags to find it by (what it is, its style or use)',
} as const;

/** Puts an operation's tags on the item it made or changed (added to the ones it has). */
export function tagMade(p: Project, kind: Kind, name: string, tags: unknown): void {
  const add = normaliseTags(tags, AGENT_TAGS);
  if (add.length) tag(p, [{ kind, name }], { add });
}

/** The tags a package is found by on the Marketplace. */
export const PACKAGE_TAGS = {
  type: 'array',
  items: { type: 'string' },
  description: 'What the Marketplace finds it by (at most 8). Default: the tags of what it holds, the most shared first',
} as const;

/** What a package of a component, a folder or the whole project would be found by, before anyone changes it: the
 * publish dialog starts from it. */
export const PACKAGE_TAGS_OPERATION: Operation = {
  name: 'package_tags',
  fr: 'FR1',
  description:
    "The tags a package would carry by default (what hub_publish and pack_* put in it without tags): a component's own, the tags a folder's (or the picked items') share most, or for the whole project the tags of its library, most used first. Reads only.",
  input: {
    type: 'object',
    properties: { tag: { type: 'string' }, folder: { type: 'string' }, items: ITEMS, whole_project: { type: 'boolean' } },
  },
  run: (ctx, i) => {
    if (i.tag) return { tags: tagReader(ctx.project)({ kind: 'component', name: i.tag }) };
    if (i.folder) return { tags: bundleTags(ctx.project, folderContents(ctx.project, i.folder).items).tags };
    if (i.items) return { tags: bundleTags(ctx.project, contentsOf(ctx.project, i.items as Item[]).items).tags };
    if (i.whole_project) return { tags: packageTags([], Object.values(tagged(ctx.project))) };
    throw new Error('give tag (a component), folder, items or whole_project: true');
  },
};

/** The Marketplace's hot tags, from MOGA Hub. */
export const HOT_TAGS_OPERATION: Operation = {
  name: 'hub_hot_tags',
  openWorld: true,
  idempotent: true,
  fr: 'FR1',
  description:
    "MOGA Hub's hot tags (no sign-in): the tags the most listed packages carry, lifted by their downloads in the last 30 days, each carried by at least 2 packages, with how many (packages) and their downloads. kind as hub_search (none: components and bundles; all: every kind). Narrow a search to one with hub_search { tag }.",
  input: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['component', 'bundle', 'project', 'media', 'all'] },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 12 },
    },
  },
  run: (_ctx, i) => hub.hotTags(i.limit ?? 12, i.kind),
};
