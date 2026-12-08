// How a tab (or a pin) looks: its kind's name, its icon and the icon's colour (the library's own for each kind:
// ui/labels.ts), and what it is called. The tab strip, the tab column, the pinned grid and the hover card share it.
import { t as tr } from 'nsh/i18n';
import type { IconName, Tone } from '../ui/icon';
import { LOOK, iconOfComposition, kindLabel, labelOf, type Label } from '../ui/labels';
import { info, references, timeline, type Tab } from '../store';
import { compositionIcon, compositionLabel, elementIcon, elementLabel } from './labels';
import { layerFocusOf } from './layer-focus';

export const KIND_NAME = (k: Tab['kind']) => tr(`preview.kind.${k}`);
const KIND_ICON: Record<Tab['kind'], IconName> = {
  composition: 'clapperboard',
  asset: 'shapes',
  reference: 'video',
  media: 'image',
  doc: 'file-code',
  market: 'store',
};
/** A doc tab's icon, by what it shows: a rule, a skill, a code file, a layer's source. */
const DOC_ICON: Record<string, IconName> = { rule: 'ruler', skill: 'slash', code: 'file-code', layer: 'component', tokens: 'swatch-book' };
/** A layer's tab looks as its element does in the list (a component, code, a colour grade, a group…), while its composition's
 * timeline is the one loaded; else as a component. */
function layerLook(name: string): { icon: IconName; label?: Label } {
  const f = layerFocusOf(name);
  const tl = timeline();
  if (!f || tl?.composition !== f.composition) return { icon: 'component' };
  // an inline composition (a group) as the element list shows it, with its own icon and label
  const g = tl.scenes.find((s) => s.id === f.layer);
  if (g) return { icon: iconOfComposition(g.icon), label: labelOf(g.label) };
  return { icon: elementIcon(f.layer), label: elementLabel(f.layer) };
}
/** A picture or a sound under media/, by its file's extension. */
export const isSound = (path: string) => /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(path);
/** A tab's icon: its kind's, or the compare icon while it is in compare mode (features/review.tsx openCompare). */
export const tabIcon = (t: Pick<Tab, 'kind' | 'name'> & { compare?: unknown }): IconName =>
  t.compare
    ? 'git-compare'
    : t.kind === 'composition'
      ? compositionIcon(t.name)
      : t.kind === 'media'
        ? isSound(t.name)
          ? 'music'
          : 'image'
        : t.kind === 'doc'
          ? t.name.startsWith('layer:')
            ? layerLook(t.name).icon
            : (DOC_ICON[t.name.split(':')[0]] ?? 'file-code')
          : KIND_ICON[t.kind];

/** A tab's icon colour: a composition's label, a video, picture or sound's kind (ui/labels.ts). */
const tabLabel = (t: Pick<Tab, 'kind' | 'name'>): Label | undefined =>
  t.kind === 'composition'
    ? compositionLabel(t.name)
    : t.kind === 'reference'
      ? kindLabel('video')
      : t.kind === 'media'
        ? kindLabel(isSound(t.name) ? 'audio' : 'image')
        : t.kind === 'doc' && t.name.startsWith('layer:')
          ? layerLook(t.name).label
          : undefined;
export const tabTone = (t: Pick<Tab, 'kind' | 'name'>, active: boolean): Tone => {
  const l = tabLabel(t);
  return l ? LOOK[l].ink : active ? 'primary' : 'muted-foreground';
};

/** What a tab (or a pin) is called: a composition by its title, a file by its name. */
export const tabTitle = (t: Pick<Tab, 'kind' | 'name' | 'compare' | 'market'>) =>
  t.kind === 'market'
    ? `${tr('preview.kind.market')} · ${t.market?.title ?? ''}`
    : t.kind === 'composition'
      ? (info()?.compositions.find((c) => c.name === t.name)?.title ?? t.name)
      : t.kind === 'reference'
        ? (references().find((r) => r.path === t.name)?.name ?? t.name)
        : t.kind === 'media'
          ? t.name.slice(t.name.lastIndexOf('/') + 1)
          : t.kind === 'doc'
            ? docTitle(t.name)
            : t.name;

/** A doc tab's title: a skill as its /name, a code file by its file name, a rule by its id. */
export const docTitle = (item: string) => {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':');
  if (kind === 'layer') return name.slice(name.lastIndexOf('#') + 1);
  if (kind === 'tokens') return tr('tokens.own_set');
  return kind === 'skill' ? '/' + name : kind === 'code' ? name.slice(name.lastIndexOf('/') + 1) : name;
};
