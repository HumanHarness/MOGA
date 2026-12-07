// The project's design tokens, like a Tailwind theme: the colours, sizes, fonts and motion a video is made with, by
// name. Each row shows the value in light and dark and how many places use it; opening it sets the value, and the
// change reaches every place at once. A token of the design system set here becomes the project's (and can go back);
// the project's own are made here, and one in use is deleted only with another put in its place. Each change is a step
// of the history, so undo takes it back.
import { computed, Scroll, signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { composition, openTab } from '../store';
import { here, scoped } from '../scope';
import { Button } from '../ui/button';
import { Button as Press } from 'nsh/base';
import { ColorValue } from '../ui/color';
import { Combo } from '../ui/combo';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import { cornersOf } from '../ui/list';
import { NumberField } from '../ui/scrub';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { colorOf, fontItems, reloadTokens, tokenList, tokenTitle, type Token } from './choices';

type TokenKind = 'color' | 'size' | 'font' | 'motion';
/** The token types each tab holds, the first the one a new token takes. */
export const KIND_TYPES: Record<TokenKind, string[]> = {
  color: ['color'],
  size: ['dimension', 'number'],
  font: ['fontFamily'],
  motion: ['duration', 'spring', 'cubicBezier'],
};
/** The tab the panel shows (the colour picker's 管理配色 opens it on colours). */
export const tokenTab = scoped<TokenKind>('color');
/** The row opened, by its token. */
const opened = scoped<string | null>(null);

const KINDS: TokenKind[] = ['color', 'size', 'font', 'motion'];
const kindTitle = (k: TokenKind) => tr(`tokens.kind_${k}` as 'tokens.kind_color');
/** The design system's tokens a tab offers besides the project's: colour roles (not the seeds), every size, motion. */
const offered = (t: Token) => !t.ref.startsWith('{md.ref.');
/** What a token is called: one of the project's by its name as written (brand.red), the design system's in words. */
export const tokenName = (t: Pick<Token, 'ref' | 'own' | 'kit' | 'name'>) => t.name || (t.own && !t.kit ? t.ref.slice(1, -1) : tokenTitle(t.ref));

/** A value as its row reads it: a size in px, a duration in ms, a spring by its stiffness and damping, a curve. */
export function sayValue(t: Pick<Token, 'type' | 'value'>) {
  const v = t.value;
  if (t.type === 'spring' && v && typeof v === 'object') {
    const s = v as { stiffness?: number; damping?: number };
    return tr('tokens.spring_value', { stiffness: String(s.stiffness ?? ''), damping: String(s.damping ?? '') });
  }
  if (t.type === 'cubicBezier' && Array.isArray(v)) return v.join(', ');
  if (t.type === 'dimension' && typeof v === 'number') return `${v} px`;
  return String(v);
}
const ms = (v: unknown) => (typeof v === 'number' ? v : Number.parseFloat(String(v)) || 0);

// a value set by a drag or a picker shows at once (held) and is sent once, as one step of the history, when the drag
// or the picker is let go (put)
const drafts = scoped<Record<string, Partial<Token>>>({});
/** A token's value on its way (a number dragged, a colour dragged): shown at once, nothing written. */
function hold(t: Token, change: Partial<Pick<Token, 'value' | 'dark'>>) {
  drafts.update((d) => ({ ...d, [t.ref]: { ...d[t.ref], ...change } }));
}
/** Writes a token's value, once, with what was held on it. */
function put(t: Token, change: Partial<Pick<Token, 'value' | 'dark'>>) {
  const w = here();
  hold(t, change);
  const d = drafts()[t.ref] ?? {};
  // a colour is sent light and dark together, so setting a kit colour keeps its dark one
  const input: Record<string, unknown> = { ref: t.ref, value: d.value ?? t.light ?? t.value };
  if (t.type === 'color' && (d.dark ?? t.dark) !== undefined) input.dark = d.dark ?? t.dark;
  void op('put_token', input)
    .then(() => reloadTokens())
    .finally(() =>
      w.run(() =>
        drafts.update((x) => {
          const { [t.ref]: _, ...rest } = x;
          return rest;
        }),
      ),
    );
}

/** The tokens of the composition open (its scheme and theme), with what is being set shown at once. */
function useTokens() {
  return computed(() =>
    (tokenList(composition()) ?? []).map((t) => {
      const d = drafts()[t.ref];
      if (!d) return t;
      const light = d.value ?? t.light ?? t.value;
      return { ...t, light, value: light, ...(d.dark !== undefined ? { dark: d.dark } : {}) };
    }),
  );
}

/** The open editor makes a new token (the library's 新建 token). */
const creating = scoped(false);
/** Opens the project's tokens in their tab: on a kind, with one token open or a new one being made. */
export function openTokens(kind: TokenKind, o: { token?: string; create?: boolean } = {}) {
  tokenTab.set(kind);
  opened.set(o.token ?? null);
  creating.set(!!o.create);
  openTab({ kind: 'doc', name: 'tokens:project' });
}
/** The kind of token a type is. */
export const kindOf = (type: string) => (Object.keys(KIND_TYPES) as TokenKind[]).find((k) => KIND_TYPES[k].includes(type)) ?? 'color';

/** The project's tokens, open in a tab: its own by kind, then the design system's (set one and it becomes the
 * project's). Each is a 素材 of the library too, filed in folders there. */
export function TokensPane() {
  const all = useTokens();
  const mine = () => all().filter((t) => KIND_TYPES[tokenTab()].includes(t.type) && t.own && !t.kit);
  // a design system token set here stays among them (marked), so a row being set does not jump away
  const kit = () => all().filter((t) => KIND_TYPES[tokenTab()].includes(t.type) && (!t.own || t.kit) && offered(t));
  return (
    <View class="flex-1 gap-(--space-2) pl-(--space-3)" testID="tokens">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <Segmented value={tokenTab()} items={KINDS.map((k) => ({ value: k, label: kindTitle(k) }))} onChange={(k) => tokenTab.set(k)} testID="tokens-kind" />
        <View class="flex-1" />
        <Button label={tr('tokens.new')} icon="plus" variant="tonal" size="sm" onPress={() => creating.set(true)} testID="tokens-new" />
      </View>
      <Scroll class="flex-1">
        <View class="gap-(--space-4) px-(--space-2) pb-(--space-4)">
          <If when={creating()}>
            <NewToken kind={tokenTab()} onDone={() => creating.set(false)} />
          </If>
          <Section title={tr('tokens.mine')} empty={tr('tokens.mine_empty')} items={mine()} all={all()} testID="tokens-mine" />
          <If when={kit().length}>
            <Section title={tr('tokens.kit')} items={kit()} all={all()} testID="tokens-kit" />
          </If>
        </View>
      </Scroll>
    </View>
  );
}

function Section(props: { title: string; empty?: string; items: Token[]; all: Token[]; testID: string }) {
  return (
    <View class="gap-(--space-2)" testID={props.testID}>
      <Text class="px-(--space-3) text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">{props.title}</Text>
      <If
        when={props.items.length}
        else={<Text class="px-(--space-3) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{props.empty ?? ''}</Text>}
      >
        <View class="gap-(--space-1)">
          <Each of={props.items} key={(t) => t.ref}>
            {(t, i) => <TokenRow t={t} index={i} count={() => props.items.length} all={() => props.all} />}
          </Each>
        </View>
      </If>
    </View>
  );
}

/** A colour light and dark, side by side. */
function Swatches(props: { light: string; dark: string }) {
  return (
    <View class="flex-row overflow-hidden rounded-(--radius-xs)">
      <View class="h-8 w-4" style={{ backgroundColor: props.light }} />
      <View class="h-8 w-4" style={{ backgroundColor: props.dark }} />
    </View>
  );
}

function TokenRow(props: { t: () => Token; index: () => number; count: () => number; all: () => Token[] }) {
  // kept while the list changes (a value set, a use counted), so an open picker stays open
  const t = props.t;
  const open = () => opened() === t().ref;
  const light = () => colorOf(String(t().light ?? t().value));
  const dark = () => colorOf(String(t().dark ?? t().light ?? t().value));
  const uses = () => (t().uses ? tr('tokens.uses', { n: String(t().uses) }) : tr('tokens.unused'));
  return (
    <View
      class={`${cornersOf(props.index(), props.count())} ${open() ? 'bg-surface-container-highest' : 'bg-surface-container-high'}`}
      testID={`token-${t().ref}`}
    >
      <Press
        class="min-h-12 flex-row items-center gap-(--space-3) px-(--space-3) py-(--space-2)"
        onPress={() => opened.set(open() ? null : t().ref)}
        accessibilityLabel={tokenName(t())}
        testID={`token-open-${t().ref}`}
      >
        <If
          when={t().type === 'color'}
          else={
            <View class="h-8 min-w-12 items-center justify-center rounded-(--radius-xs) bg-muted px-(--space-2)">
              <Text
                class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground"
                style={t().type === 'fontFamily' ? { fontFamily: String(t().value) } : undefined}
              >
                {t().type === 'fontFamily' ? 'Aa' : sayValue(t())}
              </Text>
            </View>
          }
        >
          <Swatches light={light()} dark={dark()} />
        </If>
        <View class="min-w-0 flex-1">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{tokenName(t())}</Text>
          <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {[t().own && t().kit ? tr('tokens.set_here') : '', uses(), t().description ?? ''].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Icon name={open() ? 'chevron-up' : 'chevron-down'} size={16} tone="muted-foreground" />
      </Press>
      <If when={open()}>
        <View class="gap-(--space-3) px-(--space-3) pb-(--space-3)">
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{t().ref}</Text>
          <If when={t().own}>
            <NameField t={t()} />
          </If>
          <ValueEditor t={t()} onMove={(c) => hold(t(), c)} onChange={(c) => put(t(), c)} testID={`token-edit-${t().ref}`} />
          <If when={t().own}>
            <Removal t={t()} all={props.all()} />
          </If>
        </View>
      </If>
    </View>
  );
}

/** A field with its word before it, as the value's rows have. */
function Labelled(props: { text: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="w-16 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{props.text}</Text>
      <View class="min-w-0 flex-1">{props.children}</View>
    </View>
  );
}

/** A token's name as people call it, kept as it is typed and sent once, as the field is left or submitted: the id
 * stays what layers use. */
function NameField(props: { t: Token }) {
  const name = signal(props.t.name ?? '');
  const send = () => {
    if (name().trim() === (props.t.name ?? '')) return;
    void op('put_token', { ref: props.t.ref, name: name().trim() }).then(() => reloadTokens());
  };
  return (
    <Labelled text={tr('tokens.label')}>
      <TextField
        value={name()}
        onChange={(v) => name.set(v)}
        onSubmit={send}
        onBlur={send}
        label={tr('tokens.label')}
        placeholder={tr('tokens.label_hint')}
        testID={`token-name-${props.t.ref}`}
      />
    </Labelled>
  );
}

/** The controls a value of its type is set with: a colour light and dark, a number dragged or typed, a font, a spring. */
function ValueEditor(props: {
  t: Pick<Token, 'type' | 'value' | 'light' | 'dark'>;
  /** The value set, once (a drag or a picker let go, a font picked). */
  onChange: (c: { value?: unknown; dark?: unknown }) => void;
  /** The value while it is dragged: shown, not written. */
  onMove: (c: { value?: unknown; dark?: unknown }) => void;
  testID: string;
}) {
  const t = () => props.t;
  /** A dragged number shows at once and is set once, as it is let go (or typed and left). */
  const send = (c: { value?: unknown; dark?: unknown }, end: boolean) => (end ? props.onChange(c) : props.onMove(c));
  const label = (text: string) => (
    <Text class="w-16 text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground">{text}</Text>
  );
  const number = (v: number, set: (n: number, end: boolean) => void, o: { min: number; max: number; step: number }, id: string) => (
    <NumberField
      value={v}
      min={o.min}
      max={o.max}
      step={o.step}
      onChange={(n) => set(n, false)}
      onEnd={(n) => set(n, true)}
      label={id}
      testID={`${props.testID}-${id}`}
    />
  );
  if (t().type === 'color') {
    const light = () => String(t().light ?? t().value);
    const dark = () => String(t().dark ?? light());
    return (
      <View class="gap-(--space-2)">
        <View class="flex-row items-center gap-(--space-2)">
          {label(tr('tokens.light'))}
          <ColorValue
            value={light()}
            color={colorOf(light())}
            title={light()}
            presets={[]}
            onChange={(v) => props.onChange({ value: v })}
            label={tr('tokens.light')}
            testID={`${props.testID}-light`}
          />
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          {label(tr('tokens.dark'))}
          <ColorValue
            value={dark()}
            color={colorOf(dark())}
            title={dark()}
            presets={[]}
            onChange={(v) => props.onChange({ dark: v })}
            label={tr('tokens.dark')}
            testID={`${props.testID}-dark`}
          />
        </View>
      </View>
    );
  }
  if (t().type === 'fontFamily')
    return (
      <View class="flex-row items-center gap-(--space-2)">
        {label(tr('tokens.value'))}
        <Combo
          size="sm"
          items={fontItems(String(t().value))}
          value={String(t().value)}
          onChange={(v) => props.onChange({ value: v })}
          label={tr('tokens.value')}
          placeholder={tr('review.font_search')}
          empty={tr('review.font_none')}
          testID={`${props.testID}-font`}
        />
      </View>
    );
  if (t().type === 'spring') {
    const s = () => (t().value ?? {}) as { stiffness?: number; damping?: number };
    const set = (k: 'stiffness' | 'dampingRatio', n: number, end: boolean) =>
      send({ value: { stiffness: s().stiffness ?? 300, dampingRatio: s().damping ?? 0.9, [k]: n } }, end);
    return (
      <View class="flex-row flex-wrap items-center gap-(--space-3)">
        {label(tr('tokens.stiffness'))}
        {number(s().stiffness ?? 300, (n, end) => set('stiffness', n, end), { min: 1, max: 5000, step: 10 }, 'stiffness')}
        {label(tr('tokens.damping'))}
        {number(s().damping ?? 0.9, (n, end) => set('dampingRatio', n, end), { min: 0.05, max: 3, step: 0.05 }, 'damping')}
      </View>
    );
  }
  if (t().type === 'cubicBezier') {
    const c = () => (Array.isArray(t().value) ? (t().value as number[]) : [0.2, 0, 0, 1]);
    return (
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        {[0, 1, 2, 3].map((i) =>
          number(
            c()[i] ?? 0,
            (n, end) => send({ value: c().map((x, j) => (j === i ? n : x)) }, end),
            { min: i % 2 ? -2 : 0, max: i % 2 ? 3 : 1, step: 0.01 },
            `p${i}`,
          ),
        )}
      </View>
    );
  }
  // a size in px, a number, a duration in ms
  const duration = t().type === 'duration';
  const whole = t().type === 'dimension' || duration;
  return (
    <View class="flex-row items-center gap-(--space-2)">
      {label(tr('tokens.value'))}
      {number(
        ms(t().value),
        (n, end) => send({ value: duration ? `${n}ms` : n }, end),
        whole ? { min: 0, max: duration ? 10000 : 4000, step: duration ? 10 : 1 } : { min: -1000, max: 1000, step: 0.01 },
        'value',
      )}
      <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">
        {duration ? 'ms' : t().type === 'dimension' ? 'px' : ''}
      </Text>
    </View>
  );
}

/** Deleting the project's token: at once when nothing uses it, else with the token put in its place; the project's value
 * of a design system token goes back to the design system's. */
function Removal(props: { t: Token; all: Token[] }) {
  const instead = signal<string | null>(null);
  const error = signal('');
  const others = () => props.all.filter((x) => x.type === props.t.type && x.ref !== props.t.ref).map((x) => ({ value: x.ref, title: tokenName(x) }));
  const remove = () => {
    const w = here();
    error.set('');
    void op('delete_token', { ref: props.t.ref, ...(instead() ? { replace: instead() } : {}) })
      .then(() => {
        w.run(() => opened.set(null));
        return reloadTokens();
      })
      .catch((e: Error) => w.run(() => error.set(e.message)));
  };
  return (
    <View class="gap-(--space-2)">
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <If when={!props.t.kit && props.t.uses}>
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('tokens.replace_with')}</Text>
          <View class="min-w-0 flex-1 flex-row">
            <Picker
              items={others()}
              value={instead()}
              placeholder={tr('tokens.replace_pick')}
              onChange={(v) => instead.set(v)}
              label={tr('tokens.replace_with')}
              outlined
              grow
              testID={`token-replace-${props.t.ref}`}
            />
          </View>
        </If>
        <View class="flex-1" />
        <Button
          label={props.t.kit ? tr('tokens.restore') : tr('tokens.delete')}
          icon={props.t.kit ? 'rotate-ccw-clock' : 'trash'}
          variant={props.t.kit ? 'text' : 'danger'}
          size="sm"
          disabled={!props.t.kit && !!props.t.uses && !instead()}
          onPress={remove}
          testID={`token-delete-${props.t.ref}`}
        />
      </View>
      <If when={error()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{error()}</Text>
      </If>
    </View>
  );
}

/** A new token of the tab's kind: a name, its type when the tab holds several, a value. */
function NewToken(props: { kind: TokenKind; value?: unknown; type?: string; onDone: (ref?: string) => void; testID?: string }) {
  const types = KIND_TYPES[props.kind];
  const type = signal(props.type ?? types[0]!);
  const start = (ty: string): unknown =>
    ty === 'color'
      ? colorOf('{md.sys.color.primary}')
      : ty === 'fontFamily'
        ? 'sans'
        : ty === 'duration'
          ? '300ms'
          : ty === 'spring'
            ? { stiffness: 300, damping: 0.9 }
            : ty === 'cubicBezier'
              ? [0.2, 0, 0, 1]
              : ty === 'number'
                ? 1
                : 48;
  const value = signal<unknown>(props.value ?? start(type()));
  const dark = signal<unknown>(undefined);
  const name = signal('');
  const label = signal('');
  const error = signal('');
  const id = props.testID ?? 'token-new';
  /** The value being made: kept here, as it is dragged and as it is let go, and written only by 新建. */
  const keep = (c: { value?: unknown; dark?: unknown }) => {
    if ('value' in c) value.set(c.value);
    if ('dark' in c) dark.set(c.dark);
    if (type() === 'spring' && c.value && typeof c.value === 'object') {
      const s = c.value as { stiffness: number; dampingRatio: number };
      value.set({ stiffness: s.stiffness, damping: s.dampingRatio });
    }
  };
  const create = () => {
    const w = here();
    const ref = `{${name()
      .trim()
      .replace(/^\{|\}$/g, '')}}`;
    error.set('');
    const v = value();
    const s = v as { stiffness?: number; damping?: number };
    const sent = type() === 'spring' && s && typeof s === 'object' ? { stiffness: s.stiffness, dampingRatio: s.damping } : v;
    void op('put_token', {
      ref,
      type: type(),
      value: sent,
      ...(dark() !== undefined ? { dark: dark() } : {}),
      ...(label().trim() ? { name: label().trim() } : {}),
    })
      .then(() => reloadTokens())
      .then(() => w.run(() => props.onDone(ref)))
      .catch((e: Error) => w.run(() => error.set(e.message)));
  };
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" testID={id}>
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{tr('tokens.new_title')}</Text>
      <Labelled text={tr('tokens.id')}>
        <TextField
          value={name()}
          onChange={(v) => name.set(v)}
          placeholder={tr(`tokens.name_hint_${props.kind}` as 'tokens.name_hint_color')}
          label={tr('tokens.id')}
          autoFocus
          onSubmit={create}
          testID={`${id}-name`}
        />
      </Labelled>
      <Labelled text={tr('tokens.label')}>
        <TextField
          value={label()}
          onChange={(v) => label.set(v)}
          placeholder={tr('tokens.label_hint')}
          label={tr('tokens.label')}
          onSubmit={create}
          testID={`${id}-label`}
        />
      </Labelled>
      <If when={types.length > 1}>
        <Segmented
          value={type()}
          items={types.map((x) => ({ value: x, label: tr(`tokens.type_${x}` as 'tokens.type_color') }))}
          onChange={(x) => {
            type.set(x);
            value.set(start(x));
          }}
          testID={`${id}-type`}
        />
      </If>
      <ValueEditor t={{ type: type(), value: value(), light: value(), dark: dark() }} onMove={keep} onChange={keep} testID={id} />
      <If when={error()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{error()}</Text>
      </If>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" size="sm" onPress={() => props.onDone()} testID={`${id}-cancel`} />
        <Button label={tr('tokens.create')} icon="check" variant="filled" size="sm" disabled={!name().trim()} onPress={create} testID={`${id}-create`} />
      </View>
    </View>
  );
}
