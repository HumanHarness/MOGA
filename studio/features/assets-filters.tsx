// The library's filters (where to look, kinds, media) and its order as a menu and as chips of what is on, and the
// grid or list switch in its header. Split from assets.tsx.
import { Text, View, type JSX } from 'nsh';
import { Button, Hint } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon } from '../ui/icon';
import { Segmented } from '../ui/tabs';
import { Popover } from 'nsh/base';
import { spot } from '../ui/spot';
import { t as tr } from 'nsh/i18n';
import { scoped } from '../scope';
import {
  KIND_ICON,
  KIND_TITLE,
  MEDIA_FILTERS,
  SCOPES,
  SHOWN,
  SORTS,
  SORT_LABEL,
  kinds,
  listing,
  media,
  order,
  orderIcon,
  pressSort,
  scope,
  setSort,
  setView,
  sort,
  tagFilter,
  type Kind,
  type Media,
  view,
} from './assets-library';

/** How many of a kind the listing holds: 素材 counts the videos, media, codebases and sites under it too. */
export const countOf = (c: Partial<Record<Kind, number>> | undefined, k: Kind) =>
  (c?.[k] ?? 0) + (k === 'asset' ? (c?.component ?? 0) + (c?.reference ?? 0) + (c?.media ?? 0) + (c?.codebase ?? 0) + (c?.site ?? 0) : 0);
/** What narrows the list beyond the search: a kind, a kind of 素材 (only while 素材 is on), or other projects. */
export const filtersOn = () => (scope() !== 'here' ? 1 : 0) + kinds().length + (kinds().includes('asset') ? media().length : 0) + (tagFilter() ? 1 : 0);
/** The tags to filter by: the view's own, most used first, and the one picked even when nothing here has it now. */
const tagChoices = () => {
  const all = (listing()?.tags ?? []).slice(0, 16);
  return tagFilter() && !all.some((t) => t.tag === tagFilter()) ? [{ tag: tagFilter(), count: 0 }, ...all] : all;
};
export const toggleTag = (t: string) => tagFilter.set(tagFilter() === t ? '' : t);
export const toggleMedia = (m: Media) => media.set(media().includes(m) ? media().filter((x) => x !== m) : [...media(), m]);
export const filtering = scoped(false);

export function FilterSection(props: { title: string; children: JSX.Element | JSX.Element[]; testID?: string }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <Text class="px-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
      <View class="flex-row flex-wrap gap-(--space-2)">{props.children}</View>
    </View>
  );
}

/** One button beside the search for everything that narrows the list, its menu in sections: the kinds, what kind of
 * 素材 once 素材 is on, then which projects (this one, every project, what other projects use, or MOGA Hub online).
 * The button is filled while anything is on, so a narrowed list never looks like the whole library. */
export function FilterMenu(props: { counts: Partial<Record<Kind, number>> | undefined; toggle: (k: Kind) => void }) {
  const at = spot('library-filter', () => () => filtering.set(!filtering()));
  const on = () => filtersOn() > 0;
  return (
    <Popover
      open={filtering()}
      onOpenChange={({ open }) => filtering.set(open)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="w-80 gap-(--space-4) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          ref={at}
          testID="library-filter"
          accessibilityLabel={tr('library.filter')}
          tooltip={<Hint>{tr('library.filter')}</Hint>}
          class={`h-10 w-10 items-center justify-center rounded-(--radius-full) mb-(--space-1) ${on() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Icon name="list-filter" size={20} tone={on() ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
      }
    >
      <View class="gap-(--space-4)" testID="library-filters">
        {/* online there are only components, and no folders: the kinds wait for this project or another */}
        <If when={scope() !== 'online'}>
          <FilterSection title={tr('library.filter.kinds')} testID="kinds">
            {SHOWN.map((k) => (
              <Chip
                label={KIND_TITLE(k)}
                count={countOf(props.counts, k) ? String(countOf(props.counts, k)) : undefined}
                icon={KIND_ICON[k]}
                selected={kinds().includes(k)}
                onPress={() => props.toggle(k)}
                testID={`kind-${k}`}
              />
            ))}
          </FilterSection>
        </If>
        <If when={scope() !== 'online' && kinds().includes('asset')}>
          <FilterSection title={tr('library.filter.media')} testID="media">
            {MEDIA_FILTERS.map((m) => (
              <Chip label={m.label} icon={m.icon} selected={media().includes(m.id)} onPress={() => toggleMedia(m.id)} testID={`media-${m.id}`} />
            ))}
          </FilterSection>
        </If>
        {/* the tags people and the agent put on what this view holds: one narrows the list to what carries it */}
        <If when={scope() !== 'online' && tagChoices().length}>
          <FilterSection title={tr('library.filter.tags')} testID="tags">
            {tagChoices().map((t) => (
              <Chip
                label={'#' + t.tag}
                count={t.count ? String(t.count) : undefined}
                selected={tagFilter() === t.tag}
                onPress={() => toggleTag(t.tag)}
                testID={`tag-${t.tag}`}
              />
            ))}
          </FilterSection>
        </If>
        <FilterSection title={tr('library.filter.scope')} testID="scopes">
          {SCOPES.map((x) => (
            <Chip label={x.label} icon={x.icon} selected={scope() === x.id} onPress={() => scope.set(x.id)} testID={`scope-${x.id}`} />
          ))}
        </FilterSection>
        {/* the order: online, MOGA Hub ranks its own packages */}
        <If when={scope() !== 'online'}>
          <FilterSection title={tr('library.filter.sort')} testID="sorts">
            {/* the sort that is on shows which way it runs; pressed again, it runs the other way */}
            {SORTS.map((x) => (
              <Chip
                label={SORT_LABEL(x.id)}
                icon={sort() === x.id && x.id !== 'default' ? orderIcon() : x.icon}
                selected={sort() === x.id}
                onPress={() => pressSort(x.id)}
                hint={sort() === x.id && x.id !== 'default' ? orderHint() : undefined}
                testID={`sort-${x.id}`}
              />
            ))}
          </FilterSection>
        </If>
        <If when={on()}>
          <View class="flex-row justify-end">
            <Button label={tr('library.filter.clear')} icon="x" variant="text" size="sm" onPress={clearFilters} testID="library-filter-clear" />
          </View>
        </If>
      </View>
    </Popover>
  );
}
export function clearFilters() {
  scope.set('here');
  kinds.set([]);
  media.set([]);
  tagFilter.set('');
}

/** What pressing the sort on does, with the way it runs now: 降序 · 再按一次改为升序. */
const orderHint = () => tr(order() === 'asc' ? 'library.sort.flip_to_desc' : 'library.sort.flip_to_asc');

/** What the menu has on, under the search while the menu is shut: each a chip whose × takes it off. Nothing on, no row. */
export function ActiveFilters(props: { toggle: (k: Kind) => void }) {
  const scoped_ = () => SCOPES.find((x) => x.id === scope() && x.id !== 'here');
  const sorted = () => scope() !== 'online' && sort() !== 'default';
  return (
    <If when={filtersOn() > 0 || sorted()}>
      <View class="flex-row flex-wrap gap-(--space-2)" testID="active-filters">
        {scoped_() ? (
          <Chip label={scoped_()!.label} icon={scoped_()!.icon} selected onRemove={() => scope.set('here')} testID={`active-scope-${scope()}`} />
        ) : null}
        {kinds().map((k) => (
          <Chip label={KIND_TITLE(k)} icon={KIND_ICON[k]} selected onRemove={() => props.toggle(k)} testID={`active-kind-${k}`} />
        ))}
        {kinds().includes('asset')
          ? MEDIA_FILTERS.filter((m) => media().includes(m.id)).map((m) => (
              <Chip label={m.label} icon={m.icon} selected onRemove={() => toggleMedia(m.id)} testID={`active-media-${m.id}`} />
            ))
          : null}
        {tagFilter() ? <Chip label={'#' + tagFilter()} icon="tag" selected onRemove={() => tagFilter.set('')} testID="active-tag" /> : null}
        {/* an order other than the project's own, said with its direction: pressed, it runs the other way; × goes back */}
        {sorted() ? (
          <Chip
            label={SORT_LABEL(sort())}
            icon={orderIcon()}
            selected
            hint={orderHint()}
            onPress={() => pressSort(sort())}
            onRemove={() => setSort('default')}
            testID="active-sort"
          />
        ) : null}
      </View>
    </If>
  );
}

/** Grid or list, as two icons at the right of the library's header (App.tsx gives it to the panel). */
export function LibraryViewSwitch() {
  return (
    <If when={scope() !== 'online'}>
      <View>
        <Segmented
          value={view()}
          onChange={setView}
          testID="library-view"
          items={[
            { value: 'grid', label: tr('library.grid'), icon: 'layout-grid' },
            { value: 'list', label: tr('library.list'), icon: 'list' },
          ]}
        />
      </View>
    </If>
  );
}
