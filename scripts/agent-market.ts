// What a beginner's first line leads to (issue #3259), measured live with the newest DeepSeek on OpenCode Go
// (OPENCODE_GO_API_KEY): whether the agent looks on the Marketplace, asks before it brings anything in, reads the skill
// that came with it and builds with what it brought. A Hub in this process holds the official packs, with no account.
//   pnpm bench:market [runs]     prints each brief's steps, writes out/bench/agent-market.json or BENCH_OUT, and keeps
//                                each project it made (its folder is printed), to draw and compare
// The person says yes to the first option of every question.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, mcpTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { fileTools, joinTools } from '../agent/files.ts';
import { askTools } from '../agent/ask.ts';
import type { Question } from '../agent/turn.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { publish } from '../ops/hub.ts';
import { packSource } from '../ops/source-packages.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { PACKS } from './official-package.ts';
import { SKILL_PACKS, skillMeta, writeSkill } from './skill-packs.ts';

const REPO = path.resolve(import.meta.dirname, '..');
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
// a person who takes a moment: the answer below comes before the agent goes on by itself
process.env.MOGA_QUESTION_MS = '60000';
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const { url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'local' });
process.env.MOGA_HUB_URL = url;
process.env.MOGA_HUB_TOKEN = 'local';
for (const pack of Object.values(PACKS)) {
  const { name, title, description, tags } = pack;
  await publish(packSource(path.join(REPO, 'engine/library', pack.folder), { name, version: '2.0.0', title, description, tags }, { skip: ['generate'] }).bytes);
}
for (const name of Object.keys(SKILL_PACKS)) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-skill-')), name);
  writeSkill(name, dir);
  await publish(packSource(dir, skillMeta(name)).bytes);
}

/** What people who do not make videos write, and last a small shape, which needs nothing from anywhere. */
const BRIEFS = [
  '我想做一个 15 秒的视频，介绍我们新上线的记账 App，名字叫「小账」',
  'Make a short video that explains how our delivery works in 4 steps: order, pack, ship, arrive',
  '把我们今年的销售额做成一个动态视频：一季度 120 万，二季度 180 万，三季度 240 万，四季度 310 万',
  '画一个红色的圆，两秒内从左边移动到右边',
];
const RUNS = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 1;

type Run = { calls: { tool: string; input: string }[]; asked: Question[]; input: number; chats: Chats };
const runs = new Map<string, Run>();
ENGINES.deepseek.turn = (i, on) => {
  const m = runs.get(i.projectDir)!;
  const question = i.question;
  const asking = question && {
    ...i,
    question: async (qs: Question[]) => {
      m.asked.push(...qs);
      const answers = question(qs);
      // as the card answers it, so the conversation keeps what the person said yes to (agent/import-consent.ts)
      const ask = m.chats.get(i.conversation!).messages.at(-1)!.asks!.at(-1)!.id;
      m.chats.answer(i.conversation!, ask, true, Object.fromEntries(qs.map((q) => [q.question, q.options[0]!.label])));
      return answers;
    },
  };
  const base = joinTools(joinTools(mcpTools(i), fileTools(i)), askTools(asking ?? i));
  const tools: Tools = {
    ...base,
    async call(name, a) {
      const n = name === 'run' && a && typeof a === 'object' ? String((a as { name?: string }).name ?? 'run') : name;
      m.calls.push({ tool: n, input: JSON.stringify(a ?? {}).slice(0, 400) });
      return base.call(name, a);
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, tools, i, (e) => {
    if (e.kind === 'usage') m.input += e.usage.input + e.usage.cacheRead + e.usage.cacheWrite;
    on(e);
  });
};

async function first(text: string) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-market-')), 'p');
  await registry.run('new_project', { name: '新项目', dir, lang: /[a-z]{4}/.test(text) ? 'en' : 'zh' }, { surface: 'http' } as Context);
  const chats = new Chats(new Project(dir), REPO);
  const m: Run = { calls: [], asked: [], input: 0, chats };
  runs.set(dir, m);
  const t0 = Date.now();
  const { reply } = await chats
    .send({ chat: chats.create('deepseek').id, text })
    .catch((e: Error) => ({ reply: { status: 'error', error: e.message, text: '' } as unknown as Awaited<ReturnType<typeof chats.send>>['reply'] }));
  const ctx = createContext(dir);
  const at = path.join(dir, 'compositions');
  const source = fs
    .readdirSync(at, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => fs.readFileSync(path.join(at, f), 'utf8'))
    .join('\n');
  const packages = fs.existsSync(path.join(dir, 'packages')) ? fs.readdirSync(path.join(dir, 'packages/@moga')) : [];
  const lint = (await registry.run('lint', { composition: 'main' }, ctx).catch((e: Error) => ({ error: e.message }))) as { errors?: number; error?: string };
  const t = {
    text,
    dir,
    status: reply.status,
    error: reply.error,
    s: Math.round((Date.now() - t0) / 1000),
    input: m.input,
    looked: m.calls.filter((c) => c.tool === 'search' && /hub_(package|item)/.test(c.input)).length,
    offered: m.asked.filter((q) => /@moga|素材|market|package|组件|pack/i.test(JSON.stringify(q))).length,
    imported: packages,
    used: packages.filter((p) => source.includes(`@moga/${p}/`)),
    read: m.calls.filter((c) => c.tool === 'search' && /skill:/.test(c.input)).map((c) => c.input),
    asked: m.asked,
    calls: m.calls,
    lint: lint.error ?? lint.errors,
    reply: reply.text,
  };
  console.log(
    `${text.slice(0, 24)}\n  looked ${t.looked}  offered ${t.offered}  imported ${t.imported.join(' ') || '-'}  used ${t.used.join(' ') || '-'}  lint ${t.lint}  ${m.calls.length} calls  ${t.input} input  ${t.s}s  ${t.status} ${t.error ?? ''}\n  ${dir}`,
  );
  return t;
}
const report = await Promise.all(Array.from({ length: RUNS }, () => BRIEFS.map(first)).flat());
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-market.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, turns: report }, null, 2));
process.exit(0);
