// The onboarding as data: six tasks a new person learns by watching, then doing (the first, the rail's panels, only by
// watching): the panels, the preview's tabs, picking on the frame, moving time, a comment, the agent. In each task a
// pointer first does it on the real Studio (the beats: it moves, clicks, types, picks from a menu, drags a stretch or a box, lets a file go),
// so every change on screen is what the click really does; then it is the person's turn, and the guide watches for the
// same thing to happen again (`yours.done` changes). A recording script or an agent (show_in_studio { guide }) can play
// the same tasks.
import { active, chat, composition, engines, examples, info, openTab, playhead, selection, tabs, timeline, type Selection } from '../store';
import { isShown, open, panels, restoreLayout, snapshotLayout, type LayoutSnapshot } from '../panels';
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

const kept = perScope(() => ({ film: '', said: 0, asked: false, layout: null as LayoutSnapshot | null }));
/** The film that was open when the guide began: the tasks that need one with something in it go back to it. */
export const remember = () => {
  kept().film = composition() || (info()?.compositions ?? [])[0]?.name || '';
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
/** What is picked, as one value that changes when the pick does. */
const picked = (s: Selection | null) => (s ? JSON.stringify([s.layer, s.layers, s.region, s.from, s.to, s.t]) : null);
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
/** A task with its title and why read from `guide.<id>.*` in the language shown at the time (getters, never copied). */
const worded = (t: Omit<Task, 'title' | 'why'>): Task =>
  Object.defineProperties(t, {
    title: { get: () => tr(`guide.${t.id}.title` as 'guide.panels.title'), enumerable: true },
    why: { get: () => tr(`guide.${t.id}.why` as 'guide.panels.why'), enumerable: true },
  }) as Task;

export const ONBOARDING: { title: string; tasks: Task[] } = {
  get title() {
    return tr('guide.onboarding_title');
  },
  tasks: (
    [
      {
        // the rail: what each switch is, that one dragged out puts its panel where it lands, that a press shows it (or
        // flashes it where it already shows), and Search, which finds what is in the library
        id: 'panels',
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
            film: true,
            // read once as the beat starts: the panels as they were, for reset to put back
            skip: () => {
              kept().layout ??= snapshotLayout();
              return !isShown('preview');
            },
          },
          { do: 'press', target: 'rail-library', say: () => tr('guide.panels.say3') },
          { do: 'point', target: 'rail-search', say: () => tr('guide.panels.say4') },
        ],
        // the panels go back to where the person had them, the library the demo dragged out included
        reset: () => {
          const was = kept().layout;
          kept().layout = null;
          if (was) restoreLayout(was);
        },
      },
      {
        // every composition or asset in a tab of its own; a new project starts on its empty main composition
        id: 'tabs',
        demo: [
          {
            do: 'choose',
            target: 'open-tab',
            value: () => `composition:${kept().film}`,
            item: () => `${tr('preview.kind.composition')} · ${title()}`,
            say: () => tr('guide.tabs.say1'),
            open: 'preview',
            skip: () => !kept().film,
          },
          { do: 'point', target: () => (kept().film ? `tab-composition-${kept().film}` : null), say: () => tr('guide.tabs.say2'), open: 'preview' },
        ],
        yours: { say: () => tr('guide.tabs.say3'), target: 'open-tab', open: 'preview', done: () => `${tabs().length}:${active()}` },
      },
      {
        // the preview is where elements are picked: a click, a box or a loop; the toolbar says what and over which stretch
        id: 'pick',
        demo: [
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.5, 0.45], to: [0.5, 0.45], say: () => tr('guide.pick.say1'), film: true },
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.25, 0.25], to: [0.7, 0.7], say: () => tr('guide.pick.say2'), film: true },
          { do: 'point', target: 'selection-toolbar', say: () => tr('guide.pick.say3') },
          { do: 'point', target: 'toolbar-range', say: () => tr('guide.pick.say4') },
        ],
        yours: { say: () => tr('guide.pick.say5'), target: 'stage-frame', film: true, done: () => picked(selection()) },
        // the toolbar of what is picked would sit over the play bar the next task is about
        reset: () => selection.set(null),
      },
      {
        // time moves in the preview: the play bar with what was said on it, and a sideways drag around the frame
        id: 'time',
        demo: [
          { do: 'point', target: 'playbar-row', say: () => tr('guide.time.say1'), film: true },
          { do: 'drag', on: 'preview-around', from: [0.03, 0.5], to: [0.35, 0.5], say: () => tr('guide.time.say2'), film: true },
        ],
        yours: { say: () => tr('guide.time.say3'), target: 'playbar-row', film: true, done: playhead },
      },
      {
        // 批注: the whole frame shown, a verdict, a sentence, sent; it is kept and lands as a tick on the play bar
        id: 'comment',
        demo: [
          { do: 'press', target: 'comment-frame', say: () => tr('guide.comment.say1'), film: true },
          { do: 'wait', target: 'toolbar-draft', until: () => !!selection(), say: () => tr('guide.comment.say1') },
          { do: 'press', target: 'toolbar-bad', say: () => tr('guide.comment.say2') },
          {
            do: 'type',
            target: 'toolbar-draft',
            text: () => ((kept().said = said()), tr('guide.comment.text')),
            say: () => tr('guide.comment.say3'),
          },
          { do: 'press', target: 'toolbar-send', say: () => tr('guide.comment.say4') },
          // the save lands a moment later: the person's turn counts from after it, or the demo's own would end that turn.
          // The comment went to the agent too, so the next task does not ask it something else
          { do: 'wait', target: 'playbar-row', until: () => said() > kept().said && (kept().asked = true), say: () => tr('guide.comment.say4') },
        ],
        yours: { say: () => tr('guide.comment.say5'), target: 'comment-frame', film: true, done: said },
      },
      {
        // the agent does the work: which one, what to change, and the preview follows. The comment just sent is already
        // its task, so the demo only asks something when nothing was sent
        id: 'chat',
        blocked: () => (ready() ? null : tr('guide.chat.blocked')),
        demo: [
          { do: 'point', target: 'engine-pick', say: () => tr('guide.chat.say1'), open: 'chat' },
          { do: 'type', target: 'composer', text: ask, say: () => tr('guide.chat.say2'), open: 'chat', skip: () => kept().asked || busy() },
          { do: 'press', target: 'send', say: () => tr('guide.chat.say3'), open: 'chat', skip: () => kept().asked || busy() },
          { do: 'wait', target: 'messages', until: () => !busy(), timeout: 300000, say: working, open: 'chat' },
        ],
        yours: { say: () => tr('guide.chat.say4'), target: 'composer-box', open: 'chat', done: answered },
      },
    ] as Omit<Task, 'title' | 'why'>[]
  ).map(worded),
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
