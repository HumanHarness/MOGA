import { KINDS, SORT_INPUT, type DescribeResult, type Kind, type LibraryListing } from './library.ts';

/** The optional tags an operation that makes or changes an item takes from the agent. */
export const TAGS_INPUT = {
  type: 'array',
  items: { type: 'string' },
  description: 'Optional: 1-3 short English tags to find it by (what it is, its style or use)',
} as const;

/** The tags a package is found by on the Marketplace. */
export const PACKAGE_TAGS = {
  type: 'array',
  items: { type: 'string' },
  description: 'What the Marketplace finds it by (at most 8). Default: the tags of what it holds, the most shared first',
} as const;

export const ITEMS = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['kind', 'name'],
    properties: { kind: { enum: [...KINDS] }, name: { type: 'string' } },
  },
} as const;
const TAGS = { type: 'array', items: { type: 'string' } } as const;

export const libraryInputs = {
  describe: {
    type: 'object',
    required: ['ref', 'text'],
    properties: {
      ref: {
        type: 'string',
        description: 'media:<id> (or its path: a picture, video or sound under media/), component:<tag>, preset:<name>, asset:<name>, composition:<name>',
      },
      text: { type: 'string', description: "What it shows, in a sentence or two, in the project's language" },
      spans: {
        type: 'array',
        description: 'For a video, sound or composition: what happens in each stretch, e.g. {from: 0, to: 3, text: "a hand pours coffee"}',
        items: {
          type: 'object',
          required: ['from', 'to', 'text'],
          properties: { from: { type: 'number', description: 'Seconds' }, to: { type: 'number', description: 'Seconds' }, text: { type: 'string' } },
        },
      },
      tags: { ...TAGS, description: 'Optional: 1-3 short English tags to find it by (what it is, its style or use, shot type)' },
    },
  },
  browse: {
    type: 'object',
    properties: {
      folder: { type: 'string', default: '' },
      kind: { type: 'array', items: { enum: [...KINDS] } },
      q: { type: 'string' },
      tag: { type: 'string' },
      deep: { type: 'boolean', default: false },
      scope: {
        enum: ['here', 'all', 'shared'],
        default: 'here',
        description:
          'here: this project; all: also the compositions and assets of every other project (to import); shared: what of this project other projects use',
      },
      ...SORT_INPUT,
    },
  },
  make_folder: {
    type: 'object',
    required: ['folder'],
    properties: {
      folder: {
        type: 'string',
        description: 'Folder path, levels split by /',
      },
    },
  },
  move_to_folder: {
    type: 'object',
    required: ['items', 'folder'],
    properties: {
      folder: { type: 'string' },
      items: ITEMS,
    },
  },
  rename_folder: {
    type: 'object',
    required: ['folder', 'to'],
    properties: { folder: { type: 'string' }, to: { type: 'string' } },
  },
  remove_folder: {
    type: 'object',
    required: ['folder'],
    properties: { folder: { type: 'string' } },
  },
  tag: {
    type: 'object',
    required: ['items'],
    properties: { items: ITEMS, add: TAGS, remove: TAGS, set: TAGS },
  },
} as const;

export type LibraryResults = {
  describe: DescribeResult;
  browse: LibraryListing;
  make_folder: { folder: string };
  rename_folder: { folder: string };
  move_to_folder: { folder: string; moved: string[] };
  remove_folder: { removed: string; movedTo: string };
  tag: { tags: { kind: Kind; name: string; tags: string[] }[] };
};
