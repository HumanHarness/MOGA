// The preview's bridge to its stage page: loading, playback, diagnostics and picking.
import { mediaColour, showingOriginal } from './media-colour';
import { proxyFeedback } from './proxy-demand';
import { Clipboard, platform, untracked, type WebViewRef } from 'nsh';
import type { PreviewFrame } from '../../runtime/protocol.ts';
import { base, inAppStage, rpc, WEB, type Region } from '../api';
import { answerAsk, handsDoc, referenceFiles, stageDocument } from './stage-asks';
import { activeTab, asset, composition, lang, reference, mode, playhead, playing, timeline, duration, tell, tellError } from '../store';
import { directElements, layerSpan, openGroup } from './layer-focus';
import { previewMotion, previewScale } from './preview-quality';
import { previewMapping } from './held-mapping';
import { asksItself, loadRevision, loadWhat, nativeStageShown, refusedByEngine, stagePage, tsxShown, unplayable } from './stage-page';
import { drawFrame, frameReset, shown } from './frame-owed';
import { looking, playFrom, seekCount, workArea } from './feedback';
import { drawnId, followed, followList, onBoxes, picksKey, type FollowedBox } from './stage-follow';
import { comparing } from './compare';
import { compareClock } from './compare-clock';
import { t as tr } from 'nsh/i18n';
import { note, noteError } from '../log';
import { stageTally, tick, watch, type StageSecond } from '../perf';
import { here, perScope, scoped, scopedComputed, scopeEffect } from '../scope';
import { onStageSound, stopStageSound, type SoundMsg } from './stage-sound';
import { heardVolume } from './volume';
import { soundPlays } from './sound-frame';
import { holdWhile } from '../background';
import { hoverPick, pickedNow } from './frame-pick';
import { geometryQueries, type GeometryReply, type Hit, type Picked } from './geometry-queries';
import { frameGate } from './value-tune';

export type { Hit, Near, Picked } from './geometry-queries';
/** A window's stage: its page, the loads sent to it and the answers awaited from it. */
export const st = perScope(() => ({
  web: null as WebViewRef | null,
  lastView: null as string | null,
  /** The web version's media files the stage page has (path → stamp): each handed over once per page, not per load. */
  handed: new Map<string, string>(),
  /** When the last load was sent, for how long the stage took to answer it (the log's stage.loaded). */
  loadAt: 0,
  /** The number of the last load sent; the stage echoes it, so an answer to an older load is told apart. */
  loadSeq: 0,
  /** What the last load asks the stage to show (`target()`), and what the stage has drawn: while they are the same, a
   * new load is a refresh, drawn over the frame on screen with no cover. */
  observedInputs: undefined as string | null | undefined,
  loadKey: '',
  drawnKey: '',
  componentTags: null as Set<string> | null,
  refreshTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  geometry: geometryQueries<GeometryReply>(),
  queryTab: '',
  queryView: 0,
  timer: undefined as ReturnType<typeof setInterval> | undefined,
  unionKey: '',
  unionWait: undefined as ReturnType<typeof setTimeout> | undefined,
  nowAt: -1,
  /** When the stage page last said hello (it is running and listening), ms since the app started; 0: not yet. */
  helloAt: 0,
  /** The kind of page the preview last asked its web view for (`stagePage`): a hello counts only from that kind. */
  page: '' as string,
  slowTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** How many times in a row the stage page was started again for staying silent; back to 0 once it draws. */
  restarts: 0,
  /** When the current stage page was started, when it last said anything, and the last load handed to it (its seq,
   * and when): what the watchdog measures silence from. */
  startedAt: 0,
  heardAt: 0,
  sentSeq: 0,
  sentAt: 0,
  /** Each play, including a loop within the same load, owns its reports. */
  playId: 0,
  /** Frames reported by the stage during the current playback run, and when the first landed (ms). */
  playFrames: 0,
  playAt: 0,
  seeksAtPlay: 0,
  /** When the Studio's playhead last followed the playing stage (ms), the time it was set to, and the stage's last time. */
  headAt: 0,
  headT: -1,
  lastT: -1,
  record: null as null | ((t: number, ended: boolean) => boolean),
  /** The stall last noted from the stage's heartbeat (its phase), so one stall is one log entry. */
  stalled: '',
}));
/** Stage start and playback stall thresholds in ms (#679). */
const START_STALL_MS = 3000;
const DRAW_STALL_MS = 1500;
/** How often the Studio's playhead follows the playing stage, ms. */
const HEAD_MS = 1000 / 15;

// compare mode has stages of its own (features/compare.tsx); this one is not on screen then
export const post = (m: object) => {
  if (!untracked(comparing)) st().web?.postMessage(JSON.stringify(m));
};
/** Between Studio redraws the stage can already be several frames ahead. A moved playhead takes precedence. */
function heldTime() {
  const own = st();
  const t = untracked(playhead);
  return own.lastT >= 0 && t === own.headT && own.seeksAtPlay === untracked(seekCount) ? own.lastT : t;
}
function playAt(t: number) {
  const own = st();
  own.seeksAtPlay = untracked(seekCount);
  own.headT = t;
  own.lastT = -1;
  playhead.set(t);
  post({ type: 'play', t, playId: ++own.playId });
}
/** Where the whole frame is in the stage, which is only the part of it inside the preview's canvas (preview-zoom.tsx). */
export const stageFrame = scoped<(() => PreviewFrame) | null>(null);
/** Tells the stage where the frame is (host.ts "view", native-stage.tsx): zoomed in, it costs no more pictures than the
 * whole one. */
function sendView() {
  const f = stageFrame()?.();
  const own = st();
  if (!f || !own.web || comparing()) return;
  const view = JSON.stringify({ type: 'view', ...f });
  if (view === own.lastView) return;
  own.web.postMessage(view);
  own.lastView = view;
}

/** Hands files to the stage's frame, ahead of the load that names them (messages arrive in order). */
function handFiles(files: Record<string, { stamp: string; data: string }>) {
  const own = st();
  if (!Object.keys(files).length || comparing() || !own.web) return;
  own.web.postMessage(JSON.stringify({ type: 'files', files: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.data])) }));
  for (const [rel, f] of Object.entries(files)) own.handed.set(rel, f.stamp);
}

/** The web version's stage names a handed file by its path (media/…), which the app reads from its own server. */
const fromHere = (m: SoundMsg): SoundMsg =>
  m.voices
    ? { ...m, voices: m.voices.map((v) => (v.url.startsWith('media/') ? { ...v, url: `${base()}/${v.url.split('/').map(encodeURIComponent).join('/')}` } : v)) }
    : m;

/** Values tuned by hand and not yet written, by element and prop: the stage draws them in place of the document's own
 * (the host's `tune`). */
type Tuned = Record<string, Record<string, unknown>>;
const frame = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(f) : setTimeout(f, 16));
const tuneOf = perScope(() => ({
  over: null as Tuned | null,
  on: '', // what the stage showed when it was tuned (loadWhat)
  /** What was tuned is written: the next load carries none (until then the stage keeps drawing it). */
  ends: false,
  gate: frameGate<Tuned | null>((over) => post({ type: 'tune', tune: over }), frame),
  /** Who waits for the stage to draw the document's own values again (untune). */
  back: [] as (() => void)[],
}));
/** The stage draws the document's own values again: whoever waited for it hears so. */
const backNow = (s: ReturnType<typeof tuneOf>) => {
  const b = s.back;
  s.back = [];
  for (const f of b) f();
};
const untuneNow = (s: ReturnType<typeof tuneOf>) => {
  s.over = null;
  s.ends = false;
  s.gate.drop();
  post({ type: 'tune', tune: null });
  backNow(s);
};
/** A value of an element drawn on the stage as tuned, before anything is written: once a display frame at most. */
export function tune(element: string, prop: string, value: unknown) {
  tuneAll({ [element]: { ...tuneOf().over?.[element], [prop]: value } });
}
/** Several elements' values drawn as tuned (the transform box's drag), in place of any tuned before. */
export function tuneAll(over: Tuned) {
  const s = tuneOf();
  s.on = JSON.stringify(untracked(loadWhat));
  s.ends = false;
  s.gate.push((s.over = over));
}
/** The stage draws the document's own values again: at once, or, with `written` (the write of what was tuned; false
 * when it failed), once the stage has loaded what was written, so the old value never shows in between. */
export function untune(written?: Promise<boolean>): Promise<void> {
  const s = tuneOf();
  const over = s.over;
  if (!over) return Promise.resolve();
  if (!written) {
    untuneNow(s);
    return Promise.resolve();
  }
  const w = here();
  const r = untracked(loadRevision);
  return new Promise<void>((back) => {
    void written.then((ok) =>
      w.run(() => {
        // tuned again meanwhile: that is what shows now, and this tune is over
        if (s.over !== over) return back();
        s.back.push(back);
        const own = st();
        // the write's reload is already with the stage (it carried this tune): the document now says the same
        if (!ok || (untracked(loadRevision) !== r && own.sentSeq === own.loadSeq)) return untuneNow(s);
        s.ends = true;
        // a write that reloads nothing here (another composition's file) still lets the stage go back to the document
        setTimeout(() => w.run(() => (s.ends && s.over === over ? untuneNow(s) : back())), 3000);
      }),
    );
  });
}
/** What a load carries: the values tuned, or none once what was tuned is written; none into another composition (a copy
 * has the same ids), where a tune waiting for its frame is not posted either (formal/frame-gesture DrawnOnFront). */
function tuneForLoad(): Tuned | null {
  const s = tuneOf();
  if (s.ends) {
    s.over = null;
    s.ends = false;
    s.gate.drop();
    backNow(s);
  }
  // tuned on another composition: not carried, nor posted when its frame comes
  return s.over && s.on !== JSON.stringify(untracked(loadWhat)) ? (s.gate.drop(), null) : s.over;
}

export const ready = scoped(false);
/** The document load the current stage has finished drawing. Its measurements belong to this load. */
export const drawnRevision = scoped(0);
/** The stage has drawn what is shown and loads it again (an edit, a restore, an agent's change, another language or
 * quality): the frame stays on screen meanwhile, and only a refresh slower than REFRESH_QUIET_MS says so, in the
 * preview header (stage-refresh.tsx), never over the frame. */
export const refreshing = scoped(false);
/** A refresh has taken longer than REFRESH_QUIET_MS: the header shows a small indicator until it lands. */
export const refreshSlow = scoped(false);
export const REFRESH_QUIET_MS = 1000;
/** What the preview asks its stage to show; the same target loaded again is a refresh. */
const target = () => `${reference() ?? ''}|${composition() ?? ''}|${asset() ?? ''}|${tsxShown() ?? ''}`;
/** Unknown inputs (loading, an older stage or a comparison) conservatively follow every component edit. */
export function usesStageComponent(tag: string): boolean {
  const own = st();
  return comparing() || own.drawnKey !== target() || (own.componentTags?.has(tag) ?? true);
}
/** Nothing is drawn any more (a new page, a page gone): the next load covers the frame until it draws. */
function forget() {
  const own = st();
  own.headT = own.lastT = -1;
  own.geometry.reset();
  own.lastView = null;
  own.drawnKey = '';
  own.componentTags = null;
  clearTimeout(own.refreshTimer);
  refreshing.set(false);
  refreshSlow.set(false);
  ready.set(false);
}
export const stageHtml = scoped('');
/** Measured playback frame rate from the stage's own `time` messages (null until a run has played). */
export const playbackFps = scoped<number | null>(null);
/** The stage's page by its address, for MOGA in the phone app (in-app.ts): a page the service worker controls. */
export const stageSrc = () => inAppStage(base());
/** The stage's WebView, mounted again when the preview comes back from a text, a picture or a compare: a new page,
 * which has drawn nothing yet. Until it says hello and loads, the preview waits on it (its skeleton) instead of taking
 * it for the page before it. */
export function attachStage(web: WebViewRef | null) {
  const own = st();
  if (!web || web === own.web) return;
  own.web = web;
  own.helloAt = 0;
  own.startedAt = now();
  forget();
}
/** The preview's web view went (unmounted): the preview no longer waits on its page. A newer one already attached
 * stays. */
export function releaseStage(web: WebViewRef | null) {
  const own = st();
  if (!web || own.web !== web) return;
  own.web = null;
  own.helloAt = 0;
  forget();
}
/** Releases the stage's WebView when a transient preview (such as the phone's) closes. */
export function detachStage() {
  const own = st();
  playing.set(false);
  stopStageSound();
  clearTimeout(own.slowTimer);
  own.web = null;
  own.helloAt = 0;
  forget();
}

/** How the last load went, step by step: the preview's own state (loading, slow, failed) and the diagnosis a person
 * copies to report it. `document` is the web version reading the document to hand over; `sent` is the load reaching
 * the stage's frame; `drawn` is the stage's answer. */
export type LoadStep = 'document' | 'sent' | 'drawn';
export type LoadTrace = {
  seq: number;
  what: string;
  started: number;
  steps: { step: LoadStep; ms: number }[];
  error?: { step: 'document' | 'stage'; message: string; ref: string };
};
export const trace = scoped<LoadTrace | null>(null);
/** Playing on from the start when it reaches the end, instead of stopping there: off until the loop button is pressed. */
export const looping = scoped(false);
/** Whether what is shown has its videos on tracks (the stage's `loaded`): a track composition, which plays in real time
 * unless the person chose otherwise; a layer composition plays every frame (#1534). */
export const stageTracks = scoped(false);
/** How the person chose each thing shown to play, by what it is (`target`): real time, or every frame. */
const paceChoices = scoped<Record<string, boolean>>({});
/** Whether the preview plays in real time: holding a track's picture while its clip decodes, the clock going on,
 * rather than waiting for every frame. */
export const realTime = scopedComputed(() => paceChoices()[target()] ?? stageTracks());
/** Plays what is shown in real time, or every frame, from now on. */
export function choosePace(on: boolean) {
  paceChoices.set({ ...paceChoices(), [target()]: on });
  post({ type: 'pace', realTime: on });
}
export const failed = scopedComputed(() => !!trace()?.error);
/** No answer after SLOW_MS: the load may still land, but the person sees where it waits and can retry or report it. */
export const slow = scoped(false);
/** How far the stage is through the newest load (0..1, runtime/protocol.ts LOAD_STEPS); null until it says. */
export const loadProgress = scoped<number | null>(null);
export const SLOW_MS = 15000;
export const now = () => Math.round(performance.now());
export function mark(seq: number, step: LoadStep) {
  const t = untracked(trace);
  if (!t || t.seq !== seq) return;
  trace.set({ ...t, steps: [...t.steps, { step, ms: now() - t.started }] });
}
export function fail(seq: number, step: 'document' | 'stage', message: string) {
  const t = untracked(trace);
  if (!t || t.seq !== seq) return;
  clearTimeout(st().slowTimer);
  slow.set(false);
  // a refresh that failed leaves the frame drawn before on screen: the header says it failed, with its retry
  clearTimeout(st().refreshTimer);
  refreshing.set(false);
  refreshSlow.set(false);
  // kept in the event log too (Settings › Diagnostics, export_logs), under a reference a person can quote
  const ref = noteError(step === 'stage' ? 'stage.load' : 'stage.document', new Error(message || 'the stage could not load'), {
    seq,
    ms: Date.now() - st().loadAt,
  });
  trace.set({ ...t, error: { step, message, ref } });
  tellError(
    tr('preview.failed_toast', { why: tr(`preview.step.${step}`) }),
    Object.assign(new Error(message || 'the stage could not load'), { ref }),
    diagnosis,
  );
}
/** Everything a person can paste into a report: what was shown, the build, the stage, each step with its time. */
export function diagnosis(): string {
  const t = untracked(trace);
  const tl = untracked(timeline);
  const lines = [
    'MOGA preview diagnosis',
    `when: ${new Date().toISOString()}`,
    `app: ${WEB ? 'web' : 'desktop'} · ${platform.os} · server ${base()}`,
    `showing: ${t?.what ?? '(nothing)'} · theme ${untracked(mode)}${untracked(lang) ? ' · lang ' + untracked(lang) : ''} · t ${untracked(playhead).toFixed(2)} s`,
    tl ? `format: ${tl.width}×${tl.height} · ${tl.fps} fps · ${tl.duration} s` : 'format: unknown',
    `stage page: ${!untracked(stageHtml) ? 'not fetched' : st().helloAt ? `running (hello at ${st().helloAt} ms)` : `fetched, never said hello${st().restarts ? ` (started again ${st().restarts}×)` : ''}`}`,
  ];
  if (t) {
    lines.push(`load #${t.seq}, started at ${t.started} ms:`);
    for (const s of t.steps) lines.push(`  +${s.ms} ms  ${s.step}`);
    if (t.error) lines.push(`  failed at ${t.error.step} (${t.error.ref}): ${t.error.message}`);
    else if (!t.steps.some((s) => s.step === 'drawn')) lines.push(`  no answer after ${now() - t.started} ms`);
  }
  const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent;
  if (ua) lines.push(`browser: ${ua}`);
  return lines.join('\n');
}
export function copyDiagnosis() {
  const w = here();
  void Clipboard.writeText(diagnosis()).then(
    (r) => w.run(() => tell(tr(r === 'failed' ? 'preview.copy_failed' : 'preview.copied'))),
    () => w.run(() => tell(tr('preview.copy_failed'))),
  );
}
/** Loads the stage again; a stage page that never started is fetched again first. */
export function retry() {
  if (!st().helloAt) {
    st().startedAt = now();
    const w = here();
    const html = untracked(stageHtml);
    stageHtml.set('');
    queueMicrotask(() => w.run(() => stageHtml.set(html)));
    forget();
  }
  reload();
}
/** Loads what is shown: over the frame on screen when the stage has drawn the same thing, else under the cover. */
function reload() {
  if (!(untracked(ready) && st().drawnKey === untracked(target))) {
    st().drawnKey = '';
    ready.set(false);
  }
  load();
}

// The stage's watchdog. A stage page that owes an answer, its hello or the answer to the load handed to it, and has
// said nothing for a while is started again, for as long as that goes on, waiting longer each time (8 s, 16 s, 32 s,
// 64 s, then every 2 min; a load starts at 16 s). A browser sometimes takes the page and then sits idle before fetching
// its scripts (WebView2 and Edge on a busy Windows PC, for seconds or for good); a page can also stop after its hello
// (its process ended, a load that never finishes). Any message counts as life: a long film's load reports each step.
// The watchdog looks every second for as long as the preview has a page, so no page goes unwatched: a timer armed once
// per fetch was spent on the start screen and a project opened later was never started again, two tries and then none
// left the preview loading for good, and a 30 s ceiling cut a page slower than that every time. The count goes back to
// 0 only once the page draws: reset at its hello, a load slower than the wait would be cut over and over.
// formal/stage/StageHello.tla checks these rules (verify-stage-hello skill).
export const HELLO_MS = 8000;
const WATCH_MS = 1000;
/** How long a page that owes an answer may stay silent, after `restarts` restarts in a row. */
export const helloWait = (restarts: number) => Math.min(120000, HELLO_MS * 2 ** restarts);
/** What the stage page owes the preview now: its hello, the answer to the newest load handed to it, or nothing. */
export function owed(): 'hello' | 'load' | null {
  const own = st();
  if (!own.helloAt) return 'hello';
  const t = untracked(trace);
  return t && own.sentSeq === t.seq && (!untracked(ready) || untracked(refreshing)) && !t.error ? 'load' : null;
}
scopeEffect(() => {
  if (!stageHtml()) return;
  const w = here();
  const own = st();
  const t = setInterval(
    () =>
      w.run(() => {
        if (!own.web || untracked(comparing)) return;
        const owes = owed();
        // a load reports its steps, but one step of a long film can take a while: it gets one wait more
        const wait = helloWait(own.restarts + (owes === 'load' ? 1 : 0));
        if (!owes || now() - Math.max(own.startedAt, own.heardAt, own.sentAt) < wait) return;
        own.restarts++;
        note('warn', 'stage.restart', { data: { restarts: own.restarts, after: wait, owes } });
        // a page that said hello and then went silent is started again too
        own.helloAt = 0;
        retry();
      }),
    WATCH_MS,
  );
  return () => clearInterval(t);
});
// background work (library covers) waits while the preview loads what it shows: the composition a person opened comes
// first, and a cover's stage loads the same scripts and fonts at the same time
holdWhile(() => !!st().web && !comparing() && !!trace() && (!ready() || refreshing()) && !failed());
/** Each element's main colours in the theme shown, as the stage reads them from its props after every load and theme
 * (core/element-colors.ts): the dots after its name in the element list and the toolbar's chips. */
export const colorsOf = scoped<Record<string, string[]>>({});

// what the stage follows: the picked elements' boxes it answers after every frame (stage-follow.ts)
scopeEffect(() => {
  const picks = followList();
  // a stage started again follows nothing: tell it once it is ready
  if (!ready()) return followed.set(null);
  const key = picksKey(picks);
  if (key === untracked(followed)?.key) return;
  followed.set(null);
  post({ type: 'follow', picks: picks.map((p) => ({ ...p, layer: drawnId(p.layer) })) });
});

// the stage page, loaded as HTML with the server as its base: NSH puts its message bridge into it on every platform
// only the answer for the server the window uses now, and the page kind it shows now, counts: an older one (the server
// it started with, before Storage was read; the DOM stage's left for the engine page's) can land later and replace it
scopeEffect(() => {
  const at = base();
  const current = base.of(here());
  // a page of another kind is coming: the one there now no longer counts as listening (see `send` in load)
  const page = stagePage();
  if (page !== st().page) {
    st().page = page;
    st().helloAt = 0;
  }
  const set = (html: string) => {
    if (untracked(current) !== at || untracked(stagePage) !== page) return;
    // a new page starts with this HTML: the watchdog measures its silence from here
    st().startedAt = now();
    stageHtml.set(html);
  };
  const w = here();
  // MOGA in the phone app: the stage opens as a page of the engine's site (stageSrc), not as this HTML
  if (inAppStage(at)) {
    set('in-app');
    return;
  }
  // a desktop draws natively (stage-view.tsx), with no page to fetch
  if (nativeStageShown()) {
    set('native');
    return;
  }
  fetch(`${at}/runtime/${stagePage()}.html`)
    .then((r) => r.text())
    .then((html) => w.run(() => set(html)))
    .catch(() => w.run(() => set('')));
});

export function onMessage(data: string, source?: WebViewRef | null) {
  if (source !== undefined && (!source || source !== st().web)) return;
  let m: { type: string; playId?: number; engine?: boolean; componentTags?: string[]; seq?: number; message?: string };
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (
    (m.type === 'time' || m.type === 'ended') &&
    ((m.playId !== undefined && m.playId !== st().playId) || !playing() || !st().web || !st().drawnKey || st().drawnKey !== st().loadKey)
  )
    return;
  st().heardAt = now();
  if (m.seq === undefined || m.seq === st().loadSeq) proxyFeedback(m);
  if (unplayable(m)) return;
  if (m.type === 'hello') {
    // a page of the other kind is the one the web view is leaving (stage-view.tsx keeps it until the new page's HTML
    // arrives): what it would be handed it cannot draw. The page that replaces it says hello in its turn.
    if ((m.engine ? 'engine-stage' : 'stage') !== untracked(stagePage)) return;
    st().helloAt = now();
    // a new page has none of the files the one before was handed
    st().handed.clear();
    // nothing to show: drawn as far as the preview needs
    if (!untracked(trace)) st().restarts = 0;
    // a new page plays nothing: what the one before handed over stops with it
    stopStageSound();
    // a page that says hello is a new one, with nothing drawn and nothing soloed or followed: the effects that tell it
    // so run again once it has loaded (a layer's tab whose stage came back after its source was shown drew everything)
    forget();
    load();
  } else if (m.type === 'loaded') {
    // a late answer to a load that a newer one replaced: the newer one answers for itself
    if (!st().web || (m.seq !== undefined && m.seq !== st().loadSeq)) return;
    const refresh = st().drawnKey === st().loadKey;
    note('info', 'stage.loaded', { ok: true, ms: Date.now() - st().loadAt, data: { seq: m.seq ?? null } });
    st().restarts = 0;
    mark(st().loadSeq, 'drawn');
    clearTimeout(st().slowTimer);
    slow.set(false);
    st().drawnKey = st().loadKey;
    stageTracks.set(!!(m as { tracks?: boolean }).tracks);
    const chosen = paceChoices()[target()];
    post({ type: 'pace', realTime: chosen ?? null });
    st().componentTags = m.seq !== undefined && Array.isArray(m.componentTags) ? new Set(m.componentTags) : null;
    // a page starts with the frame filling it: zoomed in, it is told where the frame is (preview-zoom.tsx)
    sendView();
    clearTimeout(st().refreshTimer);
    refreshing.set(false);
    refreshSlow.set(false);
    if (untracked(trace)?.error) trace.set({ ...untracked(trace)!, error: undefined });
    ready.set(true);
    drawnRevision.set(st().loadSeq);
    if (reference() && showingOriginal()) post({ type: 'previewOriginal', held: true });
    if (playing()) playAt(refresh ? heldTime() : playhead());
    else post({ type: 'frame', t: playhead() });
  } else if (m.type === 'shown') {
    const { request, t } = m as { request?: number; t?: number };
    shown(request, t);
  } else if (m.type === 'progress') {
    const p = m as { done?: number; total?: number };
    if (m.seq === st().loadSeq && p.total) loadProgress.set(Math.min(1, (p.done ?? 0) / p.total));
  } else if (m.type === 'error' && m.seq !== undefined) {
    if (m.seq === st().loadSeq && !refusedByEngine(m.message ?? '')) fail(m.seq, 'stage', m.message ?? '');
  } else if (m.type === 'time') {
    const own = st();
    const at = performance.now();
    if (!own.playAt) {
      own.playAt = at;
      own.playFrames = 0;
    } else {
      own.playFrames++;
      const dt = (at - own.playAt) / 1000;
      if (dt >= 0.5 && at - own.headAt >= HEAD_MS) playbackFps.set(+(own.playFrames / dt).toFixed(1));
    }
    const t = (m as unknown as { t: number }).t;
    if (own.record?.(t, false)) return;
    // a layer's tab plays its element's stretch over and over, and with loop on the work area (timeline.md §7.5)
    const span = layerSpan() ?? (looping() ? workArea() : null);
    if (span && t >= span.to - 1e-6) {
      playAt(span.from);
      return;
    }
    const b = (m as { boxes?: FollowedBox[] }).boxes;
    if (b) onBoxes(b, untracked(drawnRevision), (m as { viewpoint?: number }).viewpoint);
    // Sample the take before throttling Studio redraws.
    own.lastT = t;
    if (at - own.headAt < HEAD_MS) return;
    own.headAt = at;
    own.headT = t;
    tick('playhead.follow');
    playhead.set(t);
  } else if (m.type === 'sound') onStageSound(fromHere(m as SoundMsg));
  else if (m.type === 'fetch') answerAsk(m as { id?: number; url?: string; range?: string }, post);
  else if (m.type === 'beat') {
    // the stage's heartbeat while it plays (runtime/host.ts): a start or a clock that stopped is noted once
    const b = m as unknown as { phase: string; ms: number; step: number };
    const own = st();
    const stuck = b.phase === 'run' ? b.step > DRAW_STALL_MS : b.phase !== 'still' && b.ms > START_STALL_MS;
    if (!stuck) own.stalled = '';
    else if (own.stalled !== b.phase) {
      own.stalled = b.phase;
      note('warn', 'stage.stalled', { data: { phase: b.phase, ms: b.ms, step: b.step, t: playhead(), playing: playing() } });
    }
  } else if (m.type === 'perf') {
    stageTally(m as unknown as StageSecond & { t: number });
  } else if (m.type === 'boxes') onBoxes((m as { boxes?: FollowedBox[] }).boxes ?? [], untracked(drawnRevision), (m as { viewpoint?: number }).viewpoint);
  else if (m.type === 'ended') {
    if (st().record?.(duration(), true)) return;
    const from = layerSpan()?.from ?? (looping() ? (workArea()?.from ?? 0) : null);
    if (from === null) {
      // it stops on the last frame, where the next play starts it again from the beginning
      st().lastT = -1;
      playhead.set(lastFrame());
      return playing.set(false);
    }
    playAt(from);
  } else if (['hit', 'near', 'drawn', 'values', 'point', 'poses'].includes(m.type)) st().geometry.receive(m as GeometryReply);
  else if (m.type === 'colors') colorsOf.set((m as { colors?: Record<string, string[]> }).colors ?? {});
  else if (m.type === 'pick') {
    const r = m as unknown as Picked & { hover: boolean };
    if (r.hover) hoverPick(m.seq, r);
    else st().geometry.receive({ type: 'pick', seq: m.seq, picked: r });
  }
}
export function load() {
  const w = here();
  st().geometry.reset();
  const seq = ++st().loadSeq;
  st().loadAt = Date.now();
  note('debug', 'stage.load', { data: { seq, composition: composition() ?? null, asset: asset() ?? null, reference: reference() ? 'yes' : null } });
  const l = lang() ? { lang: lang() } : {};
  const named = reference() ? `reference ${reference()}` : composition() ? `composition ${composition()}` : asset() ? `asset ${asset()}` : (tsxShown() ?? '');
  trace.set(named ? { seq, what: named, started: now(), steps: [] } : null);
  const own = st();
  own.loadKey = untracked(target);
  if (own.loadKey !== own.drawnKey) own.headT = own.lastT = -1;
  own.componentTags = null;
  clearTimeout(own.slowTimer);
  slow.set(false);
  loadProgress.set(null);
  if (named) own.slowTimer = setTimeout(() => w.run(() => seq === own.loadSeq && !untracked(trace)?.error && slow.set(true)), SLOW_MS);
  // a refresh: the frame drawn before stays; one that lands within REFRESH_QUIET_MS is never mentioned
  clearTimeout(own.refreshTimer);
  const over = !!named && untracked(ready);
  refreshing.set(over);
  refreshSlow.set(false);
  if (over) own.refreshTimer = setTimeout(() => w.run(() => seq === own.loadSeq && untracked(refreshing) && refreshSlow.set(true)), REFRESH_QUIET_MS);
  /** Hands the load to the stage's frame, once it is still the newest. */
  const send = (m: object) => {
    // only a page that said hello is listening, and only one of the kind the preview shows now (`stagePage`): a load
    // posted earlier would reach whatever page the web view still holds, such as the DOM stage on its way out while the
    // engine's page for a TSX file is fetched. The page's hello loads again.
    if (seq !== own.loadSeq || !own.helloAt) return;
    post({ ...m, tune: (tsxShown() && untracked(previewMapping)) || tuneForLoad(), group: untracked(openGroup) ?? '' });
    own.sentSeq = seq;
    own.sentAt = now();
    mark(seq, 'sent');
  };
  const server = base();
  if (reference()) {
    const ref = reference();
    const colour = mediaColour(ref);
    if (!handsDoc() || asksItself()) return send({ type: 'load', reference: ref, seq });
    // the stage's frame cannot fetch on the web: the app hands it the video as a file, read from storage as it plays,
    // and a colour configuration's look as its table (a built-in interpretation's it finds by its id)
    return void Promise.all([referenceFiles(server, ref, own.handed), colour?.config ? rpc('media_look', { media: ref }, w) : colour?.id])
      .then(([files, look]) =>
        w.run(() => {
          if (seq !== own.loadSeq) return;
          handFiles(files);
          mark(seq, 'document');
          send({ type: 'load', reference: ref, seq, colour: look ?? undefined });
        }),
      )
      .catch((e: Error) => w.run(() => fail(seq, 'document', String(e?.message ?? e))));
  }
  const what = loadWhat();
  if (!what) return;
  const msg = { type: 'load', ...what, theme: mode(), motion: previewMotion(), previewScale: previewScale(), ...l, seq };
  if (!handsDoc() || asksItself()) return send(msg);
  // on the web (a frame of no origin) and in the phone app (no service worker) the stage cannot reach MOGA: the app hands
  // it the document, and its media as files (blob: URLs in the frame, read from the browser's storage as they play, never inlined in a message)
  const q = new URLSearchParams({ ...what, ...(lang() ? { lang: lang()! } : {}), inline: 'refs' });
  stageDocument(server, q, own.handed)
    // only the newest load is sent: an older answer that arrives late would put the stage back on what it replaced
    .then(({ status, body, files }) =>
      w.run(() => {
        // the frame cannot fetch a document itself: without one there is nothing to send, only a reason to show
        if (!body.doc) return fail(seq, 'document', body.error || `HTTP ${status}`);
        if (seq !== own.loadSeq) return;
        handFiles(files);
        mark(seq, 'document');
        send({ ...msg, doc: body.doc, tokens: body.tokens });
      }),
    )
    .catch((e: Error) => w.run(() => fail(seq, 'document', String(e?.message ?? e))));
}
// keep the stage on the composition or asset, theme and time the app shows
scopeEffect(() => {
  const overlay = tsxShown() && previewMapping();
  const inputs = comparing()
    ? null
    : JSON.stringify([
        composition(),
        asset(),
        reference(),
        reference() && mediaColour(reference())?.id,
        lang(),
        previewMotion(),
        previewScale(),
        mode(),
        loadRevision(),
        overlay,
      ]);
  const own = st();
  const tab = activeTab();
  const key = tab ? JSON.stringify([tab.kind, tab.name, !!tab.compare]) : '';
  if (own.queryTab !== key) {
    own.queryTab = key;
    own.queryView++;
    own.geometry.reset();
  }
  // An inline composition has a tab of its own, but uses the same stage document.
  if (own.observedInputs === inputs) return;
  own.observedInputs = inputs;
  if (inputs !== null) untracked(reload);
});
scopeEffect(() => post({ type: 'theme', theme: mode() }));
scopeEffect(() => (ready() ? sendView() : undefined));
// how loud it is heard: the listening volume, told again to each new page once it has loaded
scopeEffect(() => {
  if (ready()) post({ type: 'volume', volume: heardVolume() });
});
scopeEffect(() => {
  if (!ready() || (composition() && timeline()?.composition !== composition())) return;
  post({
    type: 'solo',
    ...looking(),
    group: openGroup() ?? '',
    selectable: composition() && openGroup() !== null ? directElements().map((p) => p.layer) : undefined,
  });
});
// playing, the stage keeps the time; paused, it draws the playhead's frame, paced (frame-owed.ts) unless a video seeks
scopeEffect(() => {
  if (playing()) {
    frameReset();
    // the probe samples frames while a stage page plays (it shares the main thread on the web); the native stage draws
    // at the film's rate on its own thread, and a frame loop here would hold the display at its highest rate
    return untracked(nativeStageShown) ? undefined : watch();
  }
  const t = playhead();
  if (!ready()) return frameReset();
  drawFrame(t, (t, request) => post({ type: 'frame', t, request }), !untracked(reference));
});

/** The last frame shown: where playing stops at the end (a reference video is counted at 30 fps, a tab in compare mode stepped at it). */
const lastFrame = scopedComputed(() => Math.max(0, duration() - 1 / (reference() || comparing() ? 30 : (timeline()?.fps ?? 30))));

// play in real time from the playhead: a composition on the stage's own clock, frame-exact; a reference video in its own
// <video> (the stage reports each frame); a sound in the app (sound-frame.tsx); compare mode stepped from here
scopeEffect(() => {
  clearInterval(st().timer);
  playFrom(); // a rewind while playing (feedback.ts `rewind`) plays on from the playhead again
  if (soundPlays(playing(), st(), looping)) return;
  const own = st();
  if (!playing()) {
    if (own.playAt && own.playFrames >= 5) {
      const ms = Math.round(performance.now() - own.playAt);
      const fps = ms > 0 ? +(own.playFrames / (ms / 1000)).toFixed(1) : 0;
      playbackFps.set(fps);
      note('info', 'stage.playback', { ok: true, ms, data: { frames: own.playFrames, fps, composition: untracked(composition) || null } });
    }
    own.playAt = 0;
    own.playFrames = 0;
    // paused, the playhead lands on the frame the stage last showed, unless it was moved meanwhile
    playhead.set(heldTime());
    own.headT = own.lastT = -1;
    return;
  }
  own.playAt = 0;
  own.playFrames = 0;
  // played again where it stopped at the end, it starts from the beginning, as a video player does
  if (!untracked(layerSpan) && untracked(playhead) >= untracked(lastFrame) - 1e-3) playhead.set(0);
  if (!comparing()) {
    // a layer's tab played from the end of its stretch starts it again
    const span = untracked(layerSpan);
    if (span && untracked(playhead) >= span.to - 1 / (untracked(timeline)?.fps ?? 30)) playhead.set(span.from);
    if (untracked(ready)) playAt(untracked(playhead));
    return;
  }
  st().timer = compareClock(looping);
});

/** A gesture and its delayed results belong to one tab, project and stage document. */
export function stageOwner() {
  const w = here();
  const own = st();
  const source = base.of(w)();
  const page = own.web;
  const load = own.loadSeq;
  const view = own.queryView;
  return () => !w.closed && own.web === page && own.loadSeq === load && own.queryView === view && base.of(w)() === source;
}
export function measure(type: 'pick' | 'hit' | 'near' | 'drawn' | 'values' | 'point' | 'poses', args: object) {
  const w = here();
  const own = st();
  const current = stageOwner();
  return own.geometry
    .ask(type, (seq) =>
      w.run(() => {
        if (!current() || !own.web || !untracked(ready) || comparing()) return false;
        post({ type, seq, ...args });
        return true;
      }),
    )
    .then((answer) => (current() ? answer : null));
}

/** A real click on empty space returns zero layers. An abandoned click leaves selection alone. */
export async function pickAt(x: number, y: number) {
  return (await measure('pick', { x, y, picked: pickedNow() }))?.picked ?? null;
}

/** What the region picks on one frame, or over the stretch ending at to. A retired measurement cannot change the selection. */
export async function hit(t: number, region: Region, to?: number, path?: [number, number][]): Promise<Hit | null> {
  const m = await measure('hit', { t, region, ...(to !== undefined && to > t ? { to } : {}), ...(path ? { path } : {}) });
  return m && { scene: m.scene ?? '', layers: m.layers ?? [], boxes: m.boxes ?? {} };
}

/** What is drawn nearest to the picked elements at this frame or the ends of a note's stretch. */
export async function near(layers: string[], max?: number, at?: { from: number; to?: number }) {
  const m = await measure('near', { layers, ...(max ? { max } : {}), ...(at ? { t: at.from, to: at.to } : {}) });
  return m && (m.near ?? []);
}

/** The boxes of all drawn elements and groups at this frame or the start of a note. */
export async function drawn(at?: { from: number; to?: number }) {
  const m = await measure('drawn', at ? { t: at.from } : {});
  return m && (m.drawn ?? []);
}
