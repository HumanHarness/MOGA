// A choice from a long list that typing narrows: an M3 filled text field over nsh/base Combobox. Typing filters the
// list, Up and Down move the highlight, Return takes it, Escape closes it. The chosen item shows in the field (its maker's
// mark before it) until one types over it; the list shows each item's title and, below it, a detail (a model's id).
import { signal, Text, View } from 'nsh';
import { Combobox } from 'nsh/base';
import { BrandIcon, type Brand } from './brand';
import { Icon } from './icon';
import { spot } from './spot';

/** `font`: the item's title is drawn in this family (a font to pick shows what it looks like). */
export type ComboItem = { value: string; title: string; detail?: string; brand?: Brand; font?: string };

export function Combo(props: {
  items: ComboItem[];
  value: string | null;
  onChange: (value: string) => void;
  /** What the choice is for, for screen readers and tests. */
  label: string;
  /** What the field says while nothing is chosen. */
  placeholder: string;
  /** What the list says while nothing matches. */
  empty: string;
  /** Below the rows, given how many match what is typed: how many there are, or that they are still coming. */
  footer?: (shown: number) => string;
  /** A row that makes a new item from what is typed, when no title is exactly that (adding a tag of one's own). */
  create?: (query: string) => ComboItem | null;
  /** sm: a row's field among others (a tuned value), as tall as their fields. */
  size?: 'sm';
  testID?: string;
}) {
  const query = signal('');
  const at = spot(props.testID, undefined, { choose: (v) => props.onChange(v) });
  // the items, and the row that makes a new one from what is typed
  const all = (): ComboItem[] => {
    const q = query().trim();
    const made = q && props.create && !props.items.some((i) => i.title.toLowerCase() === q.toLowerCase()) ? props.create(q) : null;
    return made ? [...props.items, made] : props.items;
  };
  const chosen = () => props.items.find((i) => i.value === props.value);
  const branded = () => props.items.some((i) => i.brand);
  // the rows the list shows: titles holding what is typed, as the combobox filters them
  // while one types, an item's id is searched too (a pasted "deepseek/deepseek-v4.1-flash"); at rest the field and the
  // screen reader say its title alone
  const searched = (i: ComboItem) => (query() && i.detail && i.detail !== i.title ? `${i.title} ${i.detail}` : i.title);
  const shown = () => {
    const q = query().toLowerCase();
    return q ? props.items.filter((i) => searched(i).toLowerCase().includes(q)).length : props.items.length;
  };
  return (
    <View ref={at} class={props.size === 'sm' ? 'min-w-0 flex-1' : undefined}>
      <Combobox
        items={all().map((i) => ({ value: i.value, title: searched(i) }))}
        value={props.value ? [props.value] : []}
        onChange={({ value }) => {
          const v = value[0];
          if (v) props.onChange(v);
          query.set('');
        }}
        query={query()}
        onQueryChange={({ query: q }) => query.set(q)}
        onClose={() => query.set('')}
        // the chosen item reads as the field's value (not a hint) until one types over it
        placeholder={chosen()?.title ?? props.placeholder}
        accessibilityLabel={props.label}
        testID={props.testID}
        inputTestID={props.testID ? `${props.testID}-input` : undefined}
        class={`${props.size === 'sm' ? 'h-7 rounded-(--radius-xs) pr-(--space-1) pl-(--space-2)' : 'h-10 rounded-(--radius) pr-(--space-2) pl-(--space-4)'} min-w-0 flex-1 flex-row items-center gap-(--space-2) bg-muted`}
        inputClass={`min-w-0 flex-1 ${props.size === 'sm' ? 'h-7 text-(length:--type-label-large) leading-(--type-label-large-line)' : 'h-10 text-(length:--type-body-medium) leading-(--type-body-medium-line)'} text-foreground ${chosen() ? 'placeholder:text-foreground' : 'placeholder:text-muted-foreground'}`}
        prefix={branded() ? <BrandIcon brand={chosen()?.brand} size={18} /> : <Icon name="search" size={16} tone="muted-foreground" />}
        triggerButton={
          <View class={`${props.size === 'sm' ? 'h-6 w-6' : 'h-8 w-8'} items-center justify-center rounded-(--radius-full) hover:bg-accent`}>
            <Icon name="chevron-down" size={16} tone="muted-foreground" />
          </View>
        }
        popupClass="rounded-(--radius) bg-surface-container-highest p-(--space-2) shadow-lg"
        listClass="max-h-80"
        itemClass="group rounded-(--radius-sm) px-(--space-3) py-(--space-2) focus:bg-secondary-container disabled:opacity-40"
        renderItem={(e) => {
          const item = all()[e.index];
          return (
            <View class="flex-row items-center gap-(--space-3)">
              {branded() ? <BrandIcon brand={item?.brand} size={18} /> : null}
              <View class="min-w-0 flex-1">
                <Text
                  class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground group-selected:font-semibold group-selected:text-primary"
                  style={item?.font ? { fontFamily: item.font } : undefined}
                >
                  {item?.title ?? e.title}
                </Text>
                {item?.detail && item.detail !== item.title ? (
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground group-selected:text-primary">
                    {item.detail}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        }}
        empty={
          <Text class="px-(--space-3) py-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {props.empty}
          </Text>
        }
        footer={
          props.footer ? (
            <Text class="px-(--space-3) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {props.footer(shown())}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}
