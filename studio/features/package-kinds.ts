// The kinds of package on MOGA Hub as the Studio draws them: each one's chip label, icon and colour, in one place for
// the Marketplace's filter chips, its cards and the start screen's 发现项目 cards. A component wears the library's
// component colour and icon (ui/labels.ts KIND_LABEL, assets-library.ts KIND_ICON), a project a composition's. The
// media chips (图片, 视频, 音乐, 音效) list media files one by one (market-media.tsx), each in its element's colour on
// the timeline: a picture green, a video clay, music pink; a sound effect amber, so 音效 is told from 音乐 at a glance.
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icons';
import { KIND_LABEL, LOOK, type Label } from '../ui/labels';
import type { Tone } from '../ui/icon';

/** What the Marketplace filters by: all of them, one kind of package (hub_search kind), or one kind of media file
 * (hub_items kind media, by type and use). */
export type PackageFilter = 'all' | 'component' | 'bundle' | 'project' | MediaFilter;
export type MediaFilter = 'image' | 'video' | 'music' | 'sfx';

type KindLook = { icon: IconName; label?: Label };
const KINDS: Record<PackageFilter, KindLook> = {
  all: { icon: 'layout-grid' },
  component: { icon: 'component', label: KIND_LABEL.component },
  bundle: { icon: 'folder', label: 'amber' },
  project: { icon: 'clapperboard', label: KIND_LABEL.composition },
  image: { icon: 'image', label: KIND_LABEL.image },
  video: { icon: 'film', label: KIND_LABEL.video },
  music: { icon: 'music', label: KIND_LABEL.audio },
  sfx: { icon: 'audio-lines', label: 'amber' },
};

/** Each media chip's question to the Hub: the type of file and, for sound, what it is for. */
export const MEDIA_FILTERS: Record<MediaFilter, { type: 'image' | 'video' | 'audio'; use?: 'music' | 'sfx' }> = {
  image: { type: 'image' },
  video: { type: 'video' },
  music: { type: 'audio', use: 'music' },
  sfx: { type: 'audio', use: 'sfx' },
};
export const isMediaFilter = (f: PackageFilter | undefined): f is MediaFilter => !!f && f in MEDIA_FILTERS;

/** The Marketplace's filters, in the order its chips show them. */
export const PACKAGE_FILTERS = Object.keys(KINDS) as PackageFilter[];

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

/** A package's kind as the Hub names it (none is a component, as packages from before kinds were); a media package
 * looks like the media it holds most of (its contents by type). */
const kindOf = (kind: string | undefined, contents?: Record<string, number>): Exclude<PackageFilter, 'all'> => {
  if (kind === 'bundle' || kind === 'project') return kind;
  if (kind !== 'media') return 'component';
  const most = Object.entries(contents ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  return most === 'image' ? 'image' : most === 'video' ? 'video' : 'sfx';
};

/** A filter's chip label: 全部, 组件, 素材包, 工程, 图片, 视频, 音乐, 音效. */
export const filterLabel = (f: PackageFilter) => tr(`market.kind.${f}`);
/** A filter's, a media file's or a package's icon. */
export const kindIcon = (kind: string | undefined, contents?: Record<string, number>) =>
  KINDS[kind === 'all' || isMediaFilter(kind as PackageFilter) ? (kind as PackageFilter) : kindOf(kind, contents)].icon;
/** The ink of a filter's or a package's icon: its colour label's (全部 has none). */
export const kindInk = (kind: string | undefined, contents?: Record<string, number>): Tone | undefined => {
  const l = KINDS[kind === 'all' || isMediaFilter(kind as PackageFilter) ? (kind as PackageFilter) : kindOf(kind, contents)].label;
  return l ? LOOK[l].ink : undefined;
};
/** A filter's colour label, for what is drawn in it (a sound's waveform). */
export const kindLabel = (f: PackageFilter): Label | undefined => KINDS[f].label;
