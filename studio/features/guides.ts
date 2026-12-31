// The onboarding as data: six tasks a new person learns by watching, then doing (the first, the rail's panels, only by
// watching): the panels, the preview's tabs, picking on the frame, moving time, a comment, the agent. In each task a
// pointer first does it on the real Studio (the beats: it moves, clicks, types, picks from a menu, drags a stretch or a box, lets a file go),
// so every change on screen is what the click really does; then it is the person's turn, and the guide watches for the
// same thing to happen again (`yours.done` changes). A recording script or an agent (show_in_studio { guide }) can play
// the same tasks.
import {
  active,
  chat,
  draftQuotes,
  draftRefs,
  engines,
  examples,
  info,
  playhead,
  selection,
  shownComposition,
  tabs,
  type Selection,
  shownNotes,
} from '../store';
import { isShown, onRail, open, panels, restoreLayout, snapshotLayout, type LayoutSnapshot } from '../panels';
import { compositionTab, openComposition } from './open-composition';
import { agentMode } from './agent-mode';
import { settingsOpen } from './settings-open';
import { showChat } from './hub-view';
import { spots } from '../ui/spot';
import type { Chat } from '../api';
import type { TaskId } from '../../core/guide-tasks.ts';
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
    /** `shift`: with Shift held, as a person adds to what is picked. `act`: what the press does in the demo instead of
     * the control's own action (the comment kept, not sent to a model). */
    | { do: 'press'; target: Target; shift?: boolean; act?: () => void }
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
  /** Takes away what only the demo showed (the tour's sample answer) before the person's turn. */
  after?: () => void;
};

/** A guide: the onboarding, or one panel's (its id is the panel's). `enter` sets up what the demos need (rows to show
 * that are never saved) and `leave` takes it away again, however the guide ends. */
export type Guide = {
  id: string;
  title: string;
  tasks: Task[];
  panel?: boolean;
  /** Written by an agent on the spot (agent-tour.ts): it starts on its first step with no card before it, opens no panel
   * of its own (each step names its own) and is not the onboarding, so it does not count as having seen that. */
  tour?: boolean;
  enter?: () => void;
  leave?: () => void;
};
const GUIDES = new Map<string, Guide>();
/** Adds a guide (a panel's, from features/panel-guides.ts). */
export const registerGuide = (g: Guide) => void GUIDES.set(g.id, g);
/** The guide by name: a panel's id, or the onboarding (onboarding, studio, or anything else). */
export const guideNamed = (name: string): Guide => GUIDES.get(name) ?? ONBOARDING_GUIDE;
export const hasGuide = (name: string) => GUIDES.has(name);

const kept = perScope(() => ({ film: '', said: 0, layout: null as LayoutSnapshot | null }));
/** The film that was open when the guide began: the tasks that need one with something in it go back to it. */
export const remember = () => {
  kept().film = shownComposition() || (info()?.compositions ?? [])[0]?.name || '';
};
/** Puts the film the guide began on in the preview, in its tab, for a beat or a turn that needs it (`film`). */
export const showFilm = () => {
  const f = kept().film;
  if (f && shownComposition() !== f) openComposition(f);
};
/** Puts on screen what a beat or a turn needs (`Needs`), before each one, so it holds however the person came to it
 * (back, skip, the stepper, Settings opened by hand in their turn). */
export const prepare = (n: Needs) =>
  batch(() => {
    if (settingsOpen() !== !!n.settings) settingsOpen.set(!!n.settings);
    // the conversation is a side of 反馈 (feedback-hub.tsx): asked for, that side comes forward
    if (n.open === 'chat') showChat();
    else if (n.open) open(n.open);
    if (n.film) showFilm();
  });
/** The kind and name of the film's tab, as the list of tabs writes them (tabs.tsx). */
const filmTab = () => {
  const t = compositionTab(kept().film);
  return [t.kind, t.name];
};
const title = () => info()?.compositions.find((c) => c.name === kept().film)?.title ?? kept().film;
/** What is picked, as one value that changes when the pick does. */
const picked = (s: Selection | null) => (s ? JSON.stringify([s.layer, s.layers, s.region, s.from, s.to, s.t]) : null);
/** The person works with an agent outside MOGA (DeepSeek Harness, Claude Code…), not the conversation here. */
const outside = () => agentMode() === 'mcp';
const ready = () => engines().find((e) => e.ok);
/** Messages the person sent in the conversation shown (their turn in the last task: sent is enough, no answer awaited). */
const sent = () => chat()?.messages.filter((m) => m.role === 'user').length ?? 0;
/** The tour's sample answer: the comment and a pre-written reply, shown in the conversation as the agent would answer.
 * Never sent to a model and never saved; the conversation that was open comes back once the demo is over. */
const SAMPLE = 'guide-sample';
let before: Chat | null | undefined;
/** The composer's quotes and references before the demo kept its comment (keeping one quotes it there). */
let composer: { quotes: ReturnType<typeof draftQuotes>; refs: ReturnType<typeof draftRefs> } | undefined;
const keepComment = () => {
  composer ??= { quotes: draftQuotes(), refs: draftRefs() };
  spots().get('toolbar-keep')?.press?.();
  showSample();
};
const showSample = () => {
  if (before === undefined) before = chat();
  const at = new Date().toISOString();
  chat.set({
    id: SAMPLE,
    title: tr('guide.comment.sample_title'),
    engine: before?.engine ?? 'claude',
    messages: [
      { id: `${SAMPLE}-q`, role: 'user', text: tr('guide.comment.text'), at },
      { id: `${SAMPLE}-a`, role: 'agent', text: tr('guide.comment.sample_reply'), at, status: 'done' },
    ],
  });
};
const hideSample = () => {
  if (before !== undefined && chat()?.id === SAMPLE) chat.set(before);
  before = undefined;
  if (composer) batch(() => (draftQuotes.set(composer!.quotes), draftRefs.set(composer!.refs)));
  composer = undefined;
};
const said = () => examples().length + shownNotes().length;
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
                  .filter((p) => onRail(p.id))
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
              return !isShown('preview') || !onRail('library');
            },
          },
          // a person who took the library off the rail is not shown it
          { do: 'press', target: 'rail-library', say: () => tr('guide.panels.say3'), skip: () => !onRail('library') },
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
            value: () => filmTab().join(':'),
            item: () => `${tr('preview.kind.composition')} · ${title()}`,
            say: () => tr('guide.tabs.say1'),
            open: 'preview',
            skip: () => !kept().film,
          },
          { do: 'point', target: () => (kept().film ? `tab-${filmTab().join('-')}` : null), say: () => tr('guide.tabs.say2'), open: 'preview' },
        ],
        yours: { say: () => tr('guide.tabs.say3'), target: 'open-tab', open: 'preview', done: () => `${tabs().length}:${active()}` },
      },
      {
        // the preview is where elements are picked: a click, a box or a loop; the toolbar says what and over which stretch
        id: 'pick',
        demo: [
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.5, 0.45], to: [0.5, 0.45], say: () => tr('guide.pick.say1'), film: true },
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.25, 0.25], to: [0.7, 0.7], say: () => tr('guide.pick.say2'), film: true },
          { do: 'press', target: 'pick-comment', say: () => tr('guide.pick.say3') },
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
        // 批注: the whole frame shown, a verdict, a sentence, kept; it lands as a tick on the play bar, and the tour's
        // sample answer shows what the agent does with it (no model is called)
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
          // kept as a note, not sent: the answer is the tour's sample
          { do: 'press', target: 'toolbar-send', say: () => tr('guide.comment.say4'), act: keepComment },
          // the save lands a moment later: the person's turn counts from after it, or the demo's own would end that turn
          { do: 'wait', target: 'playbar-row', until: () => said() > kept().said, say: () => tr('guide.comment.say4') },
          { do: 'point', target: 'messages', say: () => tr('guide.comment.say6'), open: 'chat' },
        ],
        after: hideSample,
        reset: () => (hideSample(), selection.set(null)),
        yours: { say: () => tr('guide.comment.say5'), target: 'comment-frame', film: true, done: said },
      },
      {
        // the agent does the work: which one, where to say what to change; the person's own message ends it (no answer
        // is waited for)
        id: 'chat',
        blocked: () => (outside() || ready() ? null : tr('guide.chat.blocked')),
        demo: [
          // with an agent outside MOGA the conversation is over there: only watched
          { do: 'point', target: 'hub-mode', say: () => tr('guide.chat.outside'), open: 'chat', skip: () => !outside() },
          { do: 'point', target: 'engine-pick', say: () => tr('guide.chat.say1'), open: 'chat', skip: outside },
          { do: 'point', target: 'composer-box', say: () => tr('guide.chat.say2'), open: 'chat', skip: outside },
        ],
        get yours() {
          return outside() ? undefined : { say: () => tr('guide.chat.say4'), target: 'composer-box', open: 'chat', done: sent };
        },
      },
    ] as (Omit<Task, 'title' | 'why'> & { id: TaskId<'onboarding'> })[]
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
