// Edit mode A/B, measured live: footage edits (a beat montage, an interview with a cutaway, a ripple trim,
// subtitles, a 30-second cut from everything), each in a fresh project and a fresh conversation, with the newest DeepSeek
// on OpenCode Go (OPENCODE_GO_API_KEY). Arm "design" is main's conversation; arm "edit" is new_chat { mode: "edit" } (modes.ts).
// The tasks and checks are the editing bench's (scripts/agent-editing.ts on the props-description branch).
//   node scripts/agent-edit-ab.ts [runs=3] [arms=design,edit] [task ids,…]     (behind a proxy: NODE_USE_ENV_PROXY=1)
// Writes out/bench/agent-edit-ab.json and, for run 1, out/bench/edit-ab/<task>-<arm>.mp4 (960×540, draft, with sound).
// The starting cuts are written as JSON and converted to TSX before the turn, as opening the project does; the checks
// read compositions/main.tsx (scripts/bench-tsx.ts).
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
import { num, readComposition, type Placed, type Plain } from './bench-tsx.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const runs = Number(process.argv[2] || 3);
const ARMS = (process.argv[3] || 'design,edit').split(',');
const only = process.argv[4]?.split(',');
const TIMEOUT = Number(process.env.BENCH_TIMEOUT || 600) * 1000;
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
// OpenCode Go's list price for DeepSeek V4.1 Flash, $ per million tokens (off-peak; peak hours double it)
const PRICE = { input: 0.15, cached: 0.003, output: 0.6 };

type L = { id: string; type?: string; start: number; end: number; props: Record<string, any>; group?: string };
type Sound = { src: string; at?: number; in?: number; dur?: number; volume?: number; fadeIn?: number; fadeOut?: number };
type View = { layers: L[]; sounds: Sound[]; length: number; texts: string[] };
type Task = { id: string; turns: string[]; setup?: (dir: string) => void; done: (v: View) => string[] };

// ---------------------------------------------------------------- the project every run starts from
const SAMPLE = path.join(REPO, 'examples/sample/media');
const fixture = path.join(os.tmpdir(), 'moga-edit-ab-fixture');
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
/** The same three shots as a sequence: each says only how long it lasts, and a subtitle rides on the coffee shot. */
function sequenceCut(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  const full = { x: 960, y: 540, w: 1920, h: 1080, fit: 'cover' };
  delete doc.meta.duration;
  doc.sequence = true;
  doc.elements = [
    { id: 'street', type: 'image', dur: 3, bleed: true, props: { src: 'media/street.webp', ...full } },
    { id: 'coffee', type: 'image', dur: 3, bleed: true, props: { src: 'media/coffee.webp', ...full } },
    { id: 'desk', type: 'image', dur: 3, bleed: true, props: { src: 'media/desk.webp', ...full } },
    {
      id: 'sub',
      type: 'text',
      attach: { to: 'coffee', at: 0.5 },
      dur: 2,
      props: { text: '一杯咖啡', x: 960, y: 980, fontSize: 48, color: '#ffffff', fontWeight: 600, shadow: true },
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
    id: 'e-montage',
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
    id: 's-ripple',
    setup: sequenceCut,
    turns: ['把第二个镜头（咖啡）剪短 1 秒，后面的镜头往前补上，不要留空。'],
    done: (v) => {
      const at = (id: string) => v.layers.find((l) => l.id === id || String(l.props.src ?? '').includes(id));
      const coffee = at('coffee'),
        desk = at('desk'),
        sub = v.layers.find((l) => String(l.props.text ?? '').includes('咖啡'));
      const out: string[] = [];
      if (!coffee || !near(coffee.end - coffee.start, 2, 0.05)) out.push(`coffee lasts ${coffee ? coffee.end - coffee.start : '-'}`);
      if (!desk || !near(desk.start, 5, 0.05) || !near(desk.end - desk.start, 3, 0.05)) out.push(`desk at ${desk?.start}–${desk?.end}`);
      if (!sub || !near(sub.start, 3.5, 0.05)) out.push(`subtitle at ${sub?.start}`);
      if (!near(v.length, 8, 0.05)) out.push(`${v.length} s long, not 8`);
      return out;
    },
  },
  {
    id: 's-insert',
    setup: sequenceCut,
    turns: ['在街道和咖啡之间插入 2 秒的 app 录屏（media/app.webm，从头开始）。'],
    done: (v) => {
      const at = (id: string) => v.layers.find((l) => l.id === id || String(l.props.src ?? '').includes(id));
      const app = at('app'),
        coffee = at('coffee'),
        desk = at('desk'),
        sub = v.layers.find((l) => String(l.props.text ?? '').includes('咖啡'));
      const out: string[] = [];
      if (!app || !near(app.start, 3, 0.05) || !near(app.end, 5, 0.05)) out.push(`app at ${app?.start}–${app?.end}`);
      if (!coffee || !near(coffee.start, 5, 0.05)) out.push(`coffee starts at ${coffee?.start}`);
      if (!desk || !near(desk.start, 8, 0.05)) out.push(`desk starts at ${desk?.start}`);
      if (!sub || !near(sub.start, 5.5, 0.05)) out.push(`subtitle at ${sub?.start}`);
      if (!near(v.length, 11, 0.05)) out.push(`${v.length} s long, not 11`);
      return out;
    },
  },
  {
    id: 'e-subtitles',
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
  {
    id: 'e-long',
    turns: [
      '用所有素材剪一支 30 秒左右的 MOGA 介绍片：开头 4 秒城市夜景视频（带它自己的街道声），然后是 12 秒采访（采访声音全程不断，中间 3 秒用 app 录屏盖住画面），采访开头给 Vain 加人名条（MOGA 创始人），采访里给三句话配字幕；最后用街道、咖啡、桌面三张照片按音乐节拍快切收尾。music.mp3 全片铺底，采访时压低，结尾淡出。',
    ],
    done: (v) => {
      const out: string[] = [];
      if (v.length < 25 || v.length > 36) out.push(`${v.length.toFixed(1)} s long`);
      const shots = footage(v).sort((a, b) => a.start - b.start);
      if (shots.length < 6) out.push(`${shots.length} shots`);
      for (let k = 1; k < shots.length; k++)
        if (
          shots[k].start - shots[k - 1].end > 0.04 &&
          !shots.some((x) => x.start <= shots[k - 1].end && x.end >= shots[k].start && x !== shots[k] && x !== shots[k - 1])
        )
          out.push(`gap before ${shots[k].id}`);
      const voice = v.sounds.filter((s) => fileOf(s.src).includes('interview'));
      if (voice.reduce((a, s) => a + (s.dur ?? 0), 0) < 11.5) out.push('interview sound under 12 s');
      if (!v.sounds.some((s) => fileOf(s.src).includes('city'))) out.push('no city sound');
      if (!v.layers.some((l) => String(l.props.src ?? '').includes('app'))) out.push('no app cutaway');
      const music = v.sounds.filter((s) => fileOf(s.src).includes('music'));
      if (!music.length) out.push('no music');
      else {
        if (!music.some((m) => (m.fadeOut ?? 0) >= 0.5)) out.push('music does not fade out');
        if (!music.some((m) => (m.volume ?? 1) <= 0.4)) out.push('music not under the voice');
      }
      if (!has(v, 'Vain')) out.push('no name strap');
      if (v.layers.filter((l) => l.type === 'text').length < 4) out.push('fewer than 3 subtitles and a strap');
      return out;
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

/** The composition in TSX (scripts/bench-tsx.ts) as the checks read it: its pictures and words, its sounds. */
async function view(dir: string): Promise<View> {
  const { all, length } = await readComposition(dir, 'main');
  const shown = all.filter((p) => p.tag !== 'Audio' && p.tag !== 'Group' && p.tag !== 'Composition');
  const type = (p: Placed) => (p.component ? 'component' : p.tag.toLowerCase());
  const layers = shown.map((p) => ({ id: p.id, type: type(p), start: p.start, end: p.end, props: p.attrs as Record<string, any>, group: p.parent }));
  const n = (v: Plain | undefined) => (typeof v === 'number' ? v : undefined);
  // a picture is silent in TSX: a clip's sound is an Audio of its own, from its start to its parent's end
  const sounds = all
    .filter((p) => p.tag === 'Audio' && !p.attrs.muted)
    .map((p) => ({
      src: String(p.attrs.src ?? ''),
      at: p.start,
      in: n(p.attrs.offset),
      dur: +(p.end - p.start).toFixed(3),
      // a volume keyed under the voice counts at its lowest
      volume: num(p.attrs.volume, 'min'),
      fadeIn: n(p.attrs.fadeIn),
      fadeOut: n(p.attrs.fadeOut),
    }));
  return {
    layers,
    sounds,
    length,
    // the words on screen: a text's, and a component's text attributes (a lower third's name)
    texts: shown.flatMap((p) => (p.tag === 'Text' || p.component ? Object.values(p.attrs).filter((v): v is string => typeof v === 'string') : [])),
  };
}

makeFixture();
const outDir = path.join(REPO, 'out/bench', 'edit-ab');
fs.mkdirSync(outDir, { recursive: true });
const report: unknown[] = [];
for (let run = 1; run <= runs; run++)
  for (const task of TASKS.filter((t) => !only || only.includes(t.id)))
    for (const arm of ARMS) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-editing-${task.id}-`));
      fs.cpSync(fixture, dir, { recursive: true });
      task.setup?.(dir);
      await describeMedia(dir);
      // the project in TSX, as opening it leaves it (convertOnOpen): the turns and the checks work on compositions/main.tsx
      await registry.run('convert_project', {}, createContext(dir));
      const project = new Project(dir);
      const chats = new Chats(project, REPO);
      const chat = chats.create({ engine: 'deepseek', ...(arm === 'edit' ? { mode: 'edit' as const } : {}) }, 'main');
      const timer = setTimeout(() => chats.stop(chat.id), TIMEOUT);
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
      clearTimeout(timer);
      const s = Math.round((Date.now() - t0) / 1000);
      let fails: string[] = [];
      let lintErrors = -1;
      let sheet = '';
      try {
        fails = task.done(await view(dir));
        const ctx = createContext(dir);
        const issues = (await registry.run('lint', { composition: 'main' }, ctx)) as { severity: string }[] | { issues: { severity: string }[] };
        const list = Array.isArray(issues) ? issues : (issues.issues ?? []);
        lintErrors = list.filter((x) => x.severity === 'error').length;
        // a failed run keeps its document, to see what went wrong
        if (fails.length) fs.copyFileSync(path.join(dir, 'compositions/main.tsx'), path.join(outDir, `${task.id}-${arm}-${run}.fail.tsx`));
        if (run === 1 && process.env.BENCH_RENDER !== '0') {
          sheet = path.join(outDir, `${task.id}-${arm}.mp4`);
          await registry.run('render', { composition: 'main', scale: 0.5, quality: 'draft', out: sheet }, ctx);
          fs.copyFileSync(path.join(dir, 'compositions/main.tsx'), sheet.replace(/\.mp4$/, '.tsx'));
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
        arm,
        run,
        status,
        error,
        done: fails.length === 0,
        fails,
        s,
        requests: requests.length,
        firstInput: requests[0]?.input,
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
        `${task.id.padEnd(12)} ${arm.padEnd(4)} #${run} ${row.done ? 'DONE' : 'FAIL'} ${String(s).padStart(4)}s ${String(row.requests).padStart(2)} req ${String(row.tools).padStart(2)} tools ` +
          `${String(input).padStart(7)} in ${String(output).padStart(6)} out $${cost.toFixed(4)} lint ${lintErrors}  ${calls.map((c) => c.tool + (c.ok ? '' : '!')).join(' ')}${fails.length ? '  ✗ ' + fails.join('; ') : ''}${error ? '  ERR ' + error.slice(0, 120) : ''}`,
      );
      fs.writeFileSync(process.env.BENCH_OUT || path.join(REPO, 'out/bench/agent-edit-ab.json'), JSON.stringify({ model: DEEPSEEK.model, report }, null, 2));
      if (process.env.BENCH_KEEP) console.log(`kept ${task.id} #${run} ${dir}`);
      else fs.rmSync(dir, { recursive: true, force: true });
    }
process.exit(0);
