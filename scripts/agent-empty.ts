// The first turn in a new, empty project (DP8), measured live: what the agent calls before it starts, with the newest
// DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), as the web version runs it (MOGA's operations and the file tools, no
// shell). A new project holds only its empty main composition: nothing to look at or list, so a good first turn reads
// nothing about it, and builds in main rather than starting another composition.
//   pnpm bench:empty [runs] [--web]     prints each first message's calls, writes out/bench/agent-empty.json or BENCH_OUT
// --web: with what the web version adds (its note on the system prompt, no desktop-only operations).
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
import { tsxNames } from '../ops/tsx-where.ts';
import { registry } from '../ops/registry.ts';
import type { Context } from '../ops/context.ts';

const REPO = path.resolve(import.meta.dirname, '..');
// the projects it makes are listed in a MOGA home of its own, not the person's
process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
/** First messages a person writes in a new project: a greeting, a question, a request to make something. */
const FIRST = ['你好', '你能做什么？', '做一个 10 秒的产品发布短片，介绍我们的新 App', 'Make a 6 second logo reveal for "Tobs"'];
const RUNS = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 1;
const WEB = process.argv.includes('--web');
/** Calls that read the project (or the frame) and find nothing in an empty one. */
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

/** One first message in a new, empty project; a question the agent asks is skipped, as a person may, so it goes on. */
async function first(text: string) {
  // made as the Studio makes one: with its empty main composition
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-empty-')), 'p');
  await registry.run('new_project', { name: '新项目', dir, lang: 'zh' }, { surface: 'http' } as Context);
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
  const probes = m.calls.filter((c) => PROBES.test(c.tool) && !/skill:/.test(c.input));
  const t = {
    text,
    status: reply.status,
    error: reply.error,
    s: Math.round((Date.now() - t0) / 1000),
    input: m.input,
    asked,
    calls: m.calls,
    probes: probes.length,
    made: tsxNames(project),
    reply: reply.text,
  };
  console.log(
    `${text.slice(0, 22).padEnd(24)} ${String(m.calls.length).padStart(2)} calls  ${String(probes.length).padStart(2)} probes  ${asked ? 'asked  ' : ''}${String(m.input).padStart(7)} input  ${t.s}s  ${reply.status}  ${m.calls.map((c) => c.tool).join(' ')}`,
  );
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  return t;
}
const report = (await Promise.all(Array.from({ length: RUNS }, () => FIRST.map(first)).flat())).sort((a, b) => FIRST.indexOf(a.text) - FIRST.indexOf(b.text));
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-empty.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, web: WEB, turns: report }, null, 2));
const all = report.length;
console.log(
  `probes per first turn: ${(report.reduce((a, t) => a + t.probes, 0) / all).toFixed(2)}  calls: ${(report.reduce((a, t) => a + t.calls.length, 0) / all).toFixed(2)}  input: ${Math.round(report.reduce((a, t) => a + t.input, 0) / all)}  compositions besides main: ${report.reduce((a, t) => a + t.made.filter((n) => n !== 'main').length, 0)}`,
);
process.exit(0);
