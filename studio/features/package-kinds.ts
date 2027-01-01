// The Marketplace's kinds as the Studio draws them, the same as trymoga.app/market's: its filter chips (全部, 工程, 素材包,
// 图层, 技能, 调色风格, 设计令牌, 规则, 图片, 视频, 音乐, 音效, in that order), each one's label, icon and colour, for the
// chips, the cards, the detail view and the start screen's 发现项目. The colours and icons are core/labels.ts's ITEM_LOOK
// and MEDIA_LOOK (ui/labels.ts keeps the copy), the ones the site draws: a bundle blue, a component teal, a skill purple,
// a rule pink, a colour look clay, a token amber; a picture green, a video clay, music pink, a sound effect amber. A
// project is green, as on the site. 全部 and 素材包 and 工程 list packages (hub_search); 图层 (shared layers, which took
// 0.x components' place: docs/decisions/hub.md#shared-layers), 技能, 调色风格, 设计令牌 and
// 规则 list items one by one, from component packages and bundles alike (hub_items kind); the media chips list media
// files (hub_items kind media, by type and use; market-media.tsx).
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icons';
import { DEFAULT_ICON, ITEM_LOOK, LOOK, MEDIA_LOOK, type Label } from '../ui/labels';
import type { Tone } from '../ui/icon';

export type MediaFilter = 'image' | 'video' | 'music' | 'sfx';
/** The kinds of item a chip lists one by one (hub_items kind). */
export type ItemFilter = 'layer' | 'skill' | 'lut' | 'token' | 'rule';
/** What the Marketplace filters by: all packages, one kind of package, one kind of item, or one kind of media file. */
export type PackageFilter = 'all' | 'project' | 'bundle' | ItemFilter | MediaFilter;

type KindLook = { icon: IconName; label?: Label };
/** A project and a composition (what a project holds): green, the one label no kind of item has, as on the site. */
const PROJECT_LOOK = { project: { label: 'green', icon: 'clapperboard' }, composition: { label: 'green', icon: DEFAULT_ICON } } as const;
const KINDS: Record<PackageFilter | 'component' | 'composition', KindLook> = {
  all: { icon: 'layout-grid' },
  project: PROJECT_LOOK.project,
  bundle: ITEM_LOOK.bundle,
  layer: ITEM_LOOK.layer,
  component: ITEM_LOOK.component,
  skill: ITEM_LOOK.skill,
  lut: ITEM_LOOK.lut,
  token: ITEM_LOOK.token,
  rule: ITEM_LOOK.rule,
  image: MEDIA_LOOK.image,
  video: MEDIA_LOOK.video,
  music: MEDIA_LOOK.music,
  sfx: MEDIA_LOOK.sfx,
  composition: PROJECT_LOOK.composition,
};

/** Each media chip's question to the Hub: the type of file and, for sound, what it is for. */
export const MEDIA_FILTERS: Record<MediaFilter, { type: 'image' | 'video' | 'audio'; use?: 'music' | 'sfx' }> = {
  image: { type: 'image' },
  video: { type: 'video' },
  music: { type: 'audio', use: 'music' },
  sfx: { type: 'audio', use: 'sfx' },
};
export const ITEM_FILTERS: readonly ItemFilter[] = ['layer', 'skill', 'lut', 'token', 'rule'];
export const isMediaFilter = (f: string | undefined): f is MediaFilter => !!f && f in MEDIA_FILTERS;
export const isItemFilter = (f: string | undefined): f is ItemFilter => !!f && (ITEM_FILTERS as readonly string[]).includes(f);

/** The Marketplace's filters, in the order its chips show them (the site's). */
export { marketFilters as PACKAGE_FILTERS } from '../../core/home-link.ts';

/** A media file's type from its name, for a file the Hub says nothing about (published before media said what they are). */
const typeOfName = (name: string) => {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return ['mp4', 'webm', 'mov', 'm4v'].includes(ext)
    ? 'video'
    : ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus'].includes(ext)
      ? 'audio'
      : ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg'].includes(ext)
        ? 'image'
        : undefined;
};

/** The media chip a file shows under: its type (its name's, when the Hub does not say), and for a sound whether it is
 * music (else a sound effect). */
export const mediaFilterOf = (m: { type?: string; use?: string } | undefined, name = ''): MediaFilter => {
  const type = m?.type ?? typeOfName(name);
  return type === 'image' ? 'image' : type === 'video' ? 'video' : m?.use === 'music' ? 'music' : 'sfx';
};

/** What a package or an item is drawn as: a package by its kind (none is a component, as packages from before kinds
 * were; a media package as the media it holds most of), an item by its kind (a media file by its type and use). */
export const lookKey = (kind: string | undefined, contents?: Record<string, number>): keyof typeof KINDS => {
  if (!kind) return 'component';
  // a source package is shared layers (a layer package's one, or an official pack's), or a skill alone
  if (kind === 'source') return contents?.skill && !contents.layer ? 'skill' : 'layer';
  if (kind in KINDS) return kind as keyof typeof KINDS;
  if (kind !== 'media') return 'component';
  const most = Object.entries(contents ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  return most === 'image' ? 'image' : most === 'video' ? 'video' : 'sfx';
};

/** Whether a kind has a colour and icon of its own (a project's media, counted by type, has none). */
export const hasLook = (k: string) => k in KINDS && k !== 'all';

/** A filter's chip label: 全部, 工程, 素材包, 图层, 技能, 调色风格, 设计令牌, 规则, 图片, 视频, 音乐, 音效. */
export const filterLabel = (f: PackageFilter | 'component' | 'composition') => tr(`market.kind.${f}`);
/** A filter's, an item's or a package's icon. */
export const kindIcon = (kind: string | undefined, contents?: Record<string, number>) => KINDS[lookKey(kind, contents)].icon;
/** A filter's, an item's or a package's colour label (全部 has none). */
export const kindLabel = (kind: string | undefined, contents?: Record<string, number>): Label | undefined => KINDS[lookKey(kind, contents)].label;
/** The ink of its icon: its colour label's. */
export const kindInk = (kind: string | undefined, contents?: Record<string, number>): Tone | undefined => {
  const l = kindLabel(kind, contents);
  return l ? LOOK[l].ink : undefined;
};
/** What an item is drawn as: a media file by its type and use, anything else by its kind. */
export const itemLook = (i: { kind: string; name: string; media?: { type?: string; use?: string } }) =>
  i.kind === 'media' ? mediaFilterOf(i.media, i.name) : (i.kind as PackageFilter | 'component' | 'composition');
