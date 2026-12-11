import type { Download, FetchedMedia, PendingMedia } from '../core/library.ts';
import type { DownloadResult } from '../core/download-rpc.ts';
// The app has no private API: it calls MOGA's operations over HTTP (`moga serve`), the same ones the CLI and MCP run.
import type { FrameTime, FrameTimes, TimeStretch, VisibleFrame, VisibleStretch, TimelineOverview, TimelineReply } from '../core/timeline-rpc.ts';
import type { Accepted, Basis, RolledBack } from '../core/change-review.ts';
import type { Reply, RpcInput, RpcName, RpcResults } from '../core/operation-rpc.ts';
import type { NotedJob } from '../core/render-rpc.ts';
import type { BrowserSignIn, HubUser, SignIn } from '../core/account-rpc.ts';
import type { ComponentDetail, ExportedBundle } from '../core/export-rpc.ts';
import type { ImportedItem } from '../core/composition-rpc.ts';
import type { OpenedRef } from '../core/frame-rpc.ts';
import type { Doc } from '../core/types.ts';
import { requestOperation } from './operation-client.ts';
import { afterOp } from './query';
import { signal, Storage } from 'nsh';
import { note, noteError } from './log';
import { here, scoped, scopedComputed, type Win } from './scope';
import { outPath, urlPath } from './file-url';
import { enginePage, IN_APP_ORIGIN, inApp, inAppFetch } from './in-app';
export { inApp, inAppStage, viewable } from './in-app';

// On trymoga.app MOGA runs in the page itself (web/src/boot.ts sets mogaInPage on the page; NSH runs the app in a frame
// of it) and answers on the page's own origin. Opened from `moga serve` in a browser (the page it sends sets
// mogaServed), the MOGA that served the page answers there too, on whatever port it listens.
type Page = { mogaInPage?: boolean; mogaServed?: boolean; location?: { origin: string }; top?: Page | null };
const page = ((globalThis as Page).top ?? globalThis) as Page;
export const WEB = !!page.mogaInPage;
/** Whether the preview bakes its seconds (bake-preview.ts): the desktop always, the web version where the browser
 * encodes video (WebCodecs; ops/registry/bake.ts bakes there in the tab). */
export const BAKES = !WEB || typeof VideoEncoder !== 'undefined';
/** Opened from `moga serve` (the npm package, no desktop app around it). */
export const SERVED = !!page.mogaServed;
export const DEFAULT_SERVER = WEB || page.mogaServed ? page.location!.origin : 'http://127.0.0.1:8790';
// the app's frame is not one the page's service worker answers for, so its requests go out through the page; one the
// service worker no longer answers for (it lost the page) would reach the web Worker instead, a billed request that can
// only fail: MOGA's own surface is refused here, before it leaves, and the page says to reload
const NOT_RUNNING = 'MOGA is not running in this tab: reload the page';
export const lostWorker = () => WEB && !(page as { navigator?: { serviceWorker?: { controller?: unknown } } }).navigator?.serviceWorker?.controller;
const OWN = /^(?:\/p\/[^/]+)?\/api\//;
if (WEB)
  (globalThis as { fetch: typeof fetch }).fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (lostWorker() && url.startsWith(page.location!.origin) && OWN.test(new URL(url).pathname)) return Promise.reject(new Error(NOT_RUNNING));
    return (page as unknown as { fetch: typeof fetch }).fetch(input, init);
  };
// the phone app: MOGA runs inside it (in-app.ts), answering IN_APP_ORIGIN; every other request goes out as before
(globalThis as { fetch: typeof fetch }).fetch = inAppFetch(globalThis.fetch.bind(globalThis));
export const server = signal(inApp() ? IN_APP_ORIGIN : DEFAULT_SERVER);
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

/** Open the original film even when the names of its newly independent definitions sort before it. */
export async function projectForOpen(s: Win, current = stillInProject(s)) {
  let info = await rpc('info', {}, s);
  if (info.needsCompositionFiles && current()) {
    await op('separate_compositions', {}, s);
    if (current()) info = await rpc('info', {}, s);
  }
  const nested = new Set(info.compositions.flatMap((c) => c.nests ?? []));
  const first = info.compositions.find((c) => c.name === info.openingComposition) ?? info.compositions.find((c) => !nested.has(c.name)) ?? info.compositions[0];
  return { info, first };
}

/** Runs an operation on the project of scope `s` (the window it is asked from: pass the scope taken before an await). */
export async function op<T>(name: string, input: object = {}, s: Win = here(), signal?: AbortSignal): Promise<T> {
  return observeOp<T>(name, s, signal, (at) =>
    fetch(`${at}/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal }),
  );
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
export function rpc(name: 'list_components', input: { tag: string }, s?: Win, signal?: AbortSignal): Promise<ComponentDetail>;
export function rpc(name: 'get_composition', input: { name: string; element?: undefined }, s?: Win, signal?: AbortSignal): Promise<Doc>;
export function rpc(
  name: 'import_item',
  input: RpcInput<'import_item'> & { kind: 'composition' | 'asset' },
  s?: Win,
  signal?: AbortSignal,
): Promise<ImportedItem>;
export function rpc(name: 'lookup', input: { ref: string }, s?: Win, signal?: AbortSignal): Promise<OpenedRef>;
export function rpc<N extends RpcName>(name: N, input: RpcInput<N>, s?: Win, signal?: AbortSignal): Promise<RpcResults[N]>;
export function rpc<N extends RpcName>(name: N, input: RpcInput<N>, s: Win = here(), signal?: AbortSignal): Promise<RpcResults[N]> {
  return observeOp<RpcResults[N]>(name, s, signal, (at) => requestOperation(at, name, input, signal));
}

async function observeOp<T>(
  name: string,
  s: Win,
  signal: AbortSignal | undefined,
  request: (at: string) => Promise<{ json(): Promise<Reply<T>> }>,
): Promise<T> {
  const t0 = Date.now();
  const at = base.of(s)();
  try {
    const body = await (await request(at)).json();
    if (!body.ok) throw Object.assign(new Error(body.error), body.ref ? { ref: body.ref } : {});
    // the export carries the Studio's own log: it would only repeat itself
    if (name !== 'export_logs') note('debug', `studio.op.${name}`, { ok: true, ms: Date.now() - t0 });
    afterOp(name);
    return body.result;
  } catch (e) {
    // MOGA logged its own failure (the error has its reference); the Studio notes that it met it, and a request that
    // never reached MOGA (the server is down, the network failed) gets a reference here
    // one the caller dropped on purpose is no failure
    if (!signal?.aborted) noteError(`studio.op.${name}`, e, { ms: Date.now() - t0 });
    if (e instanceof Error && !s.closed && base.of(s)() === at) opFailed.hear?.(e, s);
    throw e;
  }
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
export type Site = RpcResults['list_sites'][number];
export type Template = RpcResults['list_templates'][number];
export type Lint = {
  errors: number;
  warnings: number;
  reviews?: number;
  issues: { rule: string; severity: string; message: string; scene?: string; layer?: string }[];
};
import type { Ref } from '../core/chat-ref.ts';
export type { Ref } from '../core/chat-ref.ts';
export type Quote =
  | { kind: 'message'; message: string; excerpt?: string }
  | { kind: 'moment'; composition: string; t: number; to?: number; region?: Region; layers?: string[]; track?: string }
  | { kind: 'example'; id: string }
  /** composition '' with on: a comment on another library item (kind:name). */
  | { kind: 'note'; composition: string; on?: string; id: string };
/** A tool the agent called; `at` is how much of the reply's text came before it, so a chat shows text and tools in
 * the order they happened. */
export type ToolCall = { name: string; input?: unknown; ok?: boolean; at?: number };
/** Something the agent asks the person (agent/turn.ts): 2 to 4 options, one picked or (multiSelect) several. */
export type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
export type Message = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: string;
  refs?: Ref[];
  quotes?: Quote[];
  skill?: string;
  engine?: string;
  model?: string;
  provider?: string;
  tools?: ToolCall[];
  /** What the model thought, each at the length of the text and the number of tools that came before it. */
  thinking?: { text: string; at: number; tools: number }[];
  /** Once done: tokens in and out, how long the reply took (ms), and what it cost in US dollars (`price`: at the
   * official prices, as the usage page estimates it). */
  usage?: { input?: number; output?: number; ms?: number; cost?: number; costSource?: 'reported' | 'price' };
  /** How much of the conversation the model read on the reply's latest request, and its window when the engine says. */
  context?: { tokens: number; window?: number };
  /** What the agent asked before doing something the person's settings do not allow by themselves; `allow` once answered.
   * With questions, what it asked the person before going on, and their answers (question → picks or their words). */
  asks?: { id: string; tool: string; title?: string; allow?: boolean; questions?: Question[]; answers?: Record<string, string> }[];
  status?: 'running' | 'done' | 'error';
  error?: string;
  /** The error was the model's service refusing for now (rate limited, quota used up): said plainly above the error. */
  limit?: ModelLimit & { provider: string; model: string; detail?: string };
  /** The error's reference in the log (Settings › Diagnostics, `moga logs <ref>`). */
  ref?: string;
  /** The version the project was at when this reply started. */
  checkpoint?: string;
  /** A message the person did not write: an orchestrator's instructions to its assignment, or its assignments' reports. */
  from?: 'orchestrator' | 'report';
  reports?: { chat: string; title: string; status: 'done' | 'error' }[];
  /** A message of the person's to an orchestrator: the assignments it handed it to (started, or sent it on to). */
  to?: { chat: string; title: string; how: 'started' | 'sent' }[];
  /** Sent while a turn ran: waiting to steer it (pending), read by it (steered), or waiting for its own turn (queued). */
  later?: 'pending' | 'steered' | 'queued';
};
/** Whether a conversation's agent is still at work: a reply coming, or a message sent meanwhile not yet answered. */
export const working = (c: { messages: Message[] }) => c.messages.some((m) => m.status === 'running' || m.later === 'pending' || m.later === 'queued');
/** What fills a conversation's context (chat_context, agent/context-usage.ts). */
export type ContextSource =
  | 'system'
  | 'tools'
  | 'input'
  | 'skills'
  | 'quotes'
  | 'references'
  | 'composition'
  | 'summary'
  | 'replies'
  | 'thinking'
  | 'tool-calls';
export type ContextUsage = {
  engine: string;
  model?: string;
  used: number;
  window: number;
  windowFrom: 'engine' | 'model' | 'guess';
  measured: boolean;
  compactAt?: number;
  parts: { source: ContextSource; tokens: number; tools?: { name: string; calls: number; tokens: number }[] }[];
  /** What the conversation cost so far in US dollars: its own calls, and an orchestrator's assignments'. */
  cost?: {
    total: number;
    own: number;
    assignments: { count: number; cost: number };
    calls: number;
    unpriced: number;
    atPrice: boolean;
    subscription: boolean;
  };
};
/** The run of versions a tab in compare mode steps through one edit at a time (an agent's turn): features/compare-edits.tsx. */
export type Turn = { from: string; to: string; title: string };
/** A tab's compare mode (store.ts Tab): the change it shows before and after (from..to), what it is shown on, and the
 * turn it is a step of. `against`: the tab's own element or composition as it is now against version `from` (the
 * history popover's diff), not a change. */
export type CompareView = { from: string; to: string; title: string; composition?: string; asset?: string; chat?: boolean; turn?: Turn; against?: boolean };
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
/** An orchestrator reads the project and hands the work to assignments (agent/orchestrate.ts); an assignment names its
 * orchestrator (parent) and works in a mode (compose, edit; none is design). */
type ChatRole = { mode?: string; orchestrator?: boolean; parent?: string; brief?: string; owns?: string[]; resolved?: string };
export type Chat = ChatRole & { id: string; title: string; engine: EngineId; model?: string; provider?: string; composition?: string; messages: Message[] };
export type ChatSummary = ChatRole & {
  id: string;
  createdAt: string;
  title: string;
  engine: EngineId;
  count: number;
  last: string;
  status: 'running' | 'done' | 'error' | 'empty';
  preview: string;
  /** The questions its turn waits on the person for (asks of its last message, unanswered). */
  asking?: { id: string; tool: string; questions?: NonNullable<Message['asks']>[number]['questions'] }[];
};
export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type Engine = { id: EngineId; label: string; ok: boolean; detail: string };
/** A model to answer with, picked in the composer: the engine's own (Claude Code's, Codex's) or a service's (api). */
export type Pick = { model?: string; provider?: string };
/** A model's service refusing it for now: too many requests, or its quota used up; `until` when to try again (ms). */
export type ModelLimit = { kind: 'rate' | 'quota'; until?: number };
export type AgentModel = { id: string; name?: string; isDefault?: boolean; limit?: ModelLimit };
/** Who serves a set of models (list_agent_models): Claude Code or Codex on its login (a subscription or a key), or a
 * model service on its key. */
export type ModelGroup = {
  engine: EngineId;
  provider?: string;
  label: string;
  ok: boolean;
  detail: string;
  billing?: 'subscription' | 'key';
  plan?: string;
  model?: string | null;
  /** The service the api engine answers with when a conversation names none. */
  active?: boolean;
  models: AgentModel[];
};
export type Skill = { name: string; description: string };

export type ProjectEntry = RpcResults['list_projects'][number];
