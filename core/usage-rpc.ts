// 用量 in Settings: what the agents' model calls used and cost over a period, and the prices that cost them. The inputs
// the operation registry and the Studio's Hono client share, and what each answers (copies of ops/usage.ts and
// ops/pricing.ts; test/cloud-renders-rpc.types.ts keeps them the same).

/** ops/usage.ts's PERIODS: today by hour, 7d and 4w by day, 12w by week. */
export const PERIODS = ['today', '7d', '4w', '12w'] as const;
export type Period = (typeof PERIODS)[number];

export const usageInputs = {
  usage: {
    type: 'object',
    properties: {
      period: { enum: PERIODS, default: '7d' },
      by: { enum: ['model', 'provider'], default: 'model' },
      recent: { type: 'integer', minimum: 0, maximum: 200, default: 20, description: 'How many of the latest calls to list' },
      project: { type: 'string', description: "Only this project's calls (its name, as projects lists it)" },
    },
  },
  list_prices: { type: 'object', properties: {} },
} as const;

/** US dollars per million tokens. */
export type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number };
export type PriceEntry = Price & { model: string; source: 'built-in' | 'mine'; note?: string };
type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };
export type Totals = Tokens & {
  calls: number;
  cost: number;
  /** The cost split by kind; `unsplit` is reported cost of a model with no price to split it by. */
  spend: Tokens & { unsplit: number };
  cacheSaved: number;
  reported: number;
  unpriced: number;
};
export type UsageRecord = {
  provider: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  reported?: number;
  billing: 'key' | 'subscription';
  at: string;
  engine: string;
  purpose: 'chat' | 'judge';
  project?: string;
  chat?: string;
};
export type ProjectUsage = Totals & {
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
  models: (Totals & { provider: string; model: string; billing: 'key' | 'subscription'; price: Price | null })[];
  projects: ProjectUsage[];
  recent: (UsageRecord & { cost: number | null; costSource: 'reported' | 'price' | 'none' })[];
};

export type UsageResults = {
  usage: UsageReport;
  list_prices: { asOf: string; prices: PriceEntry[] };
};
