// What the agents' model calls used and cost (FR10). Every call a conversation makes to a model is one line
// in the MOGA home (usage.jsonl): when, which engine, service and model, its tokens by kind (input, cache read, cache
// write, output) and the cost the service reported, when it reports one. Money is worked out when it is read: the
// reported cost first, else the model's official price (pricing.ts); either way it is split by kind, so what the cache
// cost (and saved) is known. A reported cost is split in the proportions the model's price gives its kinds.
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { costOf, priceOf, type Price } from './pricing.ts';

/** One model call's tokens. `input` leaves out the input read from or written to the cache. */
export type Usage = {
  provider: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Output spent thinking (already counted in `output`). */
  reasoning?: number;
  /** US dollars, when the service says what the call cost (on a plan, what it would cost at list price). */
  reported?: number;
  /** Set when the service says the call was covered by a plan (OpenCode Go), not charged per call. */
  billing?: 'key' | 'subscription';
};
export type UsageRecord = Usage & {
  at: string;
  engine: string;
  /** judge: a model review of a composition, which MOGA no longer has; kept so earlier calls still read. */
  purpose: 'chat' | 'judge';
  /** A subscription (Claude Code, Codex) is not charged per call: its cost is what the same tokens would cost on a key. */
  billing: 'key' | 'subscription';
  project?: string;
  chat?: string;
};

const file = () => path.join(home(), 'usage.jsonl');
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

export function recordUsage(r: Omit<UsageRecord, 'at'> & { at?: string }) {
  if (!r.input && !r.output && !r.cacheRead && !r.cacheWrite) return;
  try {
    fs.mkdirSync(home(), { recursive: true });
    fs.appendFileSync(file(), JSON.stringify({ at: new Date().toISOString(), ...r }) + '\n');
  } catch {
    // a full disk must not fail the turn that spent the tokens
  }
}

export function readUsage(): UsageRecord[] {
  let raw = '';
  try {
    raw = fs.readFileSync(file(), 'utf8');
  } catch {
    return [];
  }
  return raw.split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line) as UsageRecord] : [];
    } catch {
      return [];
    }
  });
}

/** The `usage` of an OpenAI-compatible chat completion, whichever service sent it: DeepSeek's cache hit and miss counts,
 * OpenAI's cached prompt tokens, Anthropic's cache reads and writes, OpenRouter's cost. */
export function fromCompletion(provider: string, model: string, usage: unknown): Usage | null {
  const u = rec(usage);
  if (!Object.keys(u).length) return null;
  const details = rec(u.prompt_tokens_details);
  const prompt = n(u.prompt_tokens ?? u.input_tokens);
  const cacheRead = n(u.prompt_cache_hit_tokens ?? details.cached_tokens ?? u.cache_read_input_tokens);
  const cacheWrite = n(details.cache_write_tokens ?? details.cache_creation_tokens ?? u.cache_creation_input_tokens);
  // DeepSeek counts the miss itself; OpenAI-style prompt_tokens include the cached part; Anthropic's input_tokens do not
  const input =
    u.prompt_cache_miss_tokens !== undefined
      ? n(u.prompt_cache_miss_tokens)
      : u.prompt_tokens !== undefined
        ? Math.max(0, prompt - cacheRead - cacheWrite)
        : prompt;
  const reasoning = n(rec(u.completion_tokens_details).reasoning_tokens);
  // OpenCode Go: `cost` is what the plan charged (0), `opencode.list_cost` what the call is worth at list price
  const oc = rec(u.opencode);
  const plan = typeof oc.list_cost === 'number' && oc.list_cost >= 0;
  const write = n(rec(oc.tokens).cache_write_5m) + n(rec(oc.tokens).cache_write_1h);
  return {
    provider,
    model,
    input: plan && write && !cacheWrite ? Math.max(0, input - write) : input,
    output: n(u.completion_tokens ?? u.output_tokens),
    cacheRead,
    cacheWrite: cacheWrite || write,
    ...(reasoning ? { reasoning } : {}),
    ...(plan ? { reported: oc.list_cost as number } : typeof u.cost === 'number' && u.cost >= 0 ? { reported: u.cost } : {}),
    ...(plan && oc.billing_source && oc.billing_source !== 'balance' ? { billing: 'subscription' as const } : {}),
  };
}

/** Claude Code's per-model usage at the end of a turn (`modelUsage` on its result). */
export function fromClaudeCode(modelUsage: unknown): Usage[] {
  return Object.entries(rec(modelUsage)).map(([model, raw]) => {
    const u = rec(raw);
    return {
      provider: 'anthropic',
      model,
      input: n(u.inputTokens),
      output: n(u.outputTokens),
      cacheRead: n(u.cacheReadInputTokens),
      cacheWrite: n(u.cacheCreationInputTokens),
      ...(typeof u.costUSD === 'number' ? { reported: u.costUSD } : {}),
    };
  });
}

/** One response's tokens as Codex reports them (`tokenUsage.last`): its input includes the cached part. */
export function fromCodex(model: string, last: unknown): Usage | null {
  const u = rec(last);
  if (!Object.keys(u).length) return null;
  const cacheRead = n(u.cachedInputTokens);
  const reasoning = n(u.reasoningOutputTokens);
  return {
    provider: 'openai',
    model,
    input: Math.max(0, n(u.inputTokens) - cacheRead),
    output: n(u.outputTokens),
    cacheRead,
    cacheWrite: 0,
    ...(reasoning ? { reasoning } : {}),
  };
}

// ---------------------------------------------------------------- the person's own time

// Beside the model calls, a line per stretch of the person's time (activity.jsonl), read back by ops/activity.ts for
// the start screen: editing (a project window in front and in use; the Studio sends it every few minutes) and
// conversing with an agent (a turn, from the message sent to the reply done).
export type ActivityKind = 'edit' | 'chat';
export type ActivityRecord = { at: string; kind: ActivityKind; seconds: number; project?: string };

const activityFile = () => path.join(home(), 'activity.jsonl');
/** A stretch longer than this is not one sitting (a turn left waiting overnight on a question). */
const MAX_SECONDS = 4 * 3600;

export function recordActivity(r: { kind: ActivityKind; seconds: number; project?: string; at?: string }) {
  const seconds = Math.min(MAX_SECONDS, Math.round(r.seconds));
  if (!(seconds > 0)) return { recorded: false };
  try {
    fs.mkdirSync(home(), { recursive: true });
    const line: ActivityRecord = { at: r.at ?? new Date().toISOString(), kind: r.kind, seconds, ...(r.project ? { project: r.project } : {}) };
    fs.appendFileSync(activityFile(), JSON.stringify(line) + '\n');
    return { recorded: true };
  } catch {
    // a full disk must not fail what was being timed
    return { recorded: false };
  }
}

export function readActivity(): ActivityRecord[] {
  let raw = '';
  try {
    raw = fs.readFileSync(activityFile(), 'utf8');
  } catch {
    return [];
  }
  return raw.split('\n').flatMap((line) => {
    try {
      const r = line ? (JSON.parse(line) as ActivityRecord) : null;
      return r && (r.kind === 'edit' || r.kind === 'chat') && r.seconds > 0 ? [r] : [];
    } catch {
      return [];
    }
  });
}

/** A reply's totals with how long its turn took, which also goes to the activity log as time conversing. */
export function timeTurn(u: ReplyUsage = {}, at: string, project?: string): ReplyUsage {
  const ms = Date.now() - Date.parse(at);
  recordActivity({ kind: 'chat', seconds: ms / 1000, project });
  return { ...u, ms };
}

// ---------------------------------------------------------------- reading it back

export type Period = 'today' | '7d' | '4w' | '12w';
export const PERIODS: Period[] = ['today', '7d', '4w', '12w'];
type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };
/** US dollars by kind of token. */
export type Spend = Tokens;
export type Totals = Tokens & {
  calls: number;
  cost: number;
  /** The cost split by kind; `unsplit` is reported cost of a model with no price to split it by. */
  spend: Spend & { unsplit: number };
  /** What reading from the cache saved against paying full input price for those tokens. */
  cacheSaved: number;
  /** Calls whose cost the service reported (the rest are costed at the official price). */
  reported: number;
  /** Calls with neither a reported cost nor a price: not in the cost. */
  unpriced: number;
};
const zero = (): Totals => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  calls: 0,
  cost: 0,
  spend: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, unsplit: 0 },
  cacheSaved: 0,
  reported: 0,
  unpriced: 0,
});

export type RecordCost = { cost: number; source: 'reported' | 'price' | 'none'; spend: Spend | null; cacheSaved: number };
/** What a record cost: what the service reported, else at its model's official price; split by kind where a price allows. */
export function costOfRecord(r: Usage): RecordCost {
  const p = priceOf(r.model);
  const byKind = p
    ? {
        input: (r.input * p.input) / 1e6,
        output: (r.output * p.output) / 1e6,
        cacheRead: (r.cacheRead * (p.cacheRead ?? p.input)) / 1e6,
        cacheWrite: (r.cacheWrite * (p.cacheWrite ?? p.input)) / 1e6,
      }
    : null;
  const atPrice = p ? costOf(r, p) : 0;
  if (r.reported !== undefined) {
    // the service's own number is the cost; the price only says how it divides
    const k = byKind && atPrice > 0 ? r.reported / atPrice : 0;
    const spend =
      byKind && k ? { input: byKind.input * k, output: byKind.output * k, cacheRead: byKind.cacheRead * k, cacheWrite: byKind.cacheWrite * k } : null;
    const saved = p && k ? ((r.cacheRead * (p.input - (p.cacheRead ?? p.input))) / 1e6) * k : 0;
    return { cost: r.reported, source: 'reported', spend, cacheSaved: saved };
  }
  if (p && byKind) return { cost: atPrice, source: 'price', spend: byKind, cacheSaved: (r.cacheRead * (p.input - (p.cacheRead ?? p.input))) / 1e6 };
  return { cost: 0, source: 'none', spend: null, cacheSaved: 0 };
}
/** A reply's totals with one more model call: its tokens in (the cache's too) and out, and its cost as the usage page
 * counts it (`price` once any call was worked out at the official price); once a call has no price, no cost. */
export type ReplyUsage = { input?: number; output?: number; ms?: number; cost?: number; costSource?: 'reported' | 'price' };
export function addToReply(u: ReplyUsage = {}, r: Usage): ReplyUsage {
  const paid = costOfRecord(r);
  const first = u.input === undefined && u.output === undefined;
  const known = paid.source !== 'none' && (first || u.cost !== undefined);
  const { cost: _cost, costSource: _source, ...rest } = u;
  return {
    ...rest,
    input: (u.input ?? 0) + r.input + r.cacheRead + r.cacheWrite,
    output: (u.output ?? 0) + r.output,
    ...(known
      ? { cost: (u.cost ?? 0) + paid.cost, costSource: paid.source === 'price' || u.costSource === 'price' ? ('price' as const) : ('reported' as const) }
      : {}),
  };
}
/** What some conversations cost so far, from the usage ledger: in US dollars, as the usage page counts it (what the
 * service reported, else at the official price), with how many calls had no price (left out of it) and whether any
 * ran on a subscription (its cost is what the same tokens would cost on a key). */
export type ChatCost = { cost: number; calls: number; unpriced: number; atPrice: boolean; subscription: boolean };
export function chatCost(chats: Iterable<string>, project?: string, records: UsageRecord[] = readUsage()): Record<string, ChatCost> {
  const out: Record<string, ChatCost> = {};
  for (const id of chats) out[id] = { cost: 0, calls: 0, unpriced: 0, atPrice: false, subscription: false };
  for (const r of records) {
    const t = r.chat ? out[r.chat] : undefined;
    if (!t || (project && r.project && r.project !== project)) continue;
    const c = costOfRecord(r);
    t.calls++;
    if (c.source === 'none') t.unpriced++;
    else t.cost += c.cost;
    if (c.source === 'price') t.atPrice = true;
    if (r.billing === 'subscription') t.subscription = true;
  }
  return out;
}
const add = (t: Totals, r: Usage) => {
  const c = costOfRecord(r);
  t.input += r.input;
  t.output += r.output;
  t.cacheRead += r.cacheRead;
  t.cacheWrite += r.cacheWrite;
  t.calls++;
  t.cost += c.cost;
  t.cacheSaved += c.cacheSaved;
  if (c.spend) for (const k of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) t.spend[k] += c.spend[k];
  else t.spend.unsplit += c.cost;
  if (c.source === 'reported') t.reported++;
  if (c.source === 'none') t.unpriced++;
};

const pad = (x: number) => String(x).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The buckets of a period, oldest first, in local time: hours of today, days of a week or four, weeks of twelve. */
function buckets(period: Period, now: Date): { key: string; label: string; from: number; to: number }[] {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'today')
    return Array.from({ length: 24 }, (_, h) => {
      const from = new Date(midnight);
      from.setHours(h);
      const to = new Date(midnight);
      to.setHours(h + 1);
      return { key: `${dayOf(midnight)}T${pad(h)}`, label: `${pad(h)}:00`, from: +from, to: +to };
    });
  const days = period === '7d' ? 7 : 28;
  if (period !== '12w')
    return Array.from({ length: days }, (_, k) => {
      const from = new Date(midnight);
      from.setDate(from.getDate() - (days - 1 - k));
      const to = new Date(from);
      to.setDate(to.getDate() + 1);
      return { key: dayOf(from), label: `${from.getMonth() + 1}/${from.getDate()}`, from: +from, to: +to };
    });
  return Array.from({ length: 12 }, (_, k) => {
    const to = new Date(midnight);
    to.setDate(to.getDate() + 1 - (11 - k) * 7);
    const from = new Date(to);
    from.setDate(from.getDate() - 7);
    return { key: dayOf(from), label: `${from.getMonth() + 1}/${from.getDate()}`, from: +from, to: +to };
  });
}

export type UsageReport = {
  period: Period;
  start: string;
  end: string;
  totals: Totals;
  /** What the stacked chart shows: one bar per bucket, a segment per series (a model, or a service). */
  series: string[];
  buckets: { key: string; label: string; parts: Record<string, { cost: number; tokens: number }> }[];
  models: (Totals & { provider: string; model: string; billing: UsageRecord['billing']; price: Price | null })[];
  /** Each project's calls and cost, and the models it used with each one's share of the project's tokens. `project` is
   * null for calls made outside any project. */
  projects: ProjectUsage[];
  recent: (UsageRecord & { cost: number | null; costSource: RecordCost['source'] })[];
};
const SERIES = 6;
export type ProjectUsage = Totals & {
  project: string | null;
  /** When its latest call in the period was. */
  last: string;
  models: { provider: string; model: string; calls: number; tokens: number; cost: number; unpriced: number; share: number }[];
};
const tokensOf = (r: Tokens) => r.input + r.output + r.cacheRead + r.cacheWrite;

/** Each project's totals and its models, the most recently used first; a model's share is of the project's tokens. */
function byProject(all: UsageRecord[]): ProjectUsage[] {
  const projects = new Map<string | null, { t: Totals; last: string; models: Map<string, Totals & { provider: string; model: string }> }>();
  for (const r of all) {
    const key = r.project ?? null;
    const p = projects.get(key) ?? { t: zero(), last: r.at, models: new Map() };
    add(p.t, r);
    if (r.at > p.last) p.last = r.at;
    const k = `${r.provider}\n${r.model}`;
    const m = p.models.get(k) ?? { ...zero(), provider: r.provider, model: r.model };
    add(m, r);
    p.models.set(k, m);
    projects.set(key, p);
  }
  return [...projects.entries()]
    .map(([project, p]) => {
      const tokens = tokensOf(p.t);
      return {
        ...p.t,
        project,
        last: p.last,
        models: [...p.models.values()]
          .map((m) => ({
            provider: m.provider,
            model: m.model,
            calls: m.calls,
            tokens: tokensOf(m),
            cost: m.cost,
            unpriced: m.unpriced,
            share: tokens ? tokensOf(m) / tokens : 0,
          }))
          .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost),
      };
    })
    .sort((a, b) => b.last.localeCompare(a.last) || b.cost - a.cost);
}

/** A period's usage: totals, a stacked bar per bucket by model (or service), every model's tokens and cost, each project's
 * cost and models, the latest calls; with `project`, only that project's calls. */
export function usageReport(i: { period?: Period; by?: 'model' | 'provider'; recent?: number; project?: string; now?: Date } = {}): UsageReport {
  const period = i.period ?? '7d';
  const now = i.now ?? new Date();
  const bs = buckets(period, now);
  const from = bs[0]!.from,
    to = bs.at(-1)!.to;
  const all = readUsage()
    .filter((r) => {
      const t = Date.parse(r.at);
      return t >= from && t < to && (i.project === undefined || r.project === i.project);
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  const keyOf = (r: UsageRecord) => (i.by === 'provider' ? r.provider : r.model);
  const totals = zero();
  const models = new Map<string, UsageReport['models'][number]>();
  const bySeries = new Map<string, number>();
  for (const r of all) {
    add(totals, r);
    const k = `${r.provider}\n${r.model}`;
    const m = models.get(k) ?? { ...zero(), provider: r.provider, model: r.model, billing: r.billing, price: priceOf(r.model) ?? null };
    add(m, r);
    models.set(k, m);
    const c = costOfRecord(r).cost;
    bySeries.set(keyOf(r), (bySeries.get(keyOf(r)) ?? 0) + c + 1e-12 * (r.input + r.output + r.cacheRead + r.cacheWrite));
  }
  // the biggest few have a colour of their own; the rest share one
  const ranked = [...bySeries.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const series = ranked.length > SERIES ? [...ranked.slice(0, SERIES - 1), 'other'] : ranked;
  const seriesOf = (r: UsageRecord) => (series.includes(keyOf(r)) ? keyOf(r) : 'other');
  const out = bs.map((b) => ({ key: b.key, label: b.label, parts: {} as Record<string, { cost: number; tokens: number }> }));
  for (const r of all) {
    const t = Date.parse(r.at);
    const k = bs.findIndex((b) => t >= b.from && t < b.to);
    const p = (out[k]!.parts[seriesOf(r)] ??= { cost: 0, tokens: 0 });
    p.cost += costOfRecord(r).cost;
    p.tokens += r.input + r.output + r.cacheRead + r.cacheWrite;
  }
  return {
    period,
    start: dayOf(new Date(from)),
    end: dayOf(new Date(to - 1)),
    totals,
    series,
    buckets: out,
    models: [...models.values()].sort((a, b) => b.cost - a.cost || b.calls - a.calls),
    projects: byProject(all),
    recent: all
      .slice(-(i.recent ?? 20))
      .reverse()
      .map((r) => {
        const c = costOfRecord(r);
        return { ...r, cost: c.source === 'none' ? null : c.cost, costSource: c.source };
      }),
  };
}
