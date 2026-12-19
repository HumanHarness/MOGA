import { ask as cachedAsk, queries } from './query';
import { batch, colorScheme, computed, effect, localeSettings, setColorScheme, setTheme, signal, Storage } from 'nsh';
import type { RichNodeJSON } from 'nsh/base';
import { here, perScope, scoped, scopedComputed } from './scope';
import { readTimeline, reviseProject } from './timeline-read';
import { heardVersions } from './landed';
import { langTag, pickLanguage } from './languages';
import base from './theme.json';
import themes from './themes.json';
import {
  rpc,
  projectForOpen,
  stillInProject,
  projectId,
  type Chat,
  type Commit,
  type ChatSummary,
  type Engine,
  type ModelGroup,
  type Pick,
  type Media,
  type Reference,
  type Example,
  type Info,
  type Lint,
  type Message,
  type Note,
  type Quote,
  type Ref,
  type Region,
  type Skill,
  type Template,
  type Timeline,
} from './api';
import { streamTurn } from './chat-stream';
import { assignmentsWorking, lookAgain, working } from './assignments';
import { withRef } from './log';
import { tabComposition } from './features/history-list';
import { frontAfter } from './features/tabs-gone';
import { tsxEvent, tsxFormat, tsxState } from './features/tsx-open';
import { leaveFront } from './features/frame-owner';
export { tsxOpen } from './features/tsx-open';
import { loadRows } from './features/timeline-rows';
import { keepMessages } from './features/chat-keep';
import { showChat } from './features/hub-view';
import { askPermission, excerpt, LONG_TURN_MS, notify } from './notify';
import { availableLocales, setLocale, t as tr } from 'nsh/i18n';

export const fmt = (t: number, fps = 30) => `${t.toFixed(2)} s · f${Math.round(t * fps)}`;
/** A time as a timestamp: m:ss.cc (0:04.97). */
export const stamp = (t: number) => {
  const cs = Math.round(Math.max(0, t) * 100);
  const m = Math.floor(cs / 6000);
  return `${m}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
/** How the preview's clock counts: a timestamp, or frames. Remembered. */
export const timeUnit = signal<'time' | 'frame'>('time');
void Storage.getItem('moga.timeUnit').then((v) => (v === 'frame' || v === 'time') && timeUnit.set(v));
export const setTimeUnit = (u: 'time' | 'frame') => {
  timeUnit.set(u);
  void Storage.setItem('moga.timeUnit', u);
};

// ---- the project, and what is open in tabs: compositions and assets, several at once like a browser's tabs
export const info = scoped<Info | null>(null);
export type Tab = {
  /** tsx: a composition written in TSX, by its file (compositions/<name>.tsx), read and edited by its layers' nodes. */
  kind: 'composition' | 'asset' | 'reference' | 'media' | 'doc' | 'market' | 'tsx';
  /** A doc tab: "<kind>:<name>" of what it shows as text (a rule, a skill, a code file); a layer's tab, layer:<composition>#<scene>#<layer>, plays the element. */
  name: string;
  /** Its compare mode: the change it shows before and after (features/review.tsx openCompare), until the compare bar's ✕. */
  compare?: import('./api').CompareView;
  market?: { kind: string; name: string; title: string }; // the market preview tab's Hub item (features/market-preview.tsx)
};
export const tabs = scoped<Tab[]>([]);
export const active = scoped(0);
/** The composition on screen ('' when the tab shows an asset), and the asset on screen alone ('' for a composition). */
export const composition = scoped(''),
  asset = scoped('');
/** On screen ('' otherwise): the reference video by its path; a picture or a sound by its path under media/ (looked at
 * or listened to, nothing to edit); a library item as text (a rule, a skill, a code file) as "<kind>:<name>". */
export const reference = scoped(''),
  mediaFile = scoped(''),
  docItem = scoped('');
export const timeline = scoped<Timeline | null>(null);
/** What a comment in the tab in front is on when it is not a composition, as kind:name (ops/note-on.ts): the asset, the
 * reference video, the picture or sound, the rule, skill or code file; '' on a composition (or a layer's tab, which is
 * its composition's) and on what takes no comment (the tokens, the market preview). */
export const noteOn = scopedComputed(() =>
  composition()
    ? ''
    : asset()
      ? `asset:${asset()}`
      : reference()
        ? `reference:${reference()}`
        : mediaFile()
          ? `media:${mediaFile()}`
          : /^(rule|skill|code):/.test(docItem())
            ? docItem()
            : '',
);
/** The composition on screen by its name: the one open, or a TSX tab's (its timeline edits use the file path). */
export const shownComposition = () => composition() || tabComposition(activeTab()) || '';
/** Feedback addresses the composition on screen by its name. */
export const noteComposition = shownComposition;
/** What feedback operations in the tab in front name: its composition, or the library item it is on; null for none. */
export function noteAt() {
  const name = noteComposition();
  return name ? { composition: name } : noteOn() ? { on: noteOn() } : null;
}
/** Comments read separately when the tab has no timeline response, including TSX compositions. */
export const itemNotes = scoped<Note[]>([]);
/** The comments on what the tab in front shows. */
export const shownNotes = () => timeline()?.notes ?? itemNotes();
/** How far compare mode's two versions run on the one playhead: the longer of the two (0 outside compare mode). */
export const compareLength = scoped<number | { grid: number }>(0);
/** How long the playhead may run: the composition (one in TSX by its own `duration`), or in compare mode whichever of
 * its two versions is longer. tsxFormat is set only while a TSX tab is in front; reading activeTab() here instead
 * left activeTab stale after a tab switch (the preview showed the empty state for a TSX tab). */
export const duration = scopedComputed(() => {
  const length = compareLength();
  // A selection in History can be shorter than today's composition. Its clock belongs to those versions alone.
  if (typeof length !== 'number' && length.grid > 0) return length.grid;
  return Math.max(timeline()?.duration ?? 0, typeof length === 'number' ? length : 0, tsxFormat()?.duration ?? 0);
});
export const examples = scoped<Example[]>([]);
/** One feedback record, listed once: a good or bad mark is listed as an example (its snapshot, clip). */
export const listedAsNote = (n: Note) => !n.mark;
export const templates = scoped<Template[]>([]);
export const references = scoped<Reference[]>([]);
export const media = scoped<Media[]>([]); // the pictures, sounds and subtitles under media/, for @ by name
export const lint = scoped<Lint | null>(null);
/** The version history, newest first. */
export const versions = scoped<Commit[]>([]);
export { previewRevision, reviseProject, revision } from './timeline-read';
export async function loadVersions() {
  const s = here();
  const v = await rpc('history', { limit: 200 }, s).catch(() => []);
  s.run(() => (heardVersions(versions(), v), versions.set(v)));
}
/** Goes back to a version (before: to just before it); the restore is a commit of its own, so it can be undone. */
export async function restoreTo(commit: string, before = false, message?: string) {
  const s = here();
  await rpc('restore', { commit, before, ...(message ? { message } : {}) }, s);
  await s.run(() => {
    reviseProject();
    return Promise.all([refresh(), loadVersions()]);
  });
}
export const error = scoped('');
/** A short word on what just happened (撤回了…, 引用了…), shown for a moment at the bottom of the window as a snack bar:
 * above all when it happened in another panel than the one pressed. `action` offers one step on (撤回, 去看看). */
export type Notice = { text: string; action?: { label: string; run: () => void } };
export const notice = scoped<Notice | null>(null);
/** The palette (Ctrl/⌘+K) is open: one field to find and open an asset, a composition, a panel or a Settings page. */
export const paletteOpen = scoped(false);
/** A reference the palette's Shift+Enter puts into the message: the composer takes it at its caret when it had the
 * focus as the palette opened, else at the end, and keeps the focus for typing on. */
export const citing = scoped<Ref | null>(null);
const noticeTimer = perScope(() => ({ id: undefined as ReturnType<typeof setTimeout> | undefined }));
export function tell(text: string, action?: Notice['action'], stay = false /* until pressed or replaced */) {
  const s = here();
  notice.set({ text, action });
  clearTimeout(noticeTimer().id);
  if (!stay) noticeTimer().id = setTimeout(() => s.run(() => notice.set(null)), action ? 6000 : 3000);
}
export { tellError } from './error-notice';
export const mode = computed<'light' | 'dark'>(() => (colorScheme() === 'dark' ? 'dark' : 'light'));
// settings, kept on this device: the language the preview shows (null: the source language) and the agent new
// conversations start with
export const lang = signal<string | null>(null);
/** An engine's name; the server names a model service not set up yet in Chinese, so that one follows the Studio's language. */
export const engineLabel = (e: { label: string }) => (e.label === '自己的模型' ? tr('settings.api_engine') : e.label);
export const defaultEngine = signal<Engine['id'] | null>(null);
/** The language Studio itself shows (a BCP 47 tag), or null to follow the device's. */
export const uiLang = signal<string | null>(null);
export { UI_LANGUAGES } from './languages';
/** The language Studio's words show in, as studio/locales/ names it (`en`, `zh`, `zh-Hant`, `ja`): the one picked in
 * Settings, else the first of the device's preferred languages there are words for, else English. */
export const uiLocale = computed((): string => pickLanguage([uiLang(), ...localeSettings().languages], availableLocales()));
/** The page's `lang` on the web, so CJK text takes its glyphs from the right font. */
export const uiLangTag = () => langTag(uiLocale());
// Following the device, `t` would cut zh-TW and zh-HK down to zh, Simplified Chinese: show Traditional instead.
effect(() => {
  if (uiLang() === null && uiLocale() === 'zh-Hant') setLocale('zh-Hant');
});
/** The colour scheme: one of M3 Expressive's seed colours in one of its variants (`seed/variant`), all its tokens. */
export const DEFAULT_SCHEME = 'classic-blue/tonal-spot';
export const scheme = signal<string>(DEFAULT_SCHEME);
const applyScheme = (id: string) => {
  const s = (themes.schemes as Record<string, { light: Record<string, string>; dark: Record<string, string> }>)[id];
  setTheme(id === DEFAULT_SCHEME || !s ? null : { cssVars: { theme: base.cssVars.theme, light: s.light, dark: s.dark } });
};
/** Light, dark, or whatever the system shows (and changes to): kept on this device. */
export type Appearance = 'light' | 'dark' | 'system';
export const appearance = signal<Appearance>('system');
/** Which key sends a chat message: Enter (Shift+Enter starts a new line), or Ctrl/⌘+Enter (Enter starts one). */
export type SendKey = 'enter' | 'mod-enter';
export const sendKey = signal<SendKey>('enter');
/** How a reply shows the work it did (its thoughts and tool calls): every call on its own row ('list', the default), or
 * calls that look and calls that change folded into a group each ('groups'). An older setting ('card', 'line') too. */
export type ReplySteps = 'list' | 'groups';
export const replySteps = signal<ReplySteps>('list');
void Storage.getItem('moga.settings').then((v) => {
  if (!v) return;
  const s = JSON.parse(v) as {
    lang?: string | null;
    ui?: string | null;
    engine?: Engine['id'] | null;
    scheme?: string;
    appearance?: Appearance;
    send?: SendKey;
    steps?: ReplySteps;
  };
  lang.set(s.lang ?? null);
  uiLang.set(s.ui ?? null);
  if (s.ui) setLocale(s.ui);
  if (s.appearance) {
    appearance.set(s.appearance);
    setColorScheme(s.appearance);
  }
  defaultEngine.set(s.engine ?? null);
  if (s.send) sendKey.set(s.send);
  if (s.steps === 'list' || s.steps === 'groups') replySteps.set(s.steps);
  // a scheme no longer offered (the expressive variant) falls back to the default
  if (s.scheme && s.scheme in themes.schemes) {
    scheme.set(s.scheme);
    applyScheme(s.scheme);
  }
});
export function saveSettings(s: {
  lang?: string | null;
  ui?: string | null;
  engine?: Engine['id'] | null;
  scheme?: string;
  appearance?: Appearance;
  send?: SendKey;
  steps?: ReplySteps;
}) {
  if (s.send !== undefined) sendKey.set(s.send);
  if (s.steps !== undefined) replySteps.set(s.steps);
  if (s.lang !== undefined) lang.set(s.lang);
  if (s.ui !== undefined) {
    uiLang.set(s.ui);
    setLocale(s.ui);
  }
  if (s.appearance !== undefined) {
    appearance.set(s.appearance);
    setColorScheme(s.appearance);
  }
  if (s.engine !== undefined) defaultEngine.set(s.engine);
  if (s.scheme !== undefined) {
    scheme.set(s.scheme);
    applyScheme(s.scheme);
  }
  void Storage.setItem(
    'moga.settings',
    JSON.stringify({ lang: lang(), ui: uiLang(), engine: defaultEngine(), scheme: scheme(), appearance: appearance(), send: sendKey(), steps: replySteps() }),
  );
}

/** Light, dark or the system's: `mode` follows what is shown (App.tsx), so the system's changes reach it too. */
export function setMode(m: Appearance) {
  saveSettings({ appearance: m });
}
export async function loadProject() {
  const s = here();
  const current = stillInProject(s);
  try {
    const { info: i, first } = await projectForOpen(s, current);
    if (!current()) return;
    await s.run(() => {
      batch(() => {
        info.set(i);
        error.set('');
      });
      if (!tabs().length && first)
        openTab(
          'format' in first && first.format === 'tsx' ? { kind: 'tsx', name: `compositions/${first.name}.tsx` } : { kind: 'composition', name: first.name },
        );
      else return refresh();
    });
  } catch (e) {
    if (current()) s.run(() => error.set(withRef(e)));
  }
}
/** Lets go of what this window showed of its project (tabs, conversation, library), to work on project `id` ('' none). */
export function clearProject(id: string) {
  batch(() => {
    for (const s of [tabs, chats, versions, examples, itemNotes] as const) s.set([]);
    for (const s of [composition, asset, reference] as const) s.set('');
    for (const s of [info, timeline, lint, selection, chat] as const) s.set(null);
    active.set(0);
    playing.set(false);
    playhead.set(0);
    projectId.set(id);
  });
  views().clear();
}
/** Moves this window to another project: its tabs, conversation and library are that project's from now on. */
export async function switchProject(id: string) {
  if (id === (projectId() || info()?.id)) return;
  clearProject(id);
  // the first window comes back on it next time (a project's own window is kept by its project: windows.ts)
  if (here().win === 'main') void Storage.setItem('moga.project', id);
  const s = here();
  await loadProject();
  // marked opened now, so the start screen's 最近 lists it first
  const dir = s.run(() => info()?.dir);
  if (dir) void rpc('open_project', { dir }, s).catch(() => {});
  await s.run(loadChats);
}

/** Reads what is open again. `after`: the number of the last request the open TSX tab had sent when the change was
 * heard (tsx-phase.ts `reread`), so a read it sent since is not sent twice; `tsx: false`: nothing the tab reads
 * changed, so it is not read again. */
export async function refresh(opts: { after?: number; tsx?: false } = {}) {
  const s = here();
  // the file may have changed (live sync, an agent, undo): read again, after any edit in flight
  if (activeTab()?.kind === 'tsx' && opts.tsx !== false) tsxEvent({ type: 'reread', ...(opts.after !== undefined ? { after: opts.after } : {}) }, s);
  // a sound plays on its own clock as a reference video does (ops/registry/clip-timeline.ts)
  const sound = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(mediaFile()) ? { media: mediaFile() } : null;
  const target = composition() ? { composition: composition() } : asset() ? { asset: asset() } : reference() ? { reference: reference() } : sound;
  // the library's lists are the project's, open tab or not: a video imported into a project with no composition yet is
  // in the @ list at once
  const read = readTimeline(target, docItem());
  const subject = target ? null : noteAt();
  const [tl, ex, tp, rf, md, own] = await Promise.all([
    read.result,
    rpc('list_examples', {}, s),
    rpc('list_templates', {}, s),
    rpc('list_references', {}, s).catch(() => []),
    rpc('list_media', {}, s).catch(() => []),
    subject ? rpc('list_notes', subject, s).catch(() => []) : [],
    // the timeline panel's tracks and clips, with the version a trim dragged on them is written against
    loadRows(timelineComposition(), read.current, s, s.run(selection)),
  ]);
  s.run(() => {
    if (!read.current()) return;
    itemNotes.set(activeTab() ? own : []);
    afterRefresh(target, tl, ex, tp, rf, md);
  });
}
function afterRefresh(target: object | null, tl: Timeline | null, ex: Example[], tp: Template[], rf: Reference[], md: Media[]) {
  const s = here();
  batch(() => {
    if (tl) timeline.set(tl);
    // a film opened for the first time shows its first scene at rest, not frame 0, where nothing has come in yet
    const first = tl?.scenes?.[0];
    if (!activeTab()?.compare && poster().name && poster().name === composition() && first && playhead() === 0)
      playhead.set(+((first.start + first.end) / 2).toFixed(3));
    poster().name = '';
    examples.set(ex);
    templates.set(tp);
    references.set(rf);
    media.set(md);
  });
  if (!target) return;
  void loadVersions();
  // a reference is pixels, a sound sound: nothing to lint
  if (reference() || mediaFile()) return lint.set(null);
  rpc('lint', { ...target, render: false }, s).then(lint.set, () => s.run(() => lint.set(null)));
}

// each tab keeps where its playhead was and what was selected in it
const views = perScope(() => new Map<string, { playhead: number; selection: Selection | null }>());
const poster = perScope(() => ({ name: '' }));
const keyOf = (t: Tab) => `${t.kind}:${t.name}`;
/** The tab in front. */
export const activeTab = scopedComputed(() => tabs()[active()] ?? null);
/** The composition the timeline panel shows: the one on screen, or a composition in TSX by its file's path (the operations
 * take either: ops/registry/tsx-ops.ts), whose layers open into their nodes (docs/decisions/nodes.md TB9). */
export const timelineComposition = scopedComputed(() => composition() || (activeTab()?.kind === 'tsx' ? activeTab()!.name : ''));
function keep() {
  const cur = tabs()[active()];
  if (cur) views().set(keyOf(cur), { playhead: playhead(), selection: selection() });
}
function show(i: number) {
  const t = tabs()[i];
  if (!t) return;
  leaveFront(); // what the frame holds is written where it began, before another comes to the front (frame-gesture.ts)
  const v = views().get(keyOf(t));
  const asked = tsxState().asked;
  batch(() => {
    active.set(i);
    playing.set(false);
    timeline.set(null);
    itemNotes.set([]);
    lint.set(null);
    // a layer's tab (features/layer-focus.ts) plays its element in its composition
    composition.set(t.kind === 'composition' ? t.name : (t.kind === 'doc' && /^layer:([^#]+)#/.exec(t.name)?.[1]) || '');
    asset.set(t.kind === 'asset' ? t.name : '');
    reference.set(t.kind === 'reference' ? t.name : '');
    mediaFile.set(t.kind === 'media' ? t.name : '');
    docItem.set(t.kind === 'doc' ? t.name : '');
    // a composition in TSX is read as its tree (features/tsx-open.ts); any other tab closes the one open
    tsxEvent(t.kind === 'tsx' ? { type: 'open', path: t.name } : { type: 'close' });
    playhead.set(v?.playhead ?? 0);
    selection.set(v?.selection ?? null);
  });
  poster().name = !v && t.kind === 'composition' ? t.name : '';
  // a TSX tab brought forward has just asked for its file (the open above): not asked again
  void refresh({ after: asked });
}
/** Opens a composition or an asset in a tab, or goes to its tab when it is open already. */
export function openTab(t: Tab) {
  keep();
  const i = tabs().findIndex((x) => keyOf(x) === keyOf(t));
  if (i >= 0) return i === active() ? undefined : show(i);
  tabs.set([...tabs(), t]);
  show(tabs().length - 1);
}
export function switchTab(i: number, again = false /* the tab in front shown again: what it shows was renamed */) {
  if (i === active() && !again) return;
  keep();
  show(i);
}
/** Closes every tab `stay` does not keep. The tab in front stays in front; when it closes, tab `to` comes there, by
 * default the next one left after it, else the last (features/tabs-gone.ts). */
function closeTabs(stay: (j: number) => boolean, to?: number) {
  const all = tabs();
  const next = all.filter((_, j) => stay(j));
  if (next.length === all.length || (to !== undefined && !all[to])) return;
  for (const x of all) if (!next.includes(x)) views().delete(keyOf(x));
  if (!next.length)
    return batch(() => {
      tabs.set(next);
      active.set(0);
      for (const s of [composition, asset, reference, mediaFile, docItem] as const) s.set('');
      tsxEvent({ type: 'close' });
      timeline.set(null);
      itemNotes.set([]);
      selection.set(null);
    });
  if (stay(active()))
    return batch(() => {
      tabs.set(next);
      active.set(next.indexOf(all[active()]!));
    });
  tabs.set(next);
  show(to !== undefined ? next.indexOf(all[to]!) : frontAfter(all.length, active(), stay));
}
export const closeTab = (i: number) => closeTabs((j) => j !== i);
/** Closes every tab `gone` picks: what it shows was deleted (features/drop-gone.ts). */
export function closeTabsWhere(gone: (t: Tab) => boolean) {
  const all = tabs();
  closeTabs((j) => !gone(all[j]!));
}
/** Closes every tab but tab `i`. */
export const closeOtherTabs = (i: number) => closeTabs((j) => j === i, i);
/** Closes the tabs to the right of tab `i`. */
export const closeTabsRight = (i: number) => closeTabs((j) => j <= i, i);
export const openComposition = (name: string) => openTab({ kind: 'composition', name });

// ---- time
export const playhead = scoped(0);
export const playing = scoped(false);

// ---- what a person points at: a selection on the timeline, or a circled region of a frame
export type Selection = {
  label: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  /** The region as drawn from where the drag began (a box's corners, or the lasso), in composition pixels; `region`: its box. */
  path?: [number, number][];
  layers?: string[];
  /** Where a picked component is drawn, in composition pixels: the outline on the preview (several: around them all). */
  box?: Region;
  /** Several components picked together (shift-click): where each is drawn. */
  boxes?: Record<string, Region>;
  /** The elements picked, each in its own scene: a shift-click or a brush on the timeline can take them from several
   * tracks and scenes. The preview outlines each where it is drawn on the frame shown. */
  picks?: ElementPick[];
} & ({ scope: 'layer'; layer: string } | { scope: 'scene'; scene: string } | { scope: 'track'; track: string } | { scope: 'composition' | 'range' | 'frame' });
/** One element on the timeline: a layer in a scene (the same layer name can be in several scenes). */
export type ElementPick = { scene: string; layer: string };
export const selection = scoped<Selection | null>(null);
/** What feedback @-mentions (kind:id); quote false: it is not quoted in the composer. */
export type Rating = { mentions?: string[]; quote?: false; held?: boolean }; // held: for the batch hand_feedback hands over
export const extras = (r: Rating) => ({ ...(r.mentions?.length ? { mentions: r.mentions } : {}), ...(r.held ? { held: true } : {}) });

/** Sends what was just said into the conversation that is open (a new one if none is): the selection toolbar's
 * 引用并发送. Its record already waits in the composer as a chip. */
export async function sendSaid(text: string) {
  const w = here();
  await w.run(() => {
    showChat();
    return send(text || tr('feedback.fix_this'));
  });
}
// ---- conversations
export const engines = signal<Engine[]>([]);
export const skills = scoped<Skill[]>([]);
export const chats = scoped<ChatSummary[]>([]);
export const chat = scoped<Chat | null>(null);
export const draftQuotes = scoped<Quote[]>([]);
export const draftRefs = scoped<Ref[]>([]);
/** Words to put in the composer from elsewhere (a starter card): it takes them, at the end of what is there, and clears
 * this. With a trailing @ or /, its list opens as typing it would. */
export const prefill = scoped<string | null>(null);
/** What a starter asks the person to bring (素材, 参考视频): the composer shows a place to drop or pick files for it. */
export const asking = scoped<string | null>(null);
/** The words being typed, by conversation (as Tobs keeps a draft per channel): the composer that goes (a panel switched
 * to and from) or the app that closes comes back to them, chips and all. A new conversation's are its project's. */
const typed = signal<Record<string, RichNodeJSON>>({});
const TYPED = 'moga.typed';
void Storage.getItem(TYPED).then((v) => {
  try {
    if (v) typed.set({ ...JSON.parse(v), ...typed() });
  } catch {}
});
export const typedKey = () => chat()?.id ?? `new:${projectId()}`;
export const typedOf = (key: string) => typed()[key];
let keeping: ReturnType<typeof setTimeout> | undefined;
/** Keeps a conversation's words (none: forgets them), written to the disk a moment after the typing stops. */
export function keepTyped(key: string, doc: RichNodeJSON | null) {
  const { [key]: _, ...rest } = typed();
  typed.set(doc ? { ...rest, [key]: doc } : rest);
  clearTimeout(keeping);
  keeping = setTimeout(() => void Storage.setItem(TYPED, JSON.stringify(typed())), 300);
}
/** The skill (/name) the next message asks for: picked with / or from the library. */
export const draftSkill = scoped('');
/** The list of sessions is showing instead of one conversation. */
export const sessionsOpen = scoped(false);
/** Whether a message carries the open tab as context (on by default; the composer's tab chip turns it off). */
export const withTab = scoped(true);
export const focusRef = (): Ref | null => {
  const t = tabs()[active()];
  if (!t) return null;
  // a composition in TSX is not yet a reference the agent takes (it reads one with read_tsx)
  if (t.kind === 'market' || t.kind === 'tsx') return null;
  // a doc tab is about the rule or code file it shows (a skill is asked for with /name, not pointed at)
  if (t.kind === 'doc') {
    const [kind, ...rest] = t.name.split(':');
    return kind === 'rule' || kind === 'code' ? { kind, id: rest.join(':'), focus: true } : null;
  }
  return { kind: t.kind, id: t.name, focus: true };
};

/** Every model a conversation can answer with, by who serves it (list_agent_models): asked once the chat opens, and
 * again as the menu opens when what it knows is a minute old (Claude Code and Codex take seconds to answer). */
export const agentModels = signal<ModelGroup[] | null>(null);
/** Through the Studio's cache (query.ts): asked once however many ask at the same time, and again only once a minute
 * old; `force` asks now (a provider just connected). */
export function loadAgentModels(force = false): Promise<void> {
  if (force) void queries.invalidateQueries({ queryKey: ['list_agent_models'], refetchType: 'none' });
  return cachedAsk(['list_agent_models'], () => rpc('list_agent_models', {})).then(
    (r) => agentModels.set(r.groups),
    () => agentModels.set(agentModels() ?? []),
  );
}

export async function loadChats() {
  const w = here();
  const [e, sk, c] = await Promise.all([rpc('list_engines', {}, w), rpc('list_skills', {}, w), rpc('list_chats', {}, w)]);
  await w.run(() => {
    batch(() => {
      engines.set(e);
      skills.set(sk);
      chats.set(c);
    });
    void loadAgentModels();
    if (!chat() && c[0]) return openChat(c[0].id);
  });
}
export async function openChat(id: string) {
  const w = here();
  const c = await rpc('get_chat', { id }, w);
  w.run(() => {
    batch(() => {
      chat.set(c);
      sessionsOpen.set(false);
    });
    if (working(c) || c.orchestrator) follow(id);
  });
}
export async function newChat(engine: Engine['id'], pick: Pick = {}, orchestrate = false) {
  const w = here();
  const c = await rpc(
    'new_chat',
    {
      engine,
      ...(orchestrate ? { mode: 'orchestrate' as const } : {}),
      ...(pick.model ? { model: pick.model } : {}),
      ...(engine === 'api' && pick.provider ? { provider: pick.provider } : {}),
      ...(composition() ? { composition: composition() } : {}),
    },
    w,
  );
  w.run(() =>
    batch(() => {
      chat.set(c);
      sessionsOpen.set(false);
    }),
  );
  await reloadChats(w);
}
export async function renameChat(id: string, title: string) {
  const w = here();
  await rpc('rename_chat', { id, title }, w);
  await reloadChats(w);
  w.run(() => chat()?.id === id && chat.set({ ...chat()!, title }));
}
export async function deleteChat(id: string) {
  const w = here();
  await rpc('delete_chat', { id }, w);
  await reloadChats(w);
  w.run(() => chat()?.id === id && chat.set(null));
}
/** The chat list as the server has it now. */
export async function reloadChats(w = here()) {
  const list = await rpc('list_chats', {}, w);
  w.run(() => chats.set(list));
}
// while the list shows a session the agent is still answering, keep the list current
const watching = perScope(() => ({ on: false }));
export function watchSessions() {
  const w = here();
  if (watching().on) return;
  watching().on = true;
  const tick = async () => {
    const list = await rpc('list_chats', {}, w).catch(() => chats.of(w)());
    w.run(() => {
      chats.set(list);
      if (sessionsOpen() && list.some((c) => c.status === 'running')) setTimeout(tick, 1500);
      else watching().on = false;
    });
  };
  void tick();
}
/** What was just said (a comment, a mark) waits in the composer as a chip, so talking about it to the agent is one
 * send away; the conversation is not brought forward for it. */
export function refer(q: Quote) {
  draftQuotes.update((all) => [...all.filter((x) => JSON.stringify(x) !== JSON.stringify(q)), q]);
}
/** Quote something into the composer and bring the conversation forward. */
export function quote(q: Quote) {
  draftQuotes.update((all) => [...all.filter((x) => JSON.stringify(x) !== JSON.stringify(q)), q]);
  showChat();
}
export function mention(r: Ref) {
  draftRefs.update((all) => [...all.filter((x) => !(x.kind === r.kind && x.id === r.id && x.scene === r.scene)), r]);
}
/** Takes a reference back out of the message being written. */
export function unmention(r: Ref) {
  draftRefs.update((all) => all.filter((x) => !(x.kind === r.kind && x.id === r.id && x.scene === r.scene)));
}

/** The model the next message goes to, picked in the composer; null keeps the conversation's own. */
export const nextEngine = scoped<Engine['id'] | null>(null);
/** With nextEngine: which of its models (and for the api engine which service) the composer picked. */
export const nextPick = scoped<Pick | null>(null);
/** Who answers the next message: the one picked, else the conversation's, else the default, else the first ready. */
// one that can answer: a conversation begun before any agent was set up (a model service added on the web's first
// screen) goes to the one that now can
export const sendingTo = scopedComputed<Engine['id'] | null>(() => {
  const ok = (id?: Engine['id'] | null) => !!id && engines().some((e) => e.id === id && e.ok);
  return [nextEngine(), chat()?.engine, defaultEngine()].find(ok) ?? engines().find((e) => e.ok)?.id ?? null;
});
/** The model of the engine the next message goes to: the one picked, else the conversation's own while it stays on
 * that engine, else none (the engine's default; for the api engine, the service and model Settings chose). */
export const sendingPick = scopedComputed<Pick>(() => {
  const to = sendingTo();
  if (nextEngine() === to && nextPick()) return nextPick()!;
  const c = chat();
  return c && c.engine === to ? { ...(c.model ? { model: c.model } : {}), ...(c.provider ? { provider: c.provider } : {}) } : {};
});

export async function send(text: string, skill?: string) {
  const w = here();
  let c = chat();
  const to = sendingTo();
  const pick = sendingPick();
  if (!c) {
    const ready = engines().find((e) => e.ok && (!to || e.id === to)) ?? engines().find((e) => e.ok);
    if (!ready) throw new Error(tr('chat.no_agent'));
    await newChat(ready.id, ready.id === to ? pick : {});
    c = chat.of(w)()!;
  }
  return w.run(() => sendIn(c!, text, to, pick, skill));
}
async function sendIn(c: Chat, text: string, to: Engine['id'] | null, pick: Pick, skill?: string) {
  const w = here();
  const started = Date.now();
  void askPermission();
  // a model switched to mid-conversation answers from here on; the server hands it the conversation so far
  const engine = to && to !== c.engine ? to : undefined;
  const model = pick.model && pick.model !== c.model ? pick.model : undefined;
  const provider = pick.provider && pick.provider !== c.provider ? pick.provider : undefined;
  batch(() => {
    nextEngine.set(null);
    nextPick.set(null);
  });
  const quotes = draftQuotes();
  const f = withTab() ? focusRef() : null;
  const refs = [...(f ? [f] : []), ...draftRefs()];
  batch(() => {
    draftQuotes.set([]);
    draftRefs.set([]);
  });
  // the person's message and the agent's, shown at once; the agent's fills in as the stream arrives
  const mine: Message = { id: 'local-user', role: 'user', text, at: new Date().toISOString(), refs, quotes, ...(skill ? { skill } : {}) };
  const reply: Message = { id: 'local-reply', role: 'agent', text: '', at: mine.at, engine: engine ?? c.engine, tools: [], status: 'running' };
  const switched = engine ? { engine, model: pick.model, provider: pick.provider } : { ...(model ? { model } : {}), ...(provider ? { provider } : {}) };
  chat.set({ ...c, ...switched, messages: [...c.messages, mine, reply] });
  const id = c.id;
  const r = await streamTurn(
    {
      chat: id,
      text,
      ...(engine ? { engine } : {}),
      ...(model ? { model } : {}),
      ...(provider ? { provider } : {}),
      ...(skill ? { skill } : {}),
      ...(quotes.length ? { quotes } : {}),
      ...(refs.length ? { refs } : {}),
    },
    (m) =>
      w.run(() => {
        askedNow(c, m.asks);
        const cur = chat();
        if (cur?.id !== id) return;
        chat.set({ ...cur, messages: cur.messages.map((x) => (x.id === reply.id ? { ...x, ...m } : x)) });
      }),
  );
  if (r.error) w.run(() => error.set(r.error!));
  // the saved conversation is the truth: read it back, with the list and what the agent changed; a turn still going
  // there (its stream went silent and was dropped) is followed until it is done
  if (chat.of(w)()?.id === id) {
    const saved = await rpc('get_chat', { id }, w);
    w.run(() => chat.set(keepMessages(chat(), saved)));
    if (working(saved) || saved.orchestrator) return w.run(() => follow(id));
    void turnEnded(saved, Date.now() - started);
  } else if (Date.now() - started >= LONG_TURN_MS)
    void notify(r.error ? 'replyFailed' : 'replyDone', {
      id: `chat:${id}`,
      title: tr(r.error ? 'notify.turn_failed' : 'notify.turn_done'),
      body: r.error ?? c.title,
    });
  await reloadChats(w);
  await w.run(refresh);
}
// a turn started elsewhere (another window, the CLI) fills in on the server: read it until it is done
export function follow(id: string) {
  const w = here();
  const again = lookAgain();
  const tick = async () => {
    if (chat.of(w)()?.id !== id) return;
    const c = await rpc('get_chat', { id }, w);
    w.run(() => chat.set(keepMessages(chat(), c)));
    if (c.messages.at(-1)?.role === 'agent') askedNow(c, c.messages.at(-1)!.asks);
    const busy = working(c) || (await assignmentsWorking(c, w, chats));
    if (again(c, busy)) setTimeout(tick, 700);
    else {
      const last = c.messages.at(-1);
      void turnEnded(c, last?.usage?.ms ?? Date.now() - Date.parse(last?.at ?? ''));
      await reloadChats(w);
      await w.run(refresh);
    }
  };
  setTimeout(tick, 500);
}
// the agent's questions already notified about or answered, by id: each asks once
const asked = new Set<string>();
/** The agent asks the person something: it waits on them, so say so. */
function askedNow(c: Chat, asks: Message['asks']) {
  for (const a of asks ?? []) {
    if (a.allow !== undefined || asked.has(a.id)) continue;
    asked.add(a.id);
    void notify('agentAsks', { id: `ask:${a.id}`, title: tr('notify.agent_asks'), body: a.questions?.[0]?.question ?? a.title ?? a.tool ?? c.title });
  }
}
/** A reply that took a while and ended while MOGA was not in front: the system says it is done (or failed), with its
 * first line. */
function turnEnded(c: Chat, ms: number) {
  const last = c.messages.at(-1);
  if (last?.role !== 'agent' || !(ms >= LONG_TURN_MS)) return;
  const failed = last.status === 'error';
  return notify(failed ? 'replyFailed' : 'replyDone', {
    id: `chat:${c.id}`,
    title: tr(failed ? 'notify.turn_failed' : 'notify.turn_done'),
    body: (failed ? last.error : excerpt(last.text)) || c.title,
  });
}
export async function stop() {
  const c = chat();
  if (c) await rpc('stop_chat', { id: c.id }, here());
}

/** The start screen is showing (null until launch.ts has read whether it may). It shows on every launch, and again from
 * the rail's 全部工程 (or the projects panel). */
export const launching = scoped<boolean | null>(null);
/** The start screen was opened from the project this window works on: it offers the way back to it. */
export const leftProject = scoped(false);
export const showLauncher = () =>
  batch(() => {
    leftProject.set(!!info());
    launching.set(true);
  });
