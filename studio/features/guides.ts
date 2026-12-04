// The onboarding as data: seven tasks a new person learns by watching, then doing (the first, the rail's panels, only
// by watching). In each task a pointer first does it
// on the real Studio (the beats: it moves, clicks, types, picks from a menu, drags a stretch or a box, lets a file go),
// so every change on screen is what the click really does; then it is the person's turn, and the guide watches for the
// same thing to happen again (`yours.done` changes). A recording script or an agent (show_in_studio { guide }) can play
// the same tasks.
import { chat, composition, engines, examples, info, media, openTab, selection, timeline, type Selection } from '../store';
import { hide, isShown, open, panels } from '../panels';
import { settingsOpen } from './settings-open';
import { batch } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { perScope } from '../scope';

/** Something on screen, by its testID, or computed when the beat runs (the first asset there is, a free name). */
export type Target = string | (() => string | null);

/** What has to be on screen for a beat's or a turn's target to show. The guide sees to it before each one, so it holds
 * however the person got there (the step before, going back, skipping, the stepper): Settings is closed unless the beat
 * is in it, `open`'s panel is in front of its place, and with `film` the preview shows the film the guide began on. */
export type Needs = {
  /** A panel to show first, in front of its place. */
  open?: string;
  /** The beat is in Settings: it opens over the panels. Every other beat and turn has it closed. */
  settings?: boolean;
  /** The preview shows the film the guide began on, in its tab. */
  film?: boolean;
};
type Common = Needs & {
  /** What the caption says while this beat plays (a function is read again as things change). */
  say: string | (() => string);
  /** Leave this beat out when it is true (already so, or not possible here). */
  skip?: () => boolean;
};
/** A touchpad or mouse move, drawn as the hand makes it: two fingertips side by side (swipe), two that spread apart
 * (pinch), or a mouse beside the pointer with its wheel rolling up or down (wheel). */
export type Gesture = 'swipe' | 'pinch' | 'wheel';
export type Beat = Common &
  (
    | { do: 'point'; target: Target }
    /** `shift`: with Shift held, as a person adds to what is picked. */
    | { do: 'press'; target: Target; shift?: boolean }
    | { do: 'type'; target: Target; text: string | (() => string) }
    /** A menu: the pointer clicks it and the item is picked, as the menu does. */
    | { do: 'choose'; target: Target; value: string | (() => string); item: string | (() => string) }
    /** A drag across `on` (where the pointer goes, in fractions of its box), run by the handlers of `via`. With `onto`
     * it ends on another view instead (`to` in fractions of that one's box): a panel's rail switch dragged out. */
    | { do: 'drag'; on: Target; via?: Target; onto?: Target; from: [number, number]; to: [number, number] }
    /** A file carried in from outside the window and let go over `target`. */
    | { do: 'drop'; target: Target; file: string; bytes: () => Uint8Array }
    /** Waits (the pointer resting on `target`, if any) until `until` holds. */
    | { do: 'wait'; target?: Target; until: () => boolean; timeout?: number }
    /** A gesture over `target`, from one point to another (fractions of its box; a pinch spreads about `from`). `act`
     * names it beside the pointer; `make`, called as it starts, returns what it does at each point of it (0…1), the
     * same change the real gesture makes, so the panel answers as it does to a hand. */
    | {
        do: 'gesture';
        target: Target;
        gesture: Gesture;
        /** A wheel's way: up or down (the mouse drawn beside the pointer rolls that way). */
        wheel?: 'up' | 'down';
        from: [number, number];
        to: [number, number];
        act: () => string;
        make?: () => ((s: number) => void) | null;
      }
  );

export type Task = {
  id: string;
  title: string;
  /** Why this matters, one sentence. */
  why: string;
  demo: Beat[];
  /** The person's turn: what to do, where, and what changes once they did it (anything that differs from its value when
   * the turn began counts; null or false never does). Without it the task ends with the demo. */
  yours?: Needs & { say: string | (() => string); target: Target; done: () => unknown };
  /** Why this task cannot run here, if it cannot (said instead, and the guide goes on). */
  blocked?: () => string | null;
  /** Put back what the demo changed that the person did not ask for (a search typed, a zoom), once the task ends. */
  reset?: () => void;
};

/** A guide: the onboarding, or one panel's (its id is the panel's). `enter` sets up what the demos need (rows to show
 * that are never saved) and `leave` takes it away again, however the guide ends. */
export type Guide = { id: string; title: string; tasks: Task[]; panel?: boolean; enter?: () => void; leave?: () => void };
const GUIDES = new Map<string, Guide>();
/** Adds a guide (a panel's, from features/panel-guides.ts). */
export const registerGuide = (g: Guide) => void GUIDES.set(g.id, g);
/** The guide by name: a panel's id, or the onboarding (onboarding, studio, or anything else). */
export const guideNamed = (name: string): Guide => GUIDES.get(name) ?? ONBOARDING_GUIDE;
export const hasGuide = (name: string) => GUIDES.has(name);

const firstFree = (base: string) => {
  const names = new Set((info()?.compositions ?? []).map((c) => c.name));
  for (let i = 1; ; i++) if (!names.has(`${base}-${i}`)) return `${base}-${i}`;
};
const kept = perScope(() => ({ made: '', film: '', said: 0, dragged: false }));
/** The film that was open when the guide began: the tasks that need one with something in it go back to it. */
export const remember = () => {
  const ours = (n: string) => n.startsWith('my-first-');
  const first = (info()?.compositions ?? []).find((c) => !ours(c.name))?.name ?? '';
  kept().film = composition() && !ours(composition()) ? composition() : first;
};
/** Puts the film the guide began on in the preview, in its tab, for a beat or a turn that needs it (`film`). */
export const showFilm = () => {
  const f = kept().film;
  if (f && composition() !== f) openTab({ kind: 'composition', name: f });
};
/** Puts on screen what a beat or a turn needs (`Needs`), before each one, so it holds however the person came to it
 * (back, skip, the stepper, Settings opened by hand in their turn). */
export const prepare = (n: Needs) =>
  batch(() => {
    if (settingsOpen() !== !!n.settings) settingsOpen.set(!!n.settings);
    if (n.open) open(n.open);
    if (n.film) showFilm();
  });
const title = () => info()?.compositions.find((c) => c.name === kept().film)?.title ?? kept().film;
const back: Beat = {
  do: 'choose',
  target: 'open-tab',
  value: () => `composition:${kept().film}`,
  item: () => `${tr('preview.kind.composition')} · ${title()}`,
  say: () => tr('guide.common.say1'),
  skip: () => !kept().film || composition() === kept().film,
};
const range = (s: Selection | null) => (s && s.from !== undefined && s.to !== undefined && s.to > s.from ? `${s.from}-${s.to}` : null);
/** The picture to @ in the last task: in the sample the desk photo, elsewhere the first picture in media/. */
const picture = () => media().find((m) => m.name === 'desk.webp') ?? media().find((m) => m.kind === 'image');
/** What to ask of it, after its chip. */
const use = () => (picture()?.name === 'desk.webp' ? tr('guide.mention.use_desk') : tr('guide.mention.use_any'));
/** What to ask: in the sample, its postcard picture gets an entrance; elsewhere, the title. */
const ask = () => (info()?.compositions.some((c) => c.name === 'promo') ? tr('guide.chat.ask_sample') : tr('guide.chat.ask_any'));
const ready = () => engines().find((e) => e.ok);
const busy = () => !!chat()?.messages.some((m) => m.status === 'running');
const answered = () => chat()?.messages.filter((m) => m.role === 'agent' && m.status !== 'running' && m.text).length ?? 0;
/** While the agent works: what it is doing, so the wait reads as progress. */
const working = () => {
  const m = chat()?.messages.at(-1);
  const n = m?.role === 'agent' ? (m.tools?.length ?? 0) : 0;
  return m?.status === 'running' ? (n ? tr('guide.working_steps', { n, tool: m.tools!.at(-1)!.name }) : tr('guide.thinking')) : tr('guide.replied');
};
const said = () => examples().length + (timeline()?.notes?.length ?? 0);

export const ONBOARDING: { title: string; tasks: Task[] } = {
  get title() {
    return tr('guide.onboarding_title');
  },
  tasks: [
    {
      // the rail's panels: what each switch is, that one dragged out puts its panel where it lands, that a press shows
      // it (or flashes it where it already shows), and that a panel closes from its header's right-click menu
      id: 'panels',
      get title() {
        return tr('guide.panels.title');
      },
      get why() {
        return tr('guide.panels.why');
      },
      demo: [
        {
          do: 'point',
          target: 'rail',
          // in the rail's order: the side panels, then the preview and those under it
          say: () =>
            tr('guide.panels.say1', {
              names: [...panels().filter((p) => p.place === 'side'), ...panels().filter((p) => p.place === 'sub')]
                .map((p) => p.title)
                .join(tr('guide.panels.sep')),
            }),
        },
        {
          do: 'drag',
          on: 'rail-library',
          onto: 'stage-frame',
          from: [0.5, 0.5],
          to: [0.88, 0.5],
          say: () => tr('guide.panels.say2'),
          // read once as the beat starts: whether the library comes out only for the demo (reset puts it away)
          skip: () => {
            if (!isShown('library')) kept().dragged = true;
            return !isShown('preview');
          },
        },
        { do: 'press', target: 'rail-library', say: () => tr('guide.panels.say3') },
        { do: 'point', target: 'handle-library', say: () => tr('guide.panels.say4') },
      ],
      // the library the demo brought out goes away again; one the person had out stays
      reset: () => {
        if (kept().dragged) hide('library');
        kept().dragged = false;
      },
    },
    {
      id: 'composition',
      get title() {
        return tr('guide.composition.title');
      },
      get why() {
        return tr('guide.composition.why');
      },
      demo: [
        { do: 'choose', target: 'open-tab', value: 'new:composition', item: () => tr('preview.new_composition'), say: () => tr('guide.composition.say1') },
        { do: 'type', target: 'format-name', text: () => (kept().made = firstFree('my-first')), say: () => tr('guide.composition.say2') },
        { do: 'press', target: 'format-save', say: () => tr('guide.composition.say3') },
        {
          do: 'wait',
          target: 'stage-frame',
          until: () => (info()?.compositions ?? []).some((c) => c.name === kept().made),
          say: () => tr('guide.composition.say4'),
        },
      ],
      yours: { say: () => tr('guide.composition.say5'), target: 'open-tab', done: () => info()?.compositions.length ?? 0 },
    },
    {
      id: 'agent',
      get title() {
        return tr('guide.agent.title');
      },
      get why() {
        return tr('guide.agent.why');
      },
      demo: [
        { do: 'press', target: 'rail-settings', say: () => tr('guide.agent.say1') },
        { do: 'press', target: 'settings-nav-agent', say: () => tr('guide.agent.say2') },
        {
          do: 'choose',
          target: 'settings-engine',
          value: 'claude',
          item: 'Claude Code',
          say: () => tr('guide.agent.say3'),
          skip: () => !engines().find((e) => e.id === 'claude')?.ok,
        },
        {
          do: 'point',
          target: 'settings-engine',
          say: () => tr('guide.agent.say4'),
          skip: () => !!engines().find((e) => e.id === 'claude')?.ok,
        },
        { do: 'press', target: 'settings-close', say: () => tr('guide.agent.say5') },
      ],
    },
    {
      id: 'range',
      get title() {
        return tr('guide.range.title');
      },
      get why() {
        return tr('guide.range.why');
      },
      demo: [
        back,
        { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.3, 0.3], to: [0.6, 0.65], say: () => tr('guide.range.say1') },
        { do: 'point', target: 'toolbar-range-to', say: () => tr('guide.range.say2') },
      ],
      yours: { say: () => tr('guide.range.say3'), target: 'stage-frame', done: () => range(selection()) },
    },
    {
      id: 'feedback',
      get title() {
        return tr('guide.feedback.title');
      },
      get why() {
        return tr('guide.feedback.why');
      },
      demo: [
        back,
        { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.3, 0.3], to: [0.7, 0.72], say: () => tr('guide.feedback.say2') },
        { do: 'wait', target: 'feedback-card', until: () => selection()?.scope === 'frame', say: () => tr('guide.feedback.say3') },
        { do: 'press', target: 'card-bad', say: () => tr('guide.feedback.say4') },
        {
          do: 'type',
          target: 'feedback-draft',
          text: () => ((kept().said = said()), tr('guide.feedback.text5')),
          say: () => tr('guide.feedback.say6'),
        },
        { do: 'press', target: 'feedback-submit', say: () => tr('guide.feedback.say7') },
        // the save lands a moment later: the person's turn counts from after it, or the demo's own would end that turn
        { do: 'wait', target: 'stage-frame', until: () => said() > kept().said, say: () => tr('guide.feedback.say7') },
      ],
      yours: { say: () => tr('guide.feedback.say8'), target: 'stage-frame', done: said },
    },
    {
      id: 'chat',
      get title() {
        return tr('guide.chat.title');
      },
      get why() {
        return tr('guide.chat.why');
      },
      blocked: () => (ready() ? null : tr('guide.chat.blocked')),
      demo: [
        { do: 'press', target: 'rail-chat', say: () => tr('guide.chat.say1') },
        { do: 'type', target: 'composer', text: ask, say: () => tr('guide.chat.say2'), open: 'chat' },
        { do: 'press', target: 'send', say: () => tr('guide.chat.say3') },
        { do: 'wait', target: 'messages', until: () => !busy(), timeout: 300000, say: working },
      ],
      yours: { say: () => tr('guide.chat.say4'), target: 'composer-box', open: 'chat', done: answered },
    },
    {
      id: 'mention',
      get title() {
        return tr('guide.mention.title');
      },
      get why() {
        return tr('guide.mention.why');
      },
      blocked: () => (!ready() ? tr('guide.chat.blocked') : picture() ? null : tr('guide.mention.no_picture')),
      demo: [
        { do: 'press', target: 'rail-chat', say: () => tr('guide.mention.say1') },
        { do: 'wait', target: 'messages', until: () => !busy(), timeout: 300000, say: () => tr('guide.mention.say2'), skip: () => !busy() },
        {
          do: 'type',
          target: 'composer',
          text: () => [tr('guide.mention.lead'), `@${picture()!.name.slice(0, 4)}`].filter(Boolean).join(' '),
          say: () => tr('guide.mention.say3'),
          open: 'chat',
        },
        { do: 'press', target: () => (picture() ? `option-media:${picture()!.path}` : null), say: () => tr('guide.mention.say4') },
        { do: 'type', target: 'composer', text: use, say: () => tr('guide.mention.say5') },
        { do: 'press', target: 'send', say: () => tr('guide.mention.say6') },
        { do: 'wait', target: 'messages', until: () => !busy(), timeout: 300000, say: working },
      ],
      yours: { say: () => tr('guide.mention.say7'), target: 'composer-box', open: 'chat', done: answered },
    },
  ],
};
const ONBOARDING_GUIDE: Guide = {
  id: 'onboarding',
  get title() {
    return ONBOARDING.title;
  },
  get tasks() {
    return ONBOARDING.tasks;
  },
};
