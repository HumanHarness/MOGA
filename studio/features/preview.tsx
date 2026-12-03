// The preview: MOGA's own stage in a web view (the renderer's page, so what shows is what renders) and a scrubber.
// A person points at components, not pixels: hovering outlines the component under the pointer, a click picks it (a
// second click at the same place picks the one beneath), and a card by it takes a comment or a judgement on it over
// a stretch of time. Circling a region stays for what is not one component.
import {
  Clipboard,
  computed,
  createMotion,
  effect,
  Image,
  platform,
  Scroll,
  signal,
  Text,
  untracked,
  View,
  WebView,
  type InputRef,
  type WebViewRef,
} from 'nsh';
import { Button as Press, Input, TextView, type TextViewBlock, type TextViewDocument } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { spot, type Point } from '../ui/spot';
import { wheelScrub } from './wheel-scrub';
import type { Region } from '../api';
import { base, fileUrl, op, WEB } from '../api';
import {
  asset,
  composition,
  setTimeUnit,
  stamp,
  timeUnit,
  info,
  lang,
  reference,
  mediaFile,
  docItem,
  mode,
  playhead,
  playing,
  quote,
  selection,
  timeline,
  duration,
  revision,
  refresh,
  tell,
  type ElementPick,
} from '../store';
import { regionText } from './describe';
import { Icon } from '../ui/icon';
import { Panel, PanelHeader } from '../ui/panel';
import { Empty } from '../ui/surface';
import { PREVIEW } from '../panels';
import { heard, held, seekSound, sounding, toggleSound } from './listen';
import { pickLayer, openLayer, secondPress, looking, toggleLayer, seek, picksOf } from './feedback';
import { docTitle, isSound, OpenTabs, tabsInTimeline } from './tabs';
import { ExportButton } from './export';
import { CompareLabels, CompareStage, comparing, loopSpan } from './compare';
import { Slider } from '../ui/scrub';
import { t as tr } from 'nsh/i18n';
import { TokensPane } from './tokens';
import { note, noteError } from '../log';
import { bind, here, perScope, scoped, scopedComputed, scopeEffect } from '../scope';
export { FeedbackCard } from './preview-feedback';

type Hit = { scene: string; layers: string[]; boxes: Record<string, Region> };
type Picked = { scene: string; layers: { layer: string; box: Region }[] };
/** A window's stage: its page, the loads sent to it and the answers awaited from it. */
const st = perScope(() => ({
  web: null as WebViewRef | null,
  /** When the last load was sent, for how long the stage took to answer it (the log's stage.loaded). */
  loadAt: 0,
  /** The number of the last load sent; the stage echoes it, so an answer to an older load is told apart. */
  loadSeq: 0,
  hitWaiter: null as ((r: Hit) => void) | null,
  pickWaiter: null as ((r: Picked) => void) | null,
  timer: undefined as ReturnType<typeof setInterval> | undefined,
  /** The hit questions in order: the stage answers in order, and each waits for the one before. */
  hits: Promise.resolve() as Promise<unknown>,
  unionKey: '',
  unionWait: undefined as ReturnType<typeof setTimeout> | undefined,
  nowAt: -1,
  hoverAt: 0,
  /** When the stage page last said hello (it is running and listening), ms since the app started; 0: not yet. */
  helloAt: 0,
  slowTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** How many times the stage page was started again for not saying hello. */
  restarts: 0,
}));

// a compare tab has stages of its own (features/compare.tsx); this one is not on screen then
const post = (m: object) => {
  if (!comparing()) st().web?.postMessage(JSON.stringify(m));
};
const ready = scoped(false);
const stageHtml = scoped('');

/** How the last load went, step by step: the preview's own state (loading, slow, failed) and the diagnosis a person
 * copies to report it. `document` is the web version reading the document to hand over; `sent` is the load reaching
 * the stage's frame; `drawn` is the stage's answer. */
type LoadStep = 'document' | 'sent' | 'drawn';
type LoadTrace = {
  seq: number;
  what: string;
  started: number;
  steps: { step: LoadStep; ms: number }[];
  error?: { step: 'document' | 'stage'; message: string; ref: string };
};
const trace = scoped<LoadTrace | null>(null);
const failed = scopedComputed(() => !!trace()?.error);
/** No answer after SLOW_MS: the load may still land, but the person sees where it waits and can retry or report it. */
const slow = scoped(false);
const SLOW_MS = 15000;
const now = () => Math.round(performance.now());
function mark(seq: number, step: LoadStep) {
  const t = untracked(trace);
  if (!t || t.seq !== seq) return;
  trace.set({ ...t, steps: [...t.steps, { step, ms: now() - t.started }] });
}
function fail(seq: number, step: 'document' | 'stage', message: string) {
  const t = untracked(trace);
  if (!t || t.seq !== seq) return;
  clearTimeout(st().slowTimer);
  slow.set(false);
  // kept in the event log too (Settings › Diagnostics, export_logs), under a reference a person can quote
  const ref = noteError(step === 'stage' ? 'stage.load' : 'stage.document', new Error(message || 'the stage could not load'), {
    seq,
    ms: Date.now() - st().loadAt,
  });
  trace.set({ ...t, error: { step, message, ref } });
  tell(tr('preview.failed_toast', { why: tr(`preview.step.${step}`) }), { label: tr('preview.copy_details'), run: copyDiagnosis });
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
    `stage page: ${!untracked(stageHtml) ? 'not fetched' : st().helloAt ? `running (hello at ${st().helloAt} ms)` : 'fetched, never said hello'}`,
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
function copyDiagnosis() {
  const w = here();
  void Clipboard.writeText(diagnosis()).then(
    (r) => w.run(() => tell(tr(r === 'failed' ? 'preview.copy_failed' : 'preview.copied'))),
    () => w.run(() => tell(tr('preview.copy_failed'))),
  );
}
/** Loads the stage again; a stage page that never started is fetched again first. */
function retry() {
  if (!st().helloAt) {
    const w = here();
    const html = untracked(stageHtml);
    stageHtml.set('');
    queueMicrotask(() => w.run(() => stageHtml.set(html)));
  }
  ready.set(false);
  load();
}

// A stage page that never says hello is started again, at most twice: WebView2 sometimes takes the page and then sits
// idle before fetching its scripts (seen on a busy Windows PC, for seconds or for good), and a page that is not running
// never answers a load. A page that starts normally says hello within about 2.5 s.
const HELLO_MS = 8000;
scopeEffect(() => {
  if (!stageHtml()) return;
  const w = here();
  const own = st();
  const t = setTimeout(
    () =>
      w.run(() => {
        if (own.helloAt || own.restarts >= 2) return;
        own.restarts++;
        note('warn', 'stage.restart', { data: { restarts: own.restarts, after: HELLO_MS } });
        retry();
      }),
    HELLO_MS,
  );
  return () => clearTimeout(t);
});
const hovered = scoped<{ layer: string; box: Region } | null>(null);

/** Where each picked element is drawn on the frame shown, as the stage says after every frame: the outlines follow
 * them as the playhead moves, and one not on screen has none. `key` names the picks it answers for. */
type FollowedBox = { scene: string; layer: string; box: Region };
const followed = scoped<{ key: string; boxes: FollowedBox[] } | null>(null);
const picksKey = (picks: ElementPick[]) => picks.map((k) => `${k.scene}/${k.layer}`).join('|');
scopeEffect(() => {
  const picks = picksOf(selection());
  // a stage started again follows nothing: tell it once it is ready
  if (!ready()) return followed.set(null);
  const key = picksKey(picks);
  if (key === untracked(followed)?.key) return;
  followed.set(null);
  post({ type: 'follow', picks });
});
function onBoxes(boxes: FollowedBox[]) {
  followed.set({ key: picksKey(picksOf(untracked(selection))), boxes });
}

// the stage page, loaded as HTML with the server as its base: NSH puts its message bridge into it on every platform
// only the answer for the server the window uses now counts: an older one (the server it started with, before the
// one in Storage was read) can land later, and would blank the stage
scopeEffect(() => {
  const at = base();
  const current = base.of(here());
  const set = (html: string) => untracked(current) === at && stageHtml.set(html);
  const w = here();
  fetch(`${at}/runtime/stage.html`)
    .then((r) => r.text())
    .then((html) => w.run(() => set(html)))
    .catch(() => w.run(() => set('')));
});

function onMessage(data: string) {
  let m: { type: string; duration?: number; scene?: string; layers?: unknown[]; seq?: number; message?: string };
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (m.type === 'hello') {
    st().helloAt = now();
    load();
  } else if (m.type === 'loaded') {
    // a late answer to a load that a newer one replaced: the newer one answers for itself
    if (m.seq !== undefined && m.seq !== st().loadSeq) return;
    note('info', 'stage.loaded', { ok: true, ms: Date.now() - st().loadAt, data: { seq: m.seq ?? null } });
    mark(st().loadSeq, 'drawn');
    clearTimeout(st().slowTimer);
    slow.set(false);
    if (untracked(trace)?.error) trace.set({ ...untracked(trace)!, error: undefined });
    ready.set(true);
    if (playing()) post({ type: 'play', t: playhead() });
    else post({ type: 'frame', t: playhead() });
  } else if (m.type === 'error' && m.seq !== undefined) {
    if (m.seq === st().loadSeq) fail(m.seq, 'stage', (m as { message?: string }).message ?? '');
  } else if (m.type === 'time' && playing()) {
    playhead.set((m as unknown as { t: number }).t);
    const b = (m as { boxes?: FollowedBox[] }).boxes;
    if (b) onBoxes(b);
  } else if (m.type === 'boxes') onBoxes((m as { boxes?: FollowedBox[] }).boxes ?? []);
  else if (m.type === 'ended') playing.set(false);
  else if (m.type === 'hit')
    st().hitWaiter?.({ scene: m.scene ?? '', layers: (m.layers as string[]) ?? [], boxes: (m as { boxes?: Record<string, Region> }).boxes ?? {} });
  else if (m.type === 'pick') {
    const r = m as unknown as Picked & { hover: boolean };
    if (r.hover) hovered.set(r.layers[0] ?? null);
    else st().pickWaiter?.(r);
  }
}
function load() {
  const w = here();
  const seq = ++st().loadSeq;
  st().loadAt = Date.now();
  note('debug', 'stage.load', { data: { seq, composition: composition() ?? null, asset: asset() ?? null, reference: reference() ? 'yes' : null } });
  const l = lang() ? { lang: lang() } : {};
  const named = reference() ? `reference ${reference()}` : composition() ? `composition ${composition()}` : asset() ? `asset ${asset()}` : '';
  trace.set(named ? { seq, what: named, started: now(), steps: [] } : null);
  const own = st();
  clearTimeout(own.slowTimer);
  slow.set(false);
  if (named) own.slowTimer = setTimeout(() => w.run(() => seq === own.loadSeq && !untracked(ready) && !untracked(trace)?.error && slow.set(true)), SLOW_MS);
  /** Hands the load to the stage's frame, once it is still the newest. */
  const send = (m: object) => {
    if (seq !== own.loadSeq) return;
    post(m);
    mark(seq, 'sent');
  };
  if (reference()) {
    const ref = reference();
    if (!WEB) return send({ type: 'load', reference: ref, seq });
    // the stage's frame cannot fetch on the web: the app reads the video and hands it over
    return void fetch(`${base()}/reference?${new URLSearchParams({ path: ref, inline: '1' })}`)
      .then(async (r) => ({ status: r.status, body: (await r.json()) as { src?: string; error?: string } }))
      .then(({ status, body }) =>
        w.run(() => {
          if (!body.src) return fail(seq, 'document', body.error || `HTTP ${status}`);
          mark(seq, 'document');
          send({ type: 'load', reference: ref, src: body.src, seq });
        }),
      )
      .catch((e: Error) => w.run(() => fail(seq, 'document', String(e?.message ?? e))));
  }
  const what: Record<string, string> | null = composition() ? { composition: composition()! } : asset() ? { asset: asset()! } : null;
  if (!what) return;
  const msg = { type: 'load', ...what, theme: mode(), ...l, seq };
  if (!WEB) return send(msg);
  // on the web the stage's frame has no origin of its own and cannot reach MOGA: the app hands it the document, with
  // its media inlined
  const q = new URLSearchParams({ ...what, ...(lang() ? { lang: lang()! } : {}), inline: '1' });
  fetch(`${base()}/api/stage?${q}`)
    .then(async (r) => ({ status: r.status, body: (await r.json()) as { doc?: unknown; tokens?: unknown; error?: string } }))
    // only the newest load is sent: an older answer that arrives late would put the stage back on what it replaced
    .then(({ status, body }) =>
      w.run(() => {
        // the frame cannot fetch a document itself: without one there is nothing to send, only a reason to show
        if (!body.doc) return fail(seq, 'document', body.error || `HTTP ${status}`);
        mark(seq, 'document');
        send({ ...msg, doc: body.doc, tokens: body.tokens });
      }),
    )
    .catch((e: Error) => w.run(() => fail(seq, 'document', String(e?.message ?? e))));
}
// keep the stage on the composition or asset, theme and time the app shows
scopeEffect(() => {
  composition();
  asset();
  reference();
  lang();
  revision();
  ready.set(false);
  load();
});
scopeEffect(() => post({ type: 'theme', theme: mode() }));
scopeEffect(() => {
  if (ready()) post({ type: 'solo', ...looking() });
});
// while it plays, the stage keeps the time and the playhead follows it
scopeEffect(() => {
  if (ready() && !playing()) post({ type: 'frame', t: playhead() });
});

// play in real time from the playhead: a composition plays on the stage's own clock, every frame at the composition's
// rate and frame-exact (the stage reports each one); a reference video, and a compare tab, are stepped from here
scopeEffect(() => {
  clearInterval(st().timer);
  if (!playing()) return;
  // a compare tab's two stages follow the playhead: it is stepped from here too, up to the longer version's end
  if (!reference() && !comparing()) {
    if (untracked(ready)) post({ type: 'play', t: untracked(playhead) });
    return;
  }
  let start = Date.now() - untracked(playhead) * 1000;
  // an element looked at in 反馈与历史 plays its own stretch over and over, when it starts playing inside it (played
  // from elsewhere, it plays on as ever)
  const l0 = untracked(loopSpan);
  const looped = !!l0 && untracked(playhead) >= l0.from - 0.05 && untracked(playhead) <= l0.to + 0.05;
  const w = here();
  st().timer = setInterval(() => w.run(step), 1000 / 30);
  function step() {
    const d = duration();
    const t = (Date.now() - start) / 1000;
    const l = looped ? loopSpan() : null;
    if (l && t >= l.to) {
      start = Date.now() - l.from * 1000;
      playhead.set(l.from);
    } else if (t >= d) {
      playhead.set(Math.max(0, d - 1 / 30));
      playing.set(false);
    } else playhead.set(t);
  }
});

/** What is in the region at t (each layer with its box), or with \`to\`, on any frame from t to it. One question at a
 * time: the stage answers in order, and each waits for the one before. */
function hit(t: number, region: Region, to?: number) {
  const w = here();
  const ask = () =>
    new Promise<Hit>((resolve) =>
      w.run(() => {
        st().hitWaiter = resolve;
        post({ type: 'hit', t, region, ...(to !== undefined && to > t ? { to } : {}) });
        setTimeout(() => resolve({ scene: '', layers: [], boxes: {} }), 3000);
      }),
    );
  const r = st().hits.then(ask, ask);
  st().hits = r;
  return r;
}

/** A region circled on the frame and stretched over time: what is in it on any frame of the stretch goes with it
 * (computed again as an end moves), and on the frame shown, what is in it now is outlined. */
const regionNow = scoped<Record<string, Region>>({});
scopeEffect(() => {
  const s = selection();
  if (!s?.region || s.scope !== 'frame') return;
  const from = s.from ?? s.t ?? 0,
    to = s.to ?? from;
  const key = `${JSON.stringify(s.region)}|${from}|${to}`;
  if (key === st().unionKey || to <= from) return;
  clearTimeout(st().unionWait);
  const w = here();
  // a pause in the dragging, then every frame of the stretch is asked once
  st().unionWait = setTimeout(
    () =>
      w.run(() => {
        st().unionKey = key;
        void hit(from, s.region!, to).then((r) =>
          w.run(() => {
            const now = selection();
            if (!now?.region || `${JSON.stringify(now.region)}|${now.from ?? now.t ?? 0}|${now.to ?? now.from ?? now.t ?? 0}` !== key) return;
            selection.set({
              ...now,
              layers: r.layers,
              scene: now.scene ?? (r.scene || undefined),
              label: `${tr('pick.circle')} ${regionText(now.region)}${r.layers.length ? ' · ' + r.layers.join(tr('common.list_sep')) : ''}`,
            });
          }),
        );
      }),
    150,
  );
});
scopeEffect(() => {
  const s = selection();
  const t = +playhead().toFixed(3);
  if (!s?.region || s.scope !== 'frame' || playing()) return regionNow.set({});
  const from = s.from ?? s.t ?? 0,
    to = s.to ?? from;
  if (t < from - 1e-3 || t > to + 1e-3) return regionNow.set({});
  if (t === st().nowAt && Object.keys(untracked(regionNow)).length) return;
  st().nowAt = t;
  const w = here();
  void hit(t, s.region).then((r) => w.run(() => +playhead().toFixed(3) === t && regionNow.set(r.boxes)));
});

/** The region already picked, drawn over the frame while it is selected. */
function PickedRegion(props: { width: number }) {
  const s = computed(() => selection());
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  return (
    <If when={s()?.region && playhead() >= (s()!.from ?? s()!.t ?? 0) - 0.02 && playhead() <= (s()!.to ?? s()!.from ?? s()!.t ?? 0) + 0.02}>
      <View
        class="absolute bg-primary/12"
        style={{ left: s()!.region!.x * k(), top: s()!.region!.y * k(), width: s()!.region!.w * k(), height: s()!.region!.h * k(), pointerEvents: 'none' }}
        testID="picked-region"
      >
        {/* the marquee's own solid 2 pt edge, so it stays as drawn while the playhead moves through its stretch */}
        <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
        <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
        <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
        <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
      </View>
    </If>
  );
}

function pickAt(x: number, y: number) {
  return new Promise<Picked>((resolve) => {
    st().pickWaiter = resolve;
    post({ type: 'pick', x, y });
    setTimeout(() => resolve({ scene: '', layers: [] }), 1500);
  });
}

/** Which component is under the pointer, asked at most every 50 ms. */
function hover(at: { x: number; y: number }, k: number) {
  if (playing() || Date.now() - st().hoverAt < 50) return;
  st().hoverAt = Date.now();
  post({ type: 'pick', x: at.x / k, y: at.y / k, hover: true });
}

/**
 * The frame is a canvas, as in Figma: hover shows the component under the pointer; a click picks it (again: the one
 * beneath; a double click opens it in a tab); a drag draws a marquee and picks every component it touches, with the
 * region. Picking adds by default, by click or by marquee, so feedback can be about several components and how they
 * relate: a click on a picked component takes it out, a click on nothing lets everything go. Option (Alt) picks the
 * one component alone instead, and again the one beneath it.
 */
function Canvas(props: { width: number; height: number }) {
  const w = here();
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  let adding = false;
  const box = computed(() => {
    const a = from(),
      b = to();
    if (!a || !b) return null;
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  });
  // the pick a click asked the stage for, still on its way back
  let picking: Promise<void> = Promise.resolve();
  // the component the last click landed on, which a double click opens
  let clicked: { scene: string; layer: string } | null = null;
  const click = async (x: number, y: number) => {
    const r = await pickAt(x / k(), y / k());
    clicked = r.layers.length ? { scene: r.scene, layer: r.layers[0]!.layer } : null;
    w.run(() => {
      if (!r.layers.length) return selection.set(null);
      const s = selection();
      if (adding) return toggleLayer(r.scene, r.layers[0]!.layer, r.layers[0]!.box);
      const at = s?.scope === 'layer' ? r.layers.findIndex((l) => l.layer === s.layer) : -1;
      const next = r.layers[(at + 1) % r.layers.length]!;
      pickLayer(r.scene, next.layer, next.box);
    });
  };
  const marquee = async (b: Region) => {
    const region = { x: b.x / k(), y: b.y / k(), w: b.w / k(), h: b.h / k() };
    const t = +playhead().toFixed(3);
    const r = await hit(t, region);
    w.run(() => {
      const before = adding ? (selection()?.layers ?? (selection()?.layer ? [selection()!.layer!] : [])) : [];
      const layers = [...new Set([...before, ...r.layers])];
      selection.set({
        scope: 'frame',
        t,
        region,
        layers,
        scene: r.scene || undefined,
        label: `${tr('pick.circle')} ${regionText(region)}${layers.length ? ' · ' + layers.join(tr('common.list_sep')) : ''}`,
      });
    });
  };
  const grant = (e: Point) => {
    playing.set(false);
    adding = !e.modifiers?.alt;
    from.set({ x: e.locationX, y: e.locationY });
    to.set({ x: e.locationX, y: e.locationY });
  };
  const move = (e: Point) => to.set({ x: e.locationX, y: e.locationY });
  const release = () => {
    const b = box(),
      a = from();
    from.set(null);
    to.set(null);
    if (b && (b.w >= 6 || b.h >= 6)) return void marquee(b);
    if (!a) return;
    // a double click opens the component the first click picked (once that pick is back) in a tab; a second click
    // later picks the one beneath
    if (secondPress('canvas')) return void picking.then(() => w.run(() => clicked && openLayer(clicked.scene, clicked.layer)));
    picking = click(a.x, a.y);
  };
  return (
    <View
      class="absolute inset-0"
      onMouseMove={bind((e) => !from() && hover(e.position, k()))}
      onMouseLeave={() => hovered.set(null)}
      // two fingers sideways, Shift + wheel or a mouse wheel scrub through time (a swipe across the frame's width is the
      // whole film); Alt + a mouse wheel steps a frame a notch (wheel-scrub.ts)
      onWheel={bind((e) => {
        const t = wheelScrub(e, playhead(), duration(), props.width, timeline()?.fps ?? 30);
        if (t === null) return;
        playing.set(false);
        playhead.set(t);
      })}
      // the guide's pointer drags a box (or clicks) here through these same handlers
      ref={spot('inspector', undefined, { drag: { grant, move, release } })}
      onStartShouldSetResponder={() => true}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={() => {
        from.set(null);
        to.set(null);
      }}
      accessibilityLabel={tr('preview.inspector')}
      testID="inspector"
    >
      <If when={box() && (box()!.w >= 6 || box()!.h >= 6)}>
        {/* a clear fill with a solid 2 pt edge, so it reads over any frame, light or dark */}
        <View
          class="absolute bg-primary/20"
          style={{ left: box()!.x, top: box()!.y, width: box()!.w, height: box()!.h, pointerEvents: 'none' }}
          testID="marquee"
        >
          <View class="absolute inset-x-0 top-0 h-0.5 bg-primary" />
          <View class="absolute inset-x-0 bottom-0 h-0.5 bg-primary" />
          <View class="absolute inset-y-0 left-0 w-0.5 bg-primary" />
          <View class="absolute inset-y-0 right-0 w-0.5 bg-primary" />
        </View>
      </If>
    </View>
  );
}

function Box(p: { box: Region; name: string; strong: boolean; k: number; testID?: string }) {
  return (
    <View
      class={`absolute rounded-(--radius-sm) ${p.strong ? 'bg-primary/25' : 'bg-primary/12'}`}
      style={{ left: p.box.x * p.k, top: p.box.y * p.k, width: p.box.w * p.k, height: p.box.h * p.k, pointerEvents: 'none' }}
      testID={p.testID}
    >
      <View class={`absolute -top-(--space-6) left-0 h-5 justify-center rounded-t-(--radius-sm) px-(--space-2) ${p.strong ? 'bg-primary' : 'bg-primary/70'}`}>
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary-foreground">{p.name}</Text>
      </View>
    </View>
  );
}

/** The component under the pointer (dashed) and the picked ones (solid), each with its name on a tab. A picked
 * element's outline is where the stage draws it on the frame shown, so it follows the element as the playhead moves
 * and is gone while the element is off screen; until the stage answers, it is where it was picked. */
function Outlines(props: { width: number }) {
  const k = computed(() => props.width / (timeline()?.width ?? 1920));
  const picks = computed(() => picksOf(selection()));
  const live = computed(() => {
    const f = followed();
    return f && f.key === picksKey(picks()) ? f.boxes : null;
  });
  const still = computed(() => {
    const s = selection();
    if (!s) return [];
    if (s.boxes) return Object.entries(s.boxes).map(([layer, box]) => ({ layer, box }));
    return s.box && s.layer ? [{ layer: s.layer, box: s.box }] : [];
  });
  const shown = computed(() => (picks().length ? (live() ?? still()) : still()));
  return (
    <>
      <If when={hovered() && !picks().some((p) => p.layer === hovered()!.layer)}>
        <Box box={hovered()!.box} name={hovered()!.layer} strong={false} k={k()} />
      </If>
      {shown().map((b) => (
        <Box box={b.box} name={b.layer} strong k={k()} testID={`picked-box-${b.layer}`} />
      ))}
      {/* a circled region: what is in it on the frame shown, which changes as the playhead moves through its stretch */}
      {Object.entries(regionNow()).map(([name, b]) => (
        <Box box={b} name={name} strong k={k()} testID={`region-now-${name}`} />
      ))}
    </>
  );
}

const showing = scopedComputed(() => !!(composition() || asset() || reference() || mediaFile() || docItem()));
/** A tab with nothing to play or check: a picture or sound, or a text. */
const still = () => !!(mediaFile() || docItem());

/**
 * A copy taken from another project says so, and that changing it changes only this project's copy (the default).
 * 也改原件 writes it back over the original there, after one confirmation, as a version the original project keeps.
 */
const confirming = scoped(false);
const wrote = scoped('');
scopeEffect(() => {
  composition();
  asset();
  confirming.set(false);
  wrote.set('');
});
function CopyNote() {
  const from = computed(() => timeline()?.from ?? null);
  const where = () => from()?.projectName ?? tr('common.another_project');
  const write = async () => {
    const w = here();
    const kind = composition() ? 'composition' : 'asset';
    await op('update_original', { kind, name: composition() || asset() });
    await w.run(() => {
      confirming.set(false);
      wrote.set(tr('preview.wrote_back', { where: where() }));
      return refresh();
    });
  };
  return (
    <If when={from()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row flex-wrap items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
        testID="copy-note"
      >
        <Icon name="folder-input" size={16} tone="on-secondary-container" />
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">
          {wrote() || (confirming() ? tr('preview.write_back_confirm', { where: where(), name: from()?.name }) : tr('preview.copied_from', { where: where() }))}
        </Text>
        <If when={!wrote()}>
          <If
            when={confirming()}
            else={<Button label={tr('preview.update_original')} variant="text" size="sm" onPress={() => confirming.set(true)} testID="update-original" />}
          >
            <Button label={tr('common.cancel')} variant="text" size="sm" onPress={() => confirming.set(false)} testID="update-original-cancel" />
            <Button label={tr('preview.write_back')} variant="tonal" size="sm" onPress={() => void write()} testID="update-original-confirm" />
          </If>
        </If>
      </View>
    </If>
  );
}

function Toolbar() {
  // the format is changed in Settings, what waits and what the checks found are counted in the 反馈与历史 panel's
  // header: the preview's own header keeps its room for the tabs, and export as an icon
  return (
    <PanelHeader icon="video" title={tr('panel.preview')} handle={PREVIEW}>
      <If when={!tabsInTimeline()} else={<View class="flex-1" />}>
        <OpenTabs />
      </If>
      <CompareLabels />
      <If when={composition() && !reference() && !still()}>
        <ExportButton />
      </If>
    </PanelHeader>
  );
}

/** "6.2", "6.2s", "0:06.2" or "1:02" as seconds; null when it is not a time. */
export function parseTime(text: string): number | null {
  const m = text
    .trim()
    .replace(/s$/, '')
    .match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}

/**
 * The time under the preview as one chip: the left half switches what it counts (a timestamp or frames), the right
 * half shows where the playhead is and takes a time or a frame number to go to, following as it is typed.
 */
function Clock(props: { jump: string; onJump: (v: string) => void }) {
  const fps = () => timeline()?.fps ?? 30;
  const d = () => duration();
  const frames = () => timeUnit() === 'frame';
  const editing = signal(false);
  let field: InputRef | undefined;
  const now = () => (frames() ? String(Math.round(playhead() * fps())) : stamp(playhead()));
  const go = (v: string) => {
    const t = frames() ? (/^\d+$/.test(v.trim()) ? Number(v.trim()) / fps() : null) : parseTime(v);
    if (t === null) return;
    playing.set(false);
    seek(Math.min(t, Math.max(0, d() - 1 / fps())));
  };
  return (
    <View class="h-10 flex-row items-center rounded-(--radius) bg-muted" testID="clock-chip">
      <Press
        onPress={() => setTimeUnit(frames() ? 'time' : 'frame')}
        accessibilityLabel={frames() ? tr('preview.in_frames') : tr('preview.in_seconds')}
        class="h-10 flex-row items-center gap-(--space-1) rounded-l-(--radius) pl-(--space-3) pr-(--space-2) hover:bg-accent"
        testID="clock-unit"
      >
        <Icon name={frames() ? 'film' : 'clock'} size={16} tone="muted-foreground" />
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
          {frames() ? tr('preview.frames_unit') : tr('preview.seconds_unit')}
        </Text>
      </Press>
      <Input
        value={editing() ? props.jump : now()}
        onChange={({ value }) => {
          props.onJump(value);
          // the frame follows as it is typed
          go(value);
        }}
        onFocus={() => {
          editing.set(true);
          props.onJump('');
        }}
        onBlur={() => editing.set(false)}
        onSubmit={() => {
          // Return goes there and gives the keys back to the shortcuts
          props.onJump('');
          editing.set(false);
          field?.blur();
        }}
        ref={(r: InputRef) => (field = r)}
        placeholder={now()}
        accessibilityLabel={frames() ? tr('preview.go_frame') : tr('preview.go_time')}
        class="h-10 w-24 px-(--space-2) tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground placeholder:text-muted-foreground"
        testID="clock"
      />
    </View>
  );
}

const clockOf = (t: number) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '–:––');

/** A picture under media/ fills the room it has, whole; a sound gets a play button and where it is, to listen to. */
type DocText = { title: string; format: 'markdown' | 'code'; language?: string; text: string; path?: string };
// a document at reading size: body text, headings that step down, tables and code at the body's small size
const DOC_MD = {
  paragraph: 'text-(length:--type-body-large) leading-(--type-body-large-line)',
  heading: 'mt-(--space-4) text-(length:--type-title-large) leading-(--type-title-large-line) font-semibold',
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-medium) leading-(--type-body-medium-line)',
};
function wrapCode(b: TextViewBlock): TextViewBlock {
  if (b.type === 'codeBlock') return { ...b, wrap: true };
  if (b.type === 'blockquote' || b.type === 'details') return { ...b, children: b.children.map(wrapCode) };
  if (b.type === 'list') return { ...b, items: b.items.map((i) => ({ ...i, children: i.children.map(wrapCode) })) };
  return b;
}
/** A rule, a skill or a code file, read: Markdown as a page, code in a block, nothing to edit (the agent edits). */
function DocStage(props: { item: string }) {
  const doc = signal<DocText | null>(null);
  const failed = signal('');
  effect(() => {
    const [kind, ...rest] = props.item.split(':');
    doc.set(null);
    failed.set('');
    op<DocText>('read_item', { kind, name: rest.join(':') }).then(doc.set, (e: Error) => failed.set(e.message));
  });
  // code shows as one block in its language; long lines wrap at the page's width, here and in a Markdown page's code
  const page = (): TextViewDocument => {
    const d = doc();
    if (!d) return { blocks: [] };
    if (d.format === 'code') return { blocks: [{ type: 'codeBlock', language: d.language ?? undefined, code: d.text.replace(/\n$/, ''), wrap: true }] };
    const md = TextView.parse(d.text);
    return { ...md, blocks: md.blocks.map(wrapCode) };
  };
  return (
    <View class="flex-1 pl-(--space-3)" testID="doc-stage">
      <If when={!failed()} else={<Empty icon="circle-exclamation-point" title={docTitle(props.item)} body={failed()} />}>
        <Scroll class="flex-1 rounded-(--radius-xl) bg-surface-container-lowest" contentClass="gap-(--space-3) p-(--space-6)">
          <If when={doc()?.path}>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="doc-path">
              {doc()?.path ?? ''}
            </Text>
          </If>
          <TextView document={page()} class="text-(length:--type-body-large) leading-(--type-body-large-line) text-foreground" classes={DOC_MD} />
        </Scroll>
      </If>
    </View>
  );
}

function MediaStage(props: { path: string }) {
  const name = () => props.path.slice(props.path.lastIndexOf('/') + 1);
  const mine = () => held() === props.path;
  const t = () => (mine() ? heard().t : 0);
  const d = () => (mine() ? heard().d : NaN);
  return (
    <View class="flex-1 items-center justify-center px-(--space-7) pb-(--space-3)" testID="media-stage">
      {isSound(props.path) ? (
        <View class="w-full max-w-120 gap-(--space-4) rounded-(--radius-xl) bg-surface-container p-(--space-6)" testID="media-sound">
          <View class="flex-row items-center gap-(--space-4)">
            <IconButton
              icon={sounding() === props.path ? 'pause' : 'play'}
              label={`${sounding() === props.path ? tr('preview.pause') : tr('preview.play')} ${name()}`}
              variant="filled"
              onPress={() => toggleSound(props.path)}
              testID="media-play"
            />
            <View class="flex-1 gap-(--space-1)">
              <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">{name()}</Text>
              <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="media-time">
                {`${clockOf(t())} / ${clockOf(d())}`}
              </Text>
            </View>
          </View>
          <Slider
            value={t()}
            min={0}
            max={Number.isFinite(d()) ? d() : 1}
            step={0.1}
            onChange={(v) => seekSound(props.path, v)}
            label={tr('preview.heard')}
            text={clockOf(t())}
          />
        </View>
      ) : (
        <Image src={fileUrl(props.path)} class="h-full w-full object-contain" accessibilityLabel={name()} testID="media-image" />
      )}
    </View>
  );
}

/** The playhead's bar under the preview, drawn as the card's range slider is (M3 Expressive): a thick track cut around a
 * line handle, played time on the primary colour before it. A press anywhere on its row jumps there; held and dragged,
 * wherever it went down, it moves the playhead by the pointer's travel (a swipe across the bar is the whole film). */
function PlayBar(props: { d: number }) {
  const end = () => Math.max(props.d - 1 / 30, 0.01);
  const frame = (t: number) => Math.round(t * 30) / 30;
  return (
    <Slider
      value={Math.min(playhead(), end())}
      min={0}
      max={end()}
      step={1 / 30}
      onStart={() => playing.set(false)}
      onChange={(t) => playhead.set(frame(t))}
      label={tr('preview.time')}
      text={stamp(playhead())}
      size="lg"
      testID="playbar"
      handleTestID="playbar-handle"
    />
  );
}

/** The frame while the stage loads: a pulsing block at the composition's size with its name and format, then why it
 * waits or failed (the step and the stage's own words), with Retry and Copy details to report it. */
function StageSkeleton() {
  const pulse = createMotion({ initial: { opacity: 1 } });
  void pulse.play({ keyframes: { opacity: [1, 0.55, 1] }, duration: 1600, iterations: 'infinite' });
  const t = () => trace();
  const tl = () => {
    const x = timeline();
    return x && (x.composition === (composition() || null) || x.asset === (asset() || null)) ? x : null;
  };
  // what the tab calls it: a composition's title, else its file name
  const name = () =>
    (reference()
      ? reference().split('/').pop()
      : composition()
        ? (info()?.compositions.find((c) => c.name === composition())?.title ?? composition())
        : asset()) ?? '';
  const meta = () => (tl() ? `${tl()!.width}×${tl()!.height} · ${tl()!.fps} fps · ${tl()!.duration.toFixed(1)} s` : '');
  /** The step a slow load waits on: the document (web), the frame taking it, or the stage drawing it. */
  const waiting = () => {
    const last = t()?.steps.at(-1)?.step;
    return last === 'sent' ? 'stage' : last === 'document' || !WEB ? 'sent' : 'document';
  };
  const status = () =>
    !stageHtml()
      ? tr('preview.no_server')
      : failed()
        ? tr('preview.failed', { step: tr(`preview.step.${t()!.error!.step}`) })
        : slow()
          ? tr('preview.slow', { s: String(SLOW_MS / 1000), step: tr(`preview.wait.${waiting()}`) })
          : tr('preview.loading');
  const stuck = () => failed() || slow() || !stageHtml();
  return (
    // an opaque ground: the stage's frame, blank until it draws, never shows through the pulse
    <View
      class="absolute inset-0 bg-surface-container"
      style={{ pointerEvents: 'box-none' }}
      testID={failed() ? 'stage-failed' : slow() ? 'stage-slow' : 'stage-loading'}
    >
      <If when={!stuck()}>
        <View class="absolute inset-0 bg-surface-container-high" style={{ ...pulse.style, pointerEvents: 'none' }} />
      </If>
      <View class="absolute inset-0 items-center justify-center gap-(--space-2) p-(--space-6)" style={{ pointerEvents: 'box-none' }}>
        <If when={stuck()}>
          <Icon name="circle-exclamation-point" size={24} tone={failed() ? 'destructive' : 'muted-foreground'} />
        </If>
        <If when={name()}>
          <Text class="text-center text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground" testID="stage-skeleton-name">
            {name()}
          </Text>
        </If>
        <If when={meta()}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="stage-skeleton-meta">
            {meta()}
          </Text>
        </If>
        <Text class="text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="stage-status">
          {status()}
        </Text>
        <If when={failed() && t()?.error?.message}>
          <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="stage-error">
            {`${t()!.error!.message} · ${t()!.error!.ref}`}
          </Text>
        </If>
        <If when={stuck() && stageHtml()}>
          <View class="flex-row gap-(--space-2) pt-(--space-2)">
            <Button label={tr('preview.retry')} icon="refresh-cw" variant="tonal" size="sm" onPress={retry} testID="stage-retry" />
            <Button label={tr('preview.copy_details')} icon="copy" variant="text" size="sm" onPress={copyDiagnosis} testID="stage-copy" />
          </View>
        </If>
      </View>
    </View>
  );
}

export function PreviewPane() {
  const jump = signal('');
  // the frame fits the room it has, by width and by height, at the composition's aspect
  const room = signal({ width: 0, height: 0 });
  const size = computed(() => {
    const w = timeline()?.width ?? 16,
      h = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(room().width / w, room().height / h));
    return { width: Math.floor(w * k), height: Math.floor(h * k) };
  });
  const d = computed(() => duration() || 1);
  return (
    <Panel id={PREVIEW} testID="panel-preview">
      <Toolbar />
      <CopyNote />
      <View class="flex-1 flex-row pr-(--space-3) pb-(--space-3)">
        {/* a picture or a sound has no stage or timeline: it is looked at, or listened to */}
        <If
          when={!still()}
          else={docItem().startsWith('tokens:') ? <TokensPane /> : docItem() ? <DocStage item={docItem()} /> : <MediaStage path={mediaFile()} />}
        >
          <View class="flex-1">
            <View
              class="flex-1 items-center justify-center px-(--space-7)"
              onLayout={bind((e) => room.set({ width: e.bounds.size.width - 48, height: e.bounds.size.height }))}
            >
              <If when={showing()} else={<Empty icon="clapperboard" title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
                <If when={!comparing()} else={<CompareStage room={room()} />}>
                  <View style={{ width: size().width, height: size().height }}>
                    <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden bg-surface-container-lowest" testID="stage-frame">
                      <If when={stageHtml()}>
                        <WebView
                          ref={bind((r) => (st().web = r))}
                          html={stageHtml()}
                          baseUrl={`${base()}/runtime/stage.html`}
                          scrollable={false}
                          onMessage={bind((e) => onMessage(e.data))}
                          class="absolute inset-0"
                          testID="stage"
                        />
                      </If>
                      {/* the stage says when it has drawn the composition (stage-ready): the native check (test/native.test.tsx)
                tells a stage that never loaded from a picture that misses the WebView */}
                      <If when={ready()}>
                        <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
                      </If>
                      <PickedRegion width={size().width} />
                    </View>
                    <Canvas width={size().width} height={size().height} />
                    <Outlines width={size().width} />
                    {/* until then, the frame at its own size: what is coming, and when it is slow or fails, why, with a retry
                    and the details to report; above the canvas so its buttons take presses */}
                    <If when={!ready()}>
                      <StageSkeleton />
                    </If>
                  </View>
                </If>
              </If>
            </View>
            <If when={showing()}>
              <View class="gap-(--space-3) px-(--space-7) pb-(--space-3) pt-(--space-3)">
                <View class="flex-row items-center gap-(--space-4)">
                  <IconButton
                    icon={playing() ? 'pause' : 'play'}
                    label={playing() ? tr('preview.pause') : tr('preview.play')}
                    variant="filled"
                    onPress={() => playing.set(!playing())}
                    testID="play"
                  />
                  <PlayBar d={d()} />
                  <Clock jump={jump()} onJump={jump.set} />
                </View>
              </View>
            </If>
          </View>
        </If>
      </View>
    </Panel>
  );
}

export { quote };
