// How a tab (or a pin) looks: its kind's name, its icon and the icon's colour (the library's own for each kind:
// ui/labels.ts), and what it is called. The tab strip, the tab column, the pinned grid and the hover card share it.
import { t as tr } from 'nsh/i18n';
import type { IconName, Tone } from '../ui/icon';
import { DEFAULT_ICON, LOOK, kindLabel, type Label } from '../ui/labels';
import { info, references, type Tab } from '../store';
import { compositionIcon, compositionLabel, elementLook } from './labels';
import { tsxTabTitle } from './tsx-tab-title';
import { tabComposition } from './history-list';

export const KIND_NAME = (k: Tab['kind']) => tr(`preview.kind.${k}`);
const KIND_ICON: Record<Tab['kind'], IconName> = {
  reference: 'video',
  media: 'image',
  doc: 'file-code',
  market: 'store',
  tsx: DEFAULT_ICON,
};
/** A doc tab's icon, by what it shows: a rule, a skill, a code file. */
const DOC_ICON: Record<string, IconName> = { rule: 'ruler', skill: 'slash', code: 'file-code', tokens: 'swatch-book' };
/** An element's own tab (`only`) looks as its element does in the list (a component, code, a colour grade, a group…),
 * whichever composition is loaded. */
const onlyLook = (t: Pick<Tab, 'kind' | 'name' | 'only'>) => elementLook(t.only!, tabComposition(t));
/** A picture or a sound under media/, by its file's extension. */
export const isSound = (path: string) => /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path);
/** A tab's icon: its kind's, or the compare icon while it is in compare mode (features/review.tsx openCompare). */
export const tabIcon = (t: Pick<Tab, 'kind' | 'name' | 'only'> & { compare?: unknown }): IconName =>
  t.compare
    ? 'git-compare'
    : t.only
      ? onlyLook(t).icon
      : tabComposition(t)
        ? compositionIcon(tabComposition(t)!)
        : t.kind === 'media'
          ? isSound(t.name)
            ? 'music'
            : 'image'
          : t.kind === 'doc'
            ? (DOC_ICON[t.name.split(':')[0]!] ?? 'file-code')
            : KIND_ICON[t.kind];

/** A tab's icon colour: a composition's label, a video, picture or sound's kind (ui/labels.ts). */
const tabLabel = (t: Pick<Tab, 'kind' | 'name' | 'only'>): Label | undefined =>
  t.only
    ? onlyLook(t).label
    : tabComposition(t)
      ? compositionLabel(tabComposition(t)!)
      : t.kind === 'reference'
        ? kindLabel('video')
        : t.kind === 'media'
          ? kindLabel(isSound(t.name) ? 'audio' : 'image')
          : undefined;
export const tabTone = (t: Pick<Tab, 'kind' | 'name' | 'only'>, active: boolean): Tone => {
  const l = tabLabel(t);
  return l ? LOOK[l].ink : active ? 'primary' : 'muted-foreground';
};

/** What a tab (or a pin) is called: a composition by its title, a file by its name. */
export const tabTitle = (t: Pick<Tab, 'kind' | 'name' | 'only' | 'compare' | 'market'>) =>
  t.only
    ? t.only.slice(t.only.lastIndexOf('/') + 1)
    : t.kind === 'market'
      ? `${tr('preview.kind.market')} · ${t.market?.title ?? ''}`
      : t.kind === 'reference'
        ? (references().find((r) => r.path === t.name)?.name ?? t.name)
        : t.kind === 'media'
          ? t.name.slice(t.name.lastIndexOf('/') + 1)
          : t.kind === 'doc'
            ? docTitle(t.name)
            : t.kind === 'tsx'
              ? tsxTabTitle(t.name, info()?.compositions)
              : t.name;

/** A doc tab's title: a skill as its /name, a code file by its file name, a rule by its id. */
export const docTitle = (item: string) => {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':');
  if (kind === 'tokens') return tr('tokens.own_set');
  return kind === 'skill' ? '/' + name : kind === 'code' ? name.slice(name.lastIndexOf('/') + 1) : name;
};
