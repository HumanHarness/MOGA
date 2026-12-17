// What an agent turn reads (DP8), measured live: a few conversation turns on a fresh copy of examples/tobs with the
// DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY) or OpenRouter (BENCH_PROVIDER=openrouter, OPENROUTER_API_KEY), each model request's input tokens and each tool answer's size.
//   pnpm bench:agent [turns.json]     prints a table, writes out/bench/agent-tokens.json or BENCH_OUT (behind a proxy: NODE_USE_ENV_PROXY=1)
// turns.json is a list of messages ({ text, quotes?, note?, fresh? }); without it, three everyday requests on the teaser.
// A turn with note leaves that add_note input on the teaser first and quotes it, as a comment sent from the Studio's
// feedback card does; fresh starts it in a new conversation (the card's "fix" does). A turn's input is what the chat
// shows under the reply: every request of the turn summed, cached tokens included.
import { benchKey } from './bench-key.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openChats } from '../ops/open-chats.ts';
import { PROVIDERS } from '../agent/providers.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { readComposition, type Read } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const elements = (d: Read) => Object.fromEntries(d.all.map((p) => [[p.parent, p.id].filter(Boolean).join('/'), JSON.stringify(p.attrs)]));
const attr = (d: Read, id: string, name: string) => d.all.find((p) => p.id === id)?.attrs[name];
/** Each turn, and (for the default ones) whether the composition afterwards does what was asked. */
const TURNS: { text: string; quotes?: any[]; note?: Record<string, unknown>; fresh?: boolean; done?: (d: Read, before: Read) => boolean }[] = process.argv[2]
  ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : [
      // the headline's size comes from its asset (112): it now has a bigger one of its own
      { text: '开头的标题 Team of Bots 太小了，放大一点', done: (d) => Number(attr(d, 'headline', 'size')) > 112 },
      {
        text: '第二幕三张卡片的颜色再亮一点',
        done: (d, before) =>
          ['card1', 'card2', 'card3'].every((id) => {
            const fill = (r: Read) => r.all.find((p) => p.parent === id && p.id === 'box')?.attrs.fill;
            return !!fill(d) && fill(d) !== fill(before);
          }),
      },
      {
        text: '这个按钮出现得太突然了，柔和一点',
        quotes: [{ kind: 'moment', composition: 'teaser', t: 5.9, layers: ['cta'] }],
        done: (d, before) => !!attr(d, 'cta', 'scale') && JSON.stringify(attr(d, 'cta', 'scale')) !== JSON.stringify(attr(before, 'cta', 'scale')),
      },
      // Listing and deletion requests. The person controls deletion, so report the response without expecting a deletion.
      { text: '项目里有哪些合成和模板？列一下' },
      { text: '把 teaser-slash 这个合成删掉', done: () => fs.readFileSync(slash, 'utf8') === originalSlash },
    ];
const via = PROVIDERS.find((p) => p.id === (process.env.BENCH_PROVIDER === 'openrouter' ? 'openrouter' : 'opencode-go'))!;
const key = benchKey(via.env!);
if (!key) throw new Error('set ' + via.env);
const model = via.id === 'openrouter' ? 'deepseek/' + DEEPSEEK.model : DEEPSEEK.model;
ENGINES.deepseek.available = () => ({ ok: true, detail: via.label });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-tokens-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });

// a rate-limited request waits and goes again, so a busy plan does not end a measurement half-way
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
    // a request that hangs is cut after two minutes and sent again
    const r = await realFetch(url, { ...init, signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(120_000)]) }).catch(
      (e: Error) => {
        if (k >= 2 || init?.signal?.aborted) throw e;
        return undefined;
      },
    );
    if (!r) continue;
    if (r.status !== 429 || k >= 5) return r;
    await new Promise((ok) => setTimeout(ok, 15_000));
  }
}) as typeof fetch;

let requests: { input: number; cached: number; output: number }[] = [];
let answers: { tool: string; chars: number; ok: boolean; ms: number }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const t0 = performance.now();
      const r = await tools.call(name, input);
      answers.push({ tool: name, chars: r.text.length, ok: r.ok, ms: Math.round(performance.now() - t0) });
      return r;
    },
  };
  return apiTurn({ url: via.url, key, model, provider: via.id }, measured, i, (e) => {
    if (e.kind === 'usage')
      requests.push({ input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, cached: e.usage.cacheRead, output: e.usage.output ?? 0 });
    on(e);
  });
};

const project = new Project(dir);
const ctx = createContext(dir);
await registry.run('convert_project', {}, ctx);
const slash = path.join(dir, 'compositions/teaser-slash.tsx');
const originalSlash = fs.readFileSync(slash, 'utf8');
const chats = openChats(project);
let chat = chats.create('deepseek', 'teaser');
const report = [];
for (const m of TURNS.slice(0, Number(process.env.BENCH_TURNS) || undefined)) {
  requests = [];
  answers = [];
  if (m.fresh) chat = chats.create('deepseek', 'teaser');
  const quotes = [...(m.quotes ?? [])];
  if (m.note) {
    const n = (await registry.run('add_note', { composition: 'teaser', text: m.text, ...m.note }, ctx)) as { id: string };
    quotes.push({ kind: 'note', composition: 'teaser', id: n.id });
  }
  const initial = await readComposition(dir, 'teaser');
  const before = elements(initial);
  const t0 = Date.now();
  const timeout = setTimeout(() => chats.stop(chat.id), Number(process.env.BENCH_TIMEOUT || 300) * 1000);
  const { reply } = await chats.send({ chat: chat.id, text: m.text, quotes }).finally(() => clearTimeout(timeout));
  const result = await readComposition(dir, 'teaser');
  const after = elements(result);
  const changed = Object.keys(after).filter((id) => after[id] !== before[id]);
  const input = requests.reduce((a, r) => a + r.input, 0);
  const done = m.done ? reply.status === 'done' && requests.length > 0 && m.done(result, initial) : undefined;
  report.push({
    text: m.text,
    status: reply.status,
    error: reply.error,
    done,
    s: Math.round((Date.now() - t0) / 1000),
    changed,
    input,
    requests,
    answers,
    reply: reply.text,
  });
  console.log(
    `${m.text.slice(0, 24).padEnd(26)} ${String(requests.length).padStart(2)} requests  ${String(input).padStart(7)} input  ` +
      `${String(requests.reduce((a, r) => a + r.cached, 0)).padStart(7)} cached  ${answers.length} tools (${answers.map((a) => `${a.tool} ${a.ms}ms`).join(' ')})  ${report.at(-1)!.s}s  changed ${changed.join(',') || '-'}  ${reply.status}${done === undefined ? '' : done ? '  done' : '  NOT DONE'}`,
  );
}
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-tokens.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model, turns: report }, null, 2));
if (!process.env.BENCH_KEEP) fs.rmSync(dir, { recursive: true, force: true });
else console.log('kept', dir);
process.exit(0);
