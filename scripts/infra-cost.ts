#!/usr/bin/env node
// What MOGA's Cloudflare account costs, from Cloudflare's own analytics, against a budget (design/infra-budget.json).
//   node scripts/infra-cost.ts [--days 7]   prints each day's usage per product and the month's estimated overage,
//                                           exits 1 when a day goes over its budget (a loop, a poll that grew)
//   node scripts/infra-cost.ts --surfaces   the Hub's and the web app's requests over the last --days, by surface and
//                                           route (hub/usage.ts, web/worker.ts routeOf): web app, desktop, CLI, agents
//   node scripts/infra-cost.ts --json       the same days as JSON lines ({ date, usage, scripts }), to keep and to set
//                                           against active people later (cost per person, pricing)
// Needs MOGA_CLOUDFLARE_API_TOKEN (Account Analytics read). The numbers are Cloudflare's sampled estimates, and the
// prices those of the Workers Paid plan (PRICES); the budget is what the product needs, lowered as it is made cheaper.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ACCOUNT = '332e72d480d7cb3e60ee671d3ca0cad0';

/** Workers Paid, per month: what is included and what each unit over it costs (developers.cloudflare.com, 2026-12). */
export const PRICES = {
  workerRequests: { included: 10e6, per: 0.3 / 1e6 },
  workerCpuMs: { included: 30e6, per: 0.02 / 1e6 },
  doRequests: { included: 1e6, per: 0.15 / 1e6 },
  d1RowsRead: { included: 25e9, per: 0.001 / 1e6 },
  d1RowsWritten: { included: 50e6, per: 1 / 1e6 },
  r2ClassA: { included: 1e6, per: 4.5 / 1e6 },
  r2ClassB: { included: 10e6, per: 0.36 / 1e6 },
} as const;
export type Usage = Record<keyof typeof PRICES, number>;
export type Budget = { perDay: Partial<Usage>; perScriptRequestsPerDay: Record<string, number> };

const R2_CLASS_A =
  /^(ListBuckets|PutBucket|ListObjects|PutObject|CopyObject|CompleteMultipartUpload|CreateMultipartUpload|UploadPart|UploadPartCopy|PutBucketEncryption|ListMultipartUploads|PutBucketCors|PutBucketLifecycleConfiguration|ListParts|LifecycleStorageTierTransition)$/;

/** The overage a month of this usage costs, in dollars, over the plan's $5. */
export function overage(month: Usage): number {
  return (Object.keys(PRICES) as (keyof Usage)[]).reduce((sum, k) => sum + Math.max(0, month[k] - PRICES[k].included) * PRICES[k].per, 0);
}

/** Every line over its budget, said so a person can act on it. */
export function overBudget(day: string, usage: Usage, scripts: Record<string, number>, b: Budget): string[] {
  const out: string[] = [];
  for (const [k, cap] of Object.entries(b.perDay))
    if (cap !== undefined && usage[k as keyof Usage] > cap) out.push(`${day} ${k}: ${fmt(usage[k as keyof Usage])} > budget ${fmt(cap)}`);
  for (const [s, n] of Object.entries(scripts)) {
    const cap = b.perScriptRequestsPerDay[s] ?? b.perScriptRequestsPerDay['*'];
    if (cap !== undefined && n > cap) out.push(`${day} ${s}: ${fmt(n)} requests > budget ${fmt(cap)}`);
  }
  return out;
}
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));

async function gql<T>(query: string): Promise<T> {
  const token = process.env.MOGA_CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('MOGA_CLOUDFLARE_API_TOKEN is not set');
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const j = (await r.json()) as { data?: T; errors?: { message: string }[] | null };
  if (j.errors?.length) throw new Error(j.errors.map((e) => e.message).join('; '));
  return j.data!;
}

type Row = { sum: Record<string, number>; dimensions: Record<string, string> };
export async function day(date: string): Promise<{ usage: Usage; scripts: Record<string, number> }> {
  const next = new Date(Date.parse(date) + 86400e3).toISOString().slice(0, 10);
  const t = `datetime_geq:"${date}T00:00:00Z",datetime_lt:"${next}T00:00:00Z"`;
  const d = await gql<{ viewer: { accounts: Record<string, Row[]>[] } }>(`{viewer{accounts(filter:{accountTag:"${ACCOUNT}"}){
    w:workersInvocationsAdaptive(limit:100,filter:{${t}}){sum{requests cpuTimeUs} dimensions{scriptName}}
    do:durableObjectsInvocationsAdaptiveGroups(limit:100,filter:{${t}}){sum{requests} dimensions{scriptName}}
    d1:d1AnalyticsAdaptiveGroups(limit:100,filter:{date_geq:"${date}",date_lt:"${next}"}){sum{rowsRead rowsWritten} dimensions{databaseId}}
    r2:r2OperationsAdaptiveGroups(limit:1000,filter:{${t}}){sum{requests} dimensions{actionType}}}}}`);
  const a = d.viewer.accounts[0]!;
  const sum = (rows: Row[], k: string, f: (r: Row) => boolean = () => true) => rows.filter(f).reduce((s, r) => s + (r.sum[k] ?? 0), 0);
  const scripts: Record<string, number> = {};
  for (const r of a.w!) scripts[r.dimensions.scriptName!] = (scripts[r.dimensions.scriptName!] ?? 0) + r.sum.requests!;
  return {
    scripts,
    usage: {
      workerRequests: sum(a.w!, 'requests'),
      workerCpuMs: sum(a.w!, 'cpuTimeUs') / 1000,
      doRequests: sum(a.do!, 'requests'),
      d1RowsRead: sum(a.d1!, 'rowsRead'),
      d1RowsWritten: sum(a.d1!, 'rowsWritten'),
      r2ClassA: sum(a.r2!, 'requests', (r) => R2_CLASS_A.test(r.dimensions.actionType!)),
      r2ClassB: sum(a.r2!, 'requests', (r) => !R2_CLASS_A.test(r.dimensions.actionType!)),
    },
  };
}

/** Requests by surface and route from the Workers Analytics Engine datasets the Hub and the web app write. */
export async function surfaces(days: number): Promise<{ dataset: string; surface: string; route: string; requests: number }[]> {
  const token = process.env.MOGA_CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error('MOGA_CLOUDFLARE_API_TOKEN is not set');
  const out: { dataset: string; surface: string; route: string; requests: number }[] = [];
  for (const dataset of ['moga_hub_usage', 'moga_web_usage']) {
    const sql = `SELECT blob1 AS surface, blob2 AS route, SUM(_sample_interval) AS requests FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${Math.round(days)}' DAY GROUP BY surface, route ORDER BY requests DESC LIMIT 100 FORMAT JSON`;
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/analytics_engine/sql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: sql,
    });
    if (!r.ok) throw new Error(`${dataset}: ${r.status} ${await r.text()}`);
    for (const row of ((await r.json()) as { data: { surface: string; route: string; requests: string | number }[] }).data)
      out.push({ dataset, surface: row.surface, route: row.route, requests: Number(row.requests) });
  }
  return out;
}

async function main() {
  const at = process.argv.indexOf('--days');
  const days = at > 0 ? Number(process.argv[at + 1]) : 7;
  const json = process.argv.includes('--json');
  if (process.argv.includes('--surfaces')) {
    for (const r of await surfaces(days))
      console.log(json ? JSON.stringify(r) : `${r.dataset.padEnd(15)} ${r.surface.padEnd(14)} ${r.route.padEnd(24)} ${fmt(r.requests)}`);
    return;
  }
  const budget = JSON.parse(fs.readFileSync(path.join(REPO, 'design/infra-budget.json'), 'utf8')) as Budget;
  const total = Object.fromEntries(Object.keys(PRICES).map((k) => [k, 0])) as Usage;
  const over: string[] = [];
  for (let k = days - 1; k >= 0; k--) {
    const date = new Date(Date.now() - k * 86400e3).toISOString().slice(0, 10);
    const { usage, scripts } = await day(date);
    if (json) {
      console.log(JSON.stringify({ date, usage, scripts }));
      continue;
    }
    for (const key of Object.keys(total) as (keyof Usage)[]) total[key] += usage[key];
    const top = Object.entries(scripts)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 4)
      .map(([s, n]) => `${s} ${fmt(n)}`)
      .join(', ');
    console.log(
      `${date}  workers ${fmt(usage.workerRequests)} (${top})  cpu ${fmt(usage.workerCpuMs)}ms  DO ${fmt(usage.doRequests)}  D1 r/w ${fmt(usage.d1RowsRead)}/${fmt(usage.d1RowsWritten)}  R2 A/B ${fmt(usage.r2ClassA)}/${fmt(usage.r2ClassB)}`,
    );
    // today is not over yet: it is held to its budget only once whole
    if (k > 0) over.push(...overBudget(date, usage, scripts, budget));
  }
  if (json) return;
  const month = Object.fromEntries(Object.entries(total).map(([k, v]) => [k, (v / days) * 30])) as Usage;
  console.log(`\nat this rate a month costs $5 + $${overage(month).toFixed(2)} over the plan`);
  for (const o of over) console.log(`✖ ${o}`);
  process.exitCode = over.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
