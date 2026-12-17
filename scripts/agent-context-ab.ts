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
//   tobs-type and tobs-action mix local keyframes and layout edits and check both films in examples/tobs.
//   tobs-query checks the entire reply to a JSON-only question and that neither film was edited.
//   Tasks: review, words, build, other on the tobs teaser; section, nodes, arc, range, keys, cut on teaser-slash; nested
//   (a moment in a nested composition) and media (a library picture) on examples/sample; pauses and retake on a
//   talking-head track composition (issue #1865). dense-range, dense-key, dense-media, dense-track and dense-pair
//   edit a four-track timeline with 2,160 baked keys. dense-insert and dense-tail add a 2,160-key line. BENCH_CHECK=1 runs no model:
//   it checks each task against the unchanged fixture, which must come out not done.
//   BENCH_PROVIDER=openrouter (OPENROUTER_API_KEY) with OpenRouter's ids: deepseek/deepseek-v4.1-flash,deepseek/deepseek-v4-pro,z-ai/glm-5.3-flash
// Writes out/bench/agent-context-ab.json: per conversation done, why not, and per message seconds, requests, tool
// calls, input, cached and output tokens and its price.
import { execFileSync } from 'node:child_process';
import { mixedTasks, queryTask } from './bench-tobs.ts';
import { denseFixture, denseTasks } from './bench-dense.ts';
import { benchKey } from './bench-key.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Quote } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { POINT_STYLE } from '../agent/tsx-pointed.ts';
import type { Ref } from '../core/chat-ref.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { createContext } from '../ops/context.ts';
import { openChats } from '../ops/open-chats.ts';
import { PROVIDERS } from '../agent/providers.ts';
import { isKeys, num, readComposition, type Placed, type Read } from './bench-tsx.ts';
import { isPath, refsOf } from '../core/node-edits.ts';
import type { TsxEl } from '../core/tsx-tree.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const VIA = PROVIDERS.find((p) => p.id === (process.env.BENCH_PROVIDER || 'opencode-go'))!;
// BENCH_CHECK=1 checks the tasks against their fixtures, BENCH_CHECK=<project dir> against that project, and runs no model
const CHECK = process.env.BENCH_CHECK;
const key = CHECK ? '' : benchKey(VIA.env!);
if (!key && !CHECK) throw new Error(`set ${VIA.env}`);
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
if (!CHECK) {
  const r = await fetch(`${VIA.url}/models`, {
    headers: { authorization: `Bearer ${key}` },
  });
  type Listed = {
    id: string;
    cost?: {
      text?: {
        input?: { price: number; cache?: { read?: number } };
        output?: { price: number };
      };
    };
    pricing?: { prompt: string; completion: string; input_cache_read?: string };
  };
  for (const m of ((await r.json()) as { data: Listed[] }).data) {
    const c = m.cost?.text;
    if (c?.input && c.output)
      PRICES[m.id] = {
        input: c.input.price,
        read: c.input.cache?.read ?? c.input.price,
        output: c.output.price,
      };
    // OpenRouter: $ per token
    const p = m.pricing;
    if (p)
      PRICES[m.id] = {
        input: +p.prompt * 1e6,
        read: +(p.input_cache_read ?? p.prompt) * 1e6,
        output: +p.completion * 1e6,
      };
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

type Turn = {
  text: string;
  quotes?: Quote[];
  refs?: Ref[];
  note?: { t: number; element?: string; text: string };
};
type Reads = Record<string, Read>;
type Task = {
  id: string;
  /** the project it works on: examples/tobs or examples/sample, converted to TSX; talk, a talking-head track
   * composition (talkFixture) */
  project?: 'tobs' | 'sample' | 'talk' | 'dense' | 'long';
  /** the composition open in the Studio */
  open?: string;
  /** the compositions its check reads, after the conversation and (base) in the fixture */
  reads?: string[];
  turns: Turn[];
  done: (r: Reads, base: Reads, reply?: string) => string | true;
};
const miss = (...xs: (string | false)[]) => xs.filter(Boolean).join('; ') || true;
/** Where an element's keyframes start on the composition's clock, or its start when it has none. */
const keyedFrom = (p: Placed) => {
  const ats = Object.values(p.attrs).flatMap((v) => (isKeys(v) ? [v[0]!.at] : []));
  return ats.length ? p.clock + Math.min(...ats) : p.start;
};
/** When an element first shows: the latest of its own and its ancestors' first keyframe (or start). */
function shows(r: Read, p: Placed): number {
  const byEl = new Map<TsxEl, Placed>(r.all.map((q) => [q.el, q]));
  const parentOf = new Map<TsxEl, TsxEl>();
  for (const q of r.all) for (const c of q.el.children) parentOf.set(c, q.el);
  let t = keyedFrom(p);
  for (let e = parentOf.get(p.el); e; e = parentOf.get(e)) t = Math.max(t, keyedFrom(byEl.get(e)!));
  return t;
}
const texts = (r: Read, has: string) => r.all.filter((p) => p.tag === 'Text' && String(p.attrs.text ?? '').includes(has));
const inChip = (r: Read, id: string) => r.all.find((p) => p.id === id && p.parent === 'chip-world');
const KICKER = 'teaser-slash/intro/intro-look/intro-frame/intro-world/kicker';
const TASKS: Task[] = [
  ...denseTasks,
  ...mixedTasks,
  queryTask,
  {
    // a review: each message points at something
    id: 'review',
    turns: [
      {
        text: '这条横线长出来太慢了，快一倍。',
        quotes: [{ kind: 'moment', composition: 'teaser', t: 0.3, layers: ['kicker'] }],
      },
      {
        text: '处理一下这条批注。',
        note: { t: 1, element: SUB, text: '副标题颜色换成 primary' },
      },
      {
        text: '字号改成 40。',
        refs: [{ kind: 'layer', id: 'url', composition: 'teaser' }],
      },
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
      {
        text: '在片尾之前插入一段 2 秒的新段落：浅色背景，画面中间一行大字「现在就试试」。片尾往后顺延 2 秒。',
      },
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
      {
        text: '把这个合成里 chip 那一段的大标题改成「一句话，交给小队」。',
        refs: [{ kind: 'composition', id: 'teaser-slash' }],
      },
      { text: '再把它往下移 30 像素。' },
    ],
    done: ({ 'teaser-slash': slash }) => {
      const a = el(slash, 'say').attrs;
      return miss(a.text !== '一句话，交给小队' && `text ${a.text}`, a.y !== 200 && `y ${a.y}`);
    },
  },
  // ---- harder work on bigger projects (issue #1791 follow-up): new sections, layer nodes, nested compositions, ranges,
  // keyframes, the media library and a restructure, each as a person would ask it
  {
    // a new section built from words, then its timing tuned
    id: 'section',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '在片尾之前插入一段 4 秒的新段落：浅色背景，上方大标题「三步搞定」逐字出现，下面三张卡片「描述」「生成」「审阅」依次弹出。片尾和之后的内容往后顺延 4 秒。',
      },
      { text: '三张卡片的出场间隔改成 0.15 秒。' },
    ],
    done: ({ 'teaser-slash': r }) => {
      const title = texts(r, '三步搞定')[0];
      const cards = ['描述', '生成', '审阅'].map((w) => texts(r, w).find((p) => !String(p.attrs.text).includes('三步')));
      const at = cards.map((c) => (c ? shows(r, c) : NaN)).sort((a, b) => a - b);
      const end = el(r, 'endcard');
      return miss(
        !title && 'no 三步搞定',
        !!title && title.attrs.split === undefined && 'title not split',
        cards.some((c) => !c) && `cards ${cards.map((c) => !!c)}`,
        !(near(at[1]! - at[0]!, 0.15, 0.04) && near(at[2]! - at[1]!, 0.15, 0.04)) && `cards show at ${at.map((t) => t.toFixed(2))}`,
        !near(end.start, 13.333, 0.1) && `endcard at ${end.start}`,
        !near(r.length, 16.667, 0.1) && `${r.length} s long`,
      );
    },
  },
  {
    // effect nodes in a layer, one of them animated
    id: 'nodes',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '给开场那一层加个效果：先轻微模糊 4 像素，再加一层发光，发光半径从 0 慢慢涨到 20。',
        refs: [{ kind: 'layer', id: 'intro-world', composition: 'teaser-slash' }],
      },
    ],
    done: ({ 'teaser-slash': r }) => {
      const kids = el(r, 'intro-world').el.children;
      const blur = kids.find((k) => k.tag === 'Blur');
      const glow = kids.find((k) => k.tag === 'Glow');
      const out = kids.find((k) => k.tag === 'Output');
      // what Output shows, back along each node's `in`
      const shown = new Set<string>();
      for (let ids = refsOf(out?.attrs.in) ?? []; ids.length;) {
        const id = ids.shift()!;
        if (shown.has(id)) continue;
        shown.add(id);
        ids.push(...(refsOf(kids.find((k) => k.id === id)?.attrs.in) ?? []));
      }
      const radius = glow ? r.all.find((p) => p.el === glow)!.attrs.radius : undefined;
      const grows = isKeys(radius)
        ? near(num(radius, 'min')!, 0, 0.5) && near(num(radius, 'max')!, 20, 0.5)
        : /\(t\)|\bt\b/.test(String(radius)) && /20/.test(String(radius));
      return miss(
        !blur && 'no Blur',
        !glow && 'no Glow',
        !!blur && !shown.has(blur.id) && 'Output does not show the Blur',
        !!glow && !shown.has(glow.id) && 'Output does not show the Glow',
        !!glow && !grows && `glow radius ${JSON.stringify(radius)}`,
      );
    },
  },
  {
    // a text node on a path
    id: 'arc',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '开场的大标题改成沿一条向上拱起的弧线排列。',
        refs: [{ kind: 'layer', id: 'headline', composition: 'teaser-slash' }],
      },
    ],
    done: ({ 'teaser-slash': r }) => {
      const head = el(r, 'headline');
      const on = refsOf(head.el.attrs.path)?.[0];
      const path = on ? el(r, 'intro-world').el.children.find((k) => k.id === on) : undefined;
      return miss(!on && `headline path ${head.el.attrs.path}`, !!on && !(path && isPath(path.tag)) && `path ${on} is ${path?.tag ?? 'missing'}`);
    },
  },
  {
    // a moment in a nested composition: the text lives in the component's own file
    id: 'nested',
    project: 'sample',
    open: 'moga-promo',
    reads: ['el-outro'],
    turns: [
      {
        text: '最后这句标语改成「说出来，画出来，就做出来」。',
        quotes: [
          {
            kind: 'moment',
            composition: 'moga-promo',
            t: 92,
            layers: ['s14-el-outro'],
          },
        ],
      },
    ],
    done: ({ 'el-outro': r }) =>
      miss(
        el(r, 'made').attrs.text !== '说出来，画出来，就做出来' && `made ${el(r, 'made').attrs.text}`,
        !!texts(r, '让创作跟上思路').length && 'old slogan left',
      ),
  },
  {
    // a time range, nothing picked in it
    id: 'range',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '这一段里的元素出场都晚 0.3 秒。',
        quotes: [{ kind: 'moment', composition: 'teaser-slash', t: 6.2, to: 8.2 }],
      },
    ],
    done: ({ 'teaser-slash': r }, { 'teaser-slash': b }) =>
      miss(
        ...['say', 'skill', 'send'].map((id) => {
          const now = inChip(r, id);
          const was = inChip(b, id)!;
          return !(now && near(shows(r, now) - shows(b, was), 0.3, 0.05)) && `${id} ${now ? (shows(r, now) - shows(b, was)).toFixed(2) : 'gone'} s later`;
        }),
      ),
  },
  {
    // keyframes picked on the timeline
    id: 'keys',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '这个弹簧太软了，换成更硬、不回弹的。',
        quotes: [
          {
            kind: 'moment',
            composition: 'teaser-slash',
            t: 0.5,
            keys: [{ keys: KICKER, value: 'w', at: [0.166667, 0.528667] }],
          },
        ],
      },
    ],
    done: ({ 'teaser-slash': r }, { 'teaser-slash': b }) => {
      const now = el(r, 'kicker').el.attrs.w ?? '';
      const damping = /damping:\s*([\d.]+)/.exec(now);
      return miss(
        now === el(b, 'kicker').el.attrs.w && 'w unchanged',
        /expressive\.spatial|back|elastic|bounce/i.test(now) && `still springy: ${now}`,
        !!damping && +damping[1]! < 1 && `damping ${damping[1]}`,
        !/220/.test(now) && `w ${now}`,
      );
    },
  },
  {
    // a picture from the media library, named by what it shows
    id: 'media',
    project: 'sample',
    open: 'promo',
    reads: ['promo'],
    turns: [{ text: '把明信片那张图换成素材库里的街景照片。' }],
    done: ({ promo }) => miss(el(promo, 'postcard-postcard').attrs.src !== 'media/street.webp' && `src ${el(promo, 'postcard-postcard').attrs.src}`),
  },
  {
    // a section taken out, what follows closes the gap
    id: 'cut',
    open: 'teaser-slash',
    reads: ['teaser-slash'],
    turns: [
      {
        text: '把「/ 调用 Skill」那一段（slash）整段删掉，后面的段落往前补上，总时长跟着缩短。',
      },
    ],
    done: ({ 'teaser-slash': r }) => {
      const chip = r.all.find((p) => p.id === 'chip');
      const end = r.all.find((p) => p.id === 'endcard');
      return miss(
        r.all.some((p) => p.id === 'slash' || p.id === 'slash-world') && 'slash still there',
        !chip && 'no chip',
        !end && 'no endcard',
        !!chip && !(chip.start >= 2.6 && chip.start <= 3.2) && `chip at ${chip.start}`,
        !!chip && !!end && !near(end.start - chip.start, 3.333, 0.1) && `endcard ${end.start} after chip ${chip.start}`,
        !!end && !near(r.length, end.start + 3.333, 0.1) && `${r.length} s long, endcard at ${end.start}`,
      );
    },
  },
  {
    // a talking head: every pause cut out, what follows closing up (issue #1865)
    id: 'pauses',
    project: 'talk',
    open: 'talk',
    reads: ['talk'],
    turns: [{ text: '把口播里超过半秒的停顿都剪掉，后面的跟上，配音轨要一起剪。' }],
    done: ({ talk }) => {
      const kept = (id: string) => missing(talk, id, PAUSES);
      // the whole of each pause out at most, a quarter second of it kept at each side at least
      const gone = PAUSES.reduce((n, [a, b]) => n + b - a, 0);
      return miss(kept('cam'), kept('cam-audio'), outroAt(talk, 30 - gone - 0.05, 30 - gone + PAUSES.length * 0.5));
    },
  },
  {
    // a retake: a stretch of the source named by its seconds goes, what follows closes up (issue #1865)
    id: 'retake',
    project: 'talk',
    open: 'talk',
    reads: ['talk'],
    turns: [{ text: '素材第 12 秒到 14 秒那句说错了，把它剪掉（画面和配音一起），后面的跟上。' }],
    done: ({ talk }) => miss(missing(talk, 'cam', [[12, 14]]), missing(talk, 'cam-audio', [[12, 14]]), outroAt(talk, 27.9, 28.1)),
  },
];

/** The pauses of talk.mp4, in its seconds. */
const PAUSES: [number, number][] = [
  [4, 5.2],
  [9, 9.8],
  [15, 16.5],
  [22, 22.7],
];
/** Whether the clips of a talk.mp4 clip (`id` and the parts a cut made of it: id-2, …) still play a stretch they should
 * not, a quarter second in from each edge; or that there is no such clip left. */
function missing(r: Read, id: string, gone: [number, number][]): string | false {
  const parts = r.all.filter((p) => p.id === id || (p.id.startsWith(`${id}-`) && /^\d+$/.test(p.id.slice(id.length + 1))));
  if (!parts.length) return `no ${id}`;
  for (const p of parts) {
    const o = typeof p.attrs.offset === 'number' ? p.attrs.offset : 0;
    const v = typeof p.attrs.speed === 'number' ? p.attrs.speed : 1;
    const [a, b] = [o, o + (p.end - p.start) * v];
    for (const [x, y] of gone) if (a < y - 0.25 && b > x + 0.25) return `${p.id} still plays ${x}-${y} s (it plays ${a.toFixed(2)}-${b.toFixed(2)})`;
  }
  return false;
}
/** Whether the outro, after the talk, starts between `lo` and `hi` seconds. */
function outroAt(r: Read, lo: number, hi: number): string | false {
  const o = r.all.find((p) => p.id === 'outro');
  return !o ? 'no outro' : !(o.start >= lo && o.start <= hi) && `outro at ${o.start}, not ${lo}-${hi}`;
}

// ---------------------------------------------------------------- the model, measured
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  for (let k = 0; ; k++) {
    const r = await realFetch(url, {
      ...init,
      signal: AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(180_000)]),
    }).catch((e: Error) => {
      if (k >= 2 || init?.signal?.aborted) throw e;
      return undefined;
    });
    if (!r) continue;
    if (r.status !== 429 || k >= 5) return r;
    await new Promise((ok) => setTimeout(ok, 15_000));
  }
}) as typeof fetch;

let requests: { input: number; cached: number; output: number }[] = [];
let tools: string[] = [];
// How the agent edits (issue #1856), the arm's `~` part: A the toolset of today; B the file tools alone, as an agent
// outside MOGA edits over MCP; C reading views, the structural edit_tsx and a text edit; D and E, B with the track
// tools (issue #1865). Every arm gets each write's
// compile errors in the call's answer.
const SURFACES: Record<string, string[] | undefined> = {
  A: undefined,
  B: ['read', 'edit', 'write', 'grep', 'ls', 'search', 'lookup', 'look', 'lint'],
  C: ['read', 'edit', 'get_composition', 'timeline', 'edit_tsx', 'search', 'lookup', 'look', 'lint'],
  // B with what a file does not hold (issue #1865): D where a clip's sound is quiet; E that and cut
  D: ['read', 'edit', 'write', 'grep', 'ls', 'search', 'lookup', 'look', 'lint', 'find_silence'],
  E: ['read', 'edit', 'write', 'grep', 'ls', 'search', 'lookup', 'look', 'lint', 'find_silence', 'cut'],
};
let surface: string[] | undefined;
let projectDir = '';
const tsxTimes = () =>
  new Map(
    fs
      .readdirSync(path.join(projectDir, 'compositions'))
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => [f, fs.statSync(path.join(projectDir, 'compositions', f)).mtimeMs]),
  );
/** The compile errors of each composition a call wrote, as the call's answer gives them. */
async function compiledAfter(before: Map<string, number>): Promise<string> {
  const out: string[] = [];
  for (const [f, t] of tsxTimes()) {
    if (before.get(f) === t) continue;
    const d = (await compileTsx(projectDir, `compositions/${f}`)).diagnostics.filter((x) => x.severity === 'error').slice(0, 5);
    if (d.length)
      out.push(
        `compositions/${f} does not compile:\n${d.map((x) => `  ${x.line}:${x.column} ${x.message}${x.expected ? ` (write: ${x.expected})` : ''}`).join('\n')}`,
      );
  }
  return out.join('\n');
}
// This bench supplies its own transport and key. Check the selected service, including when it is OpenRouter.
ENGINES.deepseek.available = () => ({ ok: !!key, detail: VIA.label });
ENGINES.deepseek.turn = (i, on) => {
  if (process.env.BENCH_CALLS) console.log('  prompt', i.prompt.slice(0, 600).replace(/\n/g, '\n  '), '…', i.prompt.slice(-300).replace(/\n/g, '\n  '));
  const full = desktopTools(i);
  const all: Tools = surface ? { ...full, list: async () => (await full.list()).filter((t) => surface!.includes(t.name)) } : full;
  // the prompt names today's operations; on another surface it says which of them this conversation has
  if (surface)
    i = {
      ...i,
      system: `${i.system}\n\nIn this conversation your functions are ${surface.join(', ')}: change a composition by editing compositions/<name>.tsx${surface.includes('edit_tsx') ? ' (text with edit, elements with edit_tsx)' : ' with edit'}. An operation named above that is not one of them is not available. Each write answers the file's compile errors, if any.`,
      transcript: { messages: i.transcript?.messages ?? [], tools: surface },
    };
  const measured: Tools = {
    ...all,
    async call(name, input) {
      const before = tsxTimes();
      let r = await all.call(name, input);
      const broke = await compiledAfter(before);
      if (broke) r = { ...r, ok: false, text: `${r.text}\n${broke}` };
      tools.push((name === 'run' ? `run:${(input as { name?: string })?.name}` : name) + (r.ok ? '' : '!'));
      if (process.env.BENCH_CALLS) console.log('  call', name, JSON.stringify(input).slice(0, 400), r.ok ? '' : `→ ${r.text.slice(0, 300)}`);
      return r;
    },
  };
  return apiTurn(
    {
      url: VIA.url,
      key,
      model: i.model ?? DEEPSEEK.model,
      provider: VIA.id,
      ...(VIA.headers ? { headers: VIA.headers } : {}),
    },
    measured,
    i,
    (e) => {
      if (e.kind === 'usage')
        requests.push({
          input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite,
          cached: e.usage.cacheRead,
          output: e.usage.output ?? 0,
        });
      on(e);
    },
  );
};

// each example project once converted to TSX, as a person's project is after the migration
const FIXTURES = {
  dense: 'moga-dense-fixture',
  long: 'moga-long-fixture',
  tobs: 'moga-pointed-ab-fixture',
  sample: 'moga-scenes-sample',
  talk: 'moga-talk-fixture',
} as const;
const MADE = { long: 'dense.tsx', dense: 'dense.tsx', tobs: 'teaser-slash.tsx', sample: 'moga-promo.tsx', talk: 'talk.tsx' };
const generated = new Map<string, string>();
async function fixtureOf(project: keyof typeof FIXTURES): Promise<string> {
  const dir = path.join(os.tmpdir(), FIXTURES[project]);
  if (project === 'dense' || project === 'long') {
    const existing = generated.get(project);
    if (existing) return existing;
    const fixture = fs.mkdtempSync(dir + '-');
    process.once('exit', () => fs.rmSync(fixture, { recursive: true, force: true }));
    generated.set(project, denseFixture(fixture, REPO, project === 'long'));
    return fixture;
  }
  if (fs.existsSync(path.join(dir, 'compositions', MADE[project]))) return dir;
  if (project === 'talk') return talkFixture(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'examples', project), dir, {
    recursive: true,
    filter: (s) => !s.includes(`${path.sep}out`),
  });
  await registry.run('convert_project', {}, createContext(dir));
  return dir;
}
/** examples/sample with a talking head: talk.mp4, 30 s of a voice-like tone with PAUSES, cut on a track composition
 * with its sound separated onto a track that syncs, a title that does not and locked music, and an outro after it. */
async function talkFixture(dir: string): Promise<string> {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'examples', 'sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  await registry.run('convert_project', {}, createContext(dir));
  const quiet = PAUSES.map(([a, b]) => `between(t,${a},${b})`).join('+');
  // prettier-ignore
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=30', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=30',
    '-af', `volume='if(${quiet},0,1)':eval=frame`, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    path.join(dir, 'media', 'talk.mp4'),
  ]);
  fs.writeFileSync(
    path.join(dir, 'compositions', 'talk.tsx'),
    `export default (
  <Composition id="talk" timeline="tracks" width={1280} height={720} fps={30} duration={34}>
    <Track id="main">
      <Video id="cam" src="media/talk.mp4" start={0} duration={30} offset={0} muted={true} x={640} y={360} w={1280} h={720} />
      <Rect id="outro" w={1280} h={720} x={640} y={360} fill="#101010" start={30} duration={4} />
    </Track>
    <Track id="voice">
      <Audio id="cam-audio" src="media/talk.mp4" start={0} duration={30} offset={0} />
    </Track>
    <Track id="titles" sync={false}>
      <Text id="title" text="今天做一杯手冲" x={640} y={600} size={48} start={0.5} duration={3} />
    </Track>
    <Track id="music" locked={true} sync={false}>
      <Audio id="bgm" src="media/talk.mp4" start={0} duration={34} volume={0.1} />
    </Track>
  </Composition>
);
`,
  );
  return dir;
}
const readAll = async (dir: string, names: string[]): Promise<Reads> =>
  Object.fromEntries(await Promise.all(names.map(async (n) => [n, await readComposition(dir, n)] as const)));

if (CHECK) {
  for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id))) {
    const fixture = await fixtureOf(task.project ?? 'tobs');
    const reads = task.reads ?? ['teaser', 'teaser-slash'];
    let done: string | true;
    try {
      done = task.done(await readAll(CHECK === '1' ? fixture : CHECK, reads), await readAll(fixture, reads));
    } catch (e) {
      done = `check threw: ${e instanceof Error ? e.message : e}`;
    }
    console.log(`${task.id.padEnd(8)} ${done === true ? 'done' : `not done — ${done}`}`);
  }
  process.exit(0);
}

const report: Record<string, any>[] = [];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
for (let rep = 0; rep < REPS; rep++)
  for (const model of MODELS)
    for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
      for (const arm of ARMS) {
        // an arm is an index style, @header for an @-mentioned composition's header alone (issue #1791), and ~A, ~B or
        // ~C for how the agent edits (issue #1856)
        const [pointed, way = 'A'] = arm.split('~') as [string, string | undefined];
        const [index, mention] = pointed.split('@') as [typeof POINT_STYLE.index, string | undefined];
        if (!(way in SURFACES)) throw new Error(`no edit surface ${way}: A to E`);
        surface = SURFACES[way];
        POINT_STYLE.index = index;
        POINT_STYLE.mention = mention === 'header' ? 'header' : 'source';
        const fixture = await fixtureOf(task.project ?? 'tobs');
        const reads = task.reads ?? ['teaser', 'teaser-slash'];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-context-ab-'));
        fs.cpSync(fixture, dir, { recursive: true });
        projectDir = dir;
        const ctx = createContext(dir);
        const chats = openChats(new Project(dir));
        const chat = chats.create({ engine: 'deepseek', model }, task.open ?? 'teaser');
        const p = PRICES[model]!;
        const turns: Record<string, unknown>[] = [];
        let lastReply: string | undefined;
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
            lastReply = reply.text;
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
          done = task.done(await readAll(dir, reads), await readAll(fixture, reads), lastReply);
        } catch (e) {
          done = `check threw: ${e instanceof Error ? e.message : e}`;
        }
        if (done === true && (!turns.length || turns.some((t) => t.status !== 'done' || !Number(t.requests)))) done = 'No completed model turn';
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
