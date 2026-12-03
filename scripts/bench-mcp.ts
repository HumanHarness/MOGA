// What an outside agent pays to use MOGA over MCP, measured live (DP8): each task is a fresh copy of examples/tobs and
// a fresh conversation with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), given exactly the tools MCP lists
// and the server's instructions in its system prompt, as a client such as Claude Code puts them.
// Per task: done (the reply or the project afterwards shows it), model requests, tool calls, input tokens (cached
// apart), output tokens, cost at the model's list price and seconds. Run it on two commits to compare (A/B).
//   pnpm bench:mcp [tasks.json] [--runs 2] [--only 3,5]   writes out/bench/mcp.json (behind a proxy: NODE_USE_ENV_PROXY=1)
// tasks.json is a list of { text, reply?: regex source, doc?: { composition, element, prop, is?, not?, min?, max? }, before?: [{ name, arguments }] }
// (before: tool calls made first, as earlier changes the task is about).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.ts';
import { createContext } from '../ops/context.ts';
import { DEEPSEEK } from '../agent/engines.ts';
import { modelKey, prices } from '../ops/pricing.ts';

const REPO = path.resolve(import.meta.dirname, '..');
type Check = { composition: string; element: string; prop: string; is?: unknown; not?: unknown; min?: number; max?: number };
type Call = { name: string; arguments: Record<string, unknown> };
/** after: a tool call made once the agent is done, whose answer must match the regex source in `match`. */
type Task = { text: string; reply?: string; doc?: Check | Check[]; before?: Call[]; after?: Call & { match: string } };
const EDIT_HEADLINE = {
  name: 'edit_elements',
  arguments: { composition: 'teaser', elements: [{ element: 'headline', props: { fontSize: 140 } }], message: '标题字号改成 140', confidence: 'high' },
};
const EDIT_CARD2 = {
  name: 'edit_elements',
  arguments: {
    composition: 'teaser',
    elements: [{ element: 'card2', props: { fill: '{md.sys.color.primary}' } }],
    message: 'card2 换成主色',
    confidence: 'high',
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
  { text: '把 teaser 开头的标题 headline 字号改成 140', doc: { composition: 'teaser', element: 'headline', prop: 'fontSize', is: 140 } },
  {
    text: 'teaser 里 cta 按钮出现得太突然了，换一个更柔和的入场预设',
    doc: {
      composition: 'teaser',
      element: 'cta',
      prop: 'motion',
      not: [
        { use: 'pop', at: 0.5 },
        { use: 'press', at: 1.4 },
      ],
    },
  },
  { text: '把 teaser 里 card2 的颜色换成主色 primary 的 token', doc: { composition: 'teaser', element: 'card2', prop: 'fill', is: '{md.sys.color.primary}' } },
  { text: 'teaser 第二幕的 label2 在画面的什么位置？', reply: '中|center|middle' },
  {
    text: '把 teaser 第二幕的 card3 移到画面右上角',
    doc: [
      { composition: 'teaser', element: 'card3', prop: 'x', min: 1280 },
      { composition: 'teaser', element: 'card3', prop: 'y', max: 360 },
    ],
  },
  {
    text: 'teaser 第二幕的三张卡片 card1、card2、card3 顶边对齐到画面最上方',
    doc: ['card1', 'card2', 'card3'].map((element) => ({ composition: 'teaser', element, prop: 'y', min: 240, max: 280 })),
  },
  {
    text: '把 teaser 第二幕的三张卡片 card1、card2、card3 水平等距排开，卡片之间留 40 像素，card1 不动',
    doc: [
      { composition: 'teaser', element: 'card1', prop: 'x', min: 477, max: 483 },
      { composition: 'teaser', element: 'card2', prop: 'x', min: 937, max: 943 },
      { composition: 'teaser', element: 'card3', prop: 'x', min: 1397, max: 1403 },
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
    before: [EDIT_HEADLINE, EDIT_CARD2],
  },
  {
    text: '有哪些 agent 做的改动还没人看过？分别改了什么？',
    reply: '140|headline|字号|fontSize',
    before: [EDIT_HEADLINE],
  },
  {
    text: '把 teaser 恢复到改标题字号之前的版本',
    doc: { composition: 'teaser', element: 'headline', prop: 'fontSize', not: 140 },
    before: [EDIT_HEADLINE, EDIT_CARD2],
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

type El = { id: string; props?: Record<string, unknown>; motion?: unknown; elements?: El[] };
const find = (ls: El[], id: string): El | undefined => {
  for (const l of ls) {
    const hit = l.id === id ? l : find(l.elements || [], id);
    if (hit) return hit;
  }
};
const valueOf = (e: El | undefined, prop: string) => (prop === 'motion' ? e?.motion : e?.props?.[prop]);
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-mcp-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const ctx = createContext(dir);
  const { server } = createMcpServer(ctx);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'bench-mcp', version: '0' });
  await client.connect(b);
  for (const b of task.before ?? []) {
    const r: any = await client.callTool(b);
    if (r.isError) throw new Error(`before ${b.name}: ${r.content?.[0]?.text}`);
  }
  const { tools } = await client.listTools();
  const functions = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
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
    const ok = (k: Check) => {
      const d = ctx.project.get('compositions', k.composition) as unknown as { elements: El[] };
      const v = valueOf(find(d.elements, k.element), k.prop);
      return (
        (k.is === undefined || same(v, k.is)) &&
        (k.not === undefined || !same(v, k.not)) &&
        (k.min === undefined || Number(v) >= k.min) &&
        (k.max === undefined || Number(v) <= k.max)
      );
    };
    done = [task.doc].flat().every(ok);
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
