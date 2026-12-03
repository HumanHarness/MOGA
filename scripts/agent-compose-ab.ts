// Compose mode A/B, measured live: edits to the motion components showcase and two longer films built from the components
// alone, each in a fresh conversation on a fresh copy of examples/motion, with the newest DeepSeek on OpenCode Go.
// Arm "design" is main's conversation (its toolset and system prompt); arm "compose" is new_chat { mode: "compose" } (modes.ts).
//   node scripts/agent-compose-ab.ts [reps] [arms]     (OPENCODE_GO_API_KEY; behind a proxy NODE_USE_ENV_PROXY=1)
//   BENCH_TASKS=retitle,launch  only those;  BENCH_RENDER=0  no videos;  BENCH_TIMEOUT=600  seconds a turn may take
// Writes out/bench/agent-compose-ab.json (per turn: done, why not, seconds, requests, tool calls, tokens, lint errors) and,
// for the first rep, out/bench/compose-ab/<task>-<arm>.mp4 of the composition the turn worked on (960×540, draft).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { priceOf } from '../ops/pricing.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const REPS = Number(process.argv[2]) || 2;
const ARMS = (process.argv[3] || 'design,compose').split(',');
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 600) * 1000;
const RENDER = process.env.BENCH_RENDER !== '0';
const OUT = path.resolve(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-compose-ab.json'));
const VIDEOS = path.join(path.dirname(OUT), 'compose-ab');

// ---------------------------------------------------------------- reading a document
type El = { id: string; type?: string; start?: unknown; end?: unknown; props?: Record<string, any>; anim?: any[]; elements?: El[] };
type Doc = { meta: { fps?: number; duration?: number }; elements: El[] };
/** A component element with its time on the top clock. */
type Placed = { el: El; tag: string; start: number; end: number; parent?: string };
const sec = (v: unknown, fps: number) => (typeof v === 'string' && v.endsWith('f') ? parseInt(v) / fps : Number(v));
function placed(doc: Doc): { all: Placed[]; length: number } {
  const fps = doc.meta.fps ?? 30;
  const all: Placed[] = [];
  let length = 0;
  const walk = (els: El[], from: number, until: number, parent?: string) => {
    for (const e of els) {
      const s = from + (e.start !== undefined ? sec(e.start, fps) : 0);
      const t = e.end !== undefined ? from + sec(e.end, fps) : until;
      if (!parent) length = Math.max(length, Number.isFinite(t) ? t : 0);
      if (e.type === 'component') all.push({ el: e, tag: String(e.props?.tag), start: s, end: t, parent });
      if (e.elements) walk(e.elements, s, t, e.id);
    }
  };
  walk(doc.elements, 0, doc.meta.duration ?? Infinity);
  return { all, length: doc.meta.duration ?? length };
}
const attr = (e: El, k: string) => e.props?.[`attr:${k}`] ?? e.props?.attrs?.[k];
const keyed = (e: El, k: string) => (e.anim ?? []).filter((a) => a.prop === `attr:${k}`);
const text = (e: El) => JSON.stringify(e.props?.attrs ?? {}) + JSON.stringify(Object.entries(e.props ?? {}).filter(([k]) => k.startsWith('attr:')));
const byTag = (ps: Placed[], tag: string) => ps.filter((p) => p.tag === tag);

type Check = (doc: Doc, was: Doc) => string | true;
type Task = { id: string; composition: string; kind: 'edit' | 'film'; text: string; done: Check };
/** A film's checks: every reason it misses, or true. */
const film =
  (want: { min: number; max: number; tags: Record<string, number>; words: string[]; keys: [string, string][] }): Check =>
  (doc) => {
    const { all, length } = placed(doc);
    const miss: string[] = [];
    if (length < want.min || length > want.max) miss.push(`${length.toFixed(1)} s long, want ${want.min}–${want.max}`);
    for (const [tag, n] of Object.entries(want.tags)) if (byTag(all, tag).length < n) miss.push(`${byTag(all, tag).length} ${tag}, want ≥${n}`);
    const ends = byTag(all, 'end-card');
    const last = Math.max(...all.filter((p) => !['subtitle-track', 'lower-third'].includes(p.tag)).map((p) => p.start));
    if (ends.length && ends[0]!.start < last - 0.01) miss.push('end-card is not last');
    const words = all.map((p) => text(p.el)).join(' ');
    for (const w of want.words) if (!words.includes(w)) miss.push(`no "${w}"`);
    for (const [tag, prop] of want.keys) if (!byTag(all, tag).some((p) => keyed(p.el, prop).length)) miss.push(`${tag} ${prop} not keyed`);
    // full-frame components that are not overlays take turns
    const cards = all.filter((p) => !['subtitle-track', 'lower-third'].includes(p.tag)).sort((a, b) => a.start - b.start);
    for (let k = 1; k < cards.length; k++)
      if (cards[k]!.start < cards[k - 1]!.end - 0.5 && cards[k]!.parent === cards[k - 1]!.parent)
        miss.push(`${cards[k - 1]!.el.id} and ${cards[k]!.el.id} on together`);
    return miss.length ? miss.join('; ') : true;
  };
const one = (doc: Doc, tag: string) => byTag(placed(doc).all, tag)[0]?.el;

const TASKS: Task[] = [
  {
    id: 'retitle',
    composition: 'showcase',
    kind: 'edit',
    text: '把开场标题改成「Motion, made simple」，副标题改成「Six components, one element each」，去掉 CHAPTER ONE 这个 kicker。',
    done: (doc) => {
      const t = one(doc, 'title-card')!;
      if (attr(t, 'title') !== 'Motion, made simple') return `title ${attr(t, 'title')}`;
      if (attr(t, 'subtitle') !== 'Six components, one element each') return `subtitle ${attr(t, 'subtitle')}`;
      if (attr(t, 'kicker')) return `kicker ${attr(t, 'kicker')}`;
      return true;
    },
  },
  {
    id: 'strap',
    composition: 'showcase',
    kind: 'edit',
    text: '采访里的名字条放到画面右边，强调色换成 tertiary，并且多停留 1 秒。名字和职位不变。',
    done: (doc, was) => {
      const s = one(doc, 'lower-third')!;
      const w = one(was, 'lower-third')!;
      if (attr(s, 'side') !== 'right') return `side ${attr(s, 'side')}`;
      if (attr(s, 'accent') !== 'tertiary') return `accent ${attr(s, 'accent')}`;
      if (attr(s, 'name') !== attr(w, 'name') || attr(s, 'role') !== attr(w, 'role')) return 'name or role changed';
      const hold = Number(attr(s, 'hold'));
      const longer = Math.abs(hold - 4.5) < 0.05 || (hold === 3.5 && Number(s.end ?? 99) > Number(w.end ?? 7.5));
      return longer ? true : `hold ${hold}, end ${s.end}`;
    },
  },
  {
    id: 'highlight',
    composition: 'showcase',
    kind: 'edit',
    text: '引言那段：把「complex things should be possible」设为高亮的词，并在引言开始后 3 秒时用 0.6 秒让下划线扫过去。',
    done: (doc) => {
      const q = one(doc, 'quote-card')!;
      if (!String(attr(q, 'mark') ?? '').includes('complex things should be possible')) return `mark ${attr(q, 'mark')}`;
      const ks = keyed(q, 'highlight');
      if (!ks.length) return 'highlight not keyed';
      const land = ks.find((a) => Number(a.to) === 1);
      if (!land) return 'highlight never reaches 1';
      const from = Number(land.at ?? 0);
      const at = from + Number(land.dur ?? 0);
      return from >= 2.7 && from <= 3.3 && at <= 3.9 ? true : `sweeps ${from}–${at}s`;
    },
  },
  {
    id: 'insert',
    composition: 'showcase',
    kind: 'edit',
    text: '在 steps 和 words 之间插入一个 6 秒的新段落：一个带数字编号的列表，标题「Why components」，三项：Fewer tokens、Fewer mistakes、Faster edits，并且逐项高亮。后面的段落都往后顺延 6 秒。',
    done: (doc, was) => {
      const { all, length } = placed(doc);
      const lists = byTag(all, 'list-reveal').filter((p) => attr(p.el, 'title') === 'Why components');
      if (lists.length !== 1) return `${lists.length} new lists`;
      const l = lists[0]!;
      const items = attr(l.el, 'items');
      if (!Array.isArray(items) || items.length !== 3 || !items.join().includes('Fewer mistakes')) return `items ${JSON.stringify(items)}`;
      if (attr(l.el, 'marker') !== 'number') return `marker ${attr(l.el, 'marker')}`;
      if (!keyed(l.el, 'active').length) return 'not walked through';
      if (Math.abs(l.start - 20) > 0.5) return `starts at ${l.start.toFixed(2)}`;
      const quote = byTag(all, 'quote-card')[0]!;
      const end = byTag(all, 'end-card')[0]!;
      if (Math.abs(quote.start - 26) > 0.5 || Math.abs(end.start - 33) > 0.5) return `quote at ${quote.start}, end card at ${end.start}`;
      if (Math.abs(length - (placed(was).length + 6)) > 0.5) return `${length} s long`;
      return true;
    },
  },
  {
    id: 'launch',
    composition: 'launch',
    kind: 'film',
    text: '用这些动效组件做一支约 50 秒的产品发布短片，产品叫 Lumen（一款记笔记的 App），文字用英文。结构：开场标题；三个功能章节，每章一张标题卡（kicker 写 01、02、03）加一个三项列表，列表配合旁白逐项高亮；一段用户访谈（名字条：Mia Chen，Product Designer；三句字幕）；一句用户评价的引言；最后是结束卡，按钮写 Download free，并做一次点击。',
    done: film({
      min: 40,
      max: 65,
      tags: { 'title-card': 4, 'list-reveal': 3, 'lower-third': 1, 'subtitle-track': 1, 'quote-card': 1, 'end-card': 1 },
      words: ['Lumen', 'Mia Chen', 'Download free', '01', '03'],
      keys: [
        ['list-reveal', 'active'],
        ['end-card', 'press'],
      ],
    }),
  },
  {
    id: 'sky',
    composition: 'sky',
    kind: 'film',
    text: '用这些动效组件做一支 60 秒左右的中文科普短片《天空为什么是蓝色的》：开场标题；分四个小节讲清楚（阳光由多种颜色组成、空气分子会散射光、蓝光散射得最多、为什么日落是红色的），每节一张标题卡，再加一个要点列表或一句引言；中间请一位讲解人出镜（名字条：李老师，物理教师；配三句字幕）；最后用结束卡收尾，按钮写「关注我们」。',
    done: film({
      min: 45,
      max: 80,
      tags: { 'title-card': 5, 'lower-third': 1, 'subtitle-track': 1, 'end-card': 1 },
      words: ['天空', '李老师', '关注我们', '日落'],
      keys: [],
    }),
  },
];

// ---------------------------------------------------------------- measuring a turn
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
  // the size of the functions the turn sends, as JSON
  if (typeof init?.body === 'string' && !sent.tools) sent.tools = JSON.stringify(JSON.parse(init.body).tools ?? []).length;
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

let sent = { tools: 0, system: 0 };
let requests: { input: number; cached: number; output: number }[] = [];
let answers: { tool: string; ok: boolean; ms: number; err?: string }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  sent.system = i.system.length;
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const t0 = performance.now();
      const r = await tools.call(name, input);
      answers.push({
        tool: name === 'run' ? `run:${(input as { name?: string })?.name}` : name,
        ok: r.ok,
        ms: Math.round(performance.now() - t0),
        ...(r.ok ? {} : { err: r.text.slice(0, 300) }),
      });
      return r;
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, measured, i, (e) => {
    if (e.kind === 'usage')
      requests.push({ input: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite, cached: e.usage.cacheRead, output: e.usage.output ?? 0 });
    on(e);
  });
};

const price = priceOf(DEEPSEEK.model);
const fresh = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-compose-ab-'));
  fs.cpSync(path.join(REPO, 'examples/motion'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  const ctx = createContext(dir);
  for (const name of ['launch', 'sky'])
    await registry.run(
      'put_composition',
      { name, composition: { version: 2, meta: { width: 1920, height: 1080, fps: 30, theme: 'light' }, elements: [] } },
      ctx,
    );
  return { dir, ctx };
};
const report: Record<string, unknown>[] = [];
fs.mkdirSync(VIDEOS, { recursive: true });
// the first lint starts Chromium: do it before any turn is timed
{
  const { dir, ctx } = await fresh();
  await registry.run('lint', { composition: 'showcase', render: true }, ctx);
  fs.rmSync(dir, { recursive: true, force: true });
}
for (let rep = 0; rep < REPS; rep++)
  for (const task of TASKS.filter((t) => !process.env.BENCH_TASKS || process.env.BENCH_TASKS.split(',').includes(t.id)))
    for (const arm of ARMS) {
      const { dir, ctx } = await fresh();
      const project = new Project(dir);
      const doc = () => JSON.parse(fs.readFileSync(path.join(dir, 'compositions', `${task.composition}.json`), 'utf8')) as Doc;
      const was = doc();
      const chats = new Chats(project, REPO);
      const chat = chats.create({ engine: 'deepseek', ...(arm === 'compose' ? { mode: 'compose' as const } : {}) }, task.composition);
      requests = [];
      answers = [];
      sent = { tools: 0, system: 0 };
      const t0 = Date.now();
      const timer = setTimeout(() => chats.stop(chat.id), TIMEOUT);
      let reply: { status?: string; error?: string; text?: string };
      try {
        ({ reply } = await chats.send({ chat: chat.id, text: task.text }));
      } catch (e) {
        reply = { status: 'error', error: e instanceof Error ? e.message : String(e) };
      }
      clearTimeout(timer);
      const s = Math.round((Date.now() - t0) / 100) / 10;
      let done: string | true;
      try {
        done = task.done(doc(), was);
      } catch (e) {
        done = `check threw: ${e instanceof Error ? e.message : e}`;
      }
      const lint = (await registry.run('lint', { composition: task.composition, render: true }, ctx).catch((e: Error) => ({ error: e.message }))) as {
        errors?: number;
        issues?: { rule: string; severity: string; element?: string }[];
        error?: string;
      };
      const errors = lint.issues?.filter((x) => x.severity === 'error').map((x) => `${x.rule}@${x.element ?? ''}`) ?? [lint.error ?? 'lint failed'];
      const ok = done === true && !errors.length;
      let video: string | undefined;
      if (RENDER && rep === 0) {
        video = path.join(VIDEOS, `${task.id}-${arm}.mp4`);
        await registry
          .run('render', { composition: task.composition, scale: 0.5, quality: 'draft', out: video }, ctx)
          .catch((e: Error) => console.log(`render ${task.id} ${arm}: ${e.message}`));
        fs.copyFileSync(path.join(dir, 'compositions', `${task.composition}.json`), video.replace(/\.mp4$/, '.json'));
      }
      const input = requests.reduce((a, r) => a + r.input, 0);
      const cached = requests.reduce((a, r) => a + r.cached, 0);
      const output = requests.reduce((a, r) => a + r.output, 0);
      const cost = price ? ((input - cached) * price.input + cached * (price.cacheRead ?? price.input) + output * price.output) / 1e6 : null;
      report.push({
        rep,
        task: task.id,
        kind: task.kind,
        arm,
        done: ok,
        checks: done === true,
        why: [done === true ? '' : done, errors.length ? `lint: ${errors.join(', ')}` : ''].filter(Boolean).join(' | ') || undefined,
        s,
        requests: requests.length,
        firstInput: requests[0]?.input,
        systemChars: sent.system,
        toolsChars: sent.tools,
        tools: answers.map((a) => a.tool + (a.ok ? '' : '!')),
        failed: answers.filter((a) => !a.ok).length,
        errs: answers.filter((a) => !a.ok).map((a) => a.err),
        input,
        cached,
        output,
        cost,
        status: reply.status,
        error: reply.error,
        reply: reply.text,
        video: video && path.relative(path.dirname(OUT), video),
      });
      console.log(
        `${String(rep).padEnd(2)} ${task.id.padEnd(10)} ${arm.padEnd(5)} ${ok ? 'done    ' : 'NOT DONE'} ${String(s).padStart(6)}s ${String(requests.length).padStart(3)} req ${String(input).padStart(7)} in (first ${requests[0]?.input}) ${String(output).padStart(6)} out  ${answers.map((a) => a.tool + (a.ok ? '' : '!')).join(' ')}${ok ? '' : '  — ' + report.at(-1)!.why}`,
      );
      fs.writeFileSync(OUT, JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      fs.rmSync(dir, { recursive: true, force: true });
    }

// ---------------------------------------------------------------- summary per task and arm
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
console.log('\ntask       arm   done  sec    req  first-in  input   output  failed  $');
for (const task of [...TASKS.map((t) => t.id), null])
  for (const arm of ARMS) {
    const rs = report.filter((r) => (task === null || r.task === task) && r.arm === arm) as any[];
    if (!rs.length) continue;
    console.log(
      `${(task ?? 'ALL').padEnd(10)} ${arm.padEnd(5)} ${rs.filter((r) => r.done).length}/${rs.length}  ${mean(rs.map((r) => r.s))
        .toFixed(1)
        .padStart(5)} ${mean(rs.map((r) => r.requests))
        .toFixed(1)
        .padStart(5)}  ${Math.round(mean(rs.map((r) => r.firstInput ?? 0)))
        .toString()
        .padStart(7)}  ${Math.round(mean(rs.map((r) => r.input)))
        .toString()
        .padStart(6)} ${Math.round(mean(rs.map((r) => r.output)))
        .toString()
        .padStart(7)}  ${mean(rs.map((r) => r.failed))
        .toFixed(1)
        .padStart(5)}  ${mean(rs.map((r) => r.cost ?? 0)).toFixed(4)}`,
    );
  }
process.exit(0);
