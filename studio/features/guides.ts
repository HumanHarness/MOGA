// The onboarding as data: tasks a new person learns by watching, then doing. First what MOGA is for, on one element: who
// makes the changes (its key set up there, for the built-in agent), picking in the picture, a comment, handing it over,
// seeing the change. Then what helps around it: moving time, the preview's tabs, the rail's panels. In each task a
// pointer first does it on the real Studio (the beats: it moves, clicks, types, picks from a menu, drags a stretch or a box, lets a file go),
// so every change on screen is what the click really does; then it is the person's turn, and the guide watches for the
// same thing to happen again (`yours.done` changes). A recording script or an agent (show_in_studio { guide }) can play
// the same tasks.
import { rpc, type Chat } from '../api';
import {
  active,
  chat,
  duration,
  engines,
  examples,
  info,
  playhead,
  refresh,
  selection,
  shownComposition,
  tabs,
  type Selection,
  shownNotes,
  tellError,
} from '../store';
import { isShown, onRail, open, panels, restoreLayout, snapshotLayout, type LayoutSnapshot } from '../panels';
import { compositionTab, openComposition } from './open-composition';
import { agentMode } from './agent-mode';
import { settingsOpen } from './settings-open';
import { handOpen } from './hand-open';
import { errorWords } from './error-words';
import { spots } from '../ui/spot';
import { showChat } from './hub-view';
import type { TaskId } from '../../core/guide-tasks.ts';
import { batch } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { here, perScope } from '../scope';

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
  /** The list by 交给 Agent stays as the person left it. Every other beat and turn puts it away: it lies over the preview. */
  hand?: boolean;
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
     * it ends on another view instead (`to` in fractions of that one's box): a panel's rail switch dragged out.  */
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
/** The guide by name: a panel's id, or the onboarding (onboarding, or anything else). */
export const guideNamed = (name: string): Guide => GUIDES.get(name) ?? ONBOARDING_GUIDE;
export const hasGuide = (name: string) => GUIDES.has(name);

const kept = perScope(() => ({
  film: '',
  at: undefined as number | null | undefined,
  had: new Set<string>(),
  wrote: null as string | null,
  taking: false,
  layout: null as LayoutSnapshot | null,
}));
/** The sample's film the tour runs on, and a second at which all it shows stands still: a title and a line under it, each
 * an element of the film itself, on a ground of its own, so it reads in either theme. The sample's longer films place
 * compositions in one another, where a click picks a whole scene. */
const SAMPLE = { film: 'title-card', at: 2.6 };
/** The film the guide runs on: the sample's own (`sample`: the project is the sample), else the one that was open when
 * it began. The tasks that need one with something in it go back to it. */
export const remember = (sample: boolean) => {
  const all = info()?.compositions ?? [];
  kept().film = (sample && all.find((c) => c.name === SAMPLE.film)?.name) || shownComposition() || all[0]?.name || '';
  kept().at = sample && kept().film === SAMPLE.film ? SAMPLE.at : null;
};
/** Puts the film the guide began on in the preview, in its tab, for a beat or a turn that needs it (`film`). */
export const showFilm = () => {
  const f = kept().film;
  if (f && shownComposition() !== f) return openComposition(f);
  // a film's first frame is mostly still empty, with nothing to pick: once, on to where its cover is taken from
  // (project_cover: 40% of the way through), unless the person has moved it
  const at = kept().at;
  if (at === undefined || !duration()) return;
  kept().at = undefined;
  if (!playhead()) playhead.set(at ?? duration() * 0.4);
};
/** Puts on screen what a beat or a turn needs (`Needs`), before each one, so it holds however the person came to it
 * (back, skip, the stepper, Settings opened by hand in their turn). */
export const prepare = (n: Needs) =>
  batch(() => {
    if (settingsOpen() !== !!n.settings) settingsOpen.set(!!n.settings);
    // the conversation is a side of 反馈 (feedback-hub.tsx): asked for, that side comes forward
    if (n.open === 'chat') showChat();
    else if (n.open) open(n.open);
    if (!n.hand) handOpen.set(false);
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
/** Messages the person sent in the conversation shown (their turn in the agent's task: sent is enough, no answer awaited). */
const sent = () => chat()?.messages.filter((m) => m.role === 'user').length ?? 0;
/** The tour's sample answer: the comment and a pre-written reply, shown in the conversation as the agent would answer.
 * Never sent to a model and never saved; the conversation that was open comes back once the demo is over. */
const SAMPLE_CHAT = 'guide-sample';
let before: Chat | null | undefined;
const showSample = () => {
  if (before === undefined) before = chat();
  const at = new Date().toISOString();
  chat.set({
    id: SAMPLE_CHAT,
    title: tr('guide.comment.sample_title'),
    engine: before?.engine ?? 'claude',
    messages: [
      { id: `${SAMPLE_CHAT}-q`, role: 'user', text: tr('guide.comment.text'), at },
      { id: `${SAMPLE_CHAT}-a`, role: 'agent', text: tr('guide.comment.sample_reply'), at, status: 'done' },
    ],
  });
};
const hideSample = () => {
  if (before !== undefined && chat()?.id === SAMPLE_CHAT) chat.set(before);
  before = undefined;
};
/** What to look at once an agent outside has the comments: the line to tell it, if it is not listening, else the film. */
const told = () => (spots(here()).has('batch-nudge') ? 'batch-nudge' : 'stage-frame');
/** The comments an agent has answered: a fix waits for the person's look, or it is closed. */
const answered = () => shownNotes().filter((n) => !n.held && (n.status !== 'open' || n.review === 'waiting')).length;
const said = () => examples().length + shownNotes().length;
/** The demo's comment, once it is saved: a kept one in its words that was not there before (`had`). */
const wrote = () => (kept().wrote ??= shownNotes().find((n) => n.held && n.text === tr('guide.comment.text') && !kept().had.has(n.id))?.id ?? null);
/** Takes the demo's comment back once it has been seen, so what is handed to an agent is only what the person wrote: the
 * film may be their own, and an agent would really make the change. */
const takeBack = async () => {
  const w = here();
  const k = kept();
  if (!k.wrote || k.taking) return;
  k.taking = true;
  try {
    await rpc('remove_example', { id: k.wrote }, w);
    await w.run(refresh);
    k.wrote = null;
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  } finally {
    k.taking = false;
  }
};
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
        // who makes the changes: an agent outside MOGA, told there; or MOGA's own, whose key is put in here once
        id: 'agent',
        demo: [
          { do: 'point', target: 'hub-mode', say: () => tr('guide.agent.outside'), open: 'chat', skip: () => !outside() },
          { do: 'point', target: 'engine-pick', say: () => tr('guide.agent.pick'), open: 'chat', skip: () => outside() || !ready() },
          { do: 'point', target: 'chat-setup', say: () => tr('guide.agent.key'), open: 'chat', skip: () => outside() || !!ready() },
        ],
        // asked only while nothing can answer; turning to an agent of one's own answers it too
        get yours() {
          if (outside() || ready()) return undefined;
          return { say: () => tr('guide.agent.key_yours'), target: 'chat-setup', open: 'chat', done: () => outside() || !!ready() };
        },
      },
      {
        // the preview is where elements are picked: a click, a box or a loop; the toolbar says what and over which stretch
        id: 'pick',
        demo: [
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.5, 0.45], to: [0.5, 0.45], say: () => tr('guide.pick.say1'), film: true },
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.2, 0.08], to: [0.8, 0.92], say: () => tr('guide.pick.say2'), film: true },
          { do: 'press', target: 'pick-comment', say: () => tr('guide.pick.say3') },
          { do: 'point', target: 'selection-toolbar', say: () => tr('guide.pick.say3') },
          { do: 'point', target: 'toolbar-range', say: () => tr('guide.pick.say4') },
        ],
        yours: { say: () => tr('guide.pick.say5'), target: 'stage-frame', film: true, done: () => picked(selection()) },
        // the toolbar of what is picked would sit over the play bar the next task is about
        reset: () => selection.set(null),
      },
      {
        // 批注 on one element: picked in the picture, a verdict, a sentence, kept; it lands as a tick on the play bar
        id: 'comment',
        demo: [
          { do: 'drag', on: 'stage-frame', via: 'inspector', from: [0.5, 0.45], to: [0.5, 0.45], say: () => tr('guide.comment.say1'), film: true },
          // what the click picked comes back a moment later; where nothing was, a box picks the place instead
          { do: 'wait', until: () => !!selection(), timeout: 2000, say: () => tr('guide.comment.say1') },
          {
            do: 'drag',
            on: 'stage-frame',
            via: 'inspector',
            from: [0.3, 0.3],
            to: [0.7, 0.6],
            say: () => tr('guide.comment.say1'),
            film: true,
            skip: () => !!selection(),
          },
          { do: 'press', target: 'pick-comment', say: () => tr('guide.comment.say1') },
          { do: 'press', target: 'toolbar-bad', say: () => tr('guide.comment.say2') },
          {
            do: 'type',
            target: 'toolbar-draft',
            text: () => (Object.assign(kept(), { had: new Set(shownNotes().map((n) => n.id)), wrote: null }), tr('guide.comment.text')),
            say: () => tr('guide.comment.say3'),
          },
          { do: 'press', target: 'toolbar-send', say: () => tr('guide.comment.say4') },
          // the save lands a moment later
          { do: 'wait', target: 'playbar-row', until: () => !!wrote(), say: () => tr('guide.comment.say4') },
          // gone before the person's turn, which counts the comments from there
          { do: 'wait', target: 'playbar-row', until: () => (void takeBack(), !kept().wrote), say: () => tr('guide.comment.back') },
        ],
        reset: () => {
          selection.set(null);
          void takeBack();
        },
        yours: { say: () => tr('guide.comment.say5'), target: 'stage-frame', film: true, done: said },
      },
      {
        // no agent has the comments until they are handed over: the person does it, with the comments they wrote
        id: 'hand',
        blocked: () => (shownNotes().some((n) => n.held) ? null : tr('guide.hand.none')),
        demo: [{ do: 'point', target: 'hand-feedback', say: () => tr('guide.hand.say1'), film: true }],
        yours: {
          say: () => tr(outside() ? 'guide.hand.outside' : 'guide.hand.builtin'),
          target: 'hand-feedback',
          film: true,
          done: () => shownNotes().filter((n) => !n.held).length,
        },
      },
      {
        // the change: an agent outside MOGA has the comments already, the built-in one gets them with the message sent;
        // with nothing set up a sample answer shows what it would do (no model is called)
        id: 'chat',
        demo: [
          { do: 'point', target: told, say: () => tr('guide.chat.outside'), film: true, hand: true, skip: () => !outside() },
          { do: 'point', target: 'composer-box', say: () => tr('guide.chat.say2'), open: 'chat', skip: () => outside() || !ready() },
          { do: 'wait', until: () => (showSample(), true), say: () => tr('guide.chat.sample'), open: 'chat', skip: () => outside() || !!ready() },
          { do: 'point', target: 'messages', say: () => tr('guide.chat.sample'), open: 'chat', skip: () => outside() || !!ready() },
        ],
        reset: hideSample,
        get yours() {
          if (outside()) return { say: () => tr('guide.chat.outside_yours'), target: told, film: true, hand: true, done: answered };
          return !ready() ? undefined : { say: () => tr('guide.chat.say4'), target: 'composer-box', open: 'chat', done: sent };
        },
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
            onto: 'preview-around',
            from: [0.5, 0.5],
            to: [0.95, 0.5],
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
