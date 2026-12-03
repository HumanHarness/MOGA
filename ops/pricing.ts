// What a model costs (FR10): US dollars per million tokens of each kind. A call's cost is what its service reported
// when it reports one (usage.ts); these prices cost the rest and split every cost by kind. The built-in table is each
// maker's official list price; `set_price` can override one (a negotiated rate, a new model) in the MOGA home
// (pricing.json), never in a project, but nobody has to enter prices for the page to work.
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** US dollars per million tokens. `input` is input that was not read from or written to the cache. */
export type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number };
export type PriceEntry = Price & { model: string; source: 'built-in' | 'mine'; note?: string };

/** As listed by each maker in December 2026 (DeepSeek at its peak-hour rate; off-peak is half). */
export const PRICES_AS_OF = '2026-12';
const BUILT_IN: Record<string, Price & { note?: string }> = {
  'deepseek-v4.1-flash': { input: 0.3, cacheRead: 0.006, output: 1.2, note: 'peak; off-peak is half' },
  'deepseek-chat': { input: 0.14, cacheRead: 0.0028, output: 0.28 },
  'deepseek-reasoner': { input: 0.14, cacheRead: 0.0028, output: 0.28 },
  'claude-opus-5-5': { input: 4, cacheRead: 0.2, cacheWrite: 5, output: 20 },
  'claude-sonnet-5-5': { input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 },
  'claude-haiku-5-5': { input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5, note: 'prompts up to 100K' },
  'gpt-5.5': { input: 5, cacheRead: 0.5, output: 30 },
  'gemini-3-pro': { input: 2, output: 12 },
  'kimi-k3': { input: 3, cacheRead: 0.3, output: 15 },
  'glm-5.1': { input: 1.4, cacheRead: 0.26, output: 4.4 },
};

const file = () => path.join(home(), 'pricing.json');
function mine(): Record<string, Price> {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, Price>;
  } catch {
    return {};
  }
}

/** A model id as the table keys it: without a provider's prefix (openrouter's "deepseek/…"), a context tag ("[1m]") or case. */
export const modelKey = (model: string) =>
  model
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/^.*\//, '')
    .trim();

/** Every price: the person's own first, then the built-in ones they did not override. */
export function prices(): PriceEntry[] {
  const own = mine();
  return [
    ...Object.entries(own).map(([model, p]) => ({ model, ...p, source: 'mine' as const })),
    ...Object.entries(BUILT_IN)
      .filter(([m]) => !own[m])
      .map(([model, p]) => ({ model, ...p, source: 'built-in' as const })),
  ].sort((a, b) => a.model.localeCompare(b.model));
}

/** The price of a model: its own entry, else the longest entry its id starts with ("claude-opus-5-5-20261001"). */
export function priceOf(model: string): PriceEntry | undefined {
  const k = modelKey(model);
  const all = prices();
  return all.find((p) => p.model === k) ?? all.filter((p) => k.startsWith(p.model)).sort((a, b) => b.model.length - a.model.length)[0];
}

/** Set a model's price, or with `remove` go back to the built-in one (or none). */
export function setPrice(model: string, p: Price | null): PriceEntry | null {
  const k = modelKey(model);
  if (!k) throw new Error('name a model');
  const own = mine();
  if (p) {
    for (const [name, v] of Object.entries(p)) if (v !== undefined && !(Number.isFinite(v) && v >= 0)) throw new Error(`${name} must be a price of 0 or more`);
    own[k] = {
      input: p.input,
      output: p.output,
      ...(p.cacheRead !== undefined ? { cacheRead: p.cacheRead } : {}),
      ...(p.cacheWrite !== undefined ? { cacheWrite: p.cacheWrite } : {}),
    };
  } else delete own[k];
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(own, null, 2) + '\n');
  return priceOf(k) ?? null;
}

/** Tokens of each kind at a price, in US dollars. Cache reads and writes without a price of their own cost as input. */
export function costOf(t: { input: number; output: number; cacheRead: number; cacheWrite: number }, p: Price): number {
  return (t.input * p.input + t.output * p.output + t.cacheRead * (p.cacheRead ?? p.input) + t.cacheWrite * (p.cacheWrite ?? p.input)) / 1e6;
}
