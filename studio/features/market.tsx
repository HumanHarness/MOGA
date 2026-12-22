// The Marketplace panel, laid out as trymoga.app/market is: the search and its order (热门, 上升最快, 最新, 下载最多,
// 收藏最多, and 我的收藏 once signed in), the kind chips (全部, 工程, 素材包, 组件, 技能, 调色风格, 设计令牌, 规则 | 图片,
// 视频, 音乐, 音效: package-kinds.ts), the hot tags of what a package chip shows (market-tags.tsx), one of which narrows
// the list; then the list. 全部, 工程 and 素材包 list packages (online.tsx), the other chips items one by one
// (market-items.tsx), each to see, scrub or hear before importing it alone; a search under 全部 finds both, the
// packages and then every item that matches. Enter searches, a cleared field lists everything again, and the next page
// comes as the list's end comes near (a virtualized List: only the cards near the screen are made). Browsing and importing need no account (signing in is for publishing and
// favorites), so it works signed out. A card's cover or title opens it over the list: a package's page
// (market-detail.tsx: its items, each to open in turn) or an item's (market-item-detail.tsx: playing, large). Its rail
// switch opens it straight away, where the library's 在线 section is a scope switch away.
import { batch, cleanup, Scroll, signal, Text, untracked, View, type JSX } from 'nsh';
import { backMarket, marketRequests, routedItem, visitHome, type MarketRoute } from '../../core/home-link.ts';
import { rpc } from '../api';
import { ask } from '../query';
import { here } from '../scope';
import { tell } from '../store';
import { homePage, marketRoute, restoreHome } from './home-nav';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Picker } from '../ui/select';
import { registerPanel } from '../panels';
import { onScope } from '../scope';
import { account } from './account';
import { MarketDetail } from './market-detail';
import { MarketItemDetail } from './market-item-detail';
import { ItemList, loadMoreItems, useItems, type HubItem, type ItemsFilter } from './market-items';
import { HotTags } from './market-tags';
import { loadMore, MARKET_SORTS, OnlineList, useOnline, type HubCard, type HubSort } from './online';
import { filterLabel, isItemFilter, isMediaFilter, kindIcon, kindInk, kindLabel, PACKAGE_FILTERS, type PackageFilter } from './package-kinds';
import { Segmented } from '../ui/tabs';
import { stopSound } from './listen';
import { startPublishWhole } from './publish';

/** `page`: the Home's 素材市场, a page of its own and as wide as the window: the order as segmented buttons beside the
 * search, the kind chips in their colour labels (the picked one solid), the cards on a raised fill, as trymoga.app/market
 * draws them, and `enter` goes into a project its 打开工程 brought in as the Home's rows do. In the rail's panel, narrow: the
 * order in a menu, the chips plain with their icons in their colours. */
export function MarketPane(props: { page?: boolean; head?: JSX.Element; enter?: (id: string) => unknown } = {}) {
  // what is typed, and what was searched for: Enter searches, and a field cleared goes back to every package
  const typed = signal('');
  const query = signal('');
  const page = props.page ? homePage() : null;
  const w = here();
  const filter = signal<PackageFilter>(page ? marketRoute().get().filter : 'all');
  /** the order picked, or 我的收藏 (mine) */
  const sort = signal<HubSort | 'mine'>('hot');
  /** the order the list is in: signed out, 我的收藏 has nobody's to list, so 热门 (picked again on signing in) */
  const sorted = (): HubSort | 'mine' => (sort() === 'mine' && !account() ? 'hot' : sort());
  /** the hot tag the list is narrowed to ('' none) */
  const tag = signal('');
  // the package whose page covers the list (which keeps its scroll underneath), and the item over that
  const open = signal<HubCard | null>(null);
  type Detail = { id: number; item: HubItem; retire?: () => void };
  let activeDetail: Detail | undefined;
  let serial = 0;
  const details = signal<Detail[]>([]);
  const release = (id: number) => details.set(untracked(details).filter((d) => d.id !== id));
  const showItem = (next: HubItem | null) => {
    const previous = activeDetail;
    activeDetail = undefined;
    if (previous?.retire) previous.retire();
    else if (previous) release(previous.id);
    if (!next) return;
    activeDetail = { id: ++serial, item: next };
    details.set([...untracked(details), activeDetail]);
  };
  /** the list an item was opened from: its 导入 there marks it here too */
  const itemFrom = signal<ReturnType<typeof useItems> | null>(null);
  const favs = () => sorted() === 'mine';
  const order = (): HubSort => (favs() ? 'hot' : (sorted() as HubSort));
  const nextRequest = marketRequests();
  const visit = (route: MarketRoute, replace = false) => {
    if (!page) return;
    visitHome(page, route, replace);
    marketRoute(w).set(route);
  };
  const showPackage = (c: HubCard) => {
    showItem(null);
    open.set(c);
    visit({ filter: filter(), pack: c.name });
  };
  const back = page
    ? () => {
        const before = page.location.href;
        backMarket(page);
        if (page.location.href !== before) restoreHome();
      }
    : undefined;
  const o = useOnline({ q: query, sort: order, favs, kind: filter, tag, open: { set: showPackage }, enter: props.enter });
  const itemChip = () => isMediaFilter(filter()) || isItemFilter(filter());
  // one kind of item under its chip; under 全部, what a search finds of every kind after the packages
  const listed = (): ItemsFilter | null => (favs() ? null : itemChip() ? (filter() as ItemsFilter) : filter() === 'all' && query() ? 'any' : null);
  const openItem = (from: ReturnType<typeof useItems> | null) => (i: HubItem) => {
    itemFrom.set(from);
    showItem(i);
    visit({ filter: filter(), pack: i.package.name, item: { kind: i.kind, name: i.name } });
  };
  const m = useItems({ q: query, filter: listed, sort: order, onOpen: (i) => openItem(m)(i) });
  if (page) {
    cleanup(() => {
      nextRequest();
    });
    const unsubscribe = marketRoute(w).listen((route) => {
      const active = nextRequest();
      untracked(() => {
        if (route.filter !== filter()) {
          filter.set(route.filter);
          tag.set('');
        }
        const { pack, item: target } = route;
        const current = activeDetail?.item;
        if (target && current && current.package.name === pack && current.kind === target.kind && current.name === target.name) return;
        stopSound();
        showItem(null);
        itemFrom.set(null);
        if (open()?.name !== pack) open.set(null);
        if (!pack || (!target && open())) return;
        const missing = (card?: HubCard) => {
          tell(tr('market.empty'));
          open.set(card ?? null);
          visit({ filter: route.filter, ...(card ? { pack } : {}) }, true);
        };
        void ask(['hub_info', pack], () => rpc('hub_info', { name: pack }, w)).then(
          (card) => {
            if (!active() || w.closed) return;
            w.run(() =>
              batch(() => {
                if (card.name !== pack) return missing();
                if (!target) return open.set(card);
                const match = routedItem(route, card);
                if (!match) return missing(card);
                const whole = card.kind === 'source' || card.kind === 'component';
                showItem({ ...(whole ? { previews: card.previews } : {}), ...match, package: card, whole, ...(whole ? { imported: !!card.imported } : {}) });
              }),
            );
          },
          () => {
            if (active() && !w.closed) w.run(() => missing());
          },
        );
      });
    });
    cleanup(unsubscribe);
  }
  const type = (v: string) => {
    typed.set(v);
    if (!v.trim() && query()) query.set('');
  };
  const pick = (f: PackageFilter) => {
    open.set(null);
    filter.set(f);
    visit({ filter: f });
    tag.set('');
    stopSound();
  };
  // leaving the panel stops what plays in it
  cleanup(stopSound);
  // the end of the list about a screen away: the next page, of packages while there are more, then of items
  const more = () => void (itemChip() ? loadMoreItems(m) : o.more() ? loadMore(o) : listed() ? loadMoreItems(m) : undefined);
  const sorts = () => [
    ...MARKET_SORTS.map((s) => ({ value: s, title: tr(`market.sort.${s}`) })),
    ...(account() ? [{ value: 'mine', title: tr('market.sort.mine'), icon: 'heart' as const }] : []),
  ];
  return (
    <View class="flex-1 gap-(--space-2)" testID="market">
      {/* the page's title, under the detail views: one opened names itself there instead */}
      {props.head}
      <View class={`gap-(--space-3) ${props.page ? 'px-(--space-7)' : 'px-(--space-4)'}`}>
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <TextField
              value={typed()}
              onChange={type}
              onSubmit={() => query.set(typed().trim())}
              onEscape={() => type('')}
              label={tr('market.search')}
              placeholder={tr(
                filter() === 'project'
                  ? 'market.search_projects_placeholder'
                  : isMediaFilter(filter())
                    ? 'market.search_media_placeholder'
                    : 'market.search_placeholder',
              )}
              testID="market-search"
            />
          </View>
          {props.page ? (
            <Segmented
              items={sorts().map((x) => ({ value: x.value, label: x.title }))}
              value={sorted() as string}
              onChange={(v) => sort.set(v as HubSort | 'mine')}
              size="md"
              testID="market-sort"
            />
          ) : (
            <Picker
              items={sorts()}
              value={sorted()}
              onChange={(v) => sort.set(v as HubSort | 'mine')}
              label={tr('market.sort.label')}
              lead="arrow-down-wide-narrow"
              size="sm"
              align="end"
              testID="market-sort"
            />
          )}
        </View>
        {/* 我的收藏 lists packages: the chips are for browsing the Hub */}
        {favs() ? null : (
          <View class="flex-row items-center gap-(--space-2)">
            <View class={`min-w-0 flex-1 flex-row flex-wrap ${props.page ? 'gap-(--space-2)' : 'gap-(--space-1)'}`} testID="market-kind">
              {PACKAGE_FILTERS.map((f) => (
                <Chip
                  label={filterLabel(f)}
                  icon={kindIcon(f)}
                  ink={props.page ? undefined : kindInk(f)}
                  look={props.page ? kindLabel(f) : undefined}
                  strong={props.page}
                  size={props.page ? 'md' : undefined}
                  selectedTone={props.page ? 'secondary' : undefined}
                  selected={filter() === f}
                  onPress={() => pick(f)}
                  testID={`market-kind-${f}`}
                />
              ))}
            </View>
            {filter() === 'project' ? (
              <Button label={tr('market.publish_project')} icon="upload" variant="text" size="sm" onPress={startPublishWhole} testID="market-publish-project" />
            ) : null}
          </View>
        )}
        {/* tags are a package's: not for favorites, one kind of item or media files one by one */}
        {favs() || itemChip() ? null : (
          <HotTags
            kind={() => {
              const f = filter();
              return f === 'all' || f === 'bundle' || f === 'project' ? f : undefined;
            }}
            picked={tag}
            onPick={tag.set}
            testID="market-tags"
          />
        )}
      </View>
      <Scroll class="flex-1" contentClass={props.page ? 'px-(--space-7) pb-(--space-7)' : 'px-(--space-4) pb-(--space-4)'} testID="market-list">
        <View class="gap-(--space-3)">
          {itemChip() ? (
            <ItemList m={m} empty={{ title: tr(sorted() === 'rising' && !query() ? 'market.empty_rising' : 'market.empty') }} onLoadMore={more} />
          ) : (
            <>
              <OnlineList o={o} page={props.page} quiet={() => listed() === 'any' && !!m.found()?.length} onLoadMore={more} />
              {/* a search under 全部 finds single items too: a sound, a component, a skill of any package */}
              <If when={listed() === 'any' && !!m.found()?.length}>
                <View class="gap-(--space-2)" testID="market-found-items">
                  <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('market.found_items')}</Text>
                  <ItemList m={m} onLoadMore={more} />
                </View>
              </If>
            </>
          )}
        </View>
      </Scroll>
      {open() ? (
        <MarketDetail
          o={o}
          open={open}
          onItem={openItem(null)}
          onBack={back}
          onTag={(t) => (pick(filter() === 'project' || filter() === 'bundle' ? filter() : 'all'), tag.set(t))}
          page={props.page}
        />
      ) : null}
      <Each of={details()} key={(d) => d.id}>
        {(entry) => (
          <MarketItemDetail
            item={entry().item}
            from={itemFrom() ?? undefined}
            onPackage={showPackage}
            onBack={back ?? (() => showItem(null))}
            register={(retire) => {
              entry().retire = retire;
            }}
            onClose={() => release(entry().id)}
            page={props.page}
          />
        )}
      </Each>
    </View>
  );
}

// right after the library on the rail: the Hub's packages, a press away
onScope(() =>
  registerPanel({
    id: 'market',
    get title() {
      return tr('panel.market');
    },
    icon: 'store',
    place: 'side',
    order: 22,
    render: () => <MarketPane />,
  }),
);
