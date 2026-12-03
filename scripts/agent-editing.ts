// Editing footage, measured live: the same requests, each in a fresh project and a fresh conversation, with the newest
// DeepSeek on OpenCode Go (OPENCODE_GO_API_KEY). Per run: seconds, model requests, tool calls, input / cached / output
// tokens, cost, whether the result does what was asked (a check on the compiled composition), lint errors left, and a
// contact sheet to judge. Run it in this checkout and in one of main (copy this file there) to compare.
//   node scripts/agent-editing.ts <label> [runs=2] [task ids,…]     (behind a proxy: NODE_USE_ENV_PROXY=1)
// Writes out/bench/editing-<label>.json (BENCH_OUT) and sheets under out/bench/editing-<label>/; BENCH_KEEP=1 keeps
// each run's project (its path is printed) to render.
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
import { cameraProps } from '../core/depth.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arm = process.argv[2] || 'branch';
const runs = Number(process.argv[3] ?? 2);
const only = process.argv[4]?.split(',');
const key = process.env.OPENCODE_GO_API_KEY;
if (!key) throw new Error('set OPENCODE_GO_API_KEY');
// OpenCode Go's list price for DeepSeek V4.1 Flash, $ per million tokens (off-peak; peak hours double it)
const PRICE = { input: 0.15, cached: 0.003, output: 0.6 };

type L = { id: string; type?: string; start: number; end: number; props: Record<string, any>; group: string };
type Sound = { src: string; at?: number; in?: number; dur?: number; volume?: number; fadeIn?: number; fadeOut?: number };
type View = {
  layers: L[];
  sounds: Sound[];
  length: number;
  texts: string[];
  at: (t: number, id: string) => Record<string, any> | undefined;
  /** the camera's props at t (focus "@id" read as that element's z); a nested composition's by its id */
  camera: (t: number, of?: string) => Record<string, any> | undefined;
  shared: (id: string) => boolean;
};
type Task = { id: string; turns: string[]; setup?: (dir: string) => void; done: (v: View) => string[] };

// ---------------------------------------------------------------- the project every run starts from
const SAMPLE = path.join(REPO, 'examples/sample/media');
const fixture = path.join(os.tmpdir(), `moga-editing-fixture-${arm}`);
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

/** A frame of several kinds of element, to restyle: what a model gets wrong is which props each kind has. */
function existingFrame(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 6;
  doc.elements = [
    { id: 'photo', type: 'image', props: { src: 'media/coffee.webp', x: 1300, y: 540, w: 900, h: 600, fit: 'cover' } },
    { id: 'card', type: 'shape', props: { x: 560, y: 540, w: 760, h: 520, fill: '#ffffff' } },
    { id: 'title', type: 'text', props: { text: '今日特调', x: 560, y: 470, fontSize: 96, color: '#111111' } },
    { id: 'price', type: 'text', props: { text: '¥ 28', x: 560, y: 620, fontSize: 56, color: '#444444' } },
    { id: 'music', type: 'audio', props: { src: 'media/music.mp3', volume: 1 } },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}
function existingStrap(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 6;
  doc.elements = [
    { id: 'bg', type: 'image', props: { src: 'media/street.webp', x: 960, y: 540, w: 1920, h: 1080, fit: 'cover' } },
    { id: 'strap', type: 'shape', props: { x: 480, y: 900, w: 720, h: 150, fill: '#ffffff' } },
    { id: 'who', type: 'text', props: { text: 'Vain', x: 480, y: 875, fontSize: 56, color: '#111111', fontWeight: 700 } },
    { id: 'role', type: 'text', props: { text: 'MOGA 创始人', x: 480, y: 935, fontSize: 32, color: '#555555' } },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}

/** A depth space already set up: a camera with a lens, a title in front and a photo far behind it. */
function existingDepth(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 6;
  doc.camera = { props: { lens: 1200, aperture: 30, focus: '@title' } };
  doc.elements = [
    { id: 'photo', type: 'image', props: { src: 'media/coffee.webp', x: 1100, y: 540, w: 1200, h: 800, fit: 'cover', z: -1500 } },
    { id: 'title', type: 'text', props: { text: '今日特调', x: 700, y: 540, fontSize: 120, color: '#111111', z: 0 } },
  ];
  fs.writeFileSync(f, JSON.stringify(doc, null, 2));
}
/** Two shots in a depth space and a logo of the outer composition that lasts across both. */
function existingShots(dir: string) {
  const f = path.join(dir, 'compositions/main.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.meta.duration = 6;
  doc.camera = { props: { lens: 1200, aperture: 20, focus: 0 } };
  const card = (id: string, x: number, z: number, fill: string) => ({ id, type: 'shape', props: { x, y: 540, w: 420, h: 300, fill, radius: 24, z } });
  doc.elements = [
    { id: 'shot1', type: 'composition', start: 0, end: 3, elements: [card('a1', 600, -800, '#1e88e5'), card('a2', 1320, 200, '#43a047')] },
    { id: 'shot2', type: 'composition', start: 3, end: 6, elements: [card('b1', 600, -600, '#e53935'), card('b2', 1320, 300, '#fdd835')] },
    { id: 'logo', type: 'text', start: 0, end: 6, props: { text: 'MOGA', x: 960, y: 540, fontSize: 96, color: '#111111', z: 0 } },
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
    id: 'p-restyle',
    setup: existingFrame,
    turns: [
      '改一下样式：标题改成红色 #d32f2f、字号 120、字距稍微拉开；白色卡片改成圆角 24，加一圈 4 像素的灰色描边 #cccccc；照片也改成圆角 24；音乐音量降到 0.3，结尾淡出 2 秒。',
    ],
    done: (v) => {
      const out: string[] = [];
      const el = (id: string) => v.layers.find((l) => l.id === id);
      const title = el('title'),
        card = el('card'),
        photo = el('photo');
      if (String(title?.props.color).toLowerCase() !== '#d32f2f') out.push(`title color ${title?.props.color}`);
      if (Number(title?.props.fontSize) !== 120) out.push(`title fontSize ${title?.props.fontSize}`);
      if (!(Number(title?.props.letterSpacing) > 0)) out.push(`title letterSpacing ${title?.props.letterSpacing}`);
      if (Number(card?.props.radius) !== 24) out.push(`card radius ${card?.props.radius}`);
      if (String(card?.props.stroke).toLowerCase() !== '#cccccc' || Number(card?.props.strokeWidth) !== 4)
        out.push(`card stroke ${card?.props.stroke} ${card?.props.strokeWidth}`);
      if (Number(photo?.props.radius) !== 24) out.push(`photo radius ${photo?.props.radius}`);
      const music = v.sounds.filter((s) => fileOf(s.src).includes('music'));
      if (!music.some((m) => near(m.volume ?? 1, 0.3, 0.01))) out.push(`music volume ${music.map((m) => m.volume)}`);
      if (!music.some((m) => near(m.fadeOut ?? 0, 2, 0.05))) out.push(`music fadeOut ${music.map((m) => m.fadeOut)}`);
      return out;
    },
  },
  {
    id: 'p-strap',
    setup: existingStrap,
    turns: ['人名条改成深蓝底 #0d47a1、名字和头衔都改成白色，整条（底和字）透明度 0.9，一起往上挪 40 像素，再加个阴影。'],
    done: (v) => {
      const out: string[] = [];
      const el = (id: string) => v.layers.find((l) => l.id === id);
      const strap = el('strap'),
        who = el('who'),
        role = el('role');
      if (String(strap?.props.fill).toLowerCase() !== '#0d47a1') out.push(`strap fill ${strap?.props.fill}`);
      for (const [l, c] of [
        [who, 'who'],
        [role, 'role'],
      ] as const)
        if (!/^#fff(fff)?$|^white$/i.test(String(l?.props.color))) out.push(`${c} color ${l?.props.color}`);
      for (const [l, y0, c] of [
        [strap, 900, 'strap'],
        [who, 875, 'who'],
        [role, 935, 'role'],
      ] as const) {
        if (!near(Number(l?.props.y), y0 - 40, 1)) out.push(`${c} y ${l?.props.y}`);
        if (!near(Number(l?.props.opacity ?? 1), 0.9, 0.01)) out.push(`${c} opacity ${l?.props.opacity}`);
      }
      if (!strap?.props.shadow) out.push('no shadow on the strap');
      return out;
    },
  },
  {
    id: 'd-fly',
    setup: existingFrame,
    turns: ['把这个画面做成有纵深的 3D 空间：卡片、标题和价格从很远的地方依次飞进来（前 2 秒内），进场时带一点旋转，加上景深模糊。'],
    done: (v) => {
      const out: string[] = [];
      const cam = v.camera(0);
      if (!(Number(cam?.lens) > 0)) out.push(`camera lens ${cam?.lens}`);
      if (!(Number(cam?.aperture) > 0)) out.push(`camera aperture ${cam?.aperture}`);
      for (const id of ['card', 'title', 'price']) {
        const a = v.at(0, id),
          b = v.at(3.5, id);
        if (!(Number(a?.z) <= -600)) out.push(`${id} z ${a?.z} at 0, not far`);
        if (Math.abs(Number(b?.z) || 0) > 300) out.push(`${id} z ${b?.z} at 3.5, not arrived`);
        if (!v.layers.some((l) => l.id === id) || Number(a?.rotate ?? 0) === Number(b?.rotate ?? 0)) out.push(`${id} does not turn on the way in`);
      }
      return out;
    },
  },
  {
    id: 'd-pull',
    setup: existingDepth,
    turns: ['2 秒到 3 秒之间，把焦点从标题慢慢拉到后面的照片上，之后一直对着照片。'],
    done: (v) => {
      const out: string[] = [];
      const f = (t: number) => Number(v.camera(t)?.focus);
      if (!near(f(1.9), 0, 30)) out.push(`focus ${f(1.9)} at 1.9, not on the title (0)`);
      if (!near(f(3.1), -1500, 30)) out.push(`focus ${f(3.1)} at 3.1, not on the photo (-1500)`);
      if (!near(f(5.9), -1500, 30)) out.push(`focus ${f(5.9)} at 5.9, not on the photo`);
      if (!(f(2.5) < -50 && f(2.5) > -1450)) out.push(`focus ${f(2.5)} at 2.5 jumps instead of pulling`);
      return out;
    },
  },
  {
    id: 'd-push',
    setup: existingDepth,
    turns: ['摄像机从 0 秒到 4 秒慢慢往前推进 600 像素，同时向右平移 200 像素，4 秒后停住。'],
    done: (v) => {
      const out: string[] = [];
      const a = v.camera(0),
        b = v.camera(4.2);
      if (!near(Number(b?.z) - Number(a?.z || 0), -600, 30)) out.push(`camera z ${a?.z} → ${b?.z}, not pushed in 600 (lower z)`);
      if (!near(Number(b?.x) - Number(a?.x), 200, 20)) out.push(`camera x ${a?.x} → ${b?.x}, not 200 right`);
      if (!near(Number(v.camera(5.5)?.z), Number(b?.z), 5)) out.push('camera keeps moving after 4 s');
      if (!(Number(v.camera(2)?.z) < -50)) out.push(`camera z ${v.camera(2)?.z} at 2: not moving yet`);
      return out;
    },
  },
  {
    id: 'd-cross',
    setup: existingShots,
    turns: [
      '让 MOGA 这个 logo 跨两个分镜，从最远处（比所有卡片都远）一路飞到最前面（比所有卡片都近），飞的时候要从两个分镜的卡片之间穿过去，而不是一直盖在卡片上面。',
    ],
    done: (v) => {
      const out: string[] = [];
      for (const s of ['shot1', 'shot2']) if (!v.shared(s)) out.push(`${s} not shared, so the logo cannot pass between its cards`);
      const a = Number(v.at(0.05, 'logo')?.z),
        b = Number(v.at(5.9, 'logo')?.z);
      if (!(a < -800)) out.push(`logo z ${a} at start, not behind every card`);
      if (!(b > 300)) out.push(`logo z ${b} at end, not in front of every card`);
      if (Math.abs(Number(v.camera(0)?.lens) - 1200) > 1) out.push(`camera lens changed to ${v.camera(0)?.lens}`);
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
    camera: (t, of) => {
      const g = c.groups.find((x) => (of ? x.id === of : x.parent === null));
      return g?.camera ? cameraProps(g.camera, t - g.start, t, c) : undefined;
    },
    shared: (id) => !!c.groups.find((x) => x.id === id)?.shared,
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
const outDir = path.join(REPO, 'out/bench', `editing-${arm}`);
fs.mkdirSync(outDir, { recursive: true });
const report: unknown[] = [];
for (const task of TASKS.filter((t) => !only || only.includes(t.id)))
  for (let run = 1; run <= runs; run++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `moga-editing-${task.id}-`));
    fs.cpSync(fixture, dir, { recursive: true });
    task.setup?.(dir);
    await describeMedia(dir);
    const project = new Project(dir);
    const chats = new Chats(project, REPO);
    const chat = (chats.create as (...a: unknown[]) => { id: string })('deepseek', 'main');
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
    fs.writeFileSync(
      process.env.BENCH_OUT || path.join(REPO, `out/bench/editing-${arm}.json`),
      JSON.stringify({ model: DEEPSEEK.model, arm, report }, null, 2),
    );
    if (process.env.BENCH_KEEP) console.log(`kept ${task.id} #${run} ${dir}`);
    else fs.rmSync(dir, { recursive: true, force: true });
  }
process.exit(0);
