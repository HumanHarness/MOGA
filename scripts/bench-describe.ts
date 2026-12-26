// What descriptions save over a project's life (DP8, DP1.10), measured live with the MOGA agent (the newest DeepSeek
// on OpenCode Go, OPENCODE_GO_API_KEY). A creator downloads stock pictures and clips (names like pexels-photo-312418.jpg
// that say nothing of what is in them), imports them, then cuts a short promo over several conversations, each new
// one on the same project: pick a background by what it shows, cut a stretch out of a montage clip, swap a shot, and
// ask about a stretch they selected on the timeline. The files come in as a drop on the library does (import_file). Run it on two commits to compare (A/B).
//   pnpm bench:describe [--runs 3] [--out name]     writes out/bench/describe-<name>.json (behind a proxy: NODE_USE_ENV_PROXY=1)
import { MEDIA_REF, pathOf } from '../ops/media-ids.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { modelKey, prices } from '../ops/pricing.ts';
import { tsxNames } from '../ops/tsx-where.ts';
import { readComposition, type Placed } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const SAMPLE = path.join(REPO, 'examples/sample/media');

/** A folder of downloads, as a stock site names them. The montage is three shots of three seconds: latte, night street, lake. */
function downloads(): string {
  const dir = path.join(os.tmpdir(), 'moga-bench-downloads');
  if (fs.existsSync(path.join(dir, 'mixkit-montage-4211.mp4'))) return dir;
  fs.mkdirSync(dir, { recursive: true });
  const ff = (...a: string[]) => {
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...a]);
    if (r.status) throw new Error(r.stderr.toString());
  };
  const stills: Record<string, string> = {
    'coffee.webp': 'pexels-photo-312418.jpg',
    'desk.webp': 'pexels-photo-374074.jpg',
    'postcard.webp': 'unsplash-1501785888041.jpg',
    'street.webp': 'unsplash-1519003722824.jpg',
  };
  for (const [a, b] of Object.entries(stills)) ff('-i', path.join(SAMPLE, a), path.join(dir, b));
  fs.copyFileSync(path.join(SAMPLE, 'app.webm'), path.join(dir, 'screen-recording-2026-11-30.webm'));
  const shot = ['coffee.webp', 'street.webp', 'postcard.webp'];
  ff(
    ...shot.flatMap((f) => ['-loop', '1', '-t', '3', '-i', path.join(SAMPLE, f)]),
    '-filter_complex',
    shot.map((_, k) => `[${k}:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,fps=30[v${k}]`).join(';') +
      ';' +
      shot.map((_, k) => `[v${k}]`).join('') +
      `concat=n=${shot.length}:v=1:a=0[out]`,
    '-map',
    '[out]',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    path.join(dir, 'mixkit-montage-4211.mp4'),
  );
  return dir;
}

type Check = (p: Project) => Promise<boolean>;
/** The pictures and videos on screen at a time, by what the composition's file says. */
const shownAt = async (p: Project, t: number): Promise<Placed[]> => {
  const film = await readComposition(p.dir, 'cafe-promo').catch(() => undefined);
  return (film?.all ?? []).filter((e) => (e.tag === 'Image' || e.tag === 'Video') && e.start <= t && t < e.end);
};
const shows =
  (t: number, file: string, clip?: (e: Placed) => boolean): Check =>
  async (p) =>
    (await shownAt(p, t)).some((e) => {
      // an element names a file by its path from the composition, or by its id ("media:coffee")
      const src = String(e.attrs.src ?? '');
      const id = MEDIA_REF.exec(src)?.[1];
      return (id ? (pathOf(p.dir, id) ?? '') : src).includes(file) && (!clip || clip(e));
    });
/** The clip second shown at composition time t. */
const clipAt = (e: Placed, t: number) => Number(e.attrs.offset ?? 0) + (t - e.start) * Number(e.attrs.speed ?? 1);

type Step = { text: string; done: Check; pick?: (p: Project) => Promise<{ t: number; to: number; layers: string[] } | undefined> };
const STEPS: Step[] = [
  {
    text: '我刚把网上下载的一些图片和视频拖进了素材库。新建一个合成 cafe-promo（1080p，9 秒），开头 0–3 秒用那张拿铁拉花咖啡的照片铺满画面做背景。',
    done: shows(1.5, 'pexels-photo-312418'),
  },
  {
    text: 'cafe-promo 的 3–6 秒，从那个混剪视频里截出夜晚城市街景的那一段放进来，铺满画面。',
    done: shows(4.5, 'mixkit-montage-4211', (l) => clipAt(l, 4.5) >= 3 && clipAt(l, 4.5) < 6),
  },
  {
    text: 'cafe-promo 的 6–9 秒放一张雪山湖面倒影的风景照收尾，铺满画面。',
    done: async (p) => (await shows(7.5, 'unsplash-1501785888041')(p)) || shows(7.5, 'mixkit-montage-4211', (l) => clipAt(l, 7.5) >= 6)(p),
  },
  {
    text: '开头那张咖啡图换成办公桌那张（有眼镜和绿植的）。',
    done: shows(1.5, 'pexels-photo-374074'),
  },
  {
    text: '我选中的这一段画面里是什么？把它换成混剪视频里湖景的那几秒。',
    pick: async (p) => {
      const l = (await shownAt(p, 4.5))[0];
      return l ? { t: 3.5, to: 5.5, layers: [l.id] } : undefined;
    },
    done: shows(4.5, 'mixkit-montage-4211', (l) => clipAt(l, 4.5) >= 6),
  },
];

const { values: flags } = parseArgs({ options: { runs: { type: 'string', default: '1' }, out: { type: 'string', default: 'run' } } });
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
      // a shell command waits for the person to allow it, and no one is here to: say so instead of hanging the turn
      const r = name === 'bash' ? { ok: false, text: "No shell in this conversation: use MOGA's tools." } : await tools.call(name, input);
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

const named = (c: { tool: string; input: unknown }, op: string) => c.tool === op || (c.tool === 'run' && JSON.stringify(c.input).includes(`"${op}"`));

/** One conversation, new, on the project as the last one left it. */
async function turn(p: Project, step: Step) {
  requests = [];
  calls = [];
  const chats = new Chats(p, REPO);
  const on = tsxNames(p).includes('cafe-promo') ? 'cafe-promo' : undefined;
  const chat = chats.create('deepseek', on);
  const pick = await step.pick?.(p);
  const t0 = Date.now();
  // a turn that hangs (a request or a render that never answers) counts as not done after ten minutes
  const hung = new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out after 600 s')), 600_000).unref());
  const { reply } = await Promise.race([
    chats.send({ chat: chat.id, text: step.text, ...(pick ? { quotes: [{ kind: 'moment', composition: 'cafe-promo', ...pick }] } : {}) }),
    hung,
  ]).catch((e: Error) => ({ reply: { status: 'error', error: e.message, text: '' } as { status: string; error?: string; text: string } }));
  const sum = (f: (r: (typeof requests)[number]) => number) => requests.reduce((a, r) => a + f(r), 0);
  return {
    status: reply.status,
    error: reply.error,
    reply: reply.text,
    s: (Date.now() - t0) / 1000,
    requests: requests.length,
    calls: calls.length,
    looks: calls.filter((c) => named(c, 'look')).length,
    describes: calls.filter((c) => named(c, 'describe')).length,
    tools: calls.map((c) => c.tool + (c.tool === 'run' ? `:${(c.input as { name?: string })?.name ?? ''}` : '')),
    trace: calls,
    input: sum((r) => r.input),
    cached: sum((r) => r.cached),
    output: sum((r) => r.output),
    cost: sum((r) => r.cost),
    done: await step.done(p),
  };
}

const dl = downloads();
const steps = STEPS;
const report: { run: number; step: number; text: string; picked?: boolean; [k: string]: unknown }[] = [];
for (let k = 0; k < Number(flags.runs); k++) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-describe-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, {
    recursive: true,
    filter: (s) => !s.includes(`${path.sep}out`) && !s.includes(`${path.sep}golden`),
  });
  const p = new Project(dir);
  // the person drops the downloads on the library: the Studio imports each, as import_file
  const ctx = createContext(dir);
  for (const f of fs.readdirSync(dl)) await registry.run('import_file', { path: path.join(dl, f), copy: true }, ctx);
  await ctx.renderer.close();
  for (const [n, step] of steps.entries()) {
    const r = await turn(p, step);
    report.push({ run: k + 1, step: n + 1, text: step.text, ...r });
    console.log(
      `run ${k + 1} step ${n + 1} ${r.done ? 'done' : 'NOT DONE'}  ${r.requests} req  ${r.calls} calls (${r.tools.join(' ')})  ${r.input} in (${r.cached} cached)  ${r.output} out  $${r.cost.toFixed(4)}  ${r.s.toFixed(1)}s`,
    );
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
type Row = { done: boolean; requests: number; calls: number; looks: number; input: number; output: number; cost: number; s: number };
const rows = report as unknown as (Row & { run: number; step: number })[];
const runs = Number(flags.runs);
const per = (f: (r: Row) => number) => rows.reduce((a, r) => a + f(r), 0) / runs;
const total = {
  done: `${rows.filter((r) => r.done).length}/${rows.length}`,
  requests: per((r) => r.requests),
  calls: per((r) => r.calls),
  looks: per((r) => r.looks),
  input: Math.round(per((r) => r.input)),
  output: Math.round(per((r) => r.output)),
  cost: per((r) => r.cost),
  s: per((r) => r.s),
};
console.log('per project (all steps, mean of runs)', JSON.stringify(total));
fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'out/bench', `describe-${flags.out}.json`), JSON.stringify({ model: DEEPSEEK.model, total, steps: report }, null, 2));
process.exit(0);
