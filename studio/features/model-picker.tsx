// The one way a model is picked, wherever it is picked: the composer's model button, Settings' model service and the
// composer's setup. The makers go down a narrow rail on the left as their marks alone (the name in a hint and for
// screen readers), the favorites first, then all of them, DeepSeek, Claude, GPT, Gemini, ...; the models of the one
// chosen on the right by their short names. A star at the end of a model's row keeps it among the favorites (on this
// device, `moga.model-favorites`), and the picker opens on them when there are any. The model in use is the row
// filled, with no check mark. One field to type into searches every model, whichever maker is chosen; Up and Down
// move, Return takes one. Each caller says what its rows are and draws its own button.
import { computed, safeArea, Scroll, signal, Storage, Text, View, type JSX } from 'nsh';
import { Button as Press, Command, Popover, Sheet, type CommandItem } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { BrandIcon, brandTitle, shortModelName, type Brand } from '../ui/brand';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { phone } from './phone-mode';

/** The family of a row with no maker of its own: a service on this computer, or one of one's own. */
export const OTHER = 'other';
/** The family of a service not set up yet, offered to set up (Settings' model service): listed last. */
export const ADD = 'add';
const ALL = 'all';
const FAV = 'favorites';

const FAV_KEY = 'moga.model-favorites';
/** The models kept as favorites on this device, each as its row's `fav` (`<service>/<model>`), the newest last. */
export const favorites = signal<string[]>([]);
void Storage.getItem(FAV_KEY)
  .then((v) => {
    const list = v ? (JSON.parse(v) as unknown) : null;
    if (Array.isArray(list)) favorites.set(list.filter((x): x is string => typeof x === 'string'));
  })
  .catch(() => {});
/** Stars a model, or takes its star off. */
export function toggleFavorite(key: string) {
  const next = favorites().includes(key) ? favorites().filter((k) => k !== key) : [...favorites(), key];
  favorites.set(next);
  void Storage.setItem(FAV_KEY, JSON.stringify(next)).catch(() => {});
}
/** The makers listed first, in this order, as Tobs' model menu lists its families. */
const FIRST = ['deepseek', 'claude', 'openai', 'gemini', 'qwen', 'kimi', 'glm', 'grok', 'mistral', 'llama', 'minimax', 'doubao'];

/** A model's name without the maker's prefix a service puts on it (openai/gpt-5.5 is gpt-5.5). */
export const bareModel = (m: string) => m.split('/').at(-1) ?? m;
/** A service's name for a model without the maker it starts with (OpenRouter's "DeepSeek: DeepSeek V4.1 Flash"). */
export const bareName = (n: string) => n.replace(/^[^:]{1,40}:\s+/, '');

/** A row of the picker: a model and who serves it, or a service that lists no models of its own. */
export type PickerRow = {
  id: string;
  label: string;
  /** The maker it is listed under on the left: a brand, or OTHER. */
  family: Brand | typeof OTHER | typeof ADD;
  /** Its mark: the model's maker's, else the service's. */
  brand?: Brand;
  /** Who serves it, said on the right of the row; none for a row that is a service itself. */
  service?: string;
  serviceBrand?: Brand;
  /** A key for its service is kept here already. */
  hasKey?: boolean;
  /** Found by these too: a pasted id, the service's name. */
  keywords?: string[];
  /** Its service refuses it for now: "Rate limited", "Until 21:45", "Quota used up" (model-limit.ts). It can still be
   * taken: the limit may have lifted. */
  limit?: string;
  /** Listed but not to be taken (a login that is not ready says why). */
  disabled?: boolean;
  /** What it is kept as among the favorites, the same wherever it is listed (`<service>/<model>`): a model has a star
   * to keep it, a service or a login that is not ready has none. */
  fav?: string;
};

export function ModelPicker(props: {
  rows: PickerRow[];
  /** The row chosen now: checked in the list. */
  chosen: string | null;
  onPick: (id: string) => void;
  /** The button that opens it, drawn by the caller. */
  trigger: JSX.Element;
  class?: string;
  placement: 'top' | 'bottom';
  align: 'start' | 'end';
  onOpenChange?: (open: boolean) => void;
  /** What the picker is for, for screen readers. */
  label: string;
  placeholder: string;
  /** While nothing matches. */
  empty: string;
  /** The rows are still being read. */
  loading?: boolean;
  /** Under the list: how many models a service has, or that they are still being read. */
  footer?: string;
  /** `<prefix>-families` is the left column, `<prefix>-family-<maker>` a maker. */
  testPrefix: string;
  menuTestID?: string;
  footerTestID?: string;
  /** A row for what is typed, listed first while it names no row: a model id a service takes but does not list (a
   * custom OpenAI-compatible service's). */
  typed?: (q: string) => PickerRow | null;
}) {
  const open = signal(false);
  const query = signal('');
  const own = computed(() => {
    const q = query().trim();
    const r = q && props.typed ? props.typed(q) : null;
    return r && !props.rows.some((x) => x.id === r.id) ? r : null;
  });
  const all = computed(() => (own() ? [own()!, ...props.rows] : props.rows));
  const family = signal<string>(ALL);
  const familyTitle = (k: string) =>
    k === ALL
      ? tr('chat.setup.all')
      : k === FAV
        ? tr('chat.setup.favorites')
        : k === OTHER
          ? tr('chat.setup.other')
          : k === ADD
            ? tr('chat.setup.add_service')
            : brandTitle(k as Brand);
  // the makers people reach for first, the rest by name, the services with no list of their own last, then the ones
  // not set up yet
  const families = computed(() => {
    const seen = new Set<string>(props.rows.map((r) => r.family));
    const rank = (k: string) => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
    const makers = [...seen].filter((k) => k !== OTHER && k !== ADD).sort((a, b) => rank(a) - rank(b) || familyTitle(a).localeCompare(familyTitle(b)));
    return [...makers, ...(seen.has(OTHER) ? [OTHER] : []), ...(seen.has(ADD) ? [ADD] : [])];
  });
  /** The favorites come first on the rail wherever a model can be starred. */
  const starrable = computed(() => props.rows.some((r) => r.fav));
  const starred = (r: PickerRow) => !!r.fav && favorites().includes(r.fav);
  const anyStarred = computed(() => props.rows.some(starred));
  const rail = computed(() => [...(starrable() ? [FAV] : []), ALL, ...families()]);
  /** The rows come from more than one service: each then says which serves it. */
  const services = computed(() => new Set(props.rows.filter((r) => r.service).map((r) => r.service)).size > 1);
  const items = computed<CommandItem[]>(() => {
    // typing searches every model, whichever maker is chosen; the favorites in the order they were starred
    const k = query().trim() ? ALL : family();
    const rows =
      k === FAV
        ? props.rows.filter(starred).sort((a, b) => favorites().indexOf(a.fav!) - favorites().indexOf(b.fav!))
        : // one maker's models together (a header each), the order the services list them in kept within it
          all()
            .filter((r) => k === ALL || r.family === k)
            .sort((a, b) => families().indexOf(a.family) - families().indexOf(b.family));
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      keywords: [...(r.keywords ?? []), r.service ?? '', familyTitle(r.family)],
      group: k === ALL ? familyTitle(r.family) : null,
      checked: r.id === props.chosen,
      disabled: r.disabled,
    }));
  });
  const rowOf = (id: string) => all().find((r) => r.id === id);
  const setOpen = (o: boolean) => {
    // it opens on the favorites when there are any, else on every model
    if (o && !open()) family.set(anyStarred() ? FAV : ALL);
    open.set(o);
    if (!o) query.set('');
    props.onOpenChange?.(o);
  };
  const take = (id: string) => {
    if (!rowOf(id)) return;
    props.onPick(id);
    setOpen(false);
  };
  const familyIcon = (k: string) =>
    k === FAV ? (
      <Icon name="star-filled" size={18} tone="label-amber" />
    ) : k === ALL ? (
      <Icon name="layout-grid" size={18} tone="muted-foreground" />
    ) : k === OTHER ? (
      <Icon name="terminal" size={18} tone="muted-foreground" />
    ) : k === ADD ? (
      <Icon name="plus" size={18} tone="muted-foreground" />
    ) : (
      <BrandIcon brand={k as Brand} size={18} />
    );
  /** The rail's switch for a maker: its mark alone, its name in a hint and for screen readers. */
  const railButton = (k: string, mobile: boolean) => (
    <Press
      onPress={() => family.set(k)}
      selected={family() === k && !query().trim()}
      class={
        mobile
          ? 'size-10 items-center justify-center rounded-(--radius-full) bg-surface-container active:bg-accent selected:bg-secondary-container'
          : 'size-9 items-center justify-center rounded-(--radius-sm) hover:bg-accent selected:bg-secondary-container'
      }
      accessibilityLabel={familyTitle(k)}
      tooltip={mobile ? undefined : <Hint>{familyTitle(k)}</Hint>}
      testID={`${props.testPrefix}-family-${k}`}
    >
      {familyIcon(k)}
    </Press>
  );
  /** A model's star, at the end of its row: filled while it is a favorite, else shown only on the row under the
   * pointer or the keys (always on a phone, where nothing hovers). */
  const star = (r: PickerRow, mobile: boolean) => (
    <Press
      onPress={() => toggleFavorite(r.fav!)}
      class={`size-7 shrink-0 items-center justify-center rounded-(--radius-full) hover:bg-accent ${
        starred(r) || mobile ? '' : 'opacity-0 group-focus:opacity-100'
      }`}
      accessibilityLabel={starred(r) ? tr('chat.setup.unstar') : tr('chat.setup.star')}
      testID={`${props.testPrefix}-star-${r.fav}`}
    >
      {starred(r) ? <Icon name="star-filled" size={16} tone="label-amber" /> : <Icon name="star" size={16} tone="muted-foreground" />}
    </Press>
  );
  const command = (mobile: boolean) => (
    <Command
      items={items()}
      query={query()}
      onQueryChange={({ query: q }) => query.set(q)}
      onSelect={({ id }) => take(id)}
      onCancel={() => setOpen(false)}
      autoFocus={!mobile}
      loading={props.loading}
      placeholder={props.placeholder}
      accessibilityLabel={props.label}
      searchAccessibilityLabel={props.placeholder}
      testID={props.menuTestID}
      footer={
        props.footer ? (
          <Text
            class="px-(--space-3) pt-(--space-2) tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
            testID={props.footerTestID}
          >
            {props.footer}
          </Text>
        ) : undefined
      }
      searchBarClass={`h-10 flex-row items-center gap-(--space-2) ${mobile ? 'rounded-(--radius-lg)' : 'rounded-(--radius-sm)'} bg-muted px-(--space-3) mb-(--space-2)`}
      searchPrefix={<Icon name="search" size={16} tone="muted-foreground" />}
      searchClass="flex-1 h-10 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
      listClass="max-h-96"
      groupClass="px-(--space-3) pt-(--space-3) pb-(--space-1)"
      separator={false}
      itemClass={`group ${mobile ? 'min-h-12 rounded-(--radius-lg) px-(--space-4) py-(--space-2)' : 'rounded-(--radius-sm) py-(--space-1) pr-(--space-1) pl-(--space-3)'} focus:bg-accent checked:bg-secondary-container disabled:opacity-60`}
      renderGroup={(h) => (
        <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{h.heading}</Text>
      )}
      renderItem={(e) => {
        const r = rowOf(e.id);
        return (
          <View class="min-h-7 flex-row items-center gap-(--space-2)">
            <BrandIcon brand={r?.brand} size={18} />
            {/* a model by the short name the composer's button gives it; a service by its name */}
            <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-checked:font-medium group-checked:text-on-secondary-container">
              {r?.fav ? shortModelName(e.label, r.brand) : e.label}
            </Text>
            {r?.limit ? (
              <View class="shrink-0 flex-row items-center gap-(--space-1)" testID={`${props.testPrefix}-limit-${e.id}`}>
                <Icon name="timer" size={14} tone="destructive" />
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-destructive">{r.limit}</Text>
              </View>
            ) : null}
            {/* a service with a key here already says so, as Settings' list used to with （已填 key） */}
            {r?.hasKey && !r.service ? <Icon name="key-round" size={16} tone="primary" /> : null}
            {/* who serves it, only when the list holds more than one service: a model under a limit says that instead */}
            {r?.service && services() && !r.limit ? (
              <View class="min-w-0 shrink flex-row items-center gap-(--space-1)">
                <BrandIcon brand={r.serviceBrand} size={16} />
                <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{r.service}</Text>
              </View>
            ) : null}
            {r?.fav ? star(r, mobile) : <View class="size-7 shrink-0" />}
          </View>
        );
      }}
      empty={
        <Text class="px-(--space-3) py-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {family() === FAV && !query().trim() ? tr('chat.setup.no_favorites') : props.empty}
        </Text>
      }
    />
  );
  return (
    <If
      when={phone()}
      else={
        <Popover
          class={props.class}
          open={open()}
          onOpenChange={({ open: o }) => setOpen(o)}
          placement={props.placement}
          align={props.align}
          offset={6}
          margin={8}
          popupClass="w-112 flex-row gap-(--space-2) rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
          trigger={props.trigger}
        >
          {/* the favorites, then the makers, by their marks alone: the list beside them keeps the room */}
          <Scroll class="max-h-108" contentClass="gap-(--space-1)" testID={`${props.testPrefix}-families`}>
            {rail().map((k) => railButton(k, false))}
          </Scroll>
          <View class="min-w-0 flex-1">{command(false)}</View>
        </Popover>
      }
    >
      <View class={props.class}>
        <Press onPress={() => setOpen(true)} accessibilityLabel={props.label}>
          {props.trigger}
        </Press>
        <Sheet
          open={open()}
          onOpenChange={({ open: o }) => setOpen(o)}
          side="bottom"
          closeOnSwipe
          closeOnBackdropPress
          closeOnEscape
          grabber
          grabberClass="mx-auto my-(--space-2) h-1 w-9 rounded-(--radius-full) bg-muted-foreground/40"
          accessibilityLabel={props.label}
          backdropClass="absolute inset-0 bg-scrim/40"
          popupClass="w-full rounded-t-(--radius-xl) bg-surface-container-high px-(--space-4) pt-(--space-1)"
          popupStyle={{ paddingBottom: Math.max(safeArea().bottom, 16) }}
        >
          <View class="gap-(--space-2)">
            <Text class="px-(--space-3) py-(--space-2) text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground">
              {props.label}
            </Text>
            <Scroll horizontal contentClass="flex-row gap-(--space-2) pb-(--space-1)" testID={`${props.testPrefix}-families`}>
              {rail().map((k) => railButton(k, true))}
            </Scroll>
            {command(true)}
          </View>
        </Sheet>
      </View>
    </If>
  );
}
