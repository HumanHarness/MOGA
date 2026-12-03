// A month of sample model calls in the MOGA home's usage ledger, for the usage page's pictures and tests (no model is
// called). Conversations on DeepSeek through OpenCode Go and on Claude Code, a few on Codex and OpenRouter, and one
// model with no price. OpenCode Go and OpenRouter report each call's cost (at list price, off-peak half for
// DeepSeek at night) as the services do; the rest are costed at the official prices.
//   MOGA_HOME=<dir> node scripts/usage-seed.ts   then serve with the same MOGA_HOME
import { recordUsage, type UsageRecord } from '../ops/usage.ts';
import { costOf, priceOf } from '../ops/pricing.ts';

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
type Kind = Pick<UsageRecord, 'engine' | 'provider' | 'model' | 'billing' | 'purpose'> & { share: number; size: number };
const KINDS: Kind[] = [
  { engine: 'api', provider: 'opencode-go', model: 'deepseek-v4.1-flash', billing: 'subscription', purpose: 'chat', share: 0.52, size: 1 },
  { engine: 'claude', provider: 'anthropic', model: 'claude-sonnet-5-5', billing: 'subscription', purpose: 'chat', share: 0.2, size: 1.4 },
  { engine: 'claude', provider: 'anthropic', model: 'claude-opus-5-5', billing: 'subscription', purpose: 'chat', share: 0.08, size: 1.6 },
  { engine: 'codex', provider: 'openai', model: 'gpt-5.5', billing: 'subscription', purpose: 'chat', share: 0.08, size: 1.2 },
  { engine: 'api', provider: 'openrouter', model: 'google/gemini-3-pro', billing: 'key', purpose: 'chat', share: 0.07, size: 0.8 },
  { engine: 'api', provider: 'opencode-go', model: 'qwen-4-max', billing: 'key', purpose: 'chat', share: 0.05, size: 0.7 },
];
const now = Date.now();
// many projects, a few busy and the rest touched now and then, so the usage page's project list has something to filter
const projects = [
  'Tobs 宣传片',
  'MOGA launch',
  '产品发布会开场',
  'Onboarding tour',
  '周报动画',
  'App Store preview',
  '品牌片 2027',
  'Conference talk',
  '教程：时间线',
];
for (let day = 27; day >= 0; day--) {
  // busier on weekdays, and lately
  const calls = between(6, 18) + (28 - day) / 2;
  for (let k = 0; k < calls; k++) {
    let pick = rand();
    const kind = KINDS.find((x) => (pick -= x.share) < 0) ?? KINDS[0]!;
    const at = new Date(now - day * 86400e3 - between(0, day === 0 ? 8 : 14) * 3600e3 - between(0, 3599) * 1e3);
    const prompt = between(8000, 60000) * kind.size;
    const cached = Math.round(prompt * (0.55 + rand() * 0.4));
    const write = kind.provider === 'anthropic' ? Math.round((prompt - cached) * 0.6) : 0;
    const { share: _s, size: _z, ...rest } = kind;
    const tokens = { input: Math.round(prompt - cached - write), cacheRead: cached, cacheWrite: write, output: Math.round(between(300, 4000) * kind.size) };
    const price = priceOf(kind.model);
    const offPeak = at.getUTCHours() >= 16 || at.getUTCHours() < 1;
    const reported =
      price && kind.provider === 'opencode-go'
        ? costOf(tokens, price) * (offPeak ? 0.5 : 1)
        : price && kind.provider === 'openrouter'
          ? costOf(tokens, price) * 1.05
          : undefined;
    recordUsage({
      ...rest,
      at: at.toISOString(),
      project: projects[Math.min(projects.length - 1, Math.floor(rand() ** 2 * projects.length))],
      ...tokens,
      ...(reported !== undefined ? { reported } : {}),
    });
  }
}
console.log('wrote sample usage to the MOGA home');
