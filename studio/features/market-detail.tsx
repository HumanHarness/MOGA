// A Marketplace package on its own, as its page on trymoga.app/market shows it: a press on a card's cover or title opens
// it over the list, which stays where it was scrolled underneath, and 返回 goes back to it. What it holds playing, as
// the site's details play it (PackageStage: a chip each to pick what plays), else its cover in the theme on screen; the kinds of what it holds (KindChips); its title, name and publisher; what it is; its tags, each a filter of
// the list (pressed, the view closes onto the list narrowed to it); its version, licence, downloads and favorites (♡
// keeps it among one's favorites, signing in first), when it was updated; the card's own button (导入, 更新, 打开工程)
// and 分享 (its page on trymoga.app). A bundle's or a project's items follow under 包含的内容 (hub_info), each with its
// own card, to see or hear it and to bring it in alone (hub_import items), and to open on its own (market-item-detail.tsx).
import { computed, effect, signal, Scroll, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { CircularProgress } from '../ui/progress';
import { radius } from '../ui/shape';
import { op } from '../api';
import { ask as cachedAsk, kept as keptAnswer } from '../query';
import { uiLocale } from '../store';
import { here } from '../scope';
import { account, Avatar, requireSignIn } from './account';
import { copyMarketLink } from './market-link';
import { ItemGrid, keyOf, type HubItem } from './market-items';
import { VideoStage } from './market-item-detail';
import { ItemStage, staged } from './market-stage';
import { filterLabel, itemLook, kindIcon, kindLabel } from './package-kinds';
import { CardAction, Cover, KindChips, publisherName, type HubCard, type Online } from './online';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const COVER_RADIUS = radius('radius-lg');

/** A day as the site says it (2026年12月5日, Dec 5, 2026). */
export const dayOf = (iso: string | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat(uiLocale(), { dateStyle: 'long' }).format(d) : '';
};

/** What favorites one keeps: asked once, kept as one presses ♡. null until it is known (or signed out). */
const kept = signal<Set<string> | null>(null);
async function loadKept() {
  if (!account()) return kept.set(null);
  try {
    const r = await cachedAsk(['hub_favorites'], () => op<{ favorites: { name: string }[] }>('hub_favorites'));
    kept.set(new Set(r.favorites.map((f) => f.name)));
  } catch {
    kept.set(null);
  }
}

/** ♡ with how many keep it: pressed, it keeps the package among one's favorites, or lets it go (signing in first). */
export function FavoriteButton(props: { c: HubCard; onCount: (n: number) => void }) {
  const on = () => !!kept()?.has(props.c.name);
  const busy = signal(false);
  if (kept() === null) void loadKept();
  const toggle = () =>
    requireSignIn(() => {
      const w = here();
      const was = on();
      busy.set(true);
      void op<{ favorites?: number }>(was ? 'hub_unfavorite' : 'hub_favorite', { name: props.c.name })
        .then((r) =>
          w.run(() => {
            const next = new Set(kept() ?? []);
            if (was) next.delete(props.c.name);
            else next.add(props.c.name);
            kept.set(next);
            props.onCount(r.favorites ?? Math.max(0, (props.c.favorites ?? 0) + (was ? -1 : 1)));
          }),
        )
        .catch(() => {})
        .finally(() => w.run(() => busy.set(false)));
    });
  // in braces, so it follows a press: kept or not, and how many keep it
  return (
    <>
      {
        <Chip
          label={tr('market.favorites', { n: props.c.favorites ?? 0 })}
          icon="heart"
          selected={on()}
          onPress={busy() ? undefined : toggle}
          hint={tr(on() ? 'market.unfavorite' : 'market.favorite')}
          testID="market-detail-favorite"
        />
      }
    </>
  );
}

/** What of a package plays at the top of its page: a component package's one component, else what it holds that plays
 * (its components, compositions and videos), in the order it lists them. */
const playable = (c: HubCard, items: HubItem[] | null): HubItem[] =>
  !c.kind || c.kind === 'component'
    ? [{ kind: 'component', name: c.tag, title: c.title, description: c.description, package: c } as HubItem]
    : (items ?? []).filter((i) => staged(i) || (itemLook(i) === 'video' && !!i.file));

/** The package playing, as its page on trymoga.app/market plays it: its cover until what plays is known, then the first
 * thing it holds that plays, under the preview's play bar; with several, a chip each under it (in its kind's colour,
 * the picked one solid) to play another. A package with nothing that plays shows its cover. */
function PackageStage(props: { c: () => HubCard; items: () => HubItem[] | null }) {
  const picked = signal(0);
  const list = () => playable(props.c(), props.items());
  const one = () => list()[Math.min(picked(), list().length - 1)];
  // drawn again only when another thing plays, not each time the list is answered again
  const key = computed(() => (one() ? keyOf(one()!) : ''));
  return (
    <View class="gap-(--space-2)" testID="market-detail-stage">
      {key() ? (
        untracked(() => {
          const i = one()!;
          return staged(i) ? <ItemStage i={i} inline /> : <VideoStage i={i} />;
        })
      ) : (
        <Cover c={props.c()} radius={COVER_RADIUS} />
      )}
      {list().length > 1 ? (
        <View class="flex-row flex-wrap gap-(--space-1)" testID="market-detail-play-items">
          {list().map((i, k) => (
            <Chip
              label={i.title || i.name}
              hint={filterLabel(itemLook(i))}
              icon={kindIcon(itemLook(i))}
              look={kindLabel(itemLook(i))}
              strong
              selected={picked() === k}
              onPress={() => picked.set(k)}
              testID={`market-detail-play-${i.kind}-${i.name}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function MarketDetail(props: { o: Online; open: Signal<HubCard | null>; onItem: (i: HubItem) => void; onTag: (tag: string) => void }) {
  // the list's newest answer for it (an import or update just made changes what it offers), else the card as pressed
  const c = () => props.o.found()?.find((x) => x.name === props.open()?.name) ?? props.open()!;
  const favorites = signal<number | null>(null);
  const card = () => ({ ...c(), ...(favorites() === null ? {} : { favorites: favorites()! }) });
  const back = () => props.open.set(null);
  // what it holds, one by one: a bundle's, a project's or a media package's items (hub_info)
  const items = signal<HubItem[] | null>(null);
  const importing = signal('');
  const holds = () => ['bundle', 'project', 'media'].includes(c().kind ?? '');
  effect(() => {
    const name = props.open()?.name;
    if (!name) return;
    untracked(() => {
      items.set(null);
      favorites.set(null);
      if (!holds()) return;
      const w = here();
      // a package's page opened again shows its items at once (query.ts)
      const known = keptAnswer<{ items?: Omit<HubItem, 'package'>[] }>(['hub_info', name]);
      if (known) items.set((known.items ?? []).map((i) => ({ ...i, package: c() }) as HubItem));
      void cachedAsk(['hub_info', name], () => op<{ items?: Omit<HubItem, 'package'>[] }>('hub_info', { name })).then(
        (r) => w.run(() => props.open()?.name === name && items.set((r.items ?? []).map((i) => ({ ...i, package: c() }) as HubItem))),
        () => w.run(() => known || items.set([])),
      );
    });
  });
  return (
    <View class="absolute inset-0 gap-(--space-2) bg-surface-container-low" testID="market-detail">
      <View class="flex-row items-center px-(--space-2)">
        <Button label={tr('market.back')} icon="arrow-left" variant="text" size="sm" onPress={back} testID="market-detail-back" />
      </View>
      {/* on the Home, as wide as a page reads rather than the window */}
      <Scroll class="flex-1" contentClass="w-full max-w-4xl self-center gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="market-detail-body">
        <PackageStage c={c} items={items} />
        <View class="gap-(--space-2)">
          <KindChips c={c()} testID="market-detail-contents" />
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground" testID="market-detail-title">
            {c().title}
          </Text>
          <View class="flex-row items-center gap-(--space-2)">
            <Avatar user={c().publisher ?? { name: '?' }} size={20} />
            <Text class={`flex-1 truncate ${SMALL} text-muted-foreground`} testID="market-detail-publisher">
              {`${c().name} · ${publisherName(c())}`}
            </Text>
          </View>
          {c().description ? (
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="market-detail-description">
              {c().description}
            </Text>
          ) : null}
          {c().tags?.length ? (
            <View class="flex-row flex-wrap gap-(--space-1)" testID="market-detail-tags">
              {c().tags!.map((t) => (
                <Chip label={'#' + t} size="sm" onPress={() => (props.onTag(t), back())} testID={`market-detail-tag-${t}`} />
              ))}
            </View>
          ) : null}
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <CardAction o={props.o} c={c()} />
          {props.o.importing() === c().name ? null : (
            <IconButton icon="share-2" label={tr('market.share')} variant="tonal" size="sm" onPress={() => copyMarketLink(c())} testID="market-detail-share" />
          )}
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-1)" testID="market-detail-facts">
          <Chip label={tr('market.version', { v: c().version })} size="sm" />
          {c().license ? <Chip label={c().license!} size="sm" testID="market-detail-license" /> : null}
          <Chip label={tr('market.downloads', { n: c().imports })} icon="download" size="sm" testID="market-detail-downloads" />
          <FavoriteButton c={card()} onCount={(n) => favorites.set(n)} />
        </View>
        {c().updated ? <Text class={`${SMALL} text-muted-foreground`}>{tr('market.updated', { date: dayOf(c().updated) })}</Text> : null}
        {holds() ? (
          <View class="gap-(--space-2)" testID="market-detail-items">
            <Text class="text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{tr('market.contents_title')}</Text>
            {items() === null ? (
              <View class="items-center py-(--space-2)">
                <CircularProgress size={24} />
              </View>
            ) : (
              <ItemGrid m={{ importing, found: items, onOpen: props.onItem }} items={items()!} from={false} testID="market-detail-item-grid" />
            )}
          </View>
        ) : null}
      </Scroll>
    </View>
  );
}
