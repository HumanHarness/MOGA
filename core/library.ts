import type { Label } from './labels.ts';

export const KINDS = [
  'composition',
  'asset',
  'component',
  'reference',
  'media',
  'codebase',
  'code',
  'site',
  'document',
  'token',
  'template',
  'skill',
  'rule',
  'example',
] as const;
export type Kind = (typeof KINDS)[number];

export const SORTS = ['default', 'name', 'duration', 'created', 'modified'] as const;
export type Sort = (typeof SORTS)[number];
export type Order = 'asc' | 'desc';

/** browse's sort and order, as its input schema says them. */
export const SORT_INPUT = {
  sort: {
    enum: [...SORTS],
    default: 'default',
    description:
      'default: kind by kind, as the project keeps them; name; duration (a composition, video or sound); created; modified (when its file last changed). Items without that value go last.',
  },
  order: {
    enum: ['asc', 'desc'],
    description: 'asc or desc; name is A→Z, duration shortest first and times newest first unless said',
  },
} as const;

export type MediaKind = 'video' | 'image' | 'audio' | 'subtitle' | 'lut';
export type Media = { path: string; name: string; kind: Exclude<MediaKind, 'video'>; bytes: number };

export type Reference = {
  /** media/ref.mov for a video in the project, an absolute path for a linked one: what marks and compare name it by. */
  path: string;
  name: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  bytes: number;
};

export type LibraryRow = {
  label?: Label;
  icon?: string;
  described?: string;
  placeholder?: string;
  created?: number;
  modified?: number;
  kind: Kind;
  name: string;
  title: string;
  detail: string;
  folder: string;
  tags: string[];
  good?: number;
  bad?: number;
  verdict?: 'good' | 'bad';
  /** A composition's or a video's length in seconds (its thumbnail is a frame from it). */
  duration?: number;
  /** A composition stored in its owner's document, at its time on the owner's clock. */
  inline?: { composition: string; parent: string; element: string; start: number };
  /** A media file live sync left in the cloud (the web version): listed, not on this device until played. */
  cloud?: true;
  /** What kind of 素材 it is: code that moves (motion), or imported media. */
  media?: 'motion' | MediaKind | 'code' | 'web';
  /** A file or folder in a codebase (kind code): what it is for, and whether it is a folder. */
  role?: string;
  isFolder?: boolean;
  still?: string;
  clip?: string;
  gone?: boolean;
  /** A file elements show that is not there (missing_media): how they name it, whether refetch_media can download
   * it again, and how many compositions and assets use it. */
  missing?: { src: string; refetch: boolean; uses: number };
  /** In another project (scope all): import_item copies it here. */
  project?: { id: string; name: string };
  /** A copy taken from another project. */
  from?: { project: string; projectName?: string; name: string; version?: string };
  /** Other projects that copied it. */
  usedBy?: { project: string; projectName: string; as: string }[];
  /** A colour token's light and dark. */
  swatches?: string[];
  /** A token's type and its value as written. */
  type?: string;
  value?: string;
};

export type LibraryListing = {
  folder: string;
  folders: { path: string; name: string; items: number }[];
  items: LibraryRow[];
  counts: Record<Kind, number>;
  tags: { tag: string; count: number }[];
};
