// A tab's (or a pin's) card on hover, as a browser's tab preview: what it is called and what kind of thing it is, over
// a picture of it, the same picture the library's card shows (a frame part way into a composition, an asset or a
// video; a picture's own file). It takes the place of the tab's tooltip, so its whole name still shows on hover.
import { Text, untracked, View, type JSX } from 'nsh';
import { HoverCard, type Placement } from 'nsh/base';
import { fileUrl } from '../api';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { Picture } from '../ui/surface';
import { info, references, type Tab } from '../store';
import type { Row } from './assets-library';
import { tabShows } from './tab-views';
import { frameOf, Wanted } from './library-cover';
import { isSound, KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';

/** How long the pointer rests on a tab before its card opens, and how long the card stays after it leaves. */
const OPEN_MS = 500;
const CLOSE_MS = 120;
/** The card's inset; the picture's corner is concentric with the card's. */
const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);

/** The library row a tab's picture is the card's of: a composition (a TSX one opens as its file,
 * compositions/<name>.tsx), an asset or a video. */
function rowOf(t: Pick<Tab, 'kind' | 'name'>): Row | null {
  const written = t.kind === 'tsx' ? /^compositions\/(.+)\.tsx$/.exec(t.name)?.[1] : undefined;
  const kind = written ? 'composition' : t.kind;
  const name = written ?? t.name;
  if (kind !== 'composition' && kind !== 'asset' && kind !== 'reference') return null;
  const duration =
    kind === 'composition'
      ? info()?.compositions.find((c) => c.name === name)?.duration
      : kind === 'reference'
        ? references().find((r) => r.path === name)?.duration
        : undefined;
  return { kind, name, title: '', detail: '', folder: '', tags: [], duration, ...(written ? { tsx: t.name } : {}) };
}

/** A tab's picture: the library card's own (library-cover.tsx frameOf): a frame 40% of the way in (where something is
 * usually on screen), asked for once and kept as a cover, or a picture's own file. */
function coverOf(t: Pick<Tab, 'kind' | 'name'>): string {
  if (t.kind === 'media') return isSound(t.name) ? '' : fileUrl(t.name);
  const r = rowOf(t);
  return r ? frameOf(r) : '';
}

/** Wraps a tab or a pin: resting on it opens its card beside it (`placement`), unless `off` (its menu is open). */
export function TabPeek(props: {
  t: Pick<Tab, 'kind' | 'name' | 'only' | 'compare'>;
  placement: Placement;
  off?: boolean;
  grow?: boolean;
  children: JSX.Element;
}) {
  const t = props.t;
  return (
    <HoverCard
      open={props.off ? false : undefined}
      openDelay={OPEN_MS}
      closeDelay={CLOSE_MS}
      placement={props.placement}
      offset={8}
      popupClass="w-72 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3) shadow-lg"
      trigger={<View class={props.grow ? 'min-w-0 flex-1' : 'min-w-0 shrink'}>{props.children}</View>}
    >
      <View
        class="items-center justify-center overflow-hidden bg-surface-container-lowest"
        style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
        testID={`peek-${t.kind}-${tabShows(t)}`}
      >
        <Wanted r={untracked(() => rowOf(t))} />
        <If when={coverOf(t)} else={<Icon name={tabIcon(t)} size={24} tone={tabTone(t, true)} />}>
          <Picture src={coverOf(t)} class="absolute inset-0 h-full w-full object-cover" />
        </If>
      </View>
      <View class="flex-row items-start gap-(--space-2)">
        <Icon name={tabIcon(t)} size={16} tone={tabTone(t, true)} />
        <View class="min-w-0 flex-1">
          <Text class="line-clamp-2 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{tabTitle(t)}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{KIND_NAME(t.kind)}</Text>
        </View>
      </View>
    </HoverCard>
  );
}
