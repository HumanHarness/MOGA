import type { PageDomains } from './page-domains.ts';

/** A cover picked by hand: a composition at t (default 40% of the way through), or a file at t seconds (a video's). */
export type CoverChoice = { composition: string; t?: number | string } | { media: string; t?: number };
/** Where a viewed copy came from: the link's token on that Hub, who made it, what it shows besides the work. */
export type ShareView = {
  hub: string;
  token: string;
  project: string;
  name: string;
  publisher?: string;
  include: string[];
  allow_copy: boolean;
  /** Whether its owner lets it be downloaded whole, media included (pack_project, export_project, a package). */
  allow_download?: boolean;
  /** The bytes a copy takes: what the link showed when it was opened. */
  size: number;
  opened: string;
};

export type ProjectEntry = {
  id: string;
  dir: string;
  name: string;
  openedAt: string;
  missing?: boolean;
  /** Found in this indexed folder, not opened here yet. */ found?: string;
  /** The project package it was opened from (moga.json from). */ from?: { package: string; version: string };
  /** The indexed folder it is kept in, if any (the Home's folders). */ folder?: string;
  /** Its cover in each theme, relative to its folder (project_cover makes them). */ cover?: { light?: string; dark?: string };
  /** How many compositions it has. */ compositions?: number;
};

export type ProjectInfo = {
  historyHead?: string | null;
  tsxOrigins?: Record<string, string>;
  /** This writable project still uses the older composition storage format. */
  needsCompositionFiles?: boolean;
  /** The composition the project opened on before nested definitions became separate files. */
  openingComposition?: string;
  id: string;
  dir: string;
  name: string;
  /** A few lines on what the project is for (project_settings). */
  about?: string;
  /** label and icon: what the composition was given (ui/labels.ts reads them, with the defaults). */
  compositions: {
    name: string;
    title: string;
    duration: number;
    elements: number;
    nested: number;
    width: number;
    height: number;
    fps: number;
    nests: string[];
    openNotes: number;
    label?: string;
    icon?: string;
    /** Written in TSX (compositions/<name>.tsx): drawn by the engine, rendered whole, opaque and as written. */
    format?: 'tsx';
  }[];
  tokens: number;
  assets: string[];
  langs: string[];
  /** How many media files are still to come from the web it was opened from (fetch_media). */
  later?: number;
  /** The project package it was opened from. */
  from?: { package: string; version: string };
  /** The public link it is a view of: opened from it, nothing in it changes (ops/cloud-share.ts shareOpen). */
  view?: ShareView;
  /** The web domains its pages may read from, and those this device has not shown yet (page_domains); none: left out. */
  pageDomains?: PageDomains;
  /** The cover picked by hand (set_cover): a composition at t, or a file kept with the project. */
  cover?: CoverChoice;
};
