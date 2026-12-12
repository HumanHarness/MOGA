// A tab's (or a pin's) card on hover, as a browser's tab preview: what it is called and what kind of thing it is, over
// a picture of it, the same picture the library's card shows (a frame part way into a composition, an asset or a
// video; a picture's own file). It takes the place of the tab's tooltip, so its whole name still shows on hover.
import { Text, View, type JSX } from 'nsh';
import { HoverCard, type Placement } from 'nsh/base';
import { fileUrl, outUrl, rpc } from '../api';
import { Icon } from '../ui/icon';
import { concentric } from '../ui/shape';
import { Picture } from '../ui/surface';
import { here, perScope, scoped } from '../scope';
import { info, references, type Tab } from '../store';
import { pinKey } from './pins';
import { isSound, KIND_NAME, tabIcon, tabTitle, tabTone } from './tab-look';

/** How long the pointer rests on a tab before its card opens, and how long the card stays after it leaves. */
const OPEN_MS = 500;
const CLOSE_MS = 120;
/** The card's inset; the picture's corner is concentric with the card's. */
const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);

/** Pictures asked for once per tab and kept: its URL, '' when it has none. */
const covers = scoped<Record<string, string>>({});
const asked = perScope(() => new Set<string>());
/** A tab's picture: a frame 40% of the way in (where something is usually on screen), as the library's card. */
function coverOf(t: Pick<Tab, 'kind' | 'name'>): string {
  if (t.kind === 'media') return isSound(t.name) ? '' : fileUrl(t.name);
  if (t.kind !== 'composition' && t.kind !== 'asset' && t.kind !== 'reference') return '';
  const k = pinKey(t);
  const got = covers()[k];
  if (got !== undefined || asked().has(k)) return got ?? '';
  asked().add(k);
  const w = here();
  const duration =
    t.kind === 'composition'
      ? info()?.compositions.find((c) => c.name === t.name)?.duration
      : t.kind === 'reference'
        ? references().find((r) => r.path === t.name)?.duration
        : undefined;
  const at = duration ? +(duration * 0.4).toFixed(2) : 1;
  const keep = (file?: string) => w.run(() => covers.set({ ...covers(), [k]: file ? outUrl(file) : '' }));
  (t.kind === 'reference'
    ? rpc('reference_frame', { reference: t.name, t: at }, w)
    : // perf: once per tab (asked)
      rpc('still', { ...(t.kind === 'asset' ? { asset: t.name } : { composition: t.name }), t: [at] }, w).then((x) => x[0])
  )
    .then((f) => keep(f?.file))
    .catch(() => keep());
  return '';
}

/** Wraps a tab or a pin: resting on it opens its card beside it (`placement`), unless `off` (its menu is open). */
export function TabPeek(props: { t: Pick<Tab, 'kind' | 'name' | 'compare'>; placement: Placement; off?: boolean; grow?: boolean; children: JSX.Element }) {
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
        testID={`peek-${t.kind}-${t.name}`}
      >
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
