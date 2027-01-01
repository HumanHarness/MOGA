// MOGA's engine drawn natively (#1499, #1500): a GPU view whose renderer (`moga/stage`, ext/moga-native/src/stage.rs)
// draws on the Studio's own device, in place of the engine page in a web view. It takes a stage's messages (as
// preview-stage.ts `post` sends them) through the same ref a web view gives, turned into the renderer's props, and
// answers in the page's words (runtime/engine-stage.ts), so what speaks to it does not know which drew it: the preview
// (stage-view.tsx), each version of a compare (compare.tsx) and a Hub item before it is imported (market-stage.tsx),
// each with a renderer of its own. Picking and following are asked of the engine's protocol session the renderer holds
// (`asks`, answered with `answer`), as the engine page asks its worker: `follow`, `pick`, `hit`, `drawn`, `near`,
// `values` and `solo`. A tune is set in the source the renderer loaded, as the engine page sets it. The
// composition's sound plays from the renderer too (ext/moga-native/src/sound.rs), at the listening volume (`volume`).
import type { MotionLevel } from './preview-quality';
import { cleanup, gpuView, signal, untracked, type WebViewRef } from 'nsh';
import { nearestOver } from '../../core/near.ts';
import { pickAnswer, pointUnder, type Under } from '../../core/pick-under.ts';
import { calledIn, drawnBoxes, followedBoxes, type PreviewBox } from '../../core/preview-boxes.ts';
import type { EngineViewpoint } from '../../core/viewpoint.ts';
import { inPage, type PageLane, type PageUnder, type Said } from '../../core/page-parts.ts';
import { regionOf, type Box, type Drawn, type Outline } from '../../runtime/region.ts';
import { base, rpc, server } from '../api';
import { onThisComputer } from '../../core/serve-info.ts';
import { viewFrom, shownLength } from './timeline-view';
import { cacheStrip } from './cache-state';
import { compositionOf } from './history-list';
import { watchCache, type CacheBatch } from './cache-strip';
import { stageNames } from './media-state';
import { processorDraws } from './processor-notice';
import { AT_START, moved, type StageMove } from './stage-clock.ts';
import { bind, here } from '../scope';

type Rate = { num: number; den: number };
type Loaded = {
  seq?: number;
  width: number;
  height: number;
  fps: number;
  rate: Rate;
  duration: number;
  pickable: Record<string, string>;
  /** What is locked: a click or a region on the frame passes it. */
  locked: string[];
  /** Its code layers: what a region that picks nothing on them is about. */
  codeLayers: string[];
  tracks: boolean;
  /** The media files it names, as compiled; null when they cannot all be told. */
  media: string[] | null;
  /** What draws, where that is the processor and no graphics card. */
  processor?: string | null;
};
/** core/preview-boxes.ts `PreviewBox`, as the engine answers it (engine/format/src/boxes.rs). */
type EngineBox = PreviewBox;
type Ask = { id: number; ask: object };
type Answer = { id: number; answer?: unknown; error?: string; viewpoint?: number };
/** The Studio's viewpoint as the renderer takes it (core/viewpoint.ts `EngineViewpoint`), with its number: none, the
 * composition's cameras film (#1769). */
export type StageViewpoint = { n: number; view: EngineViewpoint | null };
/** Values tuned by hand and not yet written, by element and prop (preview-stage.ts `Tuned`). */
type Tuned = Record<string, Record<string, unknown>>;
/** A tune as the renderer takes it: the values, and the load's source fetched with them, for a tune it cannot set in
 * the source it holds. */
type Tune = { over: Tuned | null; url: string; asWritten: boolean };
/** Where the whole frame is in the view, as shares of the view's width and height (a "view" message, the preview's
 * canvas: preview-view.ts), or null to fit it whole. */
type Placed = { x: number; y: number; width: number; height: number };
const makeStage = () =>
  gpuView<
    {
      load: string | null;
      t: number;
      plays: number;
      playing: boolean;
      held: boolean;
      request: number;
      follow: string[];
      asks: Ask[];
      realTime: boolean | null;
      blendModes: boolean;
      tune: Tune | null;
      volume: number | null;
      memory: number | null;
      view: Placed | null;
      resolution: number;
      still: boolean;
      cacheView: number[] | null;
      viewpoint: StageViewpoint | null;
    },
    {
      cached: CacheBatch;
      loaded: Loaded;
      error: { message: string; seq?: number };
      time: { t: number; plays?: number; boxes?: EngineBox[]; viewpoint?: number };
      ended: { plays?: number };
      shown: { request: number; t: number };
      answer: Answer;
      waiting: { waiting: boolean };
      tuned: { error?: string };
      viewpoint: { n: number };
      unplayable: { src: string; message: string; html: true; failed: true };
      playable: { src: string };
    }
  >('moga/stage', {
    props: [
      'load',
      't',
      'plays',
      'playing',
      'held',
      'request',
      'follow',
      'asks',
      'realTime',
      'blendModes',
      'tune',
      'volume',
      'memory',
      'view',
      'resolution',
      'still',
      'viewpoint',
      'cacheView',
    ],
    events: ['cached', 'loaded', 'error', 'time', 'ended', 'shown', 'answer', 'waiting', 'tuned', 'viewpoint', 'unplayable', 'playable'],
  });
let generation = 0;
/** Made the first time it is shown: only where the native preview runs (macOS), never on the web. */
let made: ReturnType<typeof makeStage> | null = null;
const Stage = (props: Parameters<ReturnType<typeof makeStage>>[0]) => (made ??= makeStage())(props);

/** What a page draws in the place the engine found on it. */
async function pageParts(layer: string, under: PageUnder | null, signal: AbortSignal) {
  if (!under) return null;
  const r = await fetch(`${base()}/api/pages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pages: [under.wanted], parts: under.area }),
    signal,
  });
  return inPage(layer, under, (await r.json()) as Said);
}

type Pick = { scene: string; layer: string };
type Msg = {
  type: string;
  /** a "pace" message's choice: real time, exact, or null for the composition's own */
  realTime?: boolean | null;
  /** a reference video, drawn as a composition of its own (/api/engine-source?reference=) */
  reference?: string;
  held?: boolean;
  /** the video a proxy was made of (`proxy-ready`) */
  src?: string;
  t?: number;
  to?: number;
  request?: number;
  seq?: number;
  composition?: string;
  tsx?: string;
  /** a Hub package and one of its items (`component:<tag>`, `composition:<name>`), played before it is imported */
  package?: string;
  item?: string;
  theme?: string;
  version?: string;
  branch?: string;
  /** the language to draw a composition's words in; none: as written */
  lang?: string;
  picks?: Pick[];
  x?: number;
  y?: number;
  hover?: boolean;
  region?: Box;
  path?: Outline;
  layers?: string[];
  /** a `parts`' */
  lane?: PageLane;
  /** a `pick`'s: the elements the Studio has picked, whose groups it answers (core/pick-under.ts `clicked`) */
  picked?: string[];
  layer?: string;
  hidden?: string[];
  /** a "solo" message's elements heard alone (none: the whole film's sound) */
  heard?: string[];
  max?: number;
  wants?: { id: string; attr: string }[];
  /** a load's or a `tune` message's values tuned and not yet written */
  tune?: Tuned | null;
  volume?: number;
  /** a load's resolution (preview-quality.ts `previewScale`) */
  previewScale?: number;
  motion?: MotionLevel;
  /** a "view" message's frame, in a viewport of the size given (studio/features/stage-page.ts `PreviewFrame`) */
  width?: number;
  height?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  /** a `poses` message's frames (core/viewpoint.ts pathFrames) */
  frames?: number[];
};

/** What `/api/engine-source` is asked for a load, as the engine page asks it (runtime/engine-stage.ts `source`): a
 * composition (in TSX, or converted), a reference video, or a Hub package's item, each at a version or on a branch when named. */
function sourceUrl(m: Msg): string {
  const what: Record<string, string> = m.reference
    ? { reference: m.reference }
    : m.package
      ? { package: m.package, item: m.item ?? '', ...(m.theme ? { theme: m.theme } : {}) }
      : m.tsx
        ? { tsx: m.tsx, ...(m.theme ? { theme: m.theme } : {}) }
        : { composition: m.composition ?? '', ...(m.theme ? { theme: m.theme } : {}) };
  const q = new URLSearchParams({
    ...what,
    ...(m.version !== undefined ? { version: m.version } : {}),
    ...(m.branch !== undefined ? { branch: m.branch } : {}),
    ...(m.lang && !m.package && !m.reference ? { lang: m.lang } : {}),
    ...(m.tune ? { tune: JSON.stringify(m.tune) } : {}),
  });
  return `${base()}/api/engine-source?${q}`;
}

/** The frame that holds `seconds` (runtime/engine-client.ts `frameOf`), and its start. */
const frameOf = (s: number, r: Rate) => Math.max(0, Math.floor((s * r.num) / r.den + 1e-6));
const secondsOf = (f: number, r: Rate) => (f * r.den) / r.num;

/** One engine stage, spoken to as a stage page is: `attach` gets what takes its messages (as a web view's ref takes
 * them, `postMessage` of a JSON string), `release` gets it back when the view goes, and each answer comes to `onMessage`
 * as the page's would. The preview's stage is one; the compare's versions and the Hub's preview are others, each with
 * a renderer of its own on the Studio's device. */
export function EngineView(props: {
  attach: (ref: WebViewRef) => void;
  release?: (ref: WebViewRef) => void;
  onMessage: (data: string) => void;
  testID?: string;
  /** the preview's viewpoint (viewpoint.tsx), read in the markup; the compare's and the Hub's stages have none */
  viewpoint?: () => StageViewpoint | null;
}) {
  const w = here();
  let strip: ReturnType<typeof watchCache> | undefined;
  const load = signal<string | null>(null);
  const t = signal(AT_START.t);
  const plays = signal(AT_START.plays);
  const playing = signal(AT_START.playing);
  /** `t` is where a pause took the film, as far as the Studio heard: the renderer holds the frame it drew last */
  const held = signal(false);
  const request = signal(0);
  const followIds = signal<string[]>([]);
  const asks = signal<Ask[]>([]);
  /** how it plays, as the person chose (preview-stage.ts `realTimeChoice`), or null for the composition's own */
  const realTime = signal<boolean | null>(null);
  /** a menu of blend modes opened (preview-stage.ts `choicesOpened`): the stage makes their shader before one is picked */
  const blendModes = signal(false);
  const tuned = signal<Tune | null>(null);
  /** the listening volume (volume.tsx), as preview-stage.ts tells it to each stage */
  const volume = signal<number | null>(null);
  /** where the frame is in the view (the preview's canvas), or null to fit it whole */
  const view = signal<Placed | null>(null);
  /** the preview's picked resolution, as a share of the composition's (preview-quality.ts) */
  const resolution = signal(1);
  /** its motion blur is off */
  const still = signal(false);
  /** the device's memory account in GiB (ops/memory.ts), which the preview's ledger shares with MOGA's other processes
   * on this computer (#2102): only a server on this computer answers for it, so a remote one leaves it unset */
  const memory = signal<number | null>(null);
  if (onThisComputer(server()))
    void rpc('memory', {}).then(
      (m) => memory.set(m.budget),
      // a server too old to answer: the preview keeps the engine's own budget, as with no Studio around it
      () => memory.set(null),
    );
  /** the last load, which a tune redraws with its values */
  let loaded: Msg | null = null;
  let seq: number | undefined;
  /** the version and branch the last load named, said again when it has loaded (as the engine page says what the
   * server answered: compare.tsx checks a version's side shows that version) */
  let pinned: { version?: string; branch?: string } = {};
  let clock = AT_START;
  /** Moves the film (stage-clock.ts), and tells the renderer. */
  const move = (m: StageMove) => {
    clock = moved(clock, m);
    t.set(clock.t);
    plays.set(clock.plays);
    playing.set(clock.playing);
  };
  let meta: Loaded | null = null;
  /** the asks out to pages for what they draw, by what each is for, until the next of its kind */
  const asked: Partial<Record<PageLane, AbortController>> = {};
  let follow: Pick[] = [];
  let solo: string[] = [];
  let hidden: string[] = [];
  const shownHere = (b: { frame: PreviewBox }) => (!solo.length || calledIn(solo, b.frame)) && !calledIn(hidden, b.frame);
  // in the window's scope, after an await too
  let closed = false;
  // Rust stamps events before frame.emit queues them. Check before changing the renderer's own state.
  const stale = (id?: number) => closed || (id !== undefined && id !== untracked(plays));
  const say = (m: object) => {
    if (!closed) w.run(() => props.onMessage(JSON.stringify(m)));
  };

  // requests of the renderer's protocol session, each answered once by its id
  let nextAsk = 0;
  const waiting = new Map<number, { ok: (v: Answer) => void; fail: (e: Error) => void }>();
  /** Asked, with the viewpoint the answer was measured from (the renderer's number; 0: none). */
  function askSeen<T>(req: object): Promise<{ answer: T; viewpoint: number }> {
    const id = ++nextAsk;
    return new Promise<{ answer: T; viewpoint: number }>((ok, fail) => {
      waiting.set(id, { ok: (a) => ok({ answer: a.answer as T, viewpoint: a.viewpoint ?? 0 }), fail });
      // read untracked: a request asked from an effect (preview-stage's solo) must not make that effect depend on the
      // queue, or each answer would run it again and ask again
      asks.set([...untracked(asks), { id, ask: req }]);
    });
  }
  function answered(a: Answer) {
    const w = waiting.get(a.id);
    waiting.delete(a.id);
    asks.set(untracked(asks).filter((x) => x.id > a.id));
    if (!w) return;
    if (a.error !== undefined) w.fail(new Error(a.error));
    else w.ok(a);
  }
  const ask = async <T,>(req: object): Promise<T> => (await askSeen<T>(req)).answer;

  const rate = () => meta?.rate ?? { num: 30, den: 1 };
  const at = (seconds: number) => ({
    frame: frameOf(seconds, rate()),
    rate: rate(),
  });
  const owners = () => meta?.pickable ?? {};
  const boxesAt = async (seconds: number, ids: string[]) =>
    meta && ids.length ? drawnBoxes(await ask<EngineBox[]>({ op: 'boxes', at: at(seconds), ids })) : [];
  /** The followed elements' boxes now, said with the viewpoint they were measured from. */
  const sayFollowed = async () => {
    const ids = follow.map((p) => p.layer);
    if (!meta || !ids.length) return say({ type: 'boxes', t: clock.now, boxes: [] });
    const got = await askSeen<EngineBox[]>({ op: 'boxes', at: at(clock.now), ids });
    say({ type: 'boxes', t: clock.now, boxes: followedBoxes(drawnBoxes(got.answer), follow), viewpoint: got.viewpoint });
  };
  /** Every pickable element drawn at `seconds`, with its group and box. */
  const drawnAt = async (seconds: number) =>
    (await boxesAt(seconds, Object.keys(owners()))).filter(shownHere).map(({ id, box }) => ({ element: id, scene: owners()[id]!, box }));
  const timesOf = (m: Msg) => (typeof m.t !== 'number' ? [clock.now] : typeof m.to === 'number' && m.to > m.t ? [m.t, m.to] : [m.t]);

  /** The messages the renderer answers through the protocol session, each in the engine page's words. */
  async function handle(m: Msg) {
    if (m.type === 'follow') {
      follow = Array.isArray(m.picks) ? m.picks.filter((p) => typeof p?.scene === 'string' && typeof p?.layer === 'string') : [];
      followIds.set(follow.map((p) => p.layer));
      return sayFollowed();
    }
    // the clips open now move to the proxy just made, or to the one chosen
    if (m.type === 'proxy-ready' || m.type === 'proxy-settings') {
      await ask({ op: 'proxies', ...(m.src ? { src: m.src } : {}) });
      return;
    }
    if (!meta) return;
    const { width, height } = meta;
    if (m.type === 'previewOriginal' && loaded?.reference) {
      await ask({ op: 'previewOriginal', src: loaded.reference, held: !!m.held });
      return;
    }
    if (m.type === 'solo') {
      solo = Array.isArray(m.layers) ? m.layers : m.layer ? [m.layer] : [];
      hidden = Array.isArray(m.hidden) ? m.hidden : [];
      // the renderer draws the frame again once it has answered
      await ask({ op: 'shown', solo, hidden, heard: Array.isArray(m.heard) ? m.heard : [] });
      return;
    }
    if (m.type === 'pick' && typeof m.x === 'number' && typeof m.y === 'number') {
      // what is drawn under the point, each with the elements holding it, as far as the Studio can pick them
      const hit = await ask<Under[]>({ op: 'hit', at: at(clock.now), x: m.x, y: m.y });
      const picked = await pickAnswer(
        hit,
        (id) => id in owners(),
        (ids) => boxesAt(clock.now, ids),
        owners(),
        m.picked ?? [],
        meta.locked,
        meta.codeLayers,
      );
      return say({ type: 'pick', hover: !!m.hover, seq: m.seq, ...picked });
    }
    if (m.type === 'point' && typeof m.x === 'number' && typeof m.y === 'number') {
      // where the scene under the point stands in the filming camera's space, by the hit a click picks by
      const hit = await ask<Under[]>({ op: 'hit', at: at(typeof m.t === 'number' ? m.t : clock.now), x: m.x, y: m.y });
      return say({ type: 'point', seq: m.seq, point: pointUnder(hit) });
    }
    if (m.type === 'hit' && m.region) {
      const r = m.region;
      const path = Array.isArray(m.path) ? m.path : null;
      // the whole box, outside the frame too: a region drawn on the canvas around it picks what lies there
      const frames: Drawn[][] = [];
      // a stretch: every frame of it
      if (typeof m.t === 'number' && typeof m.to === 'number' && m.to > m.t)
        for (let f = frameOf(m.t, rate()); f <= frameOf(m.to, rate()); f++) frames.push(await drawnAt(secondsOf(f, rate())));
      else frames.push(await drawnAt(typeof m.t === 'number' ? m.t : clock.now));
      return say({ type: 'hit', seq: m.seq, ...regionOf(frames, r, path, meta) });
    }
    if (m.type === 'parts' && m.region) {
      // what pages draw there, asked of the pages themselves through the page server (server/pages.ts): one may have a
      // long way to step to its frame, so the last ones asked are given up for these
      const lane = m.lane ?? 'pick';
      asked[lane]?.abort();
      const { signal } = (asked[lane] = new AbortController());
      const { x, y, w, h } = m.region;
      const t = at(typeof m.t === 'number' ? m.t : clock.now);
      const parts = await Promise.all(
        (m.layers ?? meta?.codeLayers ?? []).map(async (layer) => {
          try {
            return await pageParts(layer, await ask({ op: 'page', at: t, id: layer, area: [x, y, w, h] }), signal);
          } catch (e) {
            if (!signal.aborted) console.warn(`moga: html ${layer}: ${(e as Error).message}`);
            return null;
          }
        }),
      );
      return say({ type: 'parts', seq: m.seq, lane, parts });
    }
    if (m.type === 'values') {
      const wants = m.wants ?? [];
      const got = await ask<unknown[]>({
        op: 'values',
        at: at(typeof m.t === 'number' ? m.t : clock.now),
        wants,
      });
      return say({
        type: 'values',
        seq: m.seq,
        values: Object.fromEntries(wants.map(({ id, attr }, i) => [`${id}/${attr}`, got[i] ?? null])),
      });
    }
    if (m.type === 'poses' && Array.isArray(m.frames))
      // where each camera stands at the frames asked: their frustums and paths in a viewpoint (viewpoint.tsx)
      return say({ type: 'poses', seq: m.seq, poses: await ask({ op: 'cameraPoses', frames: m.frames }) });
    if (m.type === 'drawn')
      return say({
        type: 'drawn',
        seq: m.seq,
        drawn: await drawnAt(typeof m.t === 'number' ? m.t : clock.now),
      });
    if (m.type === 'near') {
      const times = timesOf(m);
      const frames = await Promise.all(times.map(drawnAt));
      const near = nearestOver(frames, m.layers ?? [], { w: width, h: height }, m.max);
      return say({
        type: 'near',
        seq: m.seq,
        near: near.map(({ frame, ...n }) => ({
          ...n,
          scene: frames[frame]!.find((d) => d.element === n.element)!.scene,
          ...(times.length > 1 ? { t: times[frame] } : {}),
        })),
      });
    }
  }

  // the stage's messages, taken as a web view's page takes them
  const ref = {
    postMessage(data: string) {
      let m: Msg;
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      if (closed) return;
      if (m.type === 'load') {
        seq = m.seq;
        // the film shown, changed, or another one
        const film = (of: Msg | null) => of && JSON.stringify([of.composition, of.tsx, of.reference, of.package, of.version, of.branch]);
        move({ type: 'load', same: film(m) === film(loaded) });
        loaded = m;
        pinned = {
          ...(m.version !== undefined ? { version: m.version } : {}),
          ...(m.branch !== undefined ? { branch: m.branch } : {}),
        };
        resolution.set(m.previewScale ?? 1);
        still.set(m.motion === 'off');
        // its number first: each load is answered, the same source again too
        strip?.close();
        strip = undefined;
        const composition = m.composition ?? (m.tsx && compositionOf(m.tsx));
        if (props.viewpoint && composition && !m.reference && !m.package && !m.version && !m.branch) {
          const project = base.of(w)();
          const id = ++generation;
          cacheStrip.of(w).set(null);
          const active = () => !w.closed && project === base.of(w)();
          strip = watchCache(
            id,
            (names, signal) => (active() ? rpc('cached_frames', { names }, w, signal) : Promise.resolve([])),
            (value) => {
              if (active()) cacheStrip.of(w).set(value ? { project, composition, value } : null);
            },
            w,
          );
        }
        load.set(`${strip ? `strip-${generation}:${m.seq ?? 0}` : (m.seq ?? 0)} ${sourceUrl(m)}`);
      } else if (m.type === 'frame') {
        move({ type: 'frame', t: m.t });
        held.set(m.held === true);
        if (m.request !== undefined) request.set(m.request);
      } else if (m.type === 'play') {
        move({ type: 'play', t: m.t });
        held.set(false);
      } else if (m.type === 'tune') {
        // a version is drawn as it was written, never tuned (as the engine page draws it)
        if (!loaded || loaded.version !== undefined) return;
        const over = m.tune ?? null;
        loaded = { ...loaded, tune: over };
        // a new object each time: the same values again are drawn again too
        tuned.set({ over, url: sourceUrl(loaded), asWritten: !!loaded.tsx });
      } else if (m.type === 'volume') {
        if (typeof m.volume === 'number') volume.set(m.volume);
      } else if (m.type === 'view') {
        const { x = 0, y = 0, width = 0, height = 0, viewportWidth: vw = 0, viewportHeight: vh = 0 } = m;
        view.set(width > 0 && height > 0 && vw > 0 && vh > 0 ? { x: x / vw, y: y / vh, width: width / vw, height: height / vh } : null);
      } else if (m.type === 'pace') {
        realTime.set(typeof m.realTime === 'boolean' ? m.realTime : null);
      } else if (m.type === 'blend-modes') {
        blendModes.set(true);
      } else if (m.type === 'pause') {
        move({ type: 'pause' });
        say({ type: 'time', t: clock.now });
      } else {
        handle(m).catch((err: unknown) =>
          say({
            type: 'error',
            message: String((err as Error)?.message ?? err),
          }),
        );
      }
    },
  } as unknown as WebViewRef;
  props.attach(ref);
  // a page says hello once it runs; the renderer is there as soon as the view is
  queueMicrotask(() => say({ type: 'hello', engine: true }));
  cleanup(() =>
    w.run(() => {
      closed = true;
      strip?.close();
      props.release?.(ref);
      for (const [, p] of waiting) p.fail(new Error('stage closed'));
      waiting.clear();
    }),
  );
  return (
    <Stage
      load={load()}
      t={t()}
      plays={plays()}
      playing={playing()}
      held={held()}
      request={request()}
      follow={followIds()}
      asks={asks()}
      realTime={realTime()}
      blendModes={blendModes()}
      tune={tuned()}
      volume={volume()}
      memory={memory()}
      view={view()}
      resolution={resolution()}
      still={still()}
      cacheView={props.viewpoint ? [viewFrom(), shownLength()] : null}
      viewpoint={props.viewpoint?.() ?? null}
      onCached={bind((batch: CacheBatch) => strip?.sample(batch))}
      onLoaded={bind(async (d: Loaded) => {
        if (closed || (d.seq !== undefined && d.seq !== (seq ?? 0))) return;
        meta = d;
        stageNames(d.media ?? null);
        if (d.processor) processorDraws(d.processor);
        say({
          type: 'loaded',
          engine: true,
          seq,
          ...pinned,
          componentTags: [],
          width: d.width,
          height: d.height,
          fps: d.fps,
          duration: d.duration,
          tracks: d.tracks,
        });
        // loaded again (a change written: a drag let go, an edit): the followed elements' boxes as the new source draws
        // them, so their outlines and the transform box move with them, onto the canvas around the frame too; a frame
        // drawn after it asks no answer (`frame` without `request`), so nothing else would tell
        if (follow.length) await sayFollowed();
      })}
      onError={bind((d: { message: string; seq?: number }) => {
        if (d.seq !== undefined && d.seq !== (seq ?? 0)) return;
        move({ type: 'pause' });
        say({ type: 'error', seq, message: d.message });
      })}
      onShown={bind(async (d: { request: number; t: number }) => {
        if (follow.length) await sayFollowed();
        say({ type: 'shown', ...d });
      })}
      onTime={bind((d: { t: number; plays?: number; boxes?: EngineBox[]; viewpoint?: number }) => {
        if (stale(d.plays) || !clock.playing) return;
        move({ type: 'time', t: d.t });
        say(
          d.boxes && follow.length
            ? { type: 'time', t: d.t, boxes: followedBoxes(drawnBoxes(d.boxes), follow), viewpoint: d.viewpoint ?? 0 }
            : { type: 'time', t: d.t },
        );
      })}
      onAnswer={bind(answered)}
      onTuned={bind(async (d: { error?: string }) => {
        if (d.error !== undefined) return say({ type: 'error', message: d.error });
        // drawn with values held and not yet written (a drag): the followed elements' outlines move with them
        if (follow.length) await sayFollowed();
      })}
      onViewpoint={bind(async () => {
        // drawn from another viewpoint (#1769): the followed elements' boxes as seen from it
        if (follow.length) await sayFollowed();
      })}
      onWaiting={bind((d: { waiting: boolean }) => say({ type: 'waiting', waiting: d.waiting }))}
      // an <Html> page the page server could not draw, or the page server itself: told as the engine page tells it
      onUnplayable={bind((d: { src: string; message: string; html: true; failed: true }) => say({ type: 'unplayable', ...d }))}
      onPlayable={bind((d: { src: string }) => say({ type: 'playable', src: d.src }))}
      onEnded={bind((d: { plays?: number }) => {
        if (stale(d?.plays)) return;
        move({ type: 'ended', duration: meta?.duration });
        say({ type: 'ended' });
      })}
      class="absolute inset-0"
      testID={props.testID}
    />
  );
}
