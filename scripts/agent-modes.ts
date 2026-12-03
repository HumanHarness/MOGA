// Chat modes A/B (DP8), measured live: the same requests, each in a fresh project and a fresh conversation, with the
// newest DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY), in a chat with no mode and in a chat in the request's mode
// (motion or edit). Per run: seconds, model requests, tool calls, input / cached / output tokens, cost, whether the
// result does what was asked (a check on the compiled composition), lint errors left, and a contact sheet to judge.
//   node scripts/agent-modes.ts <arm: plain | mode> [runs=2] [task ids,…]     (behind a proxy: NODE_USE_ENV_PROXY=1)
// Run it in a checkout of main too (copy this file there) for main's own numbers: there every arm is plain.
// Writes out/bench/modes-<arm>.json (BENCH_OUT) and sheets under out/bench/modes-<arm>/.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chats } from '../agent/chat.ts';
import { ENGINES, desktopTools, DEEPSEEK } from '../agent/engines.ts';
import { apiTurn, type Tools } from '../agent/api-chat.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { layerProps } from '../core/core.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arm = process.argv[2] === 'mode' ? 'mode' : 'plain';
const runs = Number(process.argv[3] ?? 2);
const only = process.argv[4]?.split(',');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
// OpenCode Go's list price for DeepSeek V4.1 Flash, $ per million tokens (off-peak; peak hours double it)
const PRICE = { input: 0.15, cached: 0.003, output: 0.6 };

type L = { id: string; type?: string; start: number; end: number; props: Record<string, any>; group: string };
type Sound = { src: string; at?: number; in?: number; dur?: number; volume?: number; fadeIn?: number; fadeOut?: number };
type View = { layers: L[]; sounds: Sound[]; length: number; texts: string[]; at: (t: number, id: string) => Record<string, any> | undefined };
type Task = { id: string; mode: 'motion' | 'edit'; turns: string[]; setup?: (dir: string) => void; done: (v: View) => string[] };

// ---------------------------------------------------------------- the project every run starts from
const SAMPLE = path.join(REPO, 'examples/sample/media');
const fixture = path.join(os.tmpdir(), 'moga-modes-fixture');
function makeFixture() {
  if (fs.existsSync(path.join(fixture, 'done'))) return;
  fs.rmSync(fixture, { recursive: true, force: true });
  fs.cpSync(path.join(REPO, 'examples/tobs'), fixture, {
    recursive: true,
    filter: (s) => !/[\\/](out|golden|compositions|locales)([\\/]|$)/.test(s.slice(REPO.length)),
  });
  fs.mkdirSync(path.join(fixture, 'compositions'), { recursive: true });
  fs.mkdirSync(path.join(fixture, 'media'), { recursive: true });
  for (const f of ['street.webp', 'coffee.webp', 'desk.webp', 'app.webm', 'music.mp3']) fs.copyFileSync(path.join(SAMPLE, f), path.join(fixture, 'media', f));
  const ff = (args: string[]) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args]);
    if (r.status) throw new Error(r.stderr.toString());
  };
  // an interview (picture and a voice-like tone) and a city clip with its own street sound
  ff([
    '-f',
    'lavfi',
    '-i',
    'smptebars=size=1280x720:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:beep_factor=3',
    '-t',
    '20',
    '-c:v',
    'libvpx',
    '-b:v',
    '600k',
    '-c:a',
    'libopus',
    '-shortest',
    path.join(fixture, 'media/interview.webm'),
  ]);
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=1280x720:rate=30',
    '-f',
    'lavfi',
    '-i',
    'anoisesrc=color=brown:amplitude=0.2',
    '-t',
    '8',
    '-c:v',
    'libvpx',
    '-b:v',
    '600k',
    '-c:a',
    'libopus',
    '-shortest',
    path.join(fixture, 'media/city.webm'),
  ]);
  fs.writeFileSync(
    path.join(fixture, 'compositions/main.json'),
    JSON.stringify(
      {
        version: 2,
        meta: { title: 'Main', width: 1920, height: 1080, fps: 30, bpm: 120, theme: 'light', background: '{md.sys.color.surface}', duration: 10 },
        elements: [],
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(path.join(fixture, 'done'), '');
}
/** Descriptions as an earlier look would have left them: both arms find media by words, not by looking. */
async function describeMedia(dir: string) {
  const ctx = createContext(dir);
  const d = (ref: string, text: string, spans?: { from: number; to: number; text: string }[]) =>
    registry.run('describe', { ref, text, ...(spans ? { spans } : {}) }, ctx);
  await d('media/interview.webm', 'Vain (MOGA 创始人) 面对镜头讲话的采访，20 秒，有人声。', [
    { from: 0, to: 6, text: '介绍 MOGA 是什么（一句完整的话，6.0 秒处停顿）' },
    { from: 6, to: 12, text: '讲审片：圈出来、说一句话、变成规则（12.0 秒处停顿）' },
    { from: 12, to: 20, text: '讲接下来要做什么' },
  ]);
  await d('media/city.webm', '城市夜景街道，车流经过，8 秒，有街道环境声。');
  await d('media/app.webm', 'MOGA 应用的录屏：在预览上圈出一个区域并留言，7 秒，无声。');
  await d('media/street.webp', '城市街道的照片，白天，行人和店铺。');
  await d('media/coffee.webp', '一杯拿铁咖啡的特写照片，暖色。');
  await d('media/desk.webp', '书桌上的笔记本电脑，明亮的工作环境照片。');
  await d('media/music.mp3', '轻快的广告配乐，120 BPM，37 秒。');
}
/** A cut already on the timeline, written as plain elements so both arms start from the same document. */
function existingCut(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  const full = { x: 960, y: 540, w: 1920, h: 1080, fit: 'cover' };
  doc.meta.duration = 9;
  doc.elements = [
    {
      id: 'cut',
      type: 'composition',
      start: 0,
      end: 9,
      elements: [
        { id: 'street', type: 'image', start: 0, end: 3, bleed: true, props: { src: 'media/street.webp', ...full } },
        { id: 'coffee', type: 'image', start: 3, end: 6, bleed: true, props: { src: 'media/coffee.webp', ...full } },
        { id: 'desk', type: 'image', start: 6, end: 9, bleed: true, props: { src: 'media/desk.webp', ...full } },
      ],
    },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}
function existingInterview(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 12;
  doc.elements = [
    {
      id: 'cut',
      type: 'composition',
      start: 0,
      end: 12,
      elements: [
        {
          id: 'interview',
          type: 'video',
          start: 0,
          end: 12,
          bleed: true,
          props: { src: 'media/interview.webm', in: 0, x: 960, y: 540, w: 1920, h: 1080, fit: 'cover' },
        },
        { id: 'interview-sound', type: 'audio', start: 0, end: 12, props: { src: 'media/interview.webm', in: 0, volume: 1 } },
      ],
    },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}

/** A card and its label at the left, or a ball up high: something to move. */
function cardAndLabel(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 4;
  doc.elements = [
    { id: 'card', type: 'shape', props: { x: 400, y: 500, w: 360, h: 220, fill: '{md.sys.color.primary-container}', radius: '{md.sys.shape.corner.large}' } },
    { id: 'label', type: 'text', props: { text: '跟随', x: 400, y: 680, fontSize: 40, color: '{md.sys.color.on-surface}' } },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}
function ball(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 3;
  doc.elements = [
    { id: 'ball', type: 'shape', props: { x: 960, y: 200, w: 160, h: 160, fill: '{md.sys.color.primary}', radius: '{md.sys.shape.corner.full}' } },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}

// ---------------------------------------------------------------- what each request is checked for
const near = (a: number, b: number, tol = 0.15) => Math.abs(a - b) <= tol;
const has = (v: View, s: string) => v.texts.some((t) => t.includes(s));
const footage = (v: View) => v.layers.filter((l) => (l.type === 'video' || l.type === 'image') && (l.props.w ?? 0) >= 1900);
const fileOf = (src: string) =>
  String(src)
    .replace(/^\/?media\//, '')
    .replace(/^media:/, '');
/** Every check that fails, in words ([] = done). */
const TASKS: Task[] = [
  {
    id: 'm-follow',
    mode: 'motion',
    setup: cardAndLabel,
    turns: ['从 0.5 秒开始，卡片在 1 秒内从左边移到右边（x 到 1500）；下面的标签跟着卡片走，但要慢半拍，最后停在卡片下面。'],
    done: (v) => {
      const out: string[] = [];
      const cardEnd = v.at(3, 'card'),
        labelEnd = v.at(3, 'label');
      if (!cardEnd || Math.abs(cardEnd.x - 1500) > 40) out.push(`card ends at x ${cardEnd?.x}`);
      if (!labelEnd || !cardEnd || Math.abs(labelEnd.x - cardEnd.x) > 40) out.push(`label ends at x ${labelEnd?.x}`);
      // half-way across, the label is behind the card
      const mid = Array.from({ length: 90 }, (_, k) => k / 30).find((t) => (v.at(t, 'card')?.x ?? 0) >= 950);
      const lag = mid === undefined ? 0 : v.at(mid, 'card')!.x - v.at(mid, 'label')!.x;
      if (!(lag > 40)) out.push(`label does not lag (${lag.toFixed(0)} px behind when the card is half-way)`);
      return out;
    },
  },
  {
    id: 'm-squash',
    mode: 'motion',
    setup: ball,
    turns: ['让小球从 0.3 秒开始掉下来，落到 y=850 的地面上，下落时拉长、落地时压扁，然后弹一下停住。'],
    done: (v) => {
      const out: string[] = [];
      const end = v.at(2.9, 'ball');
      if (!end || Math.abs(end.y - 850) > 40) out.push(`ball ends at y ${end?.y}`);
      // deformed at some point: stretch, or keys on scale / w / h
      const deformed = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2].some((t) => {
        const p = v.at(t, 'ball');
        return p && (p.stretch || Math.abs((p.w ?? 160) - (p.h ?? 160)) > 8 || (p.scaleX && p.scaleX !== p.scaleY));
      });
      if (!deformed) out.push('never squashes or stretches');
      return out;
    },
  },
  {
    id: 'm-title-list',
    mode: 'motion',
    turns: ['做一个开场：标题 Team of Bots，副标题“一支自己的 Bot 团队”；标题走完后接一个三点列表：会写代码、会审片、会记住你的口味。'],
    done: (v) => [
      ...['Team of Bots', '一支自己的 Bot 团队', '会写代码', '会审片', '会记住你的口味'].filter((s) => !has(v, s)).map((s) => `no text "${s}"`),
      ...(() => {
        const title = v.layers.find((l) => String(l.props.text ?? '').includes('Team of Bots'));
        const item = v.layers.find((l) => String(l.props.text ?? '').includes('会写代码'));
        return title && item && item.start < title.end - 0.6 ? ['the list arrives while the title is still up'] : [];
      })(),
    ],
  },
  {
    id: 'm-lower-third',
    mode: 'motion',
    turns: ['在 2 秒的时候加一个人名条：Vain，MOGA 创始人，停 4 秒左右再走。'],
    done: (v) => {
      const name = v.layers.find((l) => String(l.props.text ?? '').includes('Vain'));
      return [
        ...(name ? [] : ['no "Vain"']),
        ...(has(v, 'MOGA 创始人') ? [] : ['no role']),
        ...(name && !near(name.start, 2, 0.35) ? [`name shows at ${name.start}`] : []),
      ];
    },
  },
  {
    id: 'm-end-card',
    mode: 'motion',
    turns: ['做一个结尾卡：大标题 MOGA，一个“免费试用”的按钮，下面写 trymoga.app。'],
    done: (v) => ['MOGA', '免费试用', 'trymoga.app'].filter((s) => !has(v, s)).map((s) => `no text "${s}"`),
  },
  {
    id: 'm-quote',
    mode: 'motion',
    turns: ['做一段引用：“好的动画，是看不见的。” 署名：一位动画师。字一个个出来。'],
    done: (v) => {
      const q = v.layers.find((l) => String(l.props.text ?? '').includes('看不见'));
      return [...(q ? [] : ['no quote']), ...(has(v, '动画师') ? [] : ['no attribution']), ...(q && !q.props.split ? ['the quote is not split'] : [])];
    },
  },
  {
    id: 'e-montage',
    mode: 'edit',
    turns: [
      '用素材剪一个快剪：街道、咖啡、桌面三张照片和城市夜景视频，配乐用 music.mp3。音乐 120 BPM，每 2 拍切一次，一共 8 个镜头（素材可以重复用），结尾音乐淡出。',
    ],
    done: (v) => {
      const shots = footage(v).sort((a, b) => a.start - b.start);
      const out: string[] = [];
      if (shots.length < 8) out.push(`${shots.length} shots, not 8`);
      const off = shots.filter((s) => !near(s.end - s.start, 1, 0.07));
      if (off.length) out.push(`${off.length} shots not 2 beats (1 s)`);
      for (let k = 1; k < shots.length; k++) if (shots[k].start - shots[k - 1].end > 0.04) out.push(`gap before ${shots[k].id}`);
      const music = v.sounds.filter((s) => fileOf(s.src).includes('music'));
      if (!music.length) out.push('no music');
      else if (!music.some((m) => (m.fadeOut ?? 0) >= 0.5)) out.push('music does not fade out');
      return out;
    },
  },
  {
    id: 'e-interview',
    mode: 'edit',
    turns: [
      '用采访素材剪一段 12 秒：采访声音全程保留。6 秒到 9 秒用 app 录屏盖住采访画面（采访声音不断）。配乐 music.mp3 压在人声下面。开头给 Vain 加一个人名条，头衔 MOGA 创始人。',
    ],
    done: (v) => {
      const out: string[] = [];
      const voice = v.sounds.filter((s) => fileOf(s.src).includes('interview'));
      const covered = voice.reduce((a, s) => a + (s.dur ?? 0), 0);
      if (!voice.length) out.push('no interview sound');
      else if (covered < 11.5) out.push(`interview sound covers ${covered.toFixed(1)} s, not 12`);
      const app = v.layers.find((l) => String(l.props.src ?? '').includes('app') || /media:app/.test(String(l.props.src)));
      if (!app) out.push('no app cutaway');
      else if (!near(app.start, 6, 0.2) || !near(app.end, 9, 0.2)) out.push(`app cutaway at ${app.start}–${app.end}`);
      const music = v.sounds.filter((s) => fileOf(s.src).includes('music'));
      if (!music.length) out.push('no music');
      else if (Math.max(...music.map((m) => m.volume ?? 1)) > 0.5 && !music.some((m) => (m.volume ?? 1) <= 0.4)) out.push('music not under the voice');
      if (!has(v, 'Vain')) out.push('no lower third');
      return out;
    },
  },
  {
    id: 'e-ripple',
    mode: 'edit',
    setup: existingCut,
    turns: ['把第二个镜头（咖啡）剪短 1 秒，后面的镜头往前补上，不要留空。'],
    done: (v) => {
      const shots = footage(v).sort((a, b) => a.start - b.start);
      const coffee = shots.find((s) => String(s.props.src).includes('coffee') || s.id.includes('coffee'));
      const desk = shots.find((s) => String(s.props.src).includes('desk') || s.id.includes('desk'));
      const out: string[] = [];
      if (!coffee || !near(coffee.end - coffee.start, 2, 0.05)) out.push(`coffee lasts ${coffee ? coffee.end - coffee.start : '-'}`);
      if (!desk || !near(desk.start, 5, 0.05)) out.push(`desk starts at ${desk?.start}`);
      if (desk && !near(desk.end - desk.start, 3, 0.05)) out.push(`desk lasts ${desk.end - desk.start}`);
      return out;
    },
  },
  {
    id: 'e-subtitles',
    mode: 'edit',
    setup: existingInterview,
    turns: ['给采访加字幕：0 到 3 秒“大家好，我是 Vain”，3 到 6 秒“今天聊聊 MOGA 是什么”，6 到 9 秒“以及我们怎么审片”。'],
    done: (v) => {
      const lines: [string, number, number][] = [
        ['大家好，我是 Vain', 0, 3],
        ['今天聊聊 MOGA 是什么', 3, 6],
        ['以及我们怎么审片', 6, 9],
      ];
      return lines.flatMap(([s, a, b]) => {
        const l = v.layers.find((x) => String(x.props.text ?? '').includes(s));
        if (!l) return [`no "${s}"`];
        return near(l.start, a, 0.2) && near(l.end, b, 0.2) ? [] : [`"${s}" at ${l.start}–${l.end}`];
      });
    },
  },
];

// ---------------------------------------------------------------- the run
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

let requests: { input: number; cached: number; output: number }[] = [];
let calls: { tool: string; ok: boolean; ms: number; error?: string }[] = [];
ENGINES.deepseek.turn = (i, on) => {
  const tools = desktopTools(i);
  const measured: Tools = {
    ...tools,
    async call(name, input) {
      const t0 = performance.now();
      const r = await tools.call(name, input);
      calls.push({
        tool: name === 'run' ? `run:${(input as { name?: string })?.name}` : name,
        ok: r.ok,
        ms: Math.round(performance.now() - t0),
        ...(r.ok ? {} : { error: r.text.slice(0, 300) }),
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

function view(p: Project): View {
  const c = p.compiled({ composition: 'main' });
  const layers = c.groups.flatMap((g) =>
    g.layers.map((l) => ({ id: l.id, type: l.type, start: +l.start.toFixed(3), end: +l.end.toFixed(3), props: l.props as Record<string, any>, group: g.id })),
  );
  return {
    at: (t, id) => {
      const l = c.groups.flatMap((g) => g.layers).find((x) => x.id === id);
      return l && layerProps(l, t - l.start, c);
    },
    layers,
    sounds: (c.meta.sounds ?? []) as Sound[],
    length: c.frames / c.meta.fps,
    // a component's words are in its attrs (a button's label)
    texts: layers.flatMap((l) =>
      l.type === 'text' ? [String(l.props.text ?? '')] : l.type === 'component' ? Object.values(l.props.attrs ?? {}).map(String) : [],
    ),
  };
}

makeFixture();
const outDir = path.join(REPO, 'out/bench', `modes-${arm}`);
fs.mkdirSync(outDir, { recursive: true });
const report: unknown[] = [];
for (const task of TASKS.filter((t) => !only || only.includes(t.id)))
  for (let run = 1; run <= runs; run++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-modes-${task.id}-`));
    fs.cpSync(fixture, dir, { recursive: true });
    task.setup?.(dir);
    await describeMedia(dir);
    const project = new Project(dir);
    const chats = new Chats(project, REPO);
    // main's create takes no mode: the fourth argument is ignored there
    const chat = (chats.create as (...a: unknown[]) => { id: string })('deepseek', 'main', undefined, arm === 'mode' ? task.mode : undefined);
    requests = [];
    calls = [];
    const t0 = Date.now();
    let status = 'done',
      error = '',
      reply = '';
    for (const text of task.turns) {
      const r = await chats.send({ chat: chat.id, text }).catch((e: Error) => ({ reply: { status: 'error', error: e.message, text: '' } }));
      status = r.reply.status ?? 'done';
      error = (r.reply as { error?: string }).error ?? '';
      reply = r.reply.text;
    }
    const s = Math.round((Date.now() - t0) / 1000);
    let fails: string[] = [];
    let lintErrors = -1;
    let sheet = '';
    try {
      fails = task.done(view(project));
      const ctx = createContext(dir);
      const issues = (await registry.run('lint', { composition: 'main' }, ctx)) as { severity: string }[] | { issues: { severity: string }[] };
      const list = Array.isArray(issues) ? issues : (issues.issues ?? []);
      lintErrors = list.filter((x) => x.severity === 'error').length;
      const look = (await registry.run('look', { composition: 'main', grid: '3x3', max_edge: 960 }, ctx)) as { file?: string };
      if (look.file) {
        sheet = path.join(outDir, `${task.id}-${run}.jpg`);
        fs.copyFileSync(path.isAbsolute(look.file) ? look.file : path.join(dir, look.file), sheet);
      }
    } catch (e) {
      fails.push(`check failed: ${(e as Error).message}`);
    }
    const input = requests.reduce((a, r) => a + r.input, 0);
    const cached = requests.reduce((a, r) => a + r.cached, 0);
    const output = requests.reduce((a, r) => a + r.output, 0);
    const cost = ((input - cached) * PRICE.input + cached * PRICE.cached + output * PRICE.output) / 1e6;
    const row = {
      task: task.id,
      mode: task.mode,
      arm,
      run,
      status,
      error,
      done: fails.length === 0,
      fails,
      s,
      requests: requests.length,
      tools: calls.length,
      calls,
      input,
      cached,
      output,
      cost,
      lintErrors,
      sheet,
      reply,
    };
    report.push(row);
    console.log(
      `${task.id.padEnd(14)} #${run} ${row.done ? 'DONE' : 'FAIL'} ${String(s).padStart(4)}s ${String(row.requests).padStart(2)} req ${String(row.tools).padStart(2)} tools ` +
        `${String(input).padStart(7)} in ${String(output).padStart(6)} out $${cost.toFixed(4)} lint ${lintErrors}  ${calls.map((c) => c.tool + (c.ok ? '' : '!')).join(' ')}${fails.length ? '  ✗ ' + fails.join('; ') : ''}${error ? '  ERR ' + error.slice(0, 120) : ''}`,
    );
    fs.writeFileSync(process.env.BENCH_OUT || path.join(REPO, `out/bench/modes-${arm}.json`), JSON.stringify({ model: DEEPSEEK.model, arm, report }, null, 2));
    if (process.env.BENCH_KEEP) console.log(`kept ${task.id} #${run} ${dir}`);
    else fs.rmSync(dir, { recursive: true, force: true });
  }
process.exit(0);
