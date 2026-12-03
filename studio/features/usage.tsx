// 用量 in Settings: what the agents' model calls used and cost (the `usage` and `list_prices` operations). A period, its
// cost split by kind of token (what the cache cost and saved), a stacked bar per hour, day or week split by model; each
// service and model with its tokens and cost by kind; each project, picked from a list that filters or a combo box, with
// its cost and its models' share of its tokens; the official prices that cost calls whose service reports no cost;
// and the latest calls. Laid out like Tobs' usage page, in MOGA's own tokens.
import { signal, Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Segmented } from '../ui/tabs';
import { Chip } from '../ui/chip';
import { Button, IconButton } from '../ui/button';
import { Combo } from '../ui/combo';
import { TextField } from '../ui/field';
import { BrandIcon, brandOf } from '../ui/brand';
import { Icon } from '../ui/icon';
import { op } from '../api';
import { t as tr } from 'nsh/i18n';

type Period = 'today' | '7d' | '4w' | '12w';
type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number };
type Kinds = { input: number; output: number; cacheRead: number; cacheWrite: number };
type Totals = Kinds & { calls: number; cost: number; spend: Kinds & { unsplit: number }; cacheSaved: number; reported: number; unpriced: number };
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
  costSource: 'reported' | 'price' | 'none';
};
type ProjectRow = Totals & {
  project: string | null;
  last: string;
  models: { provider: string; model: string; calls: number; tokens: number; cost: number; unpriced: number; share: number }[];
};
export type UsageReport = {
  period: Period;
  start: string;
  end: string;
  totals: Totals;
  series: string[];
  buckets: { key: string; label: string; parts: Record<string, { cost: number; tokens: number }> }[];
  models: ModelRow[];
  projects: ProjectRow[];
  recent: Call[];
};
/** `unset`: a model used in the period with no official price in MOGA. */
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
const fillOf = (r: UsageReport, s: string) =>
  SERIES_FILL[s === 'other' || !r.series.includes(s) ? SERIES_FILL.length - 1 : Math.min(r.series.indexOf(s), SERIES_FILL.length - 1)];
/** How tall the bars may grow, and the least a non-empty segment shows. */
const CHART_HEIGHT = 160;
const MIN_SEGMENT = 2;

export const money = (usd: number) =>
  usd === 0 ? '$0' : usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const count = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString('en-US');
const percent = (share: number) => (share >= 0.995 ? '100%' : share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`);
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
/** The four kinds of cost side by side, what each came to, and what reading from the cache saved. */
function SpendSplit(props: { t: Totals }) {
  return (
    <View class="flex-row flex-wrap gap-x-(--space-6) gap-y-(--space-3)" testID="usage-spend">
      {COLUMNS.map((c) => (
        <Figure label={tr(`usage.spend.${c}`)} value={money(props.t.spend[c])} testID={`usage-spend-${c}`} />
      ))}
      <Figure label={tr('usage.cache_saved')} value={money(props.t.cacheSaved)} testID="usage-cache-saved" />
      {props.t.spend.unsplit ? <Figure label={tr('usage.spend.unsplit')} value={money(props.t.spend.unsplit)} /> : null}
    </View>
  );
}

/** Every service and model: its calls, and per kind of token how many and what they cost. */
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
      {props.r.models.map((m) => {
        const split = m.spend.unsplit < m.cost || m.cost === 0;
        return (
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
              <View class="w-18 items-end">
                <Text class={`${SMALL} tabular-nums text-foreground`}>{count(m[c])}</Text>
                <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{m.unpriced === m.calls || !split ? '—' : money(m.spend[c])}</Text>
              </View>
            ))}
            <Text class={`w-20 text-right ${MEDIUM} tabular-nums font-medium ${m.unpriced ? 'text-muted-foreground' : 'text-foreground'}`}>
              {m.unpriced === m.calls ? tr('usage.no_price') : money(m.cost)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** How tall a project's share bar is. */
const SHARE_BAR = 8;
/** How many projects the list shows before it is opened in full (more show while it is filtered). */
const RECENT_ROWS = 5;
/** The key of a project in a choice: calls outside any project have none of their own. */
const NONE = '\u0000none';
const keyOf = (p: ProjectRow) => p.project ?? NONE;
const nameOf = (p: ProjectRow) => p.project ?? tr('usage.no_project');
const day = (at: string) => {
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const picked = signal<string | null>(null);
const projectQuery = signal('');
const allProjects = signal(false);

/** One project: what it cost, and a bar of the models it used by their share of its tokens, coloured as in the chart. */
function ProjectDetail(props: { r: UsageReport; p: ProjectRow }) {
  const p = () => props.p;
  return (
    <View class="min-w-72 flex-1 gap-(--space-2)" testID={`usage-project-${p().project ?? 'none'}`}>
      <View class="min-h-10 flex-row items-center gap-(--space-3)">
        <Icon name="folder" size={20} tone="muted-foreground" />
        <View class="flex-1">
          <Text class={`${MEDIUM} truncate font-medium ${p().project ? 'text-foreground' : 'text-muted-foreground'}`}>{nameOf(p())}</Text>
          <Text class={`${SMALL} tabular-nums text-muted-foreground`}>
            {tr('usage.project_line', { calls: p().calls, tokens: count(p().input + p().cacheRead + p().cacheWrite + p().output), models: p().models.length })}
          </Text>
        </View>
        <Text
          class={`${MEDIUM} tabular-nums font-medium ${p().unpriced === p().calls ? 'text-muted-foreground' : 'text-foreground'}`}
          testID="usage-project-cost"
        >
          {p().unpriced === p().calls ? tr('usage.no_price') : money(p().cost)}
        </Text>
      </View>
      <View class="flex-row gap-(--space-1) overflow-hidden rounded-(--radius-full) bg-surface-container-low" style={{ height: SHARE_BAR }}>
        {p().models.map((m) => (m.share ? <View class={`h-full ${fillOf(props.r, m.model)}`} style={{ flex: m.share }} /> : null))}
      </View>
      <View class="gap-(--space-1)">
        {p().models.map((m) => (
          <View class="min-h-8 flex-row items-center gap-(--space-2)" testID={`usage-project-model-${m.model}`}>
            <View class={`h-3 w-3 rounded-(--radius-full) ${fillOf(props.r, m.model)}`} />
            <BrandIcon brand={brandOf({ model: m.model, provider: m.provider })} size={16} />
            <Text class={`flex-1 ${SMALL} truncate text-foreground`}>{m.model}</Text>
            <Text class={`w-16 text-right ${SMALL} tabular-nums text-muted-foreground`}>{count(m.tokens)}</Text>
            <Text class={`w-12 text-right ${SMALL} tabular-nums font-medium text-foreground`}>{percent(m.share)}</Text>
            <Text class={`w-18 text-right ${SMALL} tabular-nums text-muted-foreground`}>{m.unpriced === m.calls ? '—' : money(m.cost)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** The projects, most recently used first: a list that filters as one types (the latest few, or all of them), and the
 * chosen one's cost and models beside it. The combo box in the card's corner picks any project by name. */
function Projects(props: { r: UsageReport }) {
  const chosen = () => props.r.projects.find((p) => keyOf(p) === picked()) ?? props.r.projects[0]!;
  const matching = () => {
    const q = projectQuery().trim().toLowerCase();
    return q ? props.r.projects.filter((p) => nameOf(p).toLowerCase().includes(q)) : props.r.projects;
  };
  // the latest few, and the chosen one when it is older than them
  const rows = () => {
    if (allProjects() || projectQuery().trim()) return matching();
    const recent = matching().slice(0, RECENT_ROWS);
    return recent.includes(chosen()) ? recent : [...recent, chosen()];
  };
  return (
    <View class="flex-row flex-wrap items-start gap-(--space-5)" testID="usage-projects">
      <View class="w-64 gap-(--space-2)">
        <TextField
          value={projectQuery()}
          onChange={projectQuery.set}
          label={tr('usage.project_filter')}
          placeholder={tr('usage.project_filter')}
          icon="search"
          testID="usage-project-filter"
        />
        <Text class={`${LABEL} px-(--space-2) tabular-nums text-muted-foreground`}>
          {projectQuery().trim() ? tr('usage.project_matches', { n: matching().length }) : tr('usage.project_recent')}
        </Text>
        <View class="gap-(--space-1)" testID="usage-project-list">
          {rows().map((p) => (
            <Press
              onPress={() => picked.set(keyOf(p))}
              selected={keyOf(p) === keyOf(chosen())}
              accessibilityLabel={nameOf(p)}
              class="min-h-12 flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-1) hover:bg-accent selected:bg-secondary-container"
              testID={`usage-project-row-${p.project ?? 'none'}`}
            >
              <View class="flex-1">
                <Text class={`${MEDIUM} truncate ${p.project ? 'text-foreground' : 'text-muted-foreground'}`}>{nameOf(p)}</Text>
                <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{tr('usage.project_last', { day: day(p.last), calls: p.calls })}</Text>
              </View>
              <Text class={`${SMALL} tabular-nums font-medium text-foreground`}>{p.unpriced === p.calls ? '—' : money(p.cost)}</Text>
            </Press>
          ))}
          {!rows().length ? <Text class={`${SMALL} px-(--space-3) py-(--space-2) text-muted-foreground`}>{tr('usage.project_none')}</Text> : null}
        </View>
        {!projectQuery().trim() && props.r.projects.length > RECENT_ROWS ? (
          <Button
            variant="text"
            size="sm"
            label={allProjects() ? tr('usage.project_fewer') : tr('usage.project_all', { n: props.r.projects.length })}
            onPress={() => allProjects.set(!allProjects())}
            testID="usage-project-all"
          />
        ) : null}
      </View>
      <ProjectDetail r={props.r} p={chosen()} />
    </View>
  );
}

/** The combo box in the By project card's corner: any project by name, most recently used first. */
function ProjectPicker(props: { r: UsageReport }) {
  return (
    <View class="w-64">
      <Combo
        items={props.r.projects.map((p) => ({ value: keyOf(p), title: nameOf(p), detail: tr('usage.project_last', { day: day(p.last), calls: p.calls }) }))}
        value={picked() ?? (props.r.projects[0] ? keyOf(props.r.projects[0]) : null)}
        onChange={(v) => {
          picked.set(v);
          projectQuery.set('');
        }}
        label={tr('usage.project_pick')}
        placeholder={tr('usage.project_pick')}
        empty={tr('usage.project_none')}
        testID="usage-project-pick"
      />
    </View>
  );
}

/** The official prices, read only: what costs a call whose service reports no cost, and how every cost splits by kind. */
function Prices() {
  // a model used in the period with no price comes first: its calls count only what its service reported
  const rows = (): PriceRow[] => {
    const known = priceList()?.prices ?? [];
    const missing = (report()?.models ?? [])
      .filter((m) => !m.price && !known.some((p) => p.model === m.model))
      .map((m) => ({ model: m.model, input: 0, output: 0, source: 'built-in' as const, note: tr('usage.price_missing'), unset: true }));
    return [...missing, ...known];
  };
  return (
    <View class="gap-(--space-1)" testID="usage-prices">
      <View class="h-8 flex-row items-center gap-(--space-2)">
        <Text class={`flex-1 ${LABEL} text-muted-foreground`}>{tr('usage.model')}</Text>
        {COLUMNS.map((c) => (
          <Text class={`w-18 text-right ${LABEL} text-muted-foreground`}>{tr(`usage.kind.${c}`)}</Text>
        ))}
      </View>
      {rows().map((p) => (
        <View class="min-h-12 flex-row items-center gap-(--space-2)" testID={`price-${p.model}`}>
          <View class="flex-1 flex-row items-center gap-(--space-3)">
            <BrandIcon brand={brandOf({ model: p.model })} size={20} />
            <View class="flex-1">
              <Text class={`${MEDIUM} truncate text-foreground`}>{p.model}</Text>
              {p.note ? <Text class={`${SMALL} text-muted-foreground`}>{p.note}</Text> : null}
            </View>
            {p.source === 'mine' ? <Chip label={tr('usage.price_mine')} tone="primary" size="sm" /> : null}
          </View>
          {COLUMNS.map((c) => (
            <Text class={`w-18 text-right ${SMALL} tabular-nums text-foreground`}>
              {perMillion(p.unset ? undefined : (p[c] ?? (c === 'output' ? undefined : p.input)))}
            </Text>
          ))}
        </View>
      ))}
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
          <Text class={`w-20 text-right ${SMALL} tabular-nums font-medium text-foreground`}>
            {c.cost === null ? '—' : `${c.costSource === 'price' ? '≈' : ''}${money(c.cost)}`}
          </Text>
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
            {r()!.totals.calls ? <SpendSplit t={r()!.totals} /> : null}
            {r()!.totals.calls ? (
              <Text class={`${SMALL} text-muted-foreground`}>
                {tr('usage.sources', { reported: r()!.totals.reported, priced: r()!.totals.calls - r()!.totals.reported - r()!.totals.unpriced })}
                {r()!.totals.unpriced ? tr('usage.unpriced', { n: r()!.totals.unpriced }) : ''}
              </Text>
            ) : null}
            {r()!.totals.calls ? <StackedChart r={r()!} /> : <Text class={`${MEDIUM} text-muted-foreground`}>{tr('usage.empty')}</Text>}
          </>
        ) : null}
      </Card>
      {r()?.models.length ? (
        <Card title={tr('usage.by_model')} body={tr('usage.by_model_body')}>
          <Models r={r()!} />
        </Card>
      ) : null}
      {r()?.projects?.length ? (
        <Card title={tr('usage.by_project')} body={tr('usage.by_project_body')} action={<ProjectPicker r={r()!} />} testID="usage-by-project">
          <Projects r={r()!} />
        </Card>
      ) : null}
      <Card title={tr('usage.prices')} body={tr('usage.prices_body', { date: priceList()?.asOf ?? '' })}>
        <Prices />
      </Card>
      {r()?.recent.length ? (
        <Card title={tr('usage.recent')} body={tr('usage.recent_body')}>
          <Recent r={r()!} />
        </Card>
      ) : null}
    </>
  );
}
