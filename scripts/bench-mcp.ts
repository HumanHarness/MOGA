// What an outside agent pays to use MOGA over MCP, measured live (DP8): each task is a fresh copy of examples/tobs and
// a fresh conversation with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), given the tools MCP lists,
// file tools of its own, and the server's instructions in its system prompt, as a client such as Claude Code puts them.
// Per task: done (the reply or the project afterwards shows it), model requests, tool calls, input tokens (cached
// apart), output tokens, cost at the model's list price and seconds. Run it on two commits to compare (A/B).
//   pnpm bench:mcp [tasks.json] [--runs 2] [--only 3,5]   writes out/bench/mcp.json (behind a proxy: NODE_USE_ENV_PROXY=1)
// tasks.json is a list of { text, reply?: regex source, doc?: a Check or a list of them, before?: [{ name, arguments }] }
// (before: tool calls made first, as earlier changes the task is about).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.ts';
import { createContext, type Context } from '../ops/context.ts';
import { DEEPSEEK, type TurnInput } from '../agent/engines.ts';
import { fileTools } from '../agent/files.ts';
import { modelKey, prices } from '../ops/pricing.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from '../test/helpers.ts';
import { plain, readComposition } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
/** One attribute of an element as the composition says it once the agent is done; `x` and `y` are the middle of the
 * element as drawn at `t`. `file`: the element is in this file of the composition. `changed`: any of its attributes. */
type Check = {
  composition: string;
  element: string;
  file?: string;
  prop?: string;
  t?: number;
  is?: unknown;
  not?: unknown;
  min?: number;
  max?: number;
  changed?: true;
};
type Call = { name: string; arguments: Record<string, unknown> };
/** after: a tool call made once the agent is done, whose answer must match the regex source in `match`. */
type Task = { text: string; reply?: string; doc?: Check | Check[]; before?: Call[]; after?: Call & { match: string } };
const EDIT_HEADLINE = {
  name: 'edit_elements',
  arguments: { composition: 'teaser/intro-frame', elements: [{ element: 'headline', props: { size: 140 } }], message: '标题字号改成 140' },
};
const EDIT_LABEL2 = {
  name: 'edit_elements',
  arguments: {
    composition: 'teaser/team-frame',
    elements: [{ element: 'label2', props: { color: '{md.sys.color.primary}' } }],
    message: 'label2 换成主色',
  },
};
const TASKS: Task[] = [
  { text: '项目里有哪些合成？', reply: 'teaser' },
  { text: '主色 primary 这个颜色 token 现在的值是多少？', reply: '#4e5e8c' },
  { text: '有哪些入场（enter）类的动效预设可以用？', reply: 'fade' },
  { text: '项目里有哪些组件可以用？', reply: 'button|按钮' },
  { text: '找一下跟卡片有关的素材', reply: 'cardLabel' },
  { text: '项目里有哪些技能（skill）？', reply: 'component' },
  { text: '有哪些设计特征可以衡量颜色？', reply: 'chroma' },
  { text: '把 teaser 开头的标题 headline 字号改成 140', doc: { composition: 'teaser', element: 'headline', prop: 'size', is: 140 } },
  {
    text: 'teaser 里 cta 按钮出现得太突然了，换一个更柔和的入场预设',
    doc: { composition: 'teaser', element: 'cta', changed: true },
  },
  {
    text: '把 teaser 里 card2 的颜色换成主色 primary 的 token',
    doc: { composition: 'teaser', element: 'box', file: 'compositions/teaser/card2.tsx', prop: 'fill', is: '{md.sys.color.primary}' },
  },
  { text: 'teaser 第二幕的 label2 在画面的什么位置？', reply: '中|center|middle' },
  {
    text: '把 teaser 第二幕的 card3 移到画面右上角',
    doc: [
      { composition: 'teaser', element: 'card3', prop: 'x', t: 4.5, min: 1280 },
      { composition: 'teaser', element: 'card3', prop: 'y', t: 4.5, max: 360 },
    ],
  },
  {
    text: 'teaser 第二幕的三张卡片 card1、card2、card3 顶边对齐到画面最上方',
    doc: ['card1', 'card2', 'card3'].map((element) => ({ composition: 'teaser', element, prop: 'y', t: 4.5, min: 240, max: 280 })),
  },
  {
    text: '把 teaser 第二幕的三张卡片 card1、card2、card3 水平等距排开，卡片之间留 40 像素，card1 不动',
    doc: [
      { composition: 'teaser', element: 'card1', prop: 'x', t: 4.5, min: 477, max: 483 },
      { composition: 'teaser', element: 'card2', prop: 'x', t: 4.5, min: 937, max: 943 },
      { composition: 'teaser', element: 'card3', prop: 'x', t: 4.5, min: 1397, max: 1403 },
    ],
  },
  {
    text: '刚才对 teaser 的那次改动具体改了什么？',
    reply: '140',
    before: [EDIT_HEADLINE],
  },
  {
    text: 'teaser 的标题 headline 在改成 140 之前，字号是多少？',
    reply: '112|display-large',
    before: [EDIT_HEADLINE, EDIT_LABEL2],
  },
  {
    text: '有哪些 agent 做的改动还没人看过？分别改了什么？',
    reply: '140|headline|字号|fontSize',
    before: [EDIT_HEADLINE],
  },
  {
    text: '把 teaser 恢复到改标题字号之前的版本',
    doc: { composition: 'teaser', element: 'headline', prop: 'size', not: 140 },
    before: [EDIT_HEADLINE, EDIT_LABEL2],
  },
  {
    text: '在 teaser 第 9 秒的 logo 上留一条批注：logo 太小了',
    after: { name: 'search', arguments: { kind: 'note', composition: 'teaser' }, match: 'logo 太小' },
  },
  {
    text: 'teaser 里说 logo 太小的那条批注我已经改好了，帮我标记为已解决',
    before: [{ name: 'add_note', arguments: { composition: 'teaser', t: 9.2, element: 'logo', text: 'logo 太小了' } }],
    after: { name: 'search', arguments: { kind: 'note', composition: 'teaser' }, match: 'resolved' },
  },
  {
    text: '建一个叫「片头」的文件夹，把 teaser 放进去',
    after: { name: 'search', arguments: { kind: 'composition', folder: '片头' }, match: 'teaser' },
  },
];

const { values: flags, positionals } = parseArgs({ allowPositionals: true, options: { runs: { type: 'string', default: '1' }, only: { type: 'string' } } });
const tasks: Task[] = positionals[0] ? JSON.parse(fs.readFileSync(positionals[0], 'utf8')) : TASKS;
const picked = flags.only ? flags.only.split(',').map((n) => tasks[Number(n) - 1]!) : tasks;
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const price = prices().find((p) => p.model === modelKey(DEEPSEEK.model)) ?? { input: 0, cacheRead: 0, output: 0 };

/** The attributes a check reads: the element's own, in the file it names or anywhere in the composition. */
async function attrsOf(dir: string, k: Check): Promise<Record<string, unknown> | undefined> {
  const read = await readComposition(dir, k.composition);
  if (!k.file) return read.all.find((e) => e.id === k.element)?.attrs;
  const find = (els: TsxEl[]): TsxEl | undefined => {
    for (const e of els) {
      const hit = e.id === k.element ? e : find(e.children);
      if (hit) return hit;
    }
  };
  const el = find(read.files[k.file]?.root ?? []);
  return el && Object.fromEntries(Object.entries(el.attrs).map(([n, v]) => [n, plain(v)]));
}
/** The middle of an element as drawn at the check's time. */
async function middleOf(ctx: Context, k: Check): Promise<number | undefined> {
  const at = (await registry.run('layers_at', { composition: k.composition, t: k.t }, ctx)) as { elements: { element: string; center: [number, number] }[] };
  return at.elements.find((e) => e.element.split('/').at(-1) === k.element)?.center[k.prop === 'x' ? 0 : 1];
}
/** Equal as data; a number and its text (140, "140") count as the same. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b) || (typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b));

async function post(body: unknown) {
  for (let k = 0; ; k++) {
    const r = await fetch(`${DEEPSEEK.url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-opencode-session': 'moga-bench-mcp' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    }).catch(() => null);
    if (r?.ok) return (await r.json()) as any;
    if (k >= 6) throw new Error(`model request failed: ${r?.status} ${await r?.text()}`);
    await new Promise((ok) => setTimeout(ok, 5_000 * 2 ** Math.min(k, 3)));
  }
}

async function run(task: Task) {
  const dir = tmpProject();
  const ctx = createContext(dir);
  const { server } = createMcpServer(ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'bench-mcp', version: '0' });
  await client.connect(b);
  for (const b of task.before ?? []) {
    await registry.run(b.name, b.arguments, { ...ctx, by: { chat: 'earlier', message: 'earlier' } });
  }
  const checks = [task.doc ?? []].flat();
  const was = await Promise.all(checks.map((k) => attrsOf(dir, k)));
  const { tools } = await client.listTools();
  // the client edits the project's files with tools of its own, as Claude Code does
  const files = fileTools({ projectDir: dir } as TurnInput);
  const own = await files.list();
  const functions = [...tools, ...own].map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  const messages: any[] = [
    {
      role: 'system',
      content: `You are an agent connected to MOGA, a motion-graphics tool, over MCP, working on the project "Tobs" (already open). Use the tools to answer or to make the change, in few steps, then reply to the person in their language in a line or two.${client.getInstructions() ? '\n\n' + client.getInstructions() : ''}`,
    },
    { role: 'user', content: task.text },
  ];
  const t0 = Date.now();
  let requests = 0,
    input = 0,
    cached = 0,
    output = 0,
    reply = '';
  const calls: string[] = [];
  const trace: { name: string; args: unknown; error?: string }[] = [];
  for (let step = 0; step < 12; step++) {
    const r = await post({ model: DEEPSEEK.model, messages, tools: functions, temperature: 0 });
    requests++;
    const u = r.usage ?? {};
    const hit = u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0;
    input += u.prompt_tokens ?? 0;
    cached += hit;
    output += u.completion_tokens ?? 0;
    const m = r.choices[0].message;
    messages.push({ role: 'assistant', content: m.content ?? '', ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}) });
    if (!m.tool_calls?.length) {
      reply = m.content ?? '';
      break;
    }
    for (const c of m.tool_calls) {
      calls.push(c.function.name);
      let args = {};
      try {
        args = JSON.parse(c.function.arguments || '{}');
      } catch {}
      if (own.some((t) => t.name === c.function.name)) {
        const { ok, text } = await files.call(c.function.name, args);
        trace.push({ name: c.function.name, args, ...(ok ? {} : { error: text.slice(0, 300) }) });
        messages.push({ role: 'tool', tool_call_id: c.id, content: (ok ? '' : 'Error: ') + text.slice(0, 20_000) });
        continue;
      }
      const res: any = await client
        .callTool({ name: c.function.name, arguments: args })
        .catch((e: Error) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
      trace.push({ name: c.function.name, args, ...(res.isError ? { error: String(res.content?.[0]?.text).slice(0, 300) } : {}) });
      const text = (res.content ?? []).map((x: any) => (x.type === 'text' ? x.text : `[${x.type}]`)).join('\n');
      messages.push({ role: 'tool', tool_call_id: c.id, content: (res.isError ? 'Error: ' : '') + text.slice(0, 20_000) });
    }
  }
  const s = (Date.now() - t0) / 1000;
  let done: boolean | undefined;
  if (task.reply) done = new RegExp(task.reply, 'i').test(reply);
  if (task.doc) {
    done = true;
    for (const [n, k] of checks.entries()) {
      const attrs = await attrsOf(dir, k);
      const v = k.t === undefined ? attrs?.[k.prop ?? ''] : await middleOf(ctx, k);
      done &&=
        !!attrs &&
        (!k.changed || !same(attrs, was[n])) &&
        (k.is === undefined || same(v, k.is)) &&
        (k.not === undefined || !same(v, k.not)) &&
        (k.min === undefined || Number(v) >= k.min) &&
        (k.max === undefined || Number(v) <= k.max);
    }
  }
  if (task.after) {
    const r: any = await client.callTool({ name: task.after.name, arguments: task.after.arguments });
    done = (done ?? true) && !r.isError && new RegExp(task.after.match, 'i').test((r.content ?? []).map((x: any) => x.text ?? '').join('\n'));
  }
  await client.close();
  await ctx.renderer.close();
  fs.rmSync(dir, { recursive: true, force: true });
  const cost = ((input - cached) * price.input + cached * (price.cacheRead ?? price.input) + output * price.output) / 1e6;
  return { text: task.text, done, requests, calls, input, cached, output, cost, s, tools: tools.length, reply, trace };
}

const report: Awaited<ReturnType<typeof run>>[] = [];
for (let k = 0; k < Number(flags.runs); k++)
  for (const t of picked) {
    const r = await run(t);
    report.push(r);
    console.log(
      `${t.text.slice(0, 22).padEnd(24)} ${r.done ? 'done' : 'NOT DONE'}  ${r.requests} req  ${r.calls.length} calls (${r.calls.join(' ')})  ${r.input} in (${r.cached} cached)  ${r.output} out  $${r.cost.toFixed(4)}  ${r.s.toFixed(1)}s`,
    );
  }
const sum = (f: (r: (typeof report)[number]) => number) => report.reduce((a, r) => a + f(r), 0);
const n = report.length;
const total = {
  tools: report[0]?.tools,
  done: `${report.filter((r) => r.done).length}/${n}`,
  requests: sum((r) => r.requests) / n,
  calls: sum((r) => r.calls.length) / n,
  input: Math.round(sum((r) => r.input) / n),
  output: Math.round(sum((r) => r.output) / n),
  cost: sum((r) => r.cost) / n,
  s: sum((r) => r.s) / n,
};
console.log('mean per task', JSON.stringify(total));
const out = path.join(REPO, 'out/bench/mcp.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, total, tasks: report }, null, 2));
process.exit(0);
