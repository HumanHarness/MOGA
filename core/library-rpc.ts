import { KINDS, SORT_INPUT, type Kind, type LibraryListing } from './library.ts';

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
  browse: LibraryListing;
  make_folder: { folder: string };
  rename_folder: { folder: string };
  move_to_folder: { folder: string; moved: string[] };
  remove_folder: { removed: string; movedTo: string };
  tag: { tags: { kind: Kind; name: string; tags: string[] }[] };
};
