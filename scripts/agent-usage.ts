// "Where is X used" in a project, measured live (DP8): the questions a person asks to find every place a colour, a
// preset or an asset is used, on a copy of examples/tobs with no composition open, with the newest DeepSeek on
// OpenCode Go (OPENCODE_GO_API_KEY). Each reply is scored by how many of the elements that use it it names (the answer
// search kind element gives).
//   pnpm bench:usage [runs] [--web]     prints each question's calls, writes out/bench/agent-usage.json or BENCH_OUT
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, mcpTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { fileTools, joinTools } from '../agent/files.ts';
import { askTools } from '../agent/ask.ts';
import { WEB_NOTE, webTool } from '../agent/web-note.ts';
import { Project } from '../ops/project.ts';
import { searchElements } from '../ops/element-search.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
/** Each question, and what search kind element finds for it: the elements the reply should name. */
const ASKS: Record<string, string> = {
  找一下所有用到_primary_颜色的地方: 'primary',
  '哪些元素用了 pop 这个动效？': '/use: pop$/',
  '哪些地方用了 ctaButton 这个素材？': 'ctaButton',
  '哪些元素的颜色用的是 surface 这一类颜色？': 'surface',
};
const FIRST = Object.keys(ASKS).map((k) => k.replace(/_/g, ' '));
const wanted = (text: string) => ASKS[text.replace(/ /g, '_')] ?? ASKS[text];
const RUNS = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 1;
const WEB = process.argv.includes('--web');
const PROBES = /^(ls|find|grep|read|bash|look|timeline|snapshot|preview|get_composition|list_\w+)$|^search$/;

// a request that hangs is cut after two minutes and sent again; a rate-limited one waits and goes again
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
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

type Run = { calls: { tool: string; input: string }[]; input: number };
/** Each turn's calls and input tokens, by the project it runs in (turns run side by side). */
const runs = new Map<string, Run>();
ENGINES.deepseek.turn = (i, on) => {
  const m = runs.get(i.projectDir)!;
  // the web version's tools: MOGA's operations and the file tools over the project, no shell
  const base = joinTools(joinTools(mcpTools(i), fileTools(i)), askTools(i));
  const tools: Tools = {
    ...base,
    list: async () => (await base.list()).flatMap((t) => (!WEB ? [t] : ((s) => (s ? [{ ...t, inputSchema: s }] : []))(webTool(t.name, t.inputSchema)))),
    async call(name, a) {
      const n = name === 'run' && a && typeof a === 'object' ? String((a as { name?: string }).name ?? 'run') : name;
      m.calls.push({ tool: n, input: JSON.stringify(a ?? {}).slice(0, 160) });
      return base.call(name, a);
    },
  };
  const turn = WEB ? { ...i, system: i.system + WEB_NOTE } : i;
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, tools, turn, (e) => {
    if (e.kind === 'usage') m.input += e.usage.input + e.usage.cacheRead + e.usage.cacheWrite;
    on(e);
  });
};

/** One question in a fresh copy of the sample project; a question the agent asks is skipped, as a person may. */
async function first(text: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-usage-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes('/out') });
  const m: Run = { calls: [], input: 0 };
  runs.set(dir, m);
  const project = new Project(dir);
  const chats = new Chats(project, REPO);
  const chat = chats.create('deepseek');
  let asked = 0;
  const t0 = Date.now();
  // what the agent waits on (Chats keeps it by id until answered)
  const waiting = (chats as unknown as { asks: Map<string, { chat: string }> }).asks;
  const skip = setInterval(() => {
    for (const [id, q] of waiting)
      if (q.chat === chat.id) {
        asked++;
        chats.answer(chat.id, id, true);
      }
  }, 500);
  const { reply } = await chats
    .send({ chat: chat.id, text })
    .catch((e: Error) => ({ reply: { status: 'error', error: e.message, text: '' } as unknown as Awaited<ReturnType<typeof chats.send>>['reply'] }));
  clearInterval(skip);
  const ids = [...new Set(searchElements(project, wanted(text), { limit: 500 }).map((h) => h.id))];
  const named = ids.filter((id) => new RegExp(`\\b${id}\\b`).test(reply.text ?? ''));
  const probes = m.calls.filter((c) => PROBES.test(c.tool) && !/skill:/.test(c.input));
  const t = {
    text,
    recall: ids.length ? named.length / ids.length : 1,
    missed: ids.filter((x) => !named.includes(x)),
    status: reply.status,
    error: reply.error,
    s: Math.round((Date.now() - t0) / 1000),
    input: m.input,
    calls: m.calls,
    probes: probes.length,
    reply: reply.text,
  };
  console.log(
    `${text.slice(0, 22).padEnd(24)} ${String(m.calls.length).padStart(2)} calls  ${String(probes.length).padStart(2)} reads  ${String(Math.round(t.recall * 100)).padStart(3)}% named  ${String(m.input).padStart(7)} input  ${t.s}s  ${reply.status}  ${m.calls.map((c) => c.tool).join(' ')}`,
  );
  fs.rmSync(dir, { recursive: true, force: true });
  return t;
}
const report = (await Promise.all(Array.from({ length: RUNS }, () => FIRST.map(first)).flat())).sort((a, b) => FIRST.indexOf(a.text) - FIRST.indexOf(b.text));
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-usage.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, web: WEB, turns: report }, null, 2));
const all = report.length;
console.log(
  `named: ${Math.round((report.reduce((a, t) => a + t.recall, 0) / all) * 100)}%  reads per question: ${(report.reduce((a, t) => a + t.probes, 0) / all).toFixed(2)}  calls: ${(report.reduce((a, t) => a + t.calls.length, 0) / all).toFixed(2)}  input: ${Math.round(report.reduce((a, t) => a + t.input, 0) / all)}`,
);
process.exit(0);
