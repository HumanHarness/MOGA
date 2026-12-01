// The onboarding as data: seven tasks a new person learns by watching, then doing. In each task a pointer first does it
// on the real Studio (the beats: it moves, clicks, types, picks from a menu, drags a stretch or a box, lets a file go),
// so every change on screen is what the click really does; then it is the person's turn, and the guide watches for the
// same thing to happen again (`yours.done` changes). A recording script or an agent (show_in_studio { guide }) can play
// the same tasks.
import { chat, composition, draftRefs, engines, examples, info, selection, timeline, type Selection } from '../store';
import { libraryRows } from './assets';

/** Something on screen, by its testID, or computed when the beat runs (the first asset there is, a free name). */
export type Target = string | (() => string | null);

type Common = {
  /** What the caption says while this beat plays (a function is read again as things change). */
  say: string | (() => string);
  /** A panel to show first, so the target is on screen. */
  open?: string;
  /** Leave this beat out when it is true (already so, or not possible here). */
  skip?: () => boolean;
};
export type Beat = Common &
  (
    | { do: 'point'; target: Target }
    | { do: 'press'; target: Target }
    | { do: 'type'; target: Target; text: string | (() => string) }
    /** A menu: the pointer clicks it and the item is picked, as the menu does. */
    | { do: 'choose'; target: Target; value: string | (() => string); item: string | (() => string) }
    /** A drag across `on` (where the pointer goes, in fractions of its box), run by the handlers of `via`. */
    | { do: 'drag'; on: Target; via?: Target; from: [number, number]; to: [number, number] }
    /** A file carried in from outside the window and let go over `target`. */
    | { do: 'drop'; target: Target; file: string; bytes: () => Uint8Array }
    /** Waits (the pointer resting on `target`, if any) until `until` holds. */
    | { do: 'wait'; target?: Target; until: () => boolean; timeout?: number }
  );

export type Task = {
  id: string;
  title: string;
  /** Why this matters, one sentence. */
  why: string;
  demo: Beat[];
  /** The person's turn: what to do, where, and what changes once they did it (anything that differs from its value when
   * the turn began counts; null or false never does). Without it the task ends with the demo. */
  yours?: { say: string; target: Target; open?: string; done: () => unknown };
  /** Why this task cannot run here, if it cannot (said instead, and the guide goes on). */
  blocked?: () => string | null;
};

const enc = new TextEncoder();
/** The MOGA mark as a file: one rounded M3 Expressive polygon on its colour, nothing else. */
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="32" fill="#4f378b"/><path d="M60 22c6 0 9 6 14 8s12 0 16 4 2 11 4 16 8 8 8 14-6 9-8 14 0 12-4 16-11 2-16 4-8 8-14 8-9-6-14-8-12 0-16-4-2-11-4-16-8-8-8-14 6-9 8-14 0-12 4-16 11-2 16-4 8-8 14-8z" fill="#eaddff"/></svg>`;

const firstFree = (base: string) => {
  const names = new Set((info()?.compositions ?? []).map((c) => c.name));
  for (let i = 1; ; i++) if (!names.has(`${base}-${i}`)) return `${base}-${i}`;
};
let made = '';
/** The film that was open when the guide began: the tasks that need one with something in it go back to it. */
let film = '';
export const remember = () => {
  const ours = (n: string) => n.startsWith('my-first-');
  const first = (info()?.compositions ?? []).find((c) => !ours(c.name))?.name ?? '';
  film = composition() && !ours(composition()) ? composition() : first;
};
const title = () => info()?.compositions.find((c) => c.name === film)?.title ?? film;
const back: Beat = {
  do: 'choose',
  target: 'open-tab',
  value: () => `composition:${film}`,
  item: () => `合成 · ${title()}`,
  say: '先回到原来那支片子。',
  skip: () => !film || composition() === film,
};
const firstAsset = () => libraryRows().find((r) => r.kind === 'asset' || r.kind === 'media') ?? libraryRows()[0];
const range = (s: Selection | null) => (s?.scope === 'range' || (s?.scope === 'layer' && s.to! > s.from!) ? `${s.from}-${s.to}` : null);
/** The testID of the timeline's n-th track row (rows are named after their track). */
const track = (n: number) => {
  const t = timeline()?.tracks;
  const k = t?.[Math.min(n, t.length - 1)]?.track;
  return k ? `track-${k}` : null;
};
/** What to ask: in the sample, its postcard picture gets an entrance; elsewhere, the title. */
const ask = () =>
  info()?.compositions.some((c) => c.name === 'promo')
    ? '把开头那张明信片图片做成寄到桌上一样的入场：从下面斜着滑进来，落下时轻轻转正'
    : '标题出现得再慢一点，带一点弹性';
const ready = () => engines().find((e) => e.ok);
const answered = () => chat()?.messages.filter((m) => m.role === 'agent' && m.status !== 'running' && m.text).length ?? 0;
/** While the agent works: what it is doing, so the wait reads as progress. */
const working = () => {
  const m = chat()?.messages.at(-1);
  const n = m?.role === 'agent' ? (m.tools?.length ?? 0) : 0;
  return m?.status === 'running' ? (n ? `AI 在改，已经做了 ${n} 步：${m.tools!.at(-1)!.name}…` : 'AI 在想怎么改…') : 'AI 回复了。';
};
const said = () => examples().length + (timeline()?.notes?.length ?? 0);

export const ONBOARDING: { title: string; tasks: Task[] } = {
  title: '第一次用 MOGA',
  tasks: [
    {
      id: 'composition',
      title: '新建一个合成',
      why: '合成就是一支片子：画幅、帧率和里面的每一幕。',
      demo: [
        { do: 'choose', target: 'open-tab', value: 'new:composition', item: '新建合成…', say: '点预览上方的 +，选「新建合成…」。' },
        { do: 'type', target: 'format-name', text: () => (made = firstFree('my-first')), say: '起个名字，用英文和数字。' },
        { do: 'press', target: 'format-save', say: '点「新建」。' },
        { do: 'wait', target: 'stage-frame', until: () => (info()?.compositions ?? []).some((c) => c.name === made), say: '新合成在预览里打开了。' },
      ],
      yours: { say: '你来建一个：点 +，选「新建合成…」，起名后点「新建」。', target: 'open-tab', done: () => info()?.compositions.length ?? 0 },
    },
    {
      id: 'agent',
      title: '接上 Claude Code 订阅',
      why: 'MOGA 里做事的是 Agent。Claude Code 用你电脑上已登录的账号（Pro 或 Max 订阅）来跑，不用填 API Key。',
      demo: [
        { do: 'press', target: 'rail-settings', say: '打开「设置」。' },
        { do: 'press', target: 'settings-nav-agent', say: '到「Agent」这一栏。' },
        {
          do: 'choose',
          target: 'settings-engine',
          value: 'claude',
          item: 'Claude Code',
          say: '「默认 Agent」选 Claude Code，新对话就用你的订阅。',
          skip: () => !engines().find((e) => e.id === 'claude')?.ok,
        },
        {
          do: 'point',
          target: 'settings-engine',
          say: '这台电脑还没登录 Claude Code：在终端里运行 claude，按提示用订阅账号登录，回来就能选它。',
          skip: () => !!engines().find((e) => e.id === 'claude')?.ok,
        },
        { do: 'press', target: 'settings-close', say: '关掉设置，回到工作区。' },
      ],
    },
    {
      id: 'range',
      title: '在时间线上框选一段',
      why: '想说「这一段不对」时，先把这一段框出来。',
      demo: [
        back,
        {
          do: 'drag',
          on: () => track(1),
          via: () => track(1) && `${track(1)}-body`,
          from: [0.22, 0.5],
          to: [0.5, 0.5],
          say: '在一条轨道上按住拖过去，就框出这一段。',
          open: 'timeline',
        },
        { do: 'point', target: 'range-to', say: '两头的把手可以再拖，对准问题开始和结束的那一帧。' },
      ],
      yours: { say: '你来框一段：在任意一条轨道上按住，向右拖。', target: () => track(2), open: 'timeline', done: () => range(selection()) },
    },
    {
      id: 'asset',
      title: '选一个素材',
      why: '素材是片子用到的图片、视频、音乐和动效；选中它，就能让 AI 用它。',
      demo: [
        { do: 'press', target: 'rail-library', say: '打开「素材」。' },
        { do: 'press', target: () => (firstAsset() ? `item-${firstAsset()!.kind}-${firstAsset()!.name}` : null), say: '点一下，选中它。', open: 'library' },
        { do: 'press', target: () => (firstAsset() ? `cite-${firstAsset()!.kind}-${firstAsset()!.name}` : null), say: '点 @，把它带进对话：「用这个」。' },
        { do: 'point', target: 'composer-box', open: 'chat', say: '它在对话框里了，发消息时 AI 就知道你说的是哪个。' },
      ],
      yours: { say: '你来选一个：点一个素材，再点它的 @。', target: 'browser', open: 'library', done: () => draftRefs().length || null },
    },
    {
      id: 'feedback',
      title: '给一条反馈',
      why: '看到不对的地方，直接在画面上指出来。说过的话 MOGA 都记着，以后每次检查都会对照。',
      demo: [
        back,
        {
          do: 'press',
          target: () => (timeline()?.scenes[1] ? `scene-${timeline()!.scenes[1].id}` : null),
          say: '先跳到要说的那一幕：点时间线上的场景。',
          open: 'timeline',
        },
        { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.3, 0.3], to: [0.7, 0.72], say: '在画面上拖一个框，框住不满意的地方。' },
        { do: 'wait', target: 'feedback-card', until: () => selection()?.scope === 'frame', say: '旁边出来一张反馈卡。' },
        { do: 'press', target: 'card-bad', say: '觉得不好，就点 👎。' },
        { do: 'type', target: 'feedback-draft', text: '这里太挤了，留点空', say: '用一句话说原因。' },
        { do: 'press', target: 'feedback-submit', say: '点「存档」记下来。' },
      ],
      yours: { say: '你来说一条：在画面上点一下或拖个框，选 👍 或 👎，写一句话。', target: 'stage-frame', done: said },
    },
    {
      id: 'chat',
      title: '发一条消息，等 AI 回复',
      why: '告诉 AI 想要什么，它去改工程，预览跟着变。',
      blocked: () => (ready() ? null : '这台电脑还没有能用的 Agent：登录 Claude Code 或 Codex 后再来这一步。'),
      demo: [
        { do: 'press', target: 'rail-chat', say: '打开「对话」。' },
        { do: 'type', target: 'composer', text: ask, say: '一句话说想怎么改。', open: 'chat' },
        { do: 'press', target: 'send', say: '发出去。' },
        { do: 'wait', target: 'messages', until: () => !chat()?.messages.some((m) => m.status === 'running'), timeout: 300000, say: working },
      ],
      yours: { say: '你来问一句，发出去，等它回复。', target: 'composer-box', open: 'chat', done: answered },
    },
    {
      id: 'import',
      title: '把素材导入工程',
      why: '自己的图片、实拍视频和音乐，放进来就能用。',
      demo: [
        { do: 'point', target: 'import', say: '点 + 从电脑里选文件。', open: 'library' },
        { do: 'drop', target: 'library-drop', file: 'moga-logo.svg', bytes: () => enc.encode(LOGO_SVG), say: '也可以直接把文件拖进来。' },
        {
          do: 'wait',
          target: 'browser',
          until: () => libraryRows().some((r) => r.title.startsWith('moga-logo')),
          timeout: 8000,
          say: '导入好了，就在列表里。',
        },
      ],
      yours: { say: '你来导入一个：点 +，或把电脑里的文件拖进素材。', target: 'library-drop', open: 'library', done: () => libraryRows().length },
    },
  ],
};
