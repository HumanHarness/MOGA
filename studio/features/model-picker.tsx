// The one way a model is picked, wherever it is picked: the composer's model button, Settings' model service and the
// composer's setup. As Tobs' model menu does, the makers go down the left (all of them, DeepSeek, Claude, GPT, Gemini,
// ...), the models of the one chosen on the right, each saying who serves it. One field to type into narrows them all;
// Up and Down move, Return takes one. Each caller says what its rows are and draws its own button.
import { computed, safeArea, Scroll, signal, Text, View, type JSX } from 'nsh';
import { Button as Press, Command, Popover, Sheet, type CommandItem } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { BrandIcon, brandTitle, type Brand } from '../ui/brand';
import { Icon } from '../ui/icon';
import { phone } from './phone-mode';

/** The family of a row with no maker of its own: a service on this computer, or one of one's own. */
export const OTHER = 'other';
const ALL = 'all';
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
  family: Brand | typeof OTHER;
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
}) {
  const open = signal(false);
  const query = signal('');
  const family = signal<string>(ALL);
  const familyTitle = (k: string) => (k === OTHER ? tr('chat.setup.other') : brandTitle(k as Brand));
  // the makers people reach for first, the rest by name, the services with no list of their own last
  const families = computed(() => {
    const seen = new Set(props.rows.map((r) => r.family));
    const rank = (k: string) => (FIRST.includes(k) ? FIRST.indexOf(k) : FIRST.length);
    const makers = [...seen].filter((k) => k !== OTHER).sort((a, b) => rank(a) - rank(b) || familyTitle(a).localeCompare(familyTitle(b)));
    return [...makers, ...(seen.has(OTHER) ? [OTHER] : [])];
  });
  const items = computed<CommandItem[]>(() =>
    // one maker's models together (a header each), the order the services list them in kept within it
    props.rows
      .filter((r) => family() === ALL || r.family === family())
      .sort((a, b) => families().indexOf(a.family) - families().indexOf(b.family))
      .map((r) => ({
        id: r.id,
        label: r.label,
        keywords: [...(r.keywords ?? []), r.service ?? '', familyTitle(r.family)],
        group: family() === ALL ? familyTitle(r.family) : null,
        checked: r.id === props.chosen,
        disabled: r.disabled,
      })),
  );
  const rowOf = (id: string) => props.rows.find((r) => r.id === id);
  const setOpen = (o: boolean) => {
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
    k === ALL ? (
      <Icon name="layout-grid" size={16} tone="muted-foreground" />
    ) : k === OTHER ? (
      <Icon name="terminal" size={16} tone="muted-foreground" />
    ) : (
      <BrandIcon brand={k as Brand} size={16} />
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
      itemClass={`group ${mobile ? 'min-h-12 rounded-(--radius-lg) px-(--space-4) py-(--space-3)' : 'rounded-(--radius-sm) px-(--space-3) py-(--space-2)'} focus:bg-secondary-container disabled:opacity-60`}
      renderGroup={(h) => (
        <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{h.heading}</Text>
      )}
      renderItem={(e) => {
        const r = rowOf(e.id);
        return (
          <View class="flex-row items-center gap-(--space-3)">
            <BrandIcon brand={r?.brand} size={18} />
            <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-checked:font-semibold group-checked:text-primary">
              {e.label}
            </Text>
            {r?.limit ? (
              <View class="shrink-0 flex-row items-center gap-(--space-1)" testID={`${props.testPrefix}-limit-${e.id}`}>
                <Icon name="timer" size={14} tone="destructive" />
                <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-destructive">{r.limit}</Text>
              </View>
            ) : null}
            {/* a service with a key here already says so, as Settings' list used to with （已填 key） */}
            {r?.hasKey && !r.service ? <Icon name="key-round" size={16} tone="primary" /> : null}
            {r?.service ? (
              <View class="min-w-0 shrink flex-row items-center gap-(--space-1)">
                {r.hasKey ? <Icon name="key-round" size={16} tone="primary" /> : null}
                <BrandIcon brand={r.serviceBrand} size={16} />
                {/* a model under a limit says that instead: who serves it is its mark, and its group's heading */}
                {r.limit ? null : (
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{r.service}</Text>
                )}
              </View>
            ) : null}
            {e.checked ? <Icon name="check" size={18} tone="primary" /> : null}
          </View>
        );
      }}
      empty={
        <Text class="px-(--space-3) py-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.empty}</Text>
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
          popupClass="w-140 flex-row gap-(--space-2) rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
          trigger={props.trigger}
        >
          {/* the makers, as Tobs' model menu lists its families */}
          <Scroll class="w-44 max-h-108" contentClass="gap-(--space-1)" testID={`${props.testPrefix}-families`}>
            {[ALL, ...families()].map((k) => (
              <Press
                onPress={() => family.set(k)}
                selected={family() === k}
                class="group h-9 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-3) hover:bg-accent selected:bg-secondary-container"
                accessibilityLabel={k === ALL ? tr('chat.setup.all') : familyTitle(k)}
                testID={`${props.testPrefix}-family-${k}`}
              >
                {familyIcon(k)}
                <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:font-medium group-selected:text-on-secondary-container">
                  {k === ALL ? tr('chat.setup.all') : familyTitle(k)}
                </Text>
              </Press>
            ))}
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
              {[ALL, ...families()].map((k) => (
                <Press
                  onPress={() => family.set(k)}
                  selected={family() === k}
                  class="group h-9 flex-row items-center gap-(--space-2) rounded-(--radius-full) bg-surface-container px-(--space-3) active:bg-accent selected:bg-secondary-container"
                  accessibilityLabel={k === ALL ? tr('chat.setup.all') : familyTitle(k)}
                  testID={`${props.testPrefix}-family-${k}`}
                >
                  {familyIcon(k)}
                  <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:font-medium group-selected:text-on-secondary-container">
                    {k === ALL ? tr('chat.setup.all') : familyTitle(k)}
                  </Text>
                </Press>
              ))}
            </Scroll>
            {command(true)}
          </View>
        </Sheet>
      </View>
    </If>
  );
}
