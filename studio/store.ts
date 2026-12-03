// The app's state: signals read by the panes, and the functions that change them (through operations).
import { batch, computed, effect, localeSettings, setColorScheme, setTheme, signal, Storage } from 'nsh';
import type { RichNodeJSON } from 'nsh/base';
import { here, perScope, scoped, scopedComputed, scopeEffect } from './scope';
import { langTag, pickLanguage } from './languages';
import base from './theme.json';
import themes from './themes.json';
import {
  op,
  projectId,
  type Chat,
  type Commit,
  type Confidence,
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
  type Dimension,
  type Note,
  type Phrase,
  type Quote,
  type Ref,
  type Region,
  type Scope,
  type Skill,
  type Template,
  type Timeline,
  type TimelineAnswer,
  timelineOf,
  type Unit,
} from './api';
import { streamTurn } from './chat-stream';
import { withRef } from './log';
import { openSide } from './panels';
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
  kind: 'composition' | 'asset' | 'reference' | 'compare' | 'media' | 'doc';
  /** A doc tab: "<kind>:<name>" of what it shows as text (a rule, a skill, a code file; a layer's source, layer:<composition>#<scene>#<layer>). */
  name: string;
  /** A compare tab: the change it shows (from..to, to "now" or a commit) and what it shows it on. */
  compare?: { from: string; to: string; title: string; composition?: string; asset?: string };
};
export const tabs = scoped<Tab[]>([]);
export const active = scoped(0);
/** The composition on screen ('' when the tab shows an asset). */
export const composition = scoped('');
/** The asset on screen, on its own ('' when the tab shows a composition). */
export const asset = scoped('');
/** The reference video on screen, by its path ('' otherwise). */
export const reference = scoped('');
/** A picture or a sound on screen, by its path under media/ ('' otherwise): looked at or listened to, nothing to edit. */
export const mediaFile = scoped('');
/** A library item shown as text (a rule, a skill, a code file), as "<kind>:<name>" ('' otherwise): read, nothing to play. */
export const docItem = scoped('');
export const timeline = scoped<Timeline | null>(null);
/** How far a compare tab's two versions run on the one playhead: the longer of the two (0 outside a compare tab). */
export const compareLength = scoped(0);
/** How long the playhead may run: the composition, or in a compare tab whichever of its two versions is longer. */
export const duration = scopedComputed(() => Math.max(timeline()?.duration ?? 0, compareLength()));
export const examples = scoped<Example[]>([]);
/** One feedback record, listed once: a good or bad mark is listed as an example (its snapshot, scores, clip). */
export const listedAsNote = (n: Note) => !n.mark;
export const templates = scoped<Template[]>([]);
export const references = scoped<Reference[]>([]);
/** The pictures, sounds and subtitles under media/, for @ by name. */
export const media = scoped<Media[]>([]);
export const lint = scoped<Lint | null>(null);
/** The version history, newest first. */
export const versions = scoped<Commit[]>([]);
/** Bumped when the files change under the open tab (a restore): the stage loads it again. */
export const revision = scoped(0);
export async function loadVersions() {
  const s = here();
  const v = await op<Commit[]>('history', { limit: 200 }, s).catch(() => [] as Commit[]);
  s.run(() => versions.set(v));
}
/** Goes back to a version (before: to just before it); the restore is a commit of its own, so it can be undone. */
export async function restoreTo(commit: string, before = false, message?: string) {
  const s = here();
  await op('restore', { commit, before, ...(message ? { message } : {}) }, s);
  await s.run(() => {
    revision.update((n) => n + 1);
    return Promise.all([refresh(), loadVersions()]);
  });
}
export const error = scoped('');
/** A short word on what just happened (撤回了…, 引用了…), shown for a moment at the bottom of the window as a snack
 * bar: above all when it happened in another panel than the one pressed. `action` offers one step on from it
 * (撤回, 去看看). */
export type Notice = { text: string; action?: { label: string; run: () => void } };
export const notice = scoped<Notice | null>(null);
/** The palette (Ctrl/⌘+K) is open: one field to find and open an asset, a composition, a panel or a Settings page. */
export const paletteOpen = scoped(false);
/** A reference the palette's Shift+Enter puts into the message: the composer takes it at its caret when it had the
 * focus as the palette opened, else at the end, and keeps the focus for typing on. */
export const citing = scoped<Ref | null>(null);
const noticeTimer = perScope(() => ({ id: undefined as ReturnType<typeof setTimeout> | undefined }));
export function tell(text: string, action?: Notice['action']) {
  const s = here();
  notice.set({ text, action });
  clearTimeout(noticeTimer().id);
  noticeTimer().id = setTimeout(() => s.run(() => notice.set(null)), action ? 6000 : 3000);
}
export const mode = signal<'light' | 'dark'>('light');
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
/** How a reply shows the work it did (its thoughts and tool calls): every call on its own row ('list', the default),
 * or calls that look and calls that change folded into a group each ('groups'). An older setting ('card', 'line')
 * reads as the default. */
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
  try {
    const i = await op<Info>('info', {}, s);
    await s.run(() => {
      batch(() => {
        info.set(i);
        error.set('');
      });
      if (!tabs().length && i.compositions[0]) openTab({ kind: 'composition', name: i.compositions[0].name });
      else return refresh();
    });
  } catch (e) {
    s.run(() => error.set(withRef(e)));
  }
}
/** Moves this window to another project: its tabs, conversation and library are that project's from now on. */
export async function switchProject(id: string) {
  if (id === (projectId() || info()?.id)) return;
  batch(() => {
    tabs.set([]);
    active.set(0);
    composition.set('');
    asset.set('');
    reference.set('');
    timeline.set(null);
    lint.set(null);
    selection.set(null);
    playing.set(false);
    playhead.set(0);
    chat.set(null);
    chats.set([]);
    versions.set([]);
    examples.set([]);
    projectId.set(id);
  });
  views().clear();
  // the first window comes back on it next time (a project's own window is kept by its project: windows.ts)
  if (here().win === 'main') void Storage.setItem('moga.project', id);
  const s = here();
  await loadProject();
  await s.run(loadChats);
}

export async function refresh() {
  const s = here();
  const target = composition() ? { composition: composition() } : asset() ? { asset: asset() } : reference() ? { reference: reference() } : null;
  // the library's lists are the project's, open tab or not: a video imported into a project with no composition yet is
  // in the @ list at once
  const [tl, ex, tp, rf, dm, ph, md] = await Promise.all([
    target ? op<TimelineAnswer>('timeline', target, s).then(timelineOf) : Promise.resolve(null),
    op<Example[]>('list_examples', {}, s),
    op<Template[]>('list_templates', {}, s),
    op<Reference[]>('list_references', {}, s).catch(() => [] as Reference[]),
    op<Dimension[]>('list_dimensions', {}, s).catch(() => [] as Dimension[]),
    op<Phrase[]>('list_phrases', { limit: 200 }, s).catch(() => [] as Phrase[]),
    op<Media[]>('list_media', {}, s).catch(() => [] as Media[]),
  ]);
  s.run(() => afterRefresh(target, tl, ex, tp, rf, dm, ph, md));
}
function afterRefresh(target: object | null, tl: Timeline | null, ex: Example[], tp: Template[], rf: Reference[], dm: Dimension[], ph: Phrase[], md: Media[]) {
  const s = here();
  batch(() => {
    if (tl) timeline.set(tl);
    // a film opened for the first time shows its first scene at rest, not frame 0, where nothing has come in yet
    const first = tl?.scenes?.[0];
    if (poster().name && poster().name === composition() && first && playhead() === 0) playhead.set(+((first.start + first.end) / 2).toFixed(3));
    poster().name = '';
    examples.set(ex);
    templates.set(tp);
    references.set(rf);
    media.set(md);
    dimensions.set(dm);
    phrases.set(ph);
  });
  if (!target) return;
  void loadVersions();
  // a reference is pixels: nothing to lint
  if (reference()) return lint.set(null);
  op<Lint>('lint', { ...target, render: false }, s).then(lint.set, () => s.run(() => lint.set(null)));
}

// each tab keeps where its playhead was and what was selected in it
const views = perScope(() => new Map<string, { playhead: number; selection: Selection | null }>());
const poster = perScope(() => ({ name: '' }));
const keyOf = (t: Tab) => `${t.kind}:${t.name}`;
/** The tab in front. */
export const activeTab = scopedComputed(() => tabs()[active()] ?? null);
function keep() {
  const cur = tabs()[active()];
  if (cur) views().set(keyOf(cur), { playhead: playhead(), selection: selection() });
}
function show(i: number) {
  const t = tabs()[i];
  if (!t) return;
  const v = views().get(keyOf(t));
  batch(() => {
    active.set(i);
    playing.set(false);
    timeline.set(null);
    lint.set(null);
    // a compare tab shows its change on a composition or an asset: the timeline and the playhead are that one's
    composition.set(t.kind === 'composition' ? t.name : (t.compare?.composition ?? ''));
    asset.set(t.kind === 'asset' ? t.name : t.kind === 'compare' && !t.compare?.composition ? (t.compare?.asset ?? '') : '');
    reference.set(t.kind === 'reference' ? t.name : '');
    mediaFile.set(t.kind === 'media' ? t.name : '');
    docItem.set(t.kind === 'doc' ? t.name : '');
    playhead.set(v?.playhead ?? 0);
    selection.set(v?.selection ?? null);
  });
  poster().name = !v && t.kind === 'composition' ? t.name : '';
  void refresh();
}
/** Opens a composition or an asset in a tab, or goes to its tab when it is open already. */
export function openTab(t: Tab) {
  keep();
  const i = tabs().findIndex((x) => keyOf(x) === keyOf(t));
  if (i >= 0) return i === active() ? undefined : show(i);
  tabs.set([...tabs(), t]);
  show(tabs().length - 1);
}
export function switchTab(i: number) {
  if (i === active()) return;
  keep();
  show(i);
}
export function closeTab(i: number) {
  const t = tabs()[i];
  if (!t) return;
  views().delete(keyOf(t));
  const next = tabs().filter((_, j) => j !== i);
  const wasActive = i === active();
  tabs.set(next);
  if (!next.length)
    return batch(() => {
      composition.set('');
      asset.set('');
      reference.set('');
      mediaFile.set('');
      docItem.set('');
      timeline.set(null);
      selection.set(null);
    });
  if (wasActive) show(Math.min(i, next.length - 1));
  else if (i < active()) active.set(active() - 1);
}
/** Closes every tab `stay` does not keep. Tab `i` stays and comes to the front if the one in front was closed. */
function closeTabsBut(i: number, stay: (j: number) => boolean) {
  const t = tabs()[i];
  if (!t) return;
  const front = tabs()[active()];
  const next = tabs().filter((_, j) => stay(j));
  for (const x of tabs()) if (!next.includes(x)) views().delete(keyOf(x));
  const k = front ? next.findIndex((x) => keyOf(x) === keyOf(front)) : -1;
  if (k >= 0)
    return batch(() => {
      tabs.set(next);
      active.set(k);
    });
  tabs.set(next);
  show(next.findIndex((x) => keyOf(x) === keyOf(t)));
}
/** Closes every tab but tab `i`. */
export const closeOtherTabs = (i: number) => closeTabsBut(i, (j) => j === i);
/** Closes the tabs to the right of tab `i`. */
export const closeTabsRight = (i: number) => closeTabsBut(i, (j) => j <= i);
export const openComposition = (name: string) => openTab({ kind: 'composition', name });

// ---- time
export const playhead = scoped(0);
export const playing = scoped(false);

// ---- what a person points at: a selection on the timeline, or a circled region of a frame
export type Selection = {
  scope: Scope;
  label: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  layers?: string[];
  /** Where a picked component is drawn, in composition pixels: the outline on the preview (several: around them all). */
  box?: Region;
  /** Several components picked together (shift-click): where each is drawn. */
  boxes?: Record<string, Region>;
  /** The elements picked, each in its own scene: a shift-click or a brush on the timeline can take them from several
   * tracks and scenes. The preview outlines each where it is drawn on the frame shown. */
  picks?: ElementPick[];
};
/** One element on the timeline: a layer in a scene (the same layer name can be in several scenes). */
export type ElementPick = { scene: string; layer: string };
export const selection = scoped<Selection | null>(null);

/** The library's dimensions, and its reusable feedback, most used first. */
export const dimensions = scoped<Dimension[]>([]);
export const phrases = scoped<Phrase[]>([]);

/** Scores on the dimensions and reusable phrases that go with a mark. */
export type Rating = { scores?: Record<string, number>; phrases?: string[]; tags?: string[] };

export async function markExample(sel: Selection, verdict: 'good' | 'bad', note: string, rating: Rating = {}) {
  const w = here();
  const { label: _l, box: _b, picks: _p, ...where } = sel;
  const said = {
    ...(note ? { note } : {}),
    ...(rating.scores && Object.keys(rating.scores).length ? { scores: rating.scores } : {}),
    ...(rating.phrases?.length ? { phrases: rating.phrases } : {}),
    ...(rating.tags?.length ? { tags: rating.tags } : {}),
  };
  // on a reference: which seconds and which part of its frame
  if (reference()) {
    const from = where.from ?? where.t ?? playhead();
    const to = where.to !== undefined && where.to > from ? where.to : undefined;
    const e = await op<Example>('mark_example', {
      scope: 'reference',
      reference: reference(),
      ...(to !== undefined ? { from: +from.toFixed(3), to: +to.toFixed(3) } : { t: +from.toFixed(3) }),
      ...(where.region ? { region: where.region } : {}),
      verdict,
      ...said,
    });
    await w.run(refresh);
    w.run(() => refer({ kind: 'example', id: e.id }));
    return e;
  }
  // in an asset's tab, the whole thing is the asset itself
  const target = composition() ? { composition: composition() } : { asset: asset() };
  const scope = !composition() && (where.scope === 'composition' || where.scope === 'frame') ? 'asset' : where.scope;
  // the whole of an element needs no stretch; part of it keeps from/to, which the library turns into its own seconds
  if (scope === 'layer' && where.from !== undefined) {
    const p = timeline()
      ?.tracks.flatMap((x) => x.parts)
      .find((x) => x.scene === where.scene && x.layer === where.layer);
    if (p && where.from <= p.start + 1e-3 && (where.to ?? where.from) >= p.end - 1e-3) {
      delete where.from;
      delete where.to;
    }
  }
  const e = await op<Example>('mark_example', { ...target, ...where, scope, verdict, ...said });
  await w.run(refresh);
  w.run(() => refer({ kind: 'example', id: e.id }));
  return e;
}

/** A comment on a moment, or on a stretch from t to `to`, optionally about one layer. */
export async function addNote(
  at: { t: number; to?: number; scene?: string; layer?: string; layers?: string[]; track?: string },
  text: string,
  rating: Rating = {},
) {
  const w = here();
  const on = composition();
  const n = await op<Note>('add_note', {
    composition: composition(),
    t: +at.t.toFixed(3),
    ...(at.to !== undefined ? { to: +at.to.toFixed(3) } : {}),
    ...(at.layer ? { element: at.layer } : {}),
    ...(at.layers?.length ? { elements: at.layers } : {}),
    ...(at.track ? { track: at.track } : {}),
    text,
    ...(rating.scores && Object.keys(rating.scores).length ? { scores: rating.scores } : {}),
    ...(rating.phrases?.length ? { phrases: rating.phrases } : {}),
    ...(rating.tags?.length ? { tags: rating.tags } : {}),
  });
  await w.run(refresh);
  w.run(() => refer({ kind: 'note', composition: on, id: n.id }));
  return n;
}
/**
 * What happens once a comment or a mark is said (the feedback card's split button, and Settings › 通用):
 * - `fix`: the agent is asked to fix it at once, in a new conversation;
 * - `chat`: it is sent into the conversation that is open (a new one if none is);
 * - `note`: it is only kept, waiting in the composer as a chip to talk about later (the chat is not opened).
 */
export type AfterSaying = 'fix' | 'chat' | 'note';
export const afterSaying = signal<AfterSaying>('note');
void Storage.getItem('moga.after-saying').then((v) => (v === 'fix' || v === 'chat' || v === 'note') && afterSaying.set(v));
export function setAfterSaying(v: AfterSaying) {
  afterSaying.set(v);
  void Storage.setItem('moga.after-saying', v);
}
/** Does what `afterSaying` says with what was just said (its record already waits in the composer as a chip). */
export async function followUp(text: string, how: AfterSaying = afterSaying()) {
  if (how === 'note') return;
  const w = here();
  if (how === 'fix') {
    const ready = engines().find((e) => e.ok && e.id === sendingTo()) ?? engines().find((e) => e.ok);
    if (ready) await newChat(ready.id);
  }
  await w.run(() => {
    openSide('chat');
    return send(text || tr('feedback.fix_this'));
  });
}
export async function resolveNote(id: string) {
  const w = here();
  await op('resolve_note', { composition: composition(), id });
  await w.run(refresh);
}
/** A person marks feedback (a note or a good / bad mark) handled, or open again. */
export async function settleNote(id: string, status: 'open' | 'resolved') {
  const w = here();
  await op('set_note_status', { composition: composition(), id, status });
  await w.run(refresh);
}
/** The person's verdict on a fix: accepted keeps what it changed; not_fixed opens the note again with what is still wrong. */
export async function reviewNote(id: string, verdict: 'accepted' | 'not_fixed', text = '') {
  const w = here();
  await op('review_note', { composition: composition(), id, verdict, ...(text.trim() ? { text: text.trim() } : {}) });
  await w.run(refresh);
}
export async function replyNote(id: string, text: string) {
  if (!text.trim()) return;
  const w = here();
  await op('reply_note', { composition: composition(), id, text: text.trim() });
  await w.run(refresh);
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
  // a compare tab is about the composition (or asset) it shows
  if (t.kind === 'compare') {
    const c = t.compare;
    return c?.composition ? { kind: 'composition', id: c.composition, focus: true } : c?.asset ? { kind: 'asset', id: c.asset, focus: true } : null;
  }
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
let modelsAt = 0;
let modelsAsking: Promise<void> | null = null;
export function loadAgentModels(force = false) {
  if (modelsAsking || (!force && agentModels() && Date.now() - modelsAt < 60000)) return modelsAsking ?? Promise.resolve();
  modelsAsking = op<{ groups: ModelGroup[] }>('list_agent_models')
    .then((r) => {
      agentModels.set(r.groups);
      modelsAt = Date.now();
    })
    .catch(() => agentModels.set(agentModels() ?? []))
    .finally(() => (modelsAsking = null));
  return modelsAsking;
}

export async function loadChats() {
  const w = here();
  const [e, sk, c] = await Promise.all([op<Engine[]>('list_engines'), op<Skill[]>('list_skills'), op<ChatSummary[]>('list_chats')]);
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
  const c = await op<Chat>('get_chat', { id });
  w.run(() => {
    batch(() => {
      chat.set(c);
      sessionsOpen.set(false);
    });
    if (c.messages.at(-1)?.status === 'running' || c.orchestrator) follow(id);
  });
}
export async function newChat(engine: Engine['id'], pick: Pick = {}, orchestrate = false) {
  const w = here();
  const c = await op<Chat>('new_chat', {
    engine,
    ...(orchestrate ? { mode: 'orchestrate' } : {}),
    ...(pick.model ? { model: pick.model } : {}),
    ...(engine === 'api' && pick.provider ? { provider: pick.provider } : {}),
    ...(composition() ? { composition: composition() } : {}),
  });
  w.run(() =>
    batch(() => {
      chat.set(c);
      sessionsOpen.set(false);
    }),
  );
  const list = await op<ChatSummary[]>('list_chats', {}, w);
  w.run(() => chats.set(list));
}
export async function renameChat(id: string, title: string) {
  const w = here();
  await op('rename_chat', { id, title });
  const list = await op<ChatSummary[]>('list_chats', {}, w);
  w.run(() => {
    chats.set(list);
    if (chat()?.id === id) chat.set({ ...chat()!, title });
  });
}
export async function deleteChat(id: string) {
  const w = here();
  await op('delete_chat', { id });
  const list = await op<ChatSummary[]>('list_chats', {}, w);
  w.run(() => {
    chats.set(list);
    if (chat()?.id === id) chat.set(null);
  });
}
/** Resolves an orchestrator's assignment (it leaves the open list and gives up what it owns), or reopens it. */
export async function resolveAssignment(c: Chat, reopen = false) {
  const w = here();
  await op('resolve_assignment', { orchestrator: c.parent, chat: c.id, ...(reopen ? { reopen } : {}) });
  const [saved, list] = await Promise.all([op<Chat>('get_chat', { id: c.id }, w), op<ChatSummary[]>('list_chats', {}, w)]);
  w.run(() => {
    chats.set(list);
    if (chat()?.id === c.id) chat.set(saved);
  });
}
// while the list shows a session the agent is still answering, keep the list current
const watching = perScope(() => ({ on: false }));
export function watchSessions() {
  const w = here();
  if (watching().on) return;
  watching().on = true;
  const tick = async () => {
    const list = await op<ChatSummary[]>('list_chats', {}, w).catch(() => chats.of(w)());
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
function refer(q: Quote) {
  draftQuotes.update((all) => [...all.filter((x) => JSON.stringify(x) !== JSON.stringify(q)), q]);
}
/** Quote something into the composer and bring the conversation forward. */
export function quote(q: Quote) {
  draftQuotes.update((all) => [...all.filter((x) => JSON.stringify(x) !== JSON.stringify(q)), q]);
  openSide('chat');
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
    const saved = await op<Chat>('get_chat', { id }, w);
    w.run(() => chat.set(saved));
    // an orchestrator's assignments report back after its reply: follow it as they do
    if (saved.messages.at(-1)?.status === 'running' || saved.orchestrator) return w.run(() => follow(id));
    void turnEnded(saved, Date.now() - started);
  } else if (Date.now() - started >= LONG_TURN_MS)
    void notify(r.error ? 'replyFailed' : 'replyDone', {
      id: `chat:${id}`,
      title: tr(r.error ? 'notify.turn_failed' : 'notify.turn_done'),
      body: r.error ?? c.title,
    });
  const list = await op<ChatSummary[]>('list_chats', {}, w);
  w.run(() => chats.set(list));
  await w.run(refresh);
}
// a turn started elsewhere (another window, the CLI) fills in on the server: read it until it is done
function follow(id: string) {
  const w = here();
  // an orchestrator's reports start a moment after its last assignment ends: a few quiet looks more before stopping
  let quiet = 0;
  const tick = async () => {
    if (chat.of(w)()?.id !== id) return;
    const c = await op<Chat>('get_chat', { id }, w);
    w.run(() => chat.set(c));
    if (c.messages.at(-1)?.role === 'agent') askedNow(c, c.messages.at(-1)!.asks);
    // an orchestrator's assignments report back on their own: follow it while any of them works
    const working = c.orchestrator ? (await op<ChatSummary[]>('list_chats', {}, w)).filter((x) => x.parent === id) : [];
    if (working.length) w.run(() => chats.set([...chats().filter((x) => x.parent !== id), ...working]));
    const busy = c.messages.at(-1)?.status === 'running' || working.some((x) => x.status === 'running');
    quiet = busy ? 0 : quiet + 1;
    if (busy || (c.orchestrator && quiet < 5)) setTimeout(tick, 700);
    else {
      const last = c.messages.at(-1);
      void turnEnded(c, last?.usage?.ms ?? Date.now() - Date.parse(last?.at ?? ''));
      const list = await op<ChatSummary[]>('list_chats', {}, w);
      w.run(() => chats.set(list));
      await w.run(refresh);
    }
  };
  setTimeout(tick, 500);
}
// ---- keeping by default, by how sure the agent was: each change carries the agent's own confidence (high, medium,
// low), and the person picks the least sure one that still stands by itself. Below it, a change waits for 同意; at or
// above it, it is kept as its reply finishes (it still shows, and can still be taken back). A project's text files
// (TASTE.md, skills, notes) are kept under any threshold but 'none'. Only 'all' also lets the
// agent go on with what it asks first (a command, a read outside the project): a question has no confidence. Kept on
// this device; the old on/off setting reads as 'all' or 'none'.
export type Threshold = 'none' | 'high' | 'medium' | 'all';
export const autoAccept = signal<Threshold>('high');
void Storage.getItem('moga.review').then((v) => {
  if (!v) return;
  const saved = JSON.parse(v) as { auto?: boolean | Threshold };
  autoAccept.set(saved.auto === true ? 'all' : saved.auto === false ? 'none' : (saved.auto ?? 'high'));
});
export function setAutoAccept(t: Threshold) {
  autoAccept.set(t);
  void Storage.setItem('moga.review', JSON.stringify({ auto: t }));
}
/** Whether a change this sure stands by itself under the person's threshold; one that said nothing counts as medium. */
export function stands(c: Confidence | undefined, t: Threshold = autoAccept()) {
  if (t === 'all') return true;
  if (t === 'none') return false;
  const sure = c ?? 'medium';
  return sure === 'high' || (t === 'medium' && sure === 'medium');
}
/** A project's text files (TASTE.md, a skill, notes): a change to one stands by itself unless nothing does. */
const DOC = /\.(md|markdown|txt)$/i;
/** Whether a change to this element stands by itself: a text file's under any threshold but 'none', else as sure as
 * the agent said it was. */
export function standsAlone(u: { kind: Unit['kind']; file: string; confidence?: Unit['confidence'] }, t: Threshold = autoAccept()) {
  return u.kind === 'file' && DOC.test(u.file) ? t !== 'none' : stands(u.confidence, t);
}
// the agent's questions already notified about or answered, by id: each asks once
const asked = new Set<string>();
/** The agent asks before doing something its settings do not allow by themselves: agreeing by default answers it,
 * otherwise it waits on the person, so say so. */
function askedNow(c: Chat, asks: Message['asks']) {
  for (const a of asks ?? []) {
    if (a.allow !== undefined || asked.has(a.id)) continue;
    asked.add(a.id);
    // questions are the person's to answer: agreeing by default says yes to commands and edits, not to what they want
    if (autoAccept() === 'all' && !a.questions) {
      allowNow(c.id, a.id);
      continue;
    }
    void notify('agentAsks', { id: `ask:${a.id}`, title: tr('notify.agent_asks'), body: a.questions?.[0]?.question ?? a.title ?? a.tool ?? c.title });
  }
}
// the questions agreeing by default answered, by id: each once (again if the answer did not go through)
const allowed = new Set<string>();
function allowNow(id: string, ask: string) {
  if (allowed.has(ask)) return;
  allowed.add(ask);
  void op('answer_agent', { chat: id, ask, allow: true }).catch(() => allowed.delete(ask));
}
// turned on while the agent waits on a question: it goes on at once
scopeEffect(() => {
  if (autoAccept() !== 'all') return;
  const c = chat();
  const last = c?.messages.at(-1);
  if (!c || last?.role !== 'agent' || last.status !== 'running') return;
  for (const a of last.asks ?? []) if (a.allow === undefined && !a.questions) allowNow(c.id, a.id);
});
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
  if (c) await op('stop_chat', { id: c.id });
}

/** The start screen is showing (null until the launch has read whether it may: `moga.launcher` = `off` keeps it away,
 * as the tests do). It shows on every launch, and again from the rail's 全部工程 (or the projects panel). */
export const launching = scoped<boolean | null>(null);
// the first window's: a project window opened later starts on its project
const first = here();
void Storage.getItem('moga.launcher')
  .catch(() => null)
  .then((v) => launching.of(first).set(v !== 'off'));
/** The start screen was opened from the project this window works on: it offers the way back to it. */
export const leftProject = scoped(false);
export const showLauncher = () =>
  batch(() => {
    leftProject.set(!!info());
    launching.set(true);
  });
