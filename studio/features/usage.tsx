// 用量 in Settings: what the agents' model calls used and cost (the `usage`, `list_prices` and `set_price` operations).
// A period, its total, a stacked bar per hour, day or week split by model; each service and model with its input, cache
// and output tokens and its cost; the price table that turns tokens into money (a person corrects or adds a price); and
// the latest calls. Laid out like Tobs' usage page, in MOGA's own tokens.
import { signal, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Segmented } from '../ui/tabs';
import { TextField } from '../ui/field';
import { Chip } from '../ui/chip';
import { Button, IconButton } from '../ui/button';
import { BrandIcon, brandOf } from '../ui/brand';
import { op } from '../api';
import { t as tr } from 'nsh/i18n';

type Period = 'today' | '7d' | '4w' | '12w';
type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number };
type Totals = { input: number; output: number; cacheRead: number; cacheWrite: number; calls: number; cost: number; unpriced: number };
type ModelRow = Totals & { provider: string; model: string; billing: 'key' | 'subscription'; price: Price | null };
type Call = {
  at: string;
  engine: string;
  purpose: 'chat' | 'judge';
  billing: 'key' | 'subscription';
  provider: string;
  model: string;
  project?: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number | null;
};
export type UsageReport = {
  period: Period;
  start: string;
  end: string;
  totals: Totals;
  series: string[];
  buckets: { key: string; label: string; parts: Record<string, { cost: number; tokens: number }> }[];
  models: ModelRow[];
  recent: Call[];
};
/** `unset`: a model with no price yet, listed so a person can give it one. */
type PriceRow = Price & { model: string; source: 'built-in' | 'mine'; note?: string; unset?: boolean };

const report = signal<UsageReport | null>(null);
const failed = signal<string | null>(null);
const period = signal<Period>('7d');
const metric = signal<'cost' | 'tokens'>('cost');
const priceList = signal<{ asOf: string; prices: PriceRow[] } | null>(null);
const load = () =>
  Promise.all([
    op<UsageReport>('usage', { period: period(), recent: 10 }).then(report.set),
    op<{ asOf: string; prices: PriceRow[] }>('list_prices').then(priceList.set),
  ]).then(
    () => failed.set(null),
    (e: Error) => failed.set(e.message),
  );

const PERIODS: Period[] = ['today', '7d', '4w', '12w'];
/** A colour per series, in the order the biggest spenders take them (dark and light roles alternate, so neighbours in a
 * stack differ in both themes); the rest share the last. */
const SERIES_FILL = ['bg-primary', 'bg-good', 'bg-foreground', 'bg-primary-container', 'bg-good-strong', 'bg-outline'];
const fillOf = (r: UsageReport, s: string) => SERIES_FILL[s === 'other' ? SERIES_FILL.length - 1 : Math.min(r.series.indexOf(s), SERIES_FILL.length - 1)];
/** How tall the bars may grow, and the least a non-empty segment shows. */
const CHART_HEIGHT = 160;
const MIN_SEGMENT = 2;

export const money = (usd: number) =>
  usd === 0 ? '$0' : usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const count = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString('en-US');
const perMillion = (v?: number) => (v === undefined ? '—' : `$${v}`);
const valueOf = (p?: { cost: number; tokens: number }) => (p ? (metric() === 'cost' ? p.cost : p.tokens) : 0);
const shown = (v: number) => (metric() === 'cost' ? money(v) : count(v));
const seriesLabel = (s: string) => (s === 'other' ? tr('usage.other') : s);

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium';
const MEDIUM = 'text-(length:--type-body-medium) leading-(--type-body-medium-line)';

function Card(props: { title: string; body?: string; action?: JSX.Element; children?: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-3) rounded-(--radius-lg) bg-card p-(--space-5)" testID={props.testID}>
      <View class="flex-row items-start gap-(--space-3)">
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{props.title}</Text>
          {props.body ? <Text class={`${SMALL} text-muted-foreground`}>{props.body}</Text> : null}
        </View>
        {props.action}
      </View>
      {props.children}
    </View>
  );
}

/** One figure under the total: what it is, and how much. */
function Figure(props: { label: string; value: string; testID?: string }) {
  return (
    <View class="min-w-24 gap-(--space-1)" testID={props.testID}>
      <Text class={`${SMALL} text-muted-foreground`}>{props.label}</Text>
      <Text class={`${MEDIUM} tabular-nums font-medium text-foreground`}>{props.value}</Text>
    </View>
  );
}

/** A bar per bucket, a segment per series stacked biggest spender at the bottom; pressing a bar shows its split. */
function StackedChart(props: { r: UsageReport }) {
  const picked = signal<string | null>(null);
  const totalOf = (b: UsageReport['buckets'][number]) => props.r.series.reduce((sum, s) => sum + valueOf(b.parts[s]), 0);
  const max = () => Math.max(0, ...props.r.buckets.map(totalOf));
  const focus = () => props.r.buckets.find((b) => b.key === picked()) ?? [...props.r.buckets].reverse().find((b) => totalOf(b) > 0) ?? props.r.buckets.at(-1)!;
  const ticks = () => {
    const bs = props.r.buckets;
    return [bs[0]!, bs[Math.floor(bs.length / 2)]!, bs.at(-1)!];
  };
  return (
    <View class="gap-(--space-3)">
      <View class="flex-row items-end gap-(--space-3)">
        <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{shown(max())}</Text>
        <View class="flex-1" />
        <Text class={`${SMALL} text-muted-foreground`} testID="usage-focus">
          {tr('usage.focus', { when: focus().label, value: shown(totalOf(focus())) })}
        </Text>
      </View>
      <View
        class="flex-row items-end gap-(--space-1) rounded-(--radius) bg-surface-container-low p-(--space-2)"
        style={{ height: CHART_HEIGHT }}
        testID="usage-chart"
      >
        {props.r.buckets.map((b) => {
          const total = totalOf(b);
          return (
            <Press
              onPress={() => picked.set(b.key)}
              selected={focus().key === b.key}
              accessibilityLabel={tr('usage.bar', { when: b.label, value: shown(total) })}
              class="group h-full flex-1 justify-end rounded-(--radius-sm) hover:bg-accent selected:bg-surface-container-high"
              testID={`usage-bar-${b.key}`}
            >
              {[...props.r.series].reverse().map((s) => {
                const v = valueOf(b.parts[s]);
                if (!v || !max()) return null;
                return (
                  <View
                    class={`w-full rounded-(--radius-sm) ${fillOf(props.r, s)}`}
                    style={{ height: Math.max(MIN_SEGMENT, (v / max()) * (CHART_HEIGHT - 16)) }}
                  />
                );
              })}
            </Press>
          );
        })}
      </View>
      <View class="flex-row">
        {ticks().map((b, k) => (
          <Text class={`flex-1 ${SMALL} tabular-nums text-muted-foreground ${k === 1 ? 'text-center' : k === 2 ? 'text-right' : ''}`}>{b.label}</Text>
        ))}
      </View>
      <View class="flex-row flex-wrap gap-x-(--space-4) gap-y-(--space-2)" testID="usage-legend">
        {props.r.series.map((s) => (
          <View class="flex-row items-center gap-(--space-2)">
            <View class={`h-3 w-3 rounded-(--radius-full) ${fillOf(props.r, s)}`} />
            <Text class={`${SMALL} text-foreground`}>{seriesLabel(s)}</Text>
            <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{shown(valueOf(focus().parts[s]))}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const COLUMNS = ['input', 'cacheRead', 'cacheWrite', 'output'] as const;
/** Every service and model: its calls, its tokens by kind and what they cost. */
function Models(props: { r: UsageReport }) {
  return (
    <View class="gap-(--space-1)" testID="usage-models">
      <View class="h-8 flex-row items-center gap-(--space-2)">
        <Text class={`flex-1 ${LABEL} text-muted-foreground`}>{tr('usage.model')}</Text>
        {COLUMNS.map((c) => (
          <Text class={`w-18 text-right ${LABEL} text-muted-foreground`}>{tr(`usage.kind.${c}`)}</Text>
        ))}
        <Text class={`w-20 text-right ${LABEL} text-muted-foreground`}>{tr('usage.cost')}</Text>
      </View>
      {props.r.models.map((m) => (
        <View class="min-h-14 flex-row items-center gap-(--space-2)" testID={`usage-model-${m.model}`}>
          <View class="flex-1 flex-row items-center gap-(--space-3)">
            <BrandIcon brand={brandOf({ model: m.model, provider: m.provider })} size={24} />
            <View class="flex-1">
              <Text class={`${MEDIUM} truncate font-medium text-foreground`}>{m.model}</Text>
              <Text class={`${SMALL} text-muted-foreground`}>
                {tr('usage.model_line', { provider: m.provider, calls: m.calls })}
                {m.billing === 'subscription' ? ` · ${tr('usage.subscription')}` : ''}
              </Text>
            </View>
          </View>
          {COLUMNS.map((c) => (
            <Text class={`w-18 text-right ${SMALL} tabular-nums text-foreground`}>{count(m[c])}</Text>
          ))}
          <Text class={`w-20 text-right ${MEDIUM} tabular-nums font-medium ${m.unpriced ? 'text-muted-foreground' : 'text-foreground'}`}>
            {m.unpriced === m.calls ? tr('usage.no_price') : money(m.cost)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One row of the price table; pressing its pen makes its four prices fields. */
function PriceLine(props: { p: PriceRow; editing: boolean; onEdit: (on: boolean) => void }) {
  const draft = signal<Record<(typeof COLUMNS)[number], string>>({ input: '', cacheRead: '', cacheWrite: '', output: '' });
  const problem = signal<string | null>(null);
  const start = () => {
    const was = (v?: number) => (props.p.unset || v === undefined ? '' : String(v));
    draft.set({
      input: was(props.p.input),
      cacheRead: was(props.p.cacheRead),
      cacheWrite: was(props.p.cacheWrite),
      output: was(props.p.output),
    });
    problem.set(null);
    props.onEdit(true);
  };
  const save = async () => {
    const d = draft();
    const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
    try {
      await op('set_price', { model: props.p.model, input: num(d.input), output: num(d.output), cacheRead: num(d.cacheRead), cacheWrite: num(d.cacheWrite) });
      props.onEdit(false);
      await load();
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  return (
    <View class="gap-(--space-2)" testID={`price-${props.p.model}`}>
      <View class="min-h-12 flex-row items-center gap-(--space-2)">
        <View class="flex-1 flex-row items-center gap-(--space-3)">
          <BrandIcon brand={brandOf({ model: props.p.model })} size={20} />
          <View class="flex-1">
            <Text class={`${MEDIUM} truncate text-foreground`}>{props.p.model}</Text>
            {props.p.note ? <Text class={`${SMALL} text-muted-foreground`}>{props.p.note}</Text> : null}
          </View>
          {props.p.source === 'mine' ? <Chip label={tr('usage.price_mine')} tone="primary" size="sm" /> : null}
        </View>
        {COLUMNS.map((c) => (
          <Text class={`w-18 text-right ${SMALL} tabular-nums text-foreground`}>{perMillion(props.p.unset ? undefined : props.p[c])}</Text>
        ))}
        <IconButton
          icon="square-pen"
          label={tr('usage.price_edit', { model: props.p.model })}
          size="sm"
          onPress={start}
          testID={`price-edit-${props.p.model}`}
        />
        {props.p.source === 'mine' ? (
          <IconButton
            icon="undo-2"
            label={tr('usage.price_reset', { model: props.p.model })}
            size="sm"
            onPress={async () => {
              await op('set_price', { model: props.p.model, remove: true });
              await load();
            }}
          />
        ) : (
          <View class="w-8" />
        )}
      </View>
      {props.editing ? (
        <View class="gap-(--space-2) rounded-(--radius) bg-surface-container-low p-(--space-3)">
          <View class="flex-row gap-(--space-2)">
            {COLUMNS.map((c) => (
              <View class="flex-1">
                <TextField
                  value={draft()[c]}
                  onChange={(v) => draft.set({ ...draft(), [c]: v })}
                  onSubmit={() => void save()}
                  label={tr(`usage.kind.${c}`)}
                  placeholder={tr(`usage.kind.${c}`)}
                  testID={`price-${c}`}
                />
              </View>
            ))}
          </View>
          <View class="flex-row items-center gap-(--space-2)">
            <Button label={tr('usage.price_save')} size="sm" onPress={() => void save()} testID="price-save" />
            <Button label={tr('usage.price_cancel')} size="sm" variant="text" onPress={() => props.onEdit(false)} />
            {problem() ? <Text class={`${SMALL} text-destructive`}>{problem()}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Prices() {
  const editing = signal<string | null>(null);
  const adding = signal('');
  // a model used in the period without a price comes first: that is the row to fill in
  const rows = (): PriceRow[] => {
    const known = priceList()?.prices ?? [];
    const missing = (report()?.models ?? [])
      .filter((m) => !m.price && !known.some((p) => p.model === m.model))
      .map((m) => ({ model: m.model, input: 0, output: 0, source: 'built-in' as const, note: tr('usage.price_missing'), unset: true }));
    const extra =
      adding().trim() && editing() === adding().trim() ? [{ model: adding().trim(), input: 0, output: 0, source: 'built-in' as const, unset: true }] : [];
    return [...missing, ...extra, ...known];
  };
  return (
    <View class="gap-(--space-1)" testID="usage-prices">
      <View class="h-8 flex-row items-center gap-(--space-2)">
        <Text class={`flex-1 ${LABEL} text-muted-foreground`}>{tr('usage.model')}</Text>
        {COLUMNS.map((c) => (
          <Text class={`w-18 text-right ${LABEL} text-muted-foreground`}>{tr(`usage.kind.${c}`)}</Text>
        ))}
        <View class="w-17" />
      </View>
      {rows().map((p) => (
        <PriceLine p={p} editing={editing() === p.model} onEdit={(on) => editing.set(on ? p.model : null)} />
      ))}
      <TextField
        value={adding()}
        onChange={adding.set}
        onSubmit={() => adding().trim() && editing.set(adding().trim())}
        icon="plus"
        label={tr('usage.price_add')}
        placeholder={tr('usage.price_add_hint')}
        testID="price-add"
      />
    </View>
  );
}

function Recent(props: { r: UsageReport }) {
  const when = (at: string) => {
    const d = new Date(at);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return (
    <View class="gap-(--space-1)" testID="usage-recent">
      {props.r.recent.map((c) => (
        <View class="min-h-12 flex-row items-center gap-(--space-3)">
          <Text class={`w-24 ${SMALL} tabular-nums text-muted-foreground`}>{when(c.at)}</Text>
          <BrandIcon brand={brandOf({ model: c.model, provider: c.provider })} size={18} />
          <View class="flex-1">
            <Text class={`${SMALL} truncate text-foreground`}>{c.model}</Text>
            <Text class={`${SMALL} truncate text-muted-foreground`}>{[tr(`usage.purpose.${c.purpose}`), c.engine, c.project].filter(Boolean).join(' · ')}</Text>
          </View>
          <Text class={`${SMALL} tabular-nums text-muted-foreground`}>
            {tr('usage.call_tokens', { input: count(c.input + c.cacheRead + c.cacheWrite), cached: count(c.cacheRead), output: count(c.output) })}
          </Text>
          <Text class={`w-20 text-right ${SMALL} tabular-nums font-medium text-foreground`}>{c.cost === null ? '—' : money(c.cost)}</Text>
        </View>
      ))}
    </View>
  );
}

/** The 用量 section of Settings. */
export function UsagePage() {
  void load();
  const r = () => report();
  const cacheShare = () => {
    const t = r()?.totals;
    const input = t ? t.input + t.cacheRead + t.cacheWrite : 0;
    return input ? `${Math.round(((t?.cacheRead ?? 0) / input) * 100)}%` : '—';
  };
  return (
    <>
      <Card
        title={tr('usage.title')}
        body={r() ? `${r()!.start} – ${r()!.end}` : undefined}
        action={<IconButton icon="refresh-cw" label={tr('usage.refresh')} size="sm" onPress={() => void load()} testID="usage-refresh" />}
        testID="usage-overview"
      >
        <View class="flex-row flex-wrap items-center gap-(--space-3)">
          <Segmented
            value={period()}
            onChange={(v) => {
              period.set(v);
              void load();
            }}
            items={PERIODS.map((p) => ({ value: p, label: tr(`usage.period.${p}`) }))}
          />
          <View class="flex-1" />
          <Segmented
            value={metric()}
            onChange={metric.set}
            items={[
              { value: 'cost', label: tr('usage.metric.cost') },
              { value: 'tokens', label: 'Tokens' },
            ]}
          />
        </View>
        {failed() ? <Text class={`${SMALL} text-destructive`}>{failed()}</Text> : null}
        {r() ? (
          <>
            <View class="flex-row flex-wrap items-end gap-(--space-6)">
              <View class="gap-(--space-1)">
                <Text class={`${SMALL} text-muted-foreground`}>{tr('usage.total')}</Text>
                <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) tabular-nums font-medium text-foreground" testID="usage-total">
                  {money(r()!.totals.cost)}
                </Text>
              </View>
              <Figure label={tr('usage.calls')} value={count(r()!.totals.calls)} />
              <Figure label={tr('usage.tokens')} value={count(r()!.totals.input + r()!.totals.cacheRead + r()!.totals.cacheWrite + r()!.totals.output)} />
              <Figure label={tr('usage.cache_share')} value={cacheShare()} testID="usage-cache-share" />
            </View>
            {r()!.totals.unpriced ? <Text class={`${SMALL} text-muted-foreground`}>{tr('usage.unpriced', { n: r()!.totals.unpriced })}</Text> : null}
            {r()!.totals.calls ? <StackedChart r={r()!} /> : <Text class={`${MEDIUM} text-muted-foreground`}>{tr('usage.empty')}</Text>}
          </>
        ) : null}
      </Card>
      {r()?.models.length ? (
        <Card title={tr('usage.by_model')} body={tr('usage.by_model_body')}>
          <Models r={r()!} />
        </Card>
      ) : null}
      <Card title={tr('usage.prices')} body={tr('usage.prices_body', { date: priceList()?.asOf ?? '' })}>
        <Prices />
      </Card>
      {r()?.recent.length ? (
        <Card title={tr('usage.recent')}>
          <Recent r={r()!} />
        </Card>
      ) : null}
    </>
  );
}
