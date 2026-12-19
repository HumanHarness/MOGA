// MOGA Hub's Marketplace as the Studio browses it: searching packages and what they hold, a package's page, the hot
// tags, favorites, and a component's or composition's preview before importing it. The inputs the operation registry
// and the Studio's Hono client share, and what each answers (copies of ops/hub.ts, ops/media-meta.ts and
// ops/market-preview.ts; test/market-rpc.types.ts keeps them the same).
import type { HubCard } from './account-rpc.ts';
import type { Doc } from './types.ts';

/** ops/hub.ts's HUB_SORTS: how the Hub can order a search. */
export const HUB_SORTS = ['updated', 'new', 'hot', 'rising', 'downloads', 'favorites'] as const;
export type HubSort = (typeof HUB_SORTS)[number];
/** ops/media-meta.ts's MEDIA_FILE_TYPES and MEDIA_USES: a media file's type, and what each type is for. */
export const MEDIA_FILE_TYPES = ['image', 'video', 'audio'] as const;
export type MediaFileType = (typeof MEDIA_FILE_TYPES)[number];
export const MEDIA_USES = {
  audio: ['music', 'sfx', 'voice', 'ambience'],
  video: ['footage', 'loop', 'overlay'],
  image: ['photo', 'illustration', 'texture', 'icon', 'background'],
} as const satisfies Record<MediaFileType, readonly string[]>;
export type MediaUse = (typeof MEDIA_USES)[MediaFileType][number];
const SEARCH_KINDS = ['component', 'bundle', 'project', 'media', 'all'] as const;
const OFFSET = { type: 'integer', minimum: 0, default: 0, description: 'Skip this many: the next page starts at the number already shown' } as const;

export const marketInputs = {
  hub_favorite: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', description: 'e.g. @moga/motion' },
    },
  },
  hub_favorites: { type: 'object', properties: {} },
  hub_unfavorite: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' } },
  },
  hub_info: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', description: 'e.g. @moga/stat-tile' },
    },
  },
  hub_search: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      sort: { type: 'string', enum: HUB_SORTS, default: 'updated' },
      kind: {
        type: 'string',
        enum: SEARCH_KINDS,
        description: 'Only component packages, bundles, projects or media packages (pictures, video and sound), or all of them (none: components and bundles)',
      },
      tag: { type: 'string', description: 'Only packages with this tag (hub_hot_tags lists the common ones)' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      offset: OFFSET,
    },
  },
  hub_items: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      kind: {
        type: 'string',
        enum: ['layer', 'component', 'skill', 'rule', 'lut', 'token', 'media', 'composition'],
        description: 'layer: shared layers (layer packages, each placed whole with its length and keyframes); component: 0.x components',
      },
      type: { type: 'string', enum: MEDIA_FILE_TYPES, description: 'kind media: only pictures (image), video or sound (audio)' },
      use: {
        type: 'string',
        enum: [...MEDIA_USES.audio, ...MEDIA_USES.video, ...MEDIA_USES.image],
        description:
          'kind media: only what it is for: music, sfx (sound effects), voice, ambience; footage, loop, overlay; photo, illustration, texture, icon, background',
      },
      sort: { type: 'string', enum: HUB_SORTS, default: 'updated' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      offset: OFFSET,
    },
  },
  hub_hot_tags: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: SEARCH_KINDS },
      limit: { type: 'integer', minimum: 1, maximum: 50, default: 12 },
    },
  },
  market_preview: {
    type: 'object',
    required: ['name', 'item'],
    properties: {
      name: { type: 'string', description: 'The package, e.g. @moga/transitions' },
      item: { type: 'string', description: 'component:<tag> or composition:<name>' },
    },
  },
} as const;

/** Who made a media file and where it came from. */
export type MediaCredit = { author?: string; source?: string; title?: string; license?: string };
/** What a media item says about itself. */
export type MediaInfo = {
  type: MediaFileType;
  use?: MediaUse;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  loop?: { start: number; end: number };
  bpm?: number;
  key?: string;
  peaks?: string;
  credit?: MediaCredit;
};
/** One thing a package holds: a bundle's item, or a component package's one component (whole). */
export type HubItem = {
  kind: string;
  name: string;
  title: string;
  description: string;
  whole: boolean;
  package: HubCard;
  media?: MediaInfo;
  audio?: string;
  sprite?: string;
  file?: string;
};
export type HubVersion = { version: string; hash: string; size: number; state: 'listed' | 'yanked'; reason?: string; published: string; url?: string };
export type HubInfo = HubCard & { versions: HubVersion[]; items?: Omit<HubItem, 'whole' | 'package'>[] };
export type HubFavorite = {
  name: string;
  title: string;
  favorited: string;
  available: boolean;
  unavailable?: 'deleted' | 'unlisted' | 'taken-down';
  package?: HubCard;
};
/** What this project has of a package: under which tag, at which version. */
export type Imported = { tag: string; version: string };
/** ops/market-preview.ts's MarketStage: a stage document and its tokens, before anything is imported. */
export type MarketStage = { kind: 'component' | 'composition'; name: string; doc: Doc; tokens: unknown; duration?: number };

export type MarketResults = {
  hub_favorite: { name: string; favorited: boolean; favorites: number };
  hub_favorites: { favorites: HubFavorite[] };
  hub_unfavorite: { name: string; favorited: boolean; favorites: number };
  hub_info: Omit<HubInfo, 'items'> & { imported?: Imported; items?: (Omit<HubItem, 'whole' | 'package'> & { import: string; imported?: boolean })[] };
  hub_search: { packages: (HubCard & { imported?: Imported })[] };
  hub_items: { items: (HubItem & { import: string; imported?: boolean })[] };
  hub_hot_tags: { tags: { tag: string; packages: number; downloads: number }[] };
  market_preview: MarketStage;
};
