// What a pointed moment, note or element mention gives the agent on a TSX composition (agent/tsx-pointed.ts POINT_STYLE),
// measured live (issue #1749): small edits the person makes by pointing at the timeline ("this grows too slowly"), each
// in a fresh copy of examples/tobs converted to TSX and a fresh conversation, with the newest DeepSeek on OpenCode Go.
// teaser.tsx is 13.4k characters, so <composition-now> carries its first 227 lines and an element past them is not in
// the prompt unless the pointer brings it.
//   node scripts/agent-pointed-ab.ts [reps=2] [arms=all,picked,none,repeat]     (OPENCODE_GO_API_KEY; behind a proxy
//   NODE_USE_ENV_PROXY=1)   BENCH_TASKS=grow,url  only those;  BENCH_TIMEOUT=300  seconds a turn may take
// Arms are styles: all (every listed element brings its lines), picked (only the elements picked), none (only the
// file, lines and times), repeat (picked, and lines the index already carries are given again). BENCH_STYLE='{"others":10}'
// overrides any field on every arm, for hill climbing one change at a time.
// Writes out/bench/agent-pointed-ab.json: per turn done, why not, seconds, requests, tool calls (reads named), tokens.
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
import { createContext, type Context } from '../ops/context.ts';
import { priceOf } from '../ops/pricing.ts';
import { isKeys, readComposition, type Placed, type Read } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const REPS = Number(process.argv[2]) || 2;
const ARMS = (process.argv[3] || 'all,picked,none,repeat').split(',');
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 300) * 1000;
const OUT = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-pointed-ab.json'));
const OVERRIDE = JSON.parse(process.env.BENCH_STYLE || '{}') as Partial<PointStyle>;
const BASE = { ...POINT_STYLE };
const STYLES: Record<string, Partial<PointStyle>> = {
  all: { source: 'all' },
  picked: { source: 'picked' },
  none: { source: 'none' },
  repeat: { source: 'picked', dedupe: false },
};

// ---------------------------------------------------------------- reading the result
const el = (r: Read, id: string) => {
  const p = r.all.find((x) => x.id === id);
  if (!p) throw new Error(`no ${id}`);
  return p;
};
const keys = (p: Placed, k: string) => (isKeys(p.attrs[k]) ? (p.attrs[k] as { at: number; value: unknown }[]) : []);
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
/** Every other element as it was: what the person did not point at stays. */
const others = (doc: Read, was: Read, changed: string[]) => {
  const moved = was.all
    .filter((w) => !changed.includes(w.id))
    .filter((w) => {
      const n = doc.all.find((x) => x.id === w.id && x.tag === w.tag && x.parent === w.parent);
      return !n || JSON.stringify(n.attrs) !== JSON.stringify(w.attrs);
    });
  return moved.length ? `also changed ${[...new Set(moved.map((m) => m.id))].join(', ')}` : true;
};

type Task = {
  id: string;
  text: string;
  quotes?: Quote[];
  refs?: Ref[];
  /** a note to leave first, quoted by its id */
  note?: { t: number; to?: number; element?: string; text: string };
  done: (doc: Read, was: Read) => string | true;
};
const C = 'teaser';
const TASKS: Task[] = [
  {
    id: 'grow',
    text: '这条横线长出来太慢了，快一倍。',
    quotes: [{ kind: 'moment', composition: C, t: 0.3, layers: ['kicker'] }],
    done: (doc, was) => {
      const k = keys(el(doc, 'kicker'), 'w');
      const first = k[0];
      const last = k.at(-1);
      if (!first || !last || k.length !== 2) return `w keys ${JSON.stringify(k)}`;
      if (!near(first.at, 0.1667, 0.02) || last.value !== 220) return `w keys ${JSON.stringify(k)}`;
      if (!near(last.at - first.at, 0.181, 0.03)) return `grows over ${(last.at - first.at).toFixed(3)} s`;
      return others(doc, was, ['kicker']);
    },
  },
  {
    id: 'bigger',
    text: '这一段标题和副标题都太小了，字号各放大到 1.25 倍左右。',
    quotes: [{ kind: 'moment', composition: C, t: 1, to: 2 }],
    done: (doc, was) => {
      const h = Number(el(doc, 'headline').attrs.size);
      const s = Number(el(doc, 'sub').attrs.size);
      if (!(h >= 130 && h <= 150) || !(s >= 37 && s <= 43)) return `sizes ${h}, ${s}`;
      return others(doc, was, ['headline', 'sub']);
    },
  },
  {
    id: 'note',
    text: '处理一下这条批注。',
    note: { t: 1, element: 'intro/intro-look/intro-frame/intro-world/sub', text: '副标题颜色换成 primary' },
    done: (doc, was) => {
      const c = el(doc, 'sub').attrs.color;
      return c === '{md.sys.color.primary}' ? others(doc, was, ['sub']) : `color ${c}`;
    },
  },
  {
    id: 'pop',
    text: '按钮弹出来再慢一点，整个弹出用 1 秒。',
    quotes: [{ kind: 'moment', composition: C, t: 6.4, layers: ['cta'] }],
    done: (doc, was) => {
      const k = keys(el(doc, 'cta'), 'scale');
      const from = k.find((x) => x.value === 0);
      const to = k.find((x) => x.value === 1);
      if (!from || !to) return `scale keys ${JSON.stringify(k)}`;
      if (!near(to.at - from.at, 1, 0.05) || !near(from.at, 0.5, 0.05)) return `pops ${from.at}–${to.at}`;
      return others(doc, was, ['cta']);
    },
  },
  {
    id: 'url',
    text: '网址字号改成 40，再往下移 20 像素。',
    quotes: [{ kind: 'moment', composition: C, t: 9.8, layers: ['url'] }],
    done: (doc, was) => {
      const u = el(doc, 'url').attrs;
      return u.size === 40 && u.y === 660 ? others(doc, was, ['url']) : `size ${u.size}, y ${u.y}`;
    },
  },
  {
    id: 'mention',
    text: '把这句改成「一句话，组一支团队」。',
    refs: [{ kind: 'layer', id: 'ask', composition: C }],
    done: (doc, was) => {
      const t = el(doc, 'ask').attrs.text;
      return t === '一句话，组一支团队' ? others(doc, was, ['ask']) : `text ${t}`;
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
let answers: { tool: string; ok: boolean }[] = [];
let prompt = '';
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  prompt ||= i.prompt;
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const r = await tools.call(name, input);
      answers.push({ tool: name === 'run' ? `run:${(input as { name?: string })?.name}` : name, ok: r.ok });
      return r;
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, measured, i, (e) => {
    if (e.kind === 'usage')
      requests.push({ input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, cached: e.usage.cacheRead, output: e.usage.output ?? 0 });
    on(e);
  });
};

/** Tools that only read what the pointer could have said. */
const READS = /^(read_tsx|read_item|get_composition|timeline|elements_at|element_params|look|still|search|lookup|Read)$/;
const price = priceOf(DEEPSEEK.model);
const fixture = path.join(os.tmpdir(), 'moga-pointed-ab-fixture');
if (!fs.existsSync(path.join(fixture, 'compositions', `${C}.tsx`))) {
  fs.rmSync(fixture, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'examples/tobs'), fixture, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  await registry.run('convert_project', {}, createContext(fixture));
}
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pointed-ab-'));
  fs.cpSync(fixture, dir, { recursive: true });
  return { dir, ctx: createContext(dir) as Context };
};

const report: Record<string, unknown>[] = [];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
for (let rep = 0; rep < REPS; rep++)
  for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
    for (const arm of ARMS) {
      Object.assign(POINT_STYLE, BASE, STYLES[arm] ?? {}, OVERRIDE);
      const { dir, ctx } = fresh();
      const was = await readComposition(dir, C);
      const quotes = [...(task.quotes ?? [])];
      if (task.note) {
        const n = (await registry.run('add_note', { composition: C, ...task.note }, ctx)) as { id: string };
        quotes.push({ kind: 'note', composition: C, id: n.id });
      }
      const chats = new Chats(new Project(dir), REPO);
      const chat = chats.create({ engine: 'deepseek' }, C);
      requests = [];
      answers = [];
      prompt = '';
      const t0 = Date.now();
      const timer = setTimeout(() => chats.stop(chat.id), TIMEOUT);
      let reply: { status?: string; error?: string; text?: string };
      try {
        ({ reply } = await chats.send({ chat: chat.id, text: task.text, quotes, ...(task.refs ? { refs: task.refs } : {}) }));
      } catch (e) {
        reply = { status: 'error', error: e instanceof Error ? e.message : String(e) };
      }
      clearTimeout(timer);
      const s = Math.round((Date.now() - t0) / 100) / 10;
      let done: string | true;
      try {
        done = task.done(await readComposition(dir, C), was);
      } catch (e) {
        done = `check threw: ${e instanceof Error ? e.message : e}`;
      }
      const input = requests.reduce((a, r) => a + r.input, 0);
      const cached = requests.reduce((a, r) => a + r.cached, 0);
      const output = requests.reduce((a, r) => a + r.output, 0);
      const cost = price ? ((input - cached) * price.input + cached * (price.cacheRead ?? price.input) + output * price.output) / 1e6 : null;
      const tools = answers.map((a) => a.tool + (a.ok ? '' : '!'));
      const reads = answers.filter((a) => READS.test(a.tool.replace(/^run:/, ''))).length;
      report.push({
        rep,
        task: task.id,
        arm,
        style: { ...POINT_STYLE },
        done: done === true,
        why: done === true ? undefined : done,
        s,
        requests: requests.length,
        firstInput: requests[0]?.input,
        reads,
        tools,
        input,
        cached,
        output,
        cost,
        status: reply.status,
        error: reply.error,
        reply: reply.text,
      });
      if (rep === 0) fs.writeFileSync(OUT.replace(/\.json$/, `-${task.id}-${arm}.prompt.txt`), prompt);
      console.log(
        `${String(rep).padEnd(2)} ${task.id.padEnd(8)} ${arm.padEnd(7)} ${done === true ? 'done    ' : 'NOT DONE'} ${String(s).padStart(6)}s ${String(requests.length).padStart(3)} req ${String(requests[0]?.input ?? 0).padStart(6)} first ${String(input).padStart(7)} in ${String(reads)} reads  ${tools.join(' ')}${done === true ? '' : '  — ' + done}`,
      );
      fs.writeFileSync(OUT, JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      fs.rmSync(dir, { recursive: true, force: true });
    }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
console.log('\ntask     arm      done  sec   req  first-in  input  reads  $');
for (const task of [...TASKS.map((t) => t.id), null])
  for (const arm of ARMS) {
    const rs = report.filter((r) => (task === null || r.task === task) && r.arm === arm) as {
      done: boolean;
      s: number;
      requests: number;
      firstInput?: number;
      input: number;
      reads: number;
      cost: number | null;
    }[];
    if (!rs.length) continue;
    console.log(
      `${(task ?? 'ALL').padEnd(8)} ${arm.padEnd(7)} ${rs.filter((r) => r.done).length}/${rs.length}  ${mean(rs.map((r) => r.s))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.requests))
        .toFixed(1)
        .padStart(4)}  ${Math.round(mean(rs.map((r) => r.firstInput ?? 0)))
        .toString()
        .padStart(7)}  ${Math.round(mean(rs.map((r) => r.input)))
        .toString()
        .padStart(6)}  ${mean(rs.map((r) => r.reads))
        .toFixed(1)
        .padStart(4)}  ${mean(rs.map((r) => r.cost ?? 0)).toFixed(4)}`,
    );
  }
process.exit(0);
