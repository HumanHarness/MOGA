import type { Download, FetchedMedia, PendingMedia } from '../core/library.ts';
import type { DownloadResult } from '../core/download-rpc.ts';
// The app has no private API: it calls MOGA's operations over HTTP (`moga serve`), the same ones the CLI and MCP run.
import type { FrameTime, FrameTimes, TimeStretch, VisibleFrame, VisibleStretch, TimelineOverview, TimelineReply } from '../core/timeline-rpc.ts';
import type { Accepted, Basis, RolledBack } from '../core/change-review.ts';
import type { Reply, RpcInput, RpcName, RpcResults } from '../core/operation-rpc.ts';
import type { NotedJob } from '../core/render-rpc.ts';
import type { BrowserSignIn, HubUser, SignIn } from '../core/account-rpc.ts';
import type { ExportedBundle } from '../core/export-rpc.ts';
import type { ImportedItem } from '../core/composition-rpc.ts';
import type { OpenedRef } from '../core/frame-rpc.ts';
import type { SaidHit } from '../core/element-search.ts';
import type { Doc } from '../core/types.ts';
import { operationBody, requestOperation } from './operation-client.ts';
import { afterOp } from './query';
import { platform, signal, Storage } from 'nsh';
import { shellInfo } from 'nsh/updater';
import { note, noteError } from './log';
import { here, retainForSave, scoped, scopedComputed, type Win } from './scope';
import { coded } from '../core/error-code.ts';
import { SERVE_KEY } from '../core/serve-info.ts';
import { outPath, urlPath } from './file-url';
import { enginePage, IN_APP_ORIGIN, inApp, inAppFetch } from './in-app';
export { inApp, inAppStage, viewable } from './in-app';

// On trymoga.app MOGA runs in the page itself (web/src/boot.ts sets mogaInPage on the page; NSH runs the app in a frame
// of it) and answers on the page's own origin. Opened from `moga serve` in a browser (the page it sends sets
// mogaServed), the MOGA that served the page answers there too, on whatever port it listens.
type Page = { mogaInPage?: boolean; mogaServed?: boolean; location?: { origin: string; pathname?: string }; top?: Page | null };
const page = ((globalThis as Page).top ?? globalThis) as Page;
export const WEB = !!page.mogaInPage;
/** Opened from `moga serve` (the npm package, no desktop app around it). */
export const SERVED = !!page.mogaServed;
/** The key the page was opened with (server/serve-key.ts). */
const key = page.mogaServed ? (SERVE_KEY.exec(page.location!.pathname ?? '')?.[0] ?? '') : '';
export const DEFAULT_SERVER = WEB || page.mogaServed ? page.location!.origin + key : 'http://127.0.0.1:8790';
/** The released desktop app: it carries MOGA, and finds or starts the one that runs here (features/engine.ts). A
 * development run has no version. */
export const RELEASED = !WEB && !!shellInfo()?.version && platform.os !== 'ios' && platform.os !== 'android';
/** Where nothing ever answers: the released app asks no MOGA before it has found the one to work with. */
const NOWHERE = 'http://127.0.0.1:0';
// the app's frame is not one the page's service worker answers for, so its requests go out through the page; one the
// service worker no longer answers for (it lost the page) would reach the web Worker instead, a billed request that can
// only fail: MOGA's own surface is refused here, before it leaves, and the page says to reload
const NOT_RUNNING = 'MOGA is not running in this tab: reload the page';
export const lostWorker = () => WEB && !(page as { navigator?: { serviceWorker?: { controller?: unknown } } }).navigator?.serviceWorker?.controller;
const OWN = /^(?:\/p\/[^/]+)?\/api\//;
if (WEB)
  (globalThis as { fetch: typeof fetch }).fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (lostWorker() && url.startsWith(page.location!.origin) && OWN.test(new URL(url).pathname))
      return Promise.reject(coded('web/worker_lost', {}, NOT_RUNNING));
    return (page as unknown as { fetch: typeof fetch }).fetch(input, init);
  };
// the phone app: MOGA runs inside it (in-app.ts), answering IN_APP_ORIGIN; every other request goes out as before
(globalThis as { fetch: typeof fetch }).fetch = inAppFetch(globalThis.fetch.bind(globalThis));
export const server = signal(inApp() ? IN_APP_ORIGIN : RELEASED ? NOWHERE : DEFAULT_SERVER);
if (!WEB && !page.mogaServed)
  void Storage.getItem('moga.server').then((v) => {
    if (inApp()) server.set(IN_APP_ORIGIN);
    else if (v) server.set(v);
  });
// set by Storage `moga.engine-page` after the first read (tests, a local build of the engine page)
void Storage.getItem('moga.engine-page').then(() => enginePage() && server.set(IN_APP_ORIGIN));
/** The project this window works on: the server serves each at /p/<id>; empty is the one it started with. */
export const projectId = scoped('');
/** Where this window's project is served: every call, page and media file of the project goes here. */
export const base = scopedComputed(() => (projectId() ? `${server()}/p/${projectId()}` : server()));
/** Tests whether work started here still belongs to the project shown in this window. */
export function stillInProject(w: Win = here()) {
  const at = base.of(w)();
  return () => !w.closed && base.of(w)() === at;
}
/** A file of the project (media/…, library/…, a path an operation returned) at its URL. */
export const fileUrl = (p: string) => `${base()}/${urlPath(p)}`;
/** A rendered file (out/…) at its URL: the server hands out/ out at /files/. */
export const outUrl = (p: string) => `${base()}/${outPath(p)}`;

/** Told every operation's failure, with the window it was asked from (read-only.ts: a project this device only views
 * says so once, whoever asked). */
export const opFailed: { hear?: (e: Error, s: Win) => void } = {};
/** Told every operation that succeeded, with the window it was asked from (timeline-say.ts says the timeline's edits). */
export const opDone: { hear?: (name: string, s: Win) => void } = {};

/** Told when a window reads the project it opens (the preview's monitor view reads the project's colour views). */
export const projectRead: { hear?: (s: Win) => void } = {};

/** Open the original film even when the names of its newly independent definitions sort before it. `separated`: the
 * definitions were given files of their own here, so the compositions' files changed. */
export async function projectForOpen(s: Win, current = stillInProject(s)) {
  let info = await rpc('info', {}, s);
  if (current()) projectRead.hear?.(s);
  const separated = !!info.needsCompositionFiles && current();
  if (separated) {
    await rpc('separate_compositions', {}, s);
    if (current()) info = await rpc('info', {}, s);
  }
  const nested = new Set(info.compositions.flatMap((c) => c.nests ?? []));
  const first = info.compositions.find((c) => c.name === info.openingComposition) ?? info.compositions.find((c) => !nested.has(c.name)) ?? info.compositions[0];
  return { info, first, separated };
}

/** Runs an operation on the project of scope `s` (the window it is asked from: pass the scope taken before an await). */
export async function op<T>(name: string, input: object = {}, s: Win = here(), signal?: AbortSignal): Promise<T> {
  // Some guarded edits (graph positions, the timeline) bypass the tab's queue.
  const release = !s.closed && name !== 'read_tsx' && 'ifOrigin' in input ? retainForSave(s) : undefined;
  let written = false;
  try {
    const { result, confirmed } = await observeOp<T>(name, s, signal, (at) =>
      fetch(`${at}/api/ops/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(operationBody(name, input)),
        signal,
      }),
    );
    written = confirmed;
    return result;
  } catch (error) {
    // A pre-guard Host sees none of the required fields inside tsxEdit.
    if (
      release &&
      error instanceof Error &&
      error.message.startsWith('invalid input for ' + name + ':') &&
      /must have required property '(path|composition)'/.test(error.message)
    )
      Object.assign(error, { code: 'tsx/identity', args: {} });
    throw error;
  } finally {
    release?.(written);
  }
}

export function rpc(name: 'fetch_media', input: RpcInput<'fetch_media'> & { list: true }, s?: Win, signal?: AbortSignal): Promise<PendingMedia[]>;
export function rpc(name: 'fetch_media', input: RpcInput<'fetch_media'> & { list?: false }, s?: Win, signal?: AbortSignal): Promise<FetchedMedia[]>;
export function rpc(name: 'downloads', input: { cancel?: undefined }, s?: Win, signal?: AbortSignal): Promise<Download[]>;
export function rpc<Id extends string>(name: 'downloads', input: { cancel: Id }, s?: Win, signal?: AbortSignal): Promise<DownloadResult<Id>>;
export function rpc<Q extends RpcInput<'timeline'>>(
  name: 'timeline',
  input: Q & Record<Exclude<keyof Q, keyof RpcInput<'timeline'>>, never>,
  s?: Win,
  signal?: AbortSignal,
): Promise<TimelineReply<Q>>;
export function rpc(name: 'review_change', input: RpcInput<'review_change'> & { decision: 'accept' }, s?: Win, signal?: AbortSignal): Promise<Accepted>;
export function rpc(name: 'review_change', input: RpcInput<'review_change'> & { decision: 'rollback' }, s?: Win, signal?: AbortSignal): Promise<RolledBack>;
export function rpc(name: 'elements_at', input: RpcInput<'elements_at'> & FrameTime, s?: Win, signal?: AbortSignal): Promise<VisibleFrame>;
export function rpc(name: 'elements_at', input: RpcInput<'elements_at'> & FrameTimes, s?: Win, signal?: AbortSignal): Promise<VisibleFrame[]>;
export function rpc(name: 'elements_at', input: RpcInput<'elements_at'> & TimeStretch, s?: Win, signal?: AbortSignal): Promise<VisibleStretch>;
export function rpc(name: 'render', input: RpcInput<'render'> & { background: true }, s?: Win, signal?: AbortSignal): Promise<NotedJob>;
export function rpc(name: 'jobs', input: RpcInput<'jobs'> & { job: string }, s?: Win, signal?: AbortSignal): Promise<NotedJob>;
export function rpc(name: 'pin', input: RpcInput<'pin'> & { release: true }, s?: Win, signal?: AbortSignal): Promise<{ released: boolean }>;
export function rpc(name: 'pin', input: RpcInput<'pin'> & { release?: false }, s?: Win, signal?: AbortSignal): Promise<{ pin: string }>;
export function rpc(name: 'hub_sign_in', input: RpcInput<'hub_sign_in'> & { redirect_uri: string }, s?: Win, signal?: AbortSignal): Promise<BrowserSignIn>;
export function rpc(
  name: 'hub_sign_in',
  input: RpcInput<'hub_sign_in'> & { redirect_uri?: never; wait: true },
  s?: Win,
  signal?: AbortSignal,
): Promise<{ user: HubUser }>;
export function rpc(
  name: 'hub_sign_in',
  input: RpcInput<'hub_sign_in'> & { redirect_uri?: never; wait?: false },
  s?: Win,
  signal?: AbortSignal,
): Promise<SignIn>;
export function rpc(
  name: 'export_item',
  input: RpcInput<'export_item'> & { kind: 'composition' | 'asset' },
  s?: Win,
  signal?: AbortSignal,
): Promise<ExportedBundle>;
export function rpc(name: 'get_composition', input: { name: string; element?: undefined }, s?: Win, signal?: AbortSignal): Promise<Doc>;
export function rpc(
  name: 'import_item',
  input: RpcInput<'import_item'> & { kind: 'composition' | 'asset' },
  s?: Win,
  signal?: AbortSignal,
): Promise<ImportedItem>;
export function rpc(name: 'lookup', input: { ref: string }, s?: Win, signal?: AbortSignal): Promise<OpenedRef>;
export function rpc(name: 'search', input: { kind: 'said'; q: string; limit?: number }, s?: Win, signal?: AbortSignal): Promise<SaidHit[]>;
export function rpc<N extends RpcName>(name: N, input: RpcInput<N>, s?: Win, signal?: AbortSignal): Promise<RpcResults[N]>;
export function rpc<N extends RpcName>(name: N, input: RpcInput<N>, s: Win = here(), signal?: AbortSignal): Promise<RpcResults[N]> {
  const body: unknown = input;
  if (body && typeof body === 'object' && 'ifOrigin' in body) return op<RpcResults[N]>(name, body, s, signal);
  return observeOp<RpcResults[N]>(name, s, signal, (at) => requestOperation(at, name, input, signal)).then(({ result }) => result);
}

/** A failed answer as an error: its message, its reference in the log, and its code and values when it has them
 * (core/error-code.ts), which features/error-words.ts says in the Studio's language. */
const failure = (b: Extract<Reply<unknown>, { ok: false }>) =>
  Object.assign(new Error(b.error), b.ref ? { ref: b.ref } : {}, b.code ? { code: b.code, args: b.args ?? {} } : {});

export const localStatus: { refresh?: (at: string) => void } = {};

export function unconfirmed(at: string, name: string, ms: number, ref?: string) {
  note('warn', `studio.op.${name}`, { ok: false, ms, ref, data: { applied: true, saved: false } });
  if (name !== 'cloud_sync_status') localStatus.refresh?.(at);
}

function appliedResult<T>(body: Reply<T>, at: string, name: string, ms: number): T {
  if (body.ok) return body.result;
  if (!('applied' in body) || body.applied !== true) throw failure(body);
  unconfirmed(at, name, ms, body.ref);
  return body.result;
}

async function observeOp<T>(
  name: string,
  s: Win,
  signal: AbortSignal | undefined,
  request: (at: string) => Promise<{ json(): Promise<Reply<T>> }>,
): Promise<{ result: T; confirmed: boolean }> {
  const t0 = Date.now();
  const at = base.of(s)();
  try {
    const body = await (await request(at)).json();
    // The edit already took effect. Keep its result and let cloud_sync_status report local storage.
    const result = appliedResult(body, at, name, Date.now() - t0);
    // the export carries the Studio's own log: it would only repeat itself
    if (body.ok && name !== 'export_logs') note('debug', `studio.op.${name}`, { ok: true, ms: Date.now() - t0 });
    afterOp(name);
    if (!s.closed) opDone.hear?.(name, s);
    return { result, confirmed: body.ok };
  } catch (e) {
    // MOGA logged its own failure (the error has its reference); the Studio notes that it met it, and a request that
    // never reached MOGA (the server is down, the network failed) gets a reference here
    // one the caller dropped on purpose is no failure
    if (!signal?.aborted) noteError(`studio.op.${name}`, e, { ms: Date.now() - t0 });
    if (e instanceof Error && !s.closed && base.of(s)() === at) opFailed.hear?.(e, s);
    throw e;
  }
}

/** An operation run in a project by its id, whichever project this window is in (a Home card's cover). Its failure
 * is the caller's to note. */
export const rpcIn = <N extends RpcName>(id: string, name: N, input: RpcInput<N> & object, signal?: AbortSignal) =>
  rpcAt(`${server()}/p/${id}`, name, input, signal);

/** Runs an operation where a project is served (`base`, taken while a window showed it). */
export async function rpcAt<N extends RpcName>(at: string, name: N, input: RpcInput<N> & object, signal?: AbortSignal): Promise<RpcResults[N]> {
  const t0 = Date.now();
  const body = await (await requestOperation(at, name, operationBody(name, input) as RpcInput<N>, signal)).json();
  return appliedResult(body, at, name, Date.now() - t0);
}

// ---- what the operations return (see ops/registry.ts)
export type Region = { x: number; y: number; w: number; h: number };
export type { Scope, Example } from '../core/timeline-rpc.ts';
/** Older timelines can also name the composition that held the note's element. */
export type Note = TimelineOverview['notes'][number] & { scene?: string };
/** Who wrote a note or a reply (core/types.ts Who). */
export type Who = { kind: 'person' | 'agent'; user?: { id: string; name: string }; device?: { id: string; name: string }; client?: string; chat?: string };
export type { Origin } from '../core/types.ts';
export type Timeline = Omit<TimelineOverview, 'compositions' | 'tracks' | 'notes'> & {
  compositions?: TimelineOverview['compositions'];
  /** Captured by refresh when this window asked for rowParams. */
  paramsVersion?: string;
  paramsRequest?: number;
  notes: Note[];
  scenes: Omit<TimelineOverview['compositions'][number], 'parent'>[];
  tracks: (Omit<TimelineOverview['tracks'][number], 'parts'> & {
    parts: { sound?: boolean; parent?: string; scene: string; layer: string; name?: string; start: number; end: number }[];
  })[];
};
/**
 * The timeline as the panels read it: a row for each composition nested directly in this one (or one row for the
 * composition itself when it nests none), and each part with the row it is in. The timeline rebuild around nested
 * compositions replaces this with the answer itself.
 */
export function timelineOf(t: TimelineOverview): Timeline {
  const { compositions, tracks, ...rest } = t;
  const rows = compositions.filter((g) => g.parent === '');
  const top = new Map<string, string>(rows.map((g) => [g.id, g.id]));
  // an element deeper down sits in the row of its outermost nested composition
  for (let k = 0; k < compositions.length; k++)
    for (const g of compositions) if (!top.has(g.id) && g.parent && top.has(g.parent)) top.set(g.id, top.get(g.parent)!);
  return {
    ...rest,
    compositions,
    scenes: rows.length
      ? rows.map(({ id, start, end, transition, label, icon }) => ({ id, start, end, transition, label, icon }))
      : [{ id: '', start: 0, end: t.duration, transition: 'cut' }],
    tracks: tracks.map((x) => ({
      ...x,
      parts: x.parts.map((p) => ({
        ...(p.sound ? { sound: true } : {}),
        parent: p.in,
        scene: top.get(p.in) ?? '',
        layer: p.element,
        ...(p.name !== undefined ? { name: p.name } : {}),
        start: p.start,
        end: p.end,
      })),
    })),
  };
}
export type { ProjectInfo as Info, ShareView } from '../core/project-info.ts';
export type Media = RpcResults['list_media'][number];
export type Reference = RpcResults['list_references'][number];
/** A product codebase linked to the project (list_codebases). */
export type Codebase = RpcResults['list_codebases'][number];
export type Template = RpcResults['list_templates'][number];
import type { Message } from '../core/chat-rpc.ts';
export type {
  AgentModel,
  Chat,
  ChatSummary,
  ContextSource,
  ContextUsage,
  Engine,
  EngineId,
  Lint,
  Message,
  ModelGroup,
  ModelLimit,
  Pick,
  Question,
  Quote,
  Skill,
  ToolCall,
} from '../core/chat-rpc.ts';
export type { Ref } from '../core/chat-ref.ts';
/** Whether a conversation's agent is still at work: a reply coming, or a message sent meanwhile not yet answered. */
export const working = (c: { messages: Message[] }) => c.messages.some((m) => m.status === 'running' || m.later === 'pending' || m.later === 'queued');
/** The run of versions a tab in compare mode steps through one edit at a time (an agent's turn): features/compare-edits.tsx. */
export type Turn = { from: string; to: string; title: string };
/** A tab's compare mode (store.ts Tab): the change it shows before and after (from..to), what it is shown on, and the
 * turn it is a step of. `against`: the tab's own element or composition as it is now against version `from` (the
 * history popover's diff), not a change. */
export type CompareView = {
  grid?: { id: string; title: string; composition?: string; branch?: string }[];
  from: string;
  to: string;
  title: string;
  composition?: string;
  asset?: string;
  chat?: boolean;
  turn?: Turn;
  against?: boolean;
};
/** One change in the version history (op history). */
export type { ListedCommit as Commit } from '../core/history.ts';
export type FieldChange = { path: string; before?: unknown; after?: unknown };
export type { Batch, Changes, FeedbackLink, Place, Unit, Basis } from '../core/change-review.ts';
/** One change an agent made for a piece of feedback, and what the person made of it. */
export type Attempt = {
  at: string;
  outcome: 'accepted' | 'rolled_back';
  from: string;
  to: string;
  commits: string[];
  message: string;
  units: { id: string; fields: FieldChange[] }[];
  why?: string;
  clip?: string;
  /** The change that fixed it: the last kept one when the person marked the feedback resolved. */
  fixed?: boolean;
};
/** A ref in full (lookup): its brief, and what it holds. */
export type RefDetail = Omit<Basis, 'units' | 'commits'> & { detail: Record<string, unknown> | undefined };
export type Diff = { from: string; to: string; files: { path: string; status: 'added' | 'removed' | 'changed'; changes: FieldChange[] }[] };

export type ProjectEntry = RpcResults['list_projects'][number];
