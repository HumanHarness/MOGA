// Small parts made at their own size (DP8), measured live: in a new, empty project, requests for a small looping part
// used in several places (a 40×40 spinner in each corner, a notification dot on three icons, a sparkle either side of a
// title, drawn with canvas or three.js), with the newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY). A good turn draws the part once at its own size
// (a composition of that size, a component, or a code element whose box is the part's) and places it where it is used,
// instead of a code element or a nested composition the size of the frame.
//   node scripts/agent-parts.ts [runs]     prints each turn, writes out/bench/agent-parts.json or BENCH_OUT
//   (behind a proxy: NODE_USE_ENV_PROXY=1)
// It also prints the length of the texts that teach it (the elements guide, and the operations' descriptions), so a
// change to them shows what it costs beside what it does.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { migrate } from '../core/core.ts';
import type { Context } from '../ops/context.ts';

const REPO = path.resolve(import.meta.dirname, '..');
process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const RUNS = Number(process.argv[2]) || 1;

/** Each request, and how many times its part should show. */
const TASKS = [
  { text: '右下角加一个用 canvas 画的小粒子火花徽章，循环播放；左上角再放一个一样的。', uses: 2 },
  { text: '画面中间写标题 "Tobs"，标题左边放一个用 three.js 做的旋转小立方体 logo，一直转。', uses: 1 },
  { text: 'Put three speaker names in a row, and next to each a small looping audio-waveform icon drawn with canvas.', uses: 3 },
];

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

type Run = { calls: string[]; input: number; requests: number };
const runs = new Map<string, Run>();
ENGINES.deepseek.turn = (i, on) => {
  const m = runs.get(i.projectDir)!;
  const base = desktopTools(i);
  const tools: Tools = {
    ...base,
    async call(name, a) {
      m.calls.push(name === 'run' && a && typeof a === 'object' ? String((a as { name?: string }).name ?? 'run') : name);
      return base.call(name, a);
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, tools, i, (e) => {
    if (e.kind === 'usage') {
      m.input += e.usage.input + e.usage.cacheRead + e.usage.cacheWrite;
      m.requests++;
    }
    on(e);
  });
};

type El = { id: string; type?: string; use?: string; props?: Record<string, any>; elements?: El[] };
type Doc = { meta: { width: number; height: number }; elements: El[] };
const walk = (ls: El[], f: (l: El) => void) => ls.forEach((l) => (f(l), l.elements && walk(l.elements, f)));

/** How the project drew the part: what was made at less than the frame's size, and what fills the frame for a small part. */
function judge(project: Project, uses: number) {
  const docs: Record<string, Doc> = Object.fromEntries(project.list('compositions').map((n) => [n, migrate(project.get('compositions', n)) as unknown as Doc]));
  const frame = docs.main?.meta ?? { width: 1920, height: 1080 };
  const area = frame.width * frame.height;
  // a part drawn the size of the frame: a code element whose box is (nearly) the frame's, or a composition of the frame's size nested more than once
  let fullFrame = 0;
  const placed = new Map<string, number>();
  const count = (k: string) => placed.set(k, (placed.get(k) ?? 0) + 1);
  for (const [name, d] of Object.entries(docs))
    walk(d.elements, (l) => {
      const p = l.props ?? {};
      if (l.type === 'code') {
        const w = Number(p.w) || d.meta.width,
          h = Number(p.h) || d.meta.height;
        // the film's frame, not the frame of a small composition the code fills (that is the part at its own size)
        if (w * h >= 0.8 * area) fullFrame++;
        else count(`code:${name}:${String(p.html ?? '').length}`);
      }
      if (l.type === 'composition' && p.composition) {
        const n = docs[String(p.composition)]?.meta;
        if (n && n.width * n.height >= 0.8 * area) fullFrame++;
        else count(`composition:${p.composition}`);
      }
      if (l.type === 'component') count(`component:${p.tag}`);
      // a plain shape is drawn at its own size already
      if ((l.type === 'shape' || l.type === 'rect' || !l.type) && !l.elements && Number(p.w) * Number(p.h) < 0.25 * area)
        count(`shape:${p.w}x${p.h}:${p.d ?? ''}`);
      if (l.use) count(`asset:${l.use}`);
    });
  const sized = [...placed.entries()].filter(([k]) => !k.startsWith('asset:')).reduce((a, [, n]) => Math.max(a, n), 0);
  // reused: one part (a composition, component, asset or the same code) placed as many times as asked
  const reused = Math.max(0, ...placed.values()) >= uses;
  return { fullFrame, sized, reused, ok: fullFrame === 0 && sized >= uses, compositions: Object.keys(docs), placed: Object.fromEntries(placed) };
}

async function turn(task: (typeof TASKS)[number]) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-agent-parts-')), 'p');
  await registry.run('new_project', { name: '新项目', dir, lang: 'zh' }, { surface: 'http' } as Context);
  const m: Run = { calls: [], input: 0, requests: 0 };
  runs.set(dir, m);
  const project = new Project(dir);
  const chats = new Chats(project, REPO);
  const chat = chats.create('deepseek', 'main');
  const waiting = (chats as unknown as { asks: Map<string, { chat: string }> }).asks;
  const skip = setInterval(() => {
    for (const [id, q] of waiting) if (q.chat === chat.id) chats.answer(chat.id, id, true);
  }, 500);
  const t0 = Date.now();
  const { reply } = await chats
    .send({ chat: chat.id, text: task.text })
    .catch((e: Error) => ({ reply: { status: 'error', error: e.message, text: '' } as unknown as Awaited<ReturnType<typeof chats.send>>['reply'] }));
  clearInterval(skip);
  const j = judge(project, task.uses);
  const t = { text: task.text, status: reply.status, error: reply.error, s: Math.round((Date.now() - t0) / 1000), ...m, ...j };
  console.log(
    `${task.text.slice(0, 20).padEnd(22)} ${j.ok ? 'SIZED ' : 'NOT   '} fullFrame ${j.fullFrame}  sized×${j.sized}  ${j.reused ? 'reused' : '      '}  ${String(m.requests).padStart(2)} req ${String(m.input).padStart(7)} in  ${t.s}s  ${reply.status}  ${JSON.stringify(j.placed)}`,
  );
  fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  return t;
}

/** The texts that teach it, in characters: what each costs when it is read. */
const desc = (name: string) => {
  const o = registry.describe().find((x) => x.name === name)!;
  return JSON.stringify({ d: o.description, i: o.input }).length;
};
const texts = {
  'skill:elements': fs.readFileSync(path.join(REPO, 'skills/elements/SKILL.md'), 'utf8').length,
  new_composition: desc('new_composition'),
  nest_composition: desc('nest_composition'),
  add_code: desc('add_code'),
  edit_elements: desc('edit_elements'),
};
console.log('texts (chars):', JSON.stringify(texts));

const report = (await Promise.all(Array.from({ length: RUNS }, () => TASKS.map(turn)).flat())).sort(
  (a, b) => TASKS.findIndex((t) => t.text === a.text) - TASKS.findIndex((t) => t.text === b.text),
);
const ok = report.filter((r) => r.ok).length;
const sum = (f: (r: (typeof report)[number]) => number) => report.reduce((a, r) => a + f(r), 0);
console.log(
  `sized: ${ok}/${report.length}  reused: ${report.filter((r) => r.reused).length}/${report.length}  full-frame parts: ${sum((r) => r.fullFrame)}  ` +
    `input: ${Math.round(sum((r) => r.input) / report.length)} a turn  requests: ${(sum((r) => r.requests) / report.length).toFixed(1)} a turn`,
);
const out = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-parts.json'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ model: DEEPSEEK.model, texts, turns: report }, null, 2));
process.exit(0);
