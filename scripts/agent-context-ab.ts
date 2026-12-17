// What a conversation is told of the composition the person is on (agent/composition-index.ts, POINT_STYLE.index),
// measured live over whole conversations (issue #1749): a few messages in one conversation that goes on from its cached
// prefix, as a person works, on several models of OpenCode Go, priced at each model's own input, cache-read and output
// rates. Arms:
//   whole    the open composition's source on the first message, then only what changed since the agent's last turn
//   outline  one line per element (id, label, lines, time) instead of the source
//   bare     only its file, size, length and line count: the agent reads what it needs
//   auto     bare on a message that quotes or mentions something, whole on one that points at nothing
//   <index>@header  that arm, with an @-mentioned composition's header alone instead of its source (issue #1791)
//   node scripts/agent-context-ab.ts [reps=2] [arms=whole,outline,bare,auto]   (OPENCODE_GO_API_KEY; NODE_USE_ENV_PROXY=1)
//   BENCH_MODELS=deepseek-v4.1-flash,deepseek-v4-pro,glm-5.3-flash   BENCH_TASKS=review,words   BENCH_TIMEOUT=300
//   BENCH_PROVIDER=openrouter (OPENROUTER_API_KEY) with OpenRouter's ids: deepseek/deepseek-v4.1-flash,deepseek/deepseek-v4-pro,z-ai/glm-5.3-flash
// Writes out/bench/agent-context-ab.json: per conversation done, why not, and per message seconds, requests, tool
// calls, input, cached and output tokens and its price.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats, type Quote } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { POINT_STYLE, type PointStyle } from '../agent/tsx-pointed.ts';
import type { Ref } from '../core/chat-ref.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { PROVIDERS } from '../agent/providers.ts';
import { isKeys, readComposition, type Placed, type Read } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const VIA = PROVIDERS.find((p) => p.id === (process.env.BENCH_PROVIDER || 'opencode-go'))!;
const key = process.env[VIA.env!];
if (!key) throw new Error(`set ${VIA.env}`);
const REPS = Number(process.argv[2]) || 2;
const ARMS = (process.argv[3] || 'whole,outline,bare,auto').split(',');
const MODELS = (
  process.env.BENCH_MODELS ||
  (VIA.id === 'openrouter' ? 'deepseek/deepseek-v4.1-flash,deepseek/deepseek-v4-pro,z-ai/glm-5.3-flash' : 'deepseek-v4.1-flash,deepseek-v4-pro,glm-5.3-flash')
).split(',');
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 300) * 1000;
const OUT = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-context-ab.json'));

// each model's list price, $ per million tokens, as the provider gives it
type Price = { input: number; read: number; output: number };
const PRICES: Record<string, Price> = {};
{
  const r = await fetch(`${VIA.url}/models`, { headers: { authorization: `Bearer ${key}` } });
  type Listed = {
    id: string;
    cost?: { text?: { input?: { price: number; cache?: { read?: number } }; output?: { price: number } } };
    pricing?: { prompt: string; completion: string; input_cache_read?: string };
  };
  for (const m of ((await r.json()) as { data: Listed[] }).data) {
    const c = m.cost?.text;
    if (c?.input && c.output) PRICES[m.id] = { input: c.input.price, read: c.input.cache?.read ?? c.input.price, output: c.output.price };
    // OpenRouter: $ per token
    const p = m.pricing;
    if (p) PRICES[m.id] = { input: +p.prompt * 1e6, read: +(p.input_cache_read ?? p.prompt) * 1e6, output: +p.completion * 1e6 };
  }
  for (const m of MODELS) if (!PRICES[m]) throw new Error(`no price for ${m}`);
}

// ---------------------------------------------------------------- reading the result
const el = (r: Read, id: string): Placed => {
  const p = r.all.find((x) => x.id === id);
  if (!p) throw new Error(`no ${id}`);
  return p;
};
const keys = (p: Placed, k: string) => (isKeys(p.attrs[k]) ? (p.attrs[k] as { at: number; value: unknown }[]) : []);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const SUB = 'intro/intro-look/intro-frame/intro-world/sub';

type Turn = { text: string; quotes?: Quote[]; refs?: Ref[]; note?: { t: number; element?: string; text: string } };
type Task = { id: string; turns: Turn[]; done: (r: { teaser: Read; slash: Read }) => string | true };
const miss = (...xs: (string | false)[]) => xs.filter(Boolean).join('; ') || true;
const TASKS: Task[] = [
  {
    // a review: each message points at something
    id: 'review',
    turns: [
      { text: '这条横线长出来太慢了，快一倍。', quotes: [{ kind: 'moment', composition: 'teaser', t: 0.3, layers: ['kicker'] }] },
      { text: '处理一下这条批注。', note: { t: 1, element: SUB, text: '副标题颜色换成 primary' } },
      { text: '字号改成 40。', refs: [{ kind: 'layer', id: 'url', composition: 'teaser' }] },
    ],
    done: ({ teaser }) => {
      const w = keys(el(teaser, 'kicker'), 'w');
      return miss(
        !(w.length === 2 && near(w[1]!.at - w[0]!.at, 0.181, 0.03)) && `kicker w ${JSON.stringify(w)}`,
        el(teaser, 'sub').attrs.color !== '{md.sys.color.primary}' && `sub color ${el(teaser, 'sub').attrs.color}`,
        el(teaser, 'url').attrs.size !== 40 && `url size ${el(teaser, 'url').attrs.size}`,
      );
    },
  },
  {
    // edits said in words, pointing at nothing
    id: 'words',
    turns: [{ text: '结尾的网址字号改成 40。' }, { text: '按钮上的字换成「立即开始」。' }, { text: '开场的副标题换成 primary 颜色。' }],
    done: ({ teaser }) =>
      miss(
        el(teaser, 'url').attrs.size !== 40 && `url size ${el(teaser, 'url').attrs.size}`,
        el(teaser, 'label').attrs.text !== '立即开始' && `label ${el(teaser, 'label').attrs.text}`,
        el(teaser, 'sub').attrs.color !== '{md.sys.color.primary}' && `sub color ${el(teaser, 'sub').attrs.color}`,
      ),
  },
  {
    // something new, then a change to it
    id: 'build',
    turns: [
      { text: '在片尾之前插入一段 2 秒的新段落：浅色背景，画面中间一行大字「现在就试试」。片尾往后顺延 2 秒。' },
      { text: '这段的大字换成 primary 颜色。' },
    ],
    done: ({ teaser }) => {
      const t = teaser.all.find((p) => p.tag === 'Text' && String(p.attrs.text ?? '').includes('现在就试试'));
      const end = el(teaser, 'endcard');
      return miss(
        !t && 'no 现在就试试',
        !!t && t.attrs.color !== '{md.sys.color.primary}' && `color ${t?.attrs.color}`,
        !near(end.start, 10, 0.1) && `endcard at ${end.start}`,
        !near(teaser.length, 12.667, 0.1) && `${teaser.length} s long`,
      );
    },
  },
  {
    // on one composition, about another in the library
    id: 'other',
    turns: [
      { text: '把这个合成里 chip 那一段的大标题改成「一句话，交给小队」。', refs: [{ kind: 'composition', id: 'teaser-slash' }] },
      { text: '再把它往下移 30 像素。' },
    ],
    done: ({ slash }) => {
      const a = el(slash, 'say').attrs;
      return miss(a.text !== '一句话，交给小队' && `text ${a.text}`, a.y !== 200 && `y ${a.y}`);
    },
  },
];

// ---------------------------------------------------------------- the model, measured
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
    const r = await realFetch(url, { ...init, signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(180_000)]) }).catch(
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
let tools: string[] = [];
ENGINES.deepseek.turn = (i, on) => {
  if (process.env.BENCH_CALLS) console.log('  prompt', i.prompt.slice(0, 600).replace(/\n/g, '\n  '), '…', i.prompt.slice(-300).replace(/\n/g, '\n  '));
  const all = desktopTools(i);
  const measured: Tools = {
    ...all,
    async call(name, input) {
      const r = await all.call(name, input);
      tools.push((name === 'run' ? `run:${(input as { name?: string })?.name}` : name) + (r.ok ? '' : '!'));
      if (process.env.BENCH_CALLS) console.log('  call', name, JSON.stringify(input).slice(0, 400), r.ok ? '' : `→ ${r.text.slice(0, 300)}`);
      return r;
    },
  };
  return apiTurn(
    { url: VIA.url, key, model: i.model ?? DEEPSEEK.model, provider: VIA.id, ...(VIA.headers ? { headers: VIA.headers } : {}) },
    measured,
    i,
    (e) => {
      if (e.kind === 'usage')
        requests.push({ input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, cached: e.usage.cacheRead, output: e.usage.output ?? 0 });
      on(e);
    },
  );
};

const fixture = path.join(os.tmpdir(), 'moga-pointed-ab-fixture');
if (!fs.existsSync(path.join(fixture, 'compositions', 'teaser-slash.tsx'))) {
  fs.rmSync(fixture, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'examples/tobs'), fixture, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  await registry.run('convert_project', {}, createContext(fixture));
}

const report: Record<string, any>[] = [];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
for (let rep = 0; rep < REPS; rep++)
  for (const model of MODELS)
    for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
      for (const arm of ARMS) {
        // an arm is an index style, with @header to give an @-mentioned composition its header alone (issue #1791)
        const [index, mention] = arm.split('@') as [typeof POINT_STYLE.index, string | undefined];
        POINT_STYLE.index = index;
        POINT_STYLE.mention = mention === 'header' ? 'header' : 'source';
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-context-ab-'));
        fs.cpSync(fixture, dir, { recursive: true });
        const ctx = createContext(dir);
        const chats = new Chats(new Project(dir), REPO);
        const chat = chats.create({ engine: 'deepseek', model }, 'teaser');
        const p = PRICES[model]!;
        const turns: Record<string, unknown>[] = [];
        for (const turn of task.turns) {
          const quotes = [...(turn.quotes ?? [])];
          if (turn.note) {
            const n = (await registry.run('add_note', { composition: 'teaser', ...turn.note }, ctx)) as { id: string };
            quotes.push({ kind: 'note', composition: 'teaser', id: n.id });
          }
          requests = [];
          tools = [];
          const t0 = Date.now();
          const timer = setTimeout(() => chats.stop(chat.id), TIMEOUT);
          let status: string | undefined;
          try {
            const { reply } = await chats.send({
              chat: chat.id,
              text: turn.text,
              model,
              ...(quotes.length ? { quotes } : {}),
              ...(turn.refs ? { refs: turn.refs } : {}),
            });
            status = reply.status === 'error' ? `error: ${(reply as { error?: string }).error ?? reply.text}` : reply.status;
          } catch (e) {
            status = `error: ${e instanceof Error ? e.message : e}`;
          }
          clearTimeout(timer);
          const input = requests.reduce((a, r) => a + r.input, 0);
          const cached = requests.reduce((a, r) => a + r.cached, 0);
          const output = requests.reduce((a, r) => a + r.output, 0);
          const cost = ((input - cached) * p.input + cached * p.read + output * p.output) / 1e6;
          turns.push({
            s: Math.round((Date.now() - t0) / 100) / 10,
            requests: requests.length,
            tools: [...tools],
            input,
            cached,
            output,
            cost,
            firstInput: requests[0]?.input,
            firstCached: requests[0]?.cached,
            status,
          });
        }
        let done: string | true;
        try {
          done = task.done({ teaser: await readComposition(dir, 'teaser'), slash: await readComposition(dir, 'teaser-slash') });
        } catch (e) {
          done = `check threw: ${e instanceof Error ? e.message : e}`;
        }
        const sum = (k: string) => turns.reduce((a, t) => a + (t[k] as number), 0);
        report.push({
          rep,
          model,
          task: task.id,
          arm,
          done: done === true,
          why: done === true ? undefined : done,
          s: sum('s'),
          requests: sum('requests'),
          input: sum('input'),
          cached: sum('cached'),
          output: sum('output'),
          cost: sum('cost'),
          turns,
        });
        console.log(
          `${rep} ${model.padEnd(20)} ${task.id.padEnd(7)} ${arm.padEnd(8)} ${done === true ? 'done    ' : 'NOT DONE'} ${sum('s').toFixed(0).padStart(4)}s ${String(sum('requests')).padStart(3)} req ${String(sum('input')).padStart(7)} in ${((sum('cached') / Math.max(1, sum('input'))) * 100).toFixed(0).padStart(3)}% cached $${sum('cost').toFixed(4)}  ${turns.map((t) => (t.tools as string[]).join(' ')).join(' | ')}${done === true ? '' : '  — ' + done}`,
        );
        fs.writeFileSync(OUT, JSON.stringify({ prices: PRICES, report }, null, 2));
        fs.rmSync(dir, { recursive: true, force: true });
      }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
console.log('\nmodel                task    arm      done  sec   req   input  cached  $');
for (const model of MODELS)
  for (const task of [...TASKS.map((t) => t.id), null])
    for (const arm of ARMS) {
      const rs = report.filter((r) => r.model === model && (task === null || r.task === task) && r.arm === arm);
      if (!rs.length) continue;
      console.log(
        `${model.padEnd(20)} ${(task ?? 'ALL').padEnd(7)} ${arm.padEnd(8)} ${rs.filter((r) => r.done).length}/${rs.length}  ${mean(rs.map((r) => r.s))
          .toFixed(0)
          .padStart(4)} ${mean(rs.map((r) => r.requests))
          .toFixed(1)
          .padStart(4)} ${Math.round(mean(rs.map((r) => r.input)))
          .toString()
          .padStart(
            7,
          )}  ${((mean(rs.map((r) => r.cached)) / Math.max(1, mean(rs.map((r) => r.input)))) * 100).toFixed(0).padStart(3)}%  ${mean(rs.map((r) => r.cost)).toFixed(4)}`,
      );
    }
process.exit(0);
