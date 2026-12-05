// The Marketplace panel: MOGA Hub's packages, hottest first, with a search of its own; its rail switch opens it
// straight away, where the library's 在线 section is a scope switch away. Chips filter by kind (package-kinds.ts): 全部
// (projects too), 组件, 素材包 and 工程 (whole projects, each opened as a new project of one's own, with a button that
// publishes this one, as the 工程 menu's item does); each card keeps its own button. Enter searches, a cleared field
// lists everything again, and the next page comes as the list scrolls near its end. Browsing and importing need no
// account (signing in is for publishing), so it works signed out. A card's cover or title opens the package's detail
// view over the list (market-detail.tsx). Under the chips, the Marketplace's hot tags (market-tags.tsx), one of which
// narrows the list. The media chips (图片, 视频, 音乐, 音效) list files one by one instead, each to see, scrub or hear
// before importing it alone (market-media.tsx).
import { effect, Scroll, signal, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip, ChipGroup } from '../ui/chip';
import { TextField } from '../ui/field';
import { registerPanel } from '../panels';
import { bind, onScope } from '../scope';
import { MarketDetail } from './market-detail';
import { HotTags } from './market-tags';
import { loadMore, OnlineList, useOnline, type HubCard } from './online';
import { filterLabel, isMediaFilter, kindIcon, kindInk, PACKAGE_FILTERS, type MediaFilter, type PackageFilter } from './package-kinds';
import { loadMoreMedia, MediaList, useMedia } from './market-media';
import { startPublishWhole } from './publish';

/** How near the end of the list (px) the next page is asked for: about a row of cards before it shows. */
const MORE_AT = 600;

export function MarketPane() {
  // what is typed, and what was searched for: Enter searches, and a field cleared goes back to every package
  const typed = signal('');
  const query = signal('');
  const filter = signal<PackageFilter>('all');
  /** the hot tag the list is narrowed to ('' none) */
  const tag = signal('');
  // the package whose detail view covers the list (which keeps its scroll underneath)
  const open = signal<HubCard | null>(null);
  const o = useOnline({ q: query, sort: 'hot', kind: filter, tag, open });
  const media = () => isMediaFilter(filter());
  const m = useMedia({ q: query, filter: () => (media() ? (filter() as MediaFilter) : null) });
  const type = (v: string) => {
    typed.set(v);
    if (!v.trim() && query()) query.set('');
  };
  // the list's height on screen and its content's: scrolled within MORE_AT of the end, the next page comes
  const view = signal(0);
  const content = signal(0);
  const near = (y: number) => {
    if (content() && content() - (y + view()) < MORE_AT) void (media() ? loadMoreMedia(m) : loadMore(o));
  };
  // a page that does not fill the list asks for the next one at once
  effect(() => {
    o.found();
    m.found();
    const more = media() ? m.more() : o.more();
    if (more && view() && content() && content() < view() + MORE_AT) untracked(() => void (media() ? loadMoreMedia(m) : loadMore(o)));
  });
  return (
    <View class="flex-1 gap-(--space-2)" testID="market">
      <View class="gap-(--space-2) px-(--space-4)">
        <View class="flex-row items-center gap-(--space-2)">
          {/* packages, then media files one by one: two groups that wrap onto a second line when the panel is narrow */}
          <View class="min-w-0 flex-1 flex-row flex-wrap gap-(--space-2)">
            <ChipGroup testID="market-kind">
              {PACKAGE_FILTERS.filter((f) => !isMediaFilter(f)).map((f) => (
                <Chip
                  label={filterLabel(f)}
                  icon={kindIcon(f)}
                  ink={kindInk(f)}
                  selected={filter() === f}
                  onPress={() => (filter.set(f), tag.set(''))}
                  testID={`market-kind-${f}`}
                />
              ))}
            </ChipGroup>
            <ChipGroup testID="market-media-kind">
              {PACKAGE_FILTERS.filter(isMediaFilter).map((f) => (
                <Chip
                  label={filterLabel(f)}
                  icon={kindIcon(f)}
                  ink={kindInk(f)}
                  selected={filter() === f}
                  onPress={() => (filter.set(f), tag.set(''))}
                  testID={`market-kind-${f}`}
                />
              ))}
            </ChipGroup>
          </View>
          {filter() === 'project' ? (
            <Button label={tr('market.publish_project')} icon="upload" variant="text" size="sm" onPress={startPublishWhole} testID="market-publish-project" />
          ) : null}
        </View>
        {/* tags narrow packages; a media chip lists files, which the Hub does not list by tag */}
        {media() ? null : <HotTags kind={filter} picked={tag} onPick={tag.set} testID="market-tags" />}
        <TextField
          value={typed()}
          onChange={type}
          onSubmit={() => query.set(typed().trim())}
          onEscape={() => type('')}
          label={tr('market.search')}
          placeholder={tr(
            filter() === 'project' ? 'market.search_projects_placeholder' : media() ? 'market.search_media_placeholder' : 'market.search_placeholder',
          )}
          testID="market-search"
        />
      </View>
      <Scroll
        class="flex-1"
        contentClass="px-(--space-4) pb-(--space-4)"
        testID="market-list"
        scrollEventThrottle={100}
        onScroll={bind((e) => near(e.offset.y))}
        onLayout={bind((e) => view.set(e.bounds.size.height))}
      >
        <View onLayout={bind((e) => content.set(e.bounds.size.height))}>{media() ? <MediaList m={m} /> : <OnlineList o={o} />}</View>
      </Scroll>
      {open() ? <MarketDetail o={o} open={open} /> : null}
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
