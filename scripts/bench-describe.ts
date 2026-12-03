// What descriptions save (DP8, DP1.10), measured live: the MOGA agent (the newest DeepSeek on OpenCode Go,
// OPENCODE_GO_API_KEY) answers questions about what a project's pictures and clips show, each in a fresh conversation
// on a fresh copy of examples/sample whose media files carry camera names (IMG_0412.webp, clip-01.webm), so a name
// says nothing about what is in it. Run it on two commits to compare (A/B), and with --seed on this one: a first
// conversation looks at every file and describes it, and the tasks then run on a copy with those descriptions.
//   pnpm bench:describe [--runs 3] [--only 1,4] [--seed] [--out name]
//   writes out/bench/describe-<name>.json (behind a proxy: NODE_USE_ENV_PROXY=1)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { modelKey, prices } from '../ops/pricing.ts';

const REPO = path.resolve(import.meta.dirname, '..');
/** The sample's media under names a camera or a screen recorder would give them. */
const RENAME: Record<string, string> = {
  'coffee.webp': 'IMG_0412.webp',
  'desk.webp': 'IMG_0418.webp',
  'postcard.webp': 'IMG_0423.webp',
  'street.webp': 'IMG_0431.webp',
  'app.webm': 'clip-01.webm',
  'studio-take.webm': 'clip-02.webm',
  'music.mp3': 'audio-01.mp3',
  'launch-sequence.mp3': 'audio-02.mp3',
};
type El = { id?: string; type?: string; props?: Record<string, unknown>; elements?: El[] };
const all = (ls: El[]): El[] => ls.flatMap((l) => [l, ...all(l.elements ?? [])]);
type Task = { text: string; reply?: RegExp; done?: (p: Project) => boolean };
const TASKS: Task[] = [
  { text: 'media 里哪张图片是拿铁拉花咖啡？告诉我文件名。', reply: /IMG_0412/ },
  { text: '有没有一张雪山和湖面倒影的风景照？文件名是什么？', reply: /IMG_0423/ },
  { text: '找一张夜里坐在车里看街道的图片，告诉我文件名。', reply: /IMG_0431/ },
  { text: '哪段视频录屏里能看到「托布」「架构师」「测试工程师」三张卡片？说文件名。', reply: /clip-01/ },
  { text: '哪段视频是深色界面、预览里有 Team of Bots 大标题的录屏？大概第几秒右侧弹出一个改动列表面板？', reply: /clip-02/ },
  {
    text: '在 promo 合成最后加一个图片元素，用那张木桌上有眼镜和绿植的照片，铺满画面。',
    done: (p) => all((p.get('compositions', 'promo') as unknown as { elements: El[] }).elements).some((e) => String(e.props?.src ?? '').includes('IMG_0418')),
  },
];
const SEED = '把 media 里每张图片和每段视频都看一遍，然后用 describe 把每个文件的内容记下来（视频按时间段写 spans）。不用改合成。';

const { values: flags } = parseArgs({
  options: { runs: { type: 'string', default: '1' }, only: { type: 'string' }, seed: { type: 'boolean' }, out: { type: 'string', default: 'run' } },
});
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
const price = prices().find((p) => p.model === modelKey(DEEPSEEK.model)) ?? { input: 0, cacheRead: 0, output: 0 };

// a rate-limited or hung request waits and goes again, so a busy plan does not end a measurement half-way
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

let requests: { input: number; cached: number; output: number; cost: number }[] = [];
let calls: { tool: string; input: unknown; ok: boolean }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const r = await tools.call(name, input);
      calls.push({ tool: name, input, ok: r.ok });
      return r;
    },
  };
  return apiTurn({ url: DEEPSEEK.url, key, model: i.model ?? DEEPSEEK.model, provider: 'opencode-go' }, measured, i, (e) => {
    if (e.kind === 'usage') {
      const u = e.usage;
      const cost = u.reported ?? (u.input * price.input + u.cacheRead * (price.cacheRead ?? price.input) + u.output * price.output) / 1e6;
      requests.push({ input: u.input + u.cacheRead + u.cacheWrite, cached: u.cacheRead, output: u.output, cost });
    }
    on(e);
  });
};

/** A fresh copy of the sample with camera names, and the descriptions given. */
function project(descriptions?: string): Project {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-describe-'));
  fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`) });
  for (const [a, b] of Object.entries(RENAME)) fs.renameSync(path.join(dir, 'media', a), path.join(dir, 'media', b));
  for (const f of fs.readdirSync(path.join(dir, 'compositions'))) {
    const file = path.join(dir, 'compositions', f);
    let s = fs.readFileSync(file, 'utf8');
    for (const [a, b] of Object.entries(RENAME)) s = s.replaceAll(`media/${a}`, `media/${b}`);
    fs.writeFileSync(file, s);
  }
  if (descriptions) fs.copyFileSync(descriptions, path.join(dir, 'descriptions.json'));
  return new Project(dir);
}

async function turn(p: Project, text: string) {
  requests = [];
  calls = [];
  const chats = new Chats(p, REPO);
  const chat = chats.create('deepseek', 'promo');
  const t0 = Date.now();
  // a turn that hangs (a request or a render that never answers) counts as not done after five minutes
  const hung = new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out after 300 s')), 300_000).unref());
  const { reply } = await Promise.race([chats.send({ chat: chat.id, text }), hung]).catch((e: Error) => ({
    reply: { status: 'error', error: e.message, text: '' } as { status: string; error?: string; text: string },
  }));
  const sum = (f: (r: (typeof requests)[number]) => number) => requests.reduce((a, r) => a + f(r), 0);
  return {
    status: reply.status,
    error: reply.error,
    reply: reply.text,
    s: (Date.now() - t0) / 1000,
    requests: requests.length,
    calls: calls.length,
    looks: calls.filter((c) => c.tool === 'look' || (c.tool === 'run' && /"look"/.test(JSON.stringify(c.input)))).length,
    describes: calls.filter((c) => c.tool === 'describe' || (c.tool === 'run' && /"describe"/.test(JSON.stringify(c.input)))).length,
    tools: calls.map((c) => c.tool),
    trace: calls,
    input: sum((r) => r.input),
    cached: sum((r) => r.cached),
    output: sum((r) => r.output),
    cost: sum((r) => r.cost),
  };
}

const outDir = path.join(REPO, 'out/bench');
fs.mkdirSync(outDir, { recursive: true });
let seeded: string | undefined;
let seed: Awaited<ReturnType<typeof turn>> | undefined;
if (flags.seed) {
  const p = project();
  seed = await turn(p, SEED);
  seeded = path.join(outDir, `describe-${flags.out}-descriptions.json`);
  fs.copyFileSync(path.join(p.dir, 'descriptions.json'), seeded);
  console.log(
    `seed: ${seed.calls} calls (${seed.looks} look, ${seed.describes} describe)  ${seed.input} in  ${seed.output} out  $${seed.cost.toFixed(4)}  ${seed.s.toFixed(1)}s`,
  );
  fs.rmSync(p.dir, { recursive: true, force: true });
}
const picked = flags.only ? flags.only.split(',').map((n) => TASKS[Number(n) - 1]!) : TASKS;
const report: ({ task: number; text: string; done: boolean } & Awaited<ReturnType<typeof turn>>)[] = [];
for (let k = 0; k < Number(flags.runs); k++)
  for (const t of picked) {
    const p = project(seeded);
    const r = await turn(p, t.text);
    const done = t.reply ? t.reply.test(r.reply) : t.done!(p);
    report.push({ task: TASKS.indexOf(t) + 1, text: t.text, done, ...r });
    console.log(
      `${String(TASKS.indexOf(t) + 1).padStart(2)} ${done ? 'done' : 'NOT DONE'}  ${r.requests} req  ${r.calls} calls (${r.tools.join(' ')})  ${r.input} in (${r.cached} cached)  ${r.output} out  $${r.cost.toFixed(4)}  ${r.s.toFixed(1)}s`,
    );
    fs.rmSync(p.dir, { recursive: true, force: true });
  }
const n = report.length;
const mean = (f: (r: (typeof report)[number]) => number) => report.reduce((a, r) => a + f(r), 0) / n;
const total = {
  done: `${report.filter((r) => r.done).length}/${n}`,
  requests: mean((r) => r.requests),
  calls: mean((r) => r.calls),
  looks: mean((r) => r.looks),
  input: Math.round(mean((r) => r.input)),
  output: Math.round(mean((r) => r.output)),
  cost: mean((r) => r.cost),
  s: mean((r) => r.s),
};
console.log('mean per task', JSON.stringify(total));
fs.writeFileSync(path.join(outDir, `describe-${flags.out}.json`), JSON.stringify({ model: DEEPSEEK.model, seed, total, tasks: report }, null, 2));
process.exit(0);
