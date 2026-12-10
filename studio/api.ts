// The app has no private API: it calls MOGA's operations over HTTP (`moga serve`), the same ones the CLI and MCP run.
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
/** A file of the project (media/…, library/…, a path an operation returned) at its URL. */
export const fileUrl = (p: string) => `${base()}/${urlPath(p)}`;
/** A rendered file (out/…) at its URL: the server hands out/ out at /files/. */
export const outUrl = (p: string) => `${base()}/${outPath(p)}`;

/** Told every operation's failure, with the window it was asked from (read-only.ts: a project this device only views
 * says so once, whoever asked). */
export const opFailed: { hear?: (e: Error, s: Win) => void } = {};

/** Runs an operation on the project of scope `s` (the window it is asked from: pass the scope taken before an await). */
export async function op<T>(name: string, input: object = {}, s: Win = here(), signal?: AbortSignal): Promise<T> {
  const t0 = Date.now();
  const at = base.of(s)();
  try {
    const r = await fetch(`${at}/api/ops/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input), signal });
    const body = (await r.json()) as { ok: boolean; result: T; error?: string; ref?: string };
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
    if (e instanceof Error) opFailed.hear?.(e, s);
    throw e;
  }
}

// ---- what the operations return (see ops/registry.ts)
export type Region = { x: number; y: number; w: number; h: number };
export type Scope = 'composition' | 'range' | 'frame' | 'scene' | 'track' | 'layer' | 'asset' | 'reference';
export type Example = {
  id: string;
  verdict: 'good' | 'bad';
  scope: Scope;
  composition?: string;
  asset?: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  layers?: string[];
  /** A reference video's path, for a mark on one. */
  reference?: string;
  note: string;
  mentions?: string[];
  /** Where it sits as one path: teaser/endcard/logo, teaser@6.2s#x,y,w,h, asset:botCard, media/ref.mov@1.5s-3s. */
  address?: string;
  /** Marked handled (resolved) or open again by a person (set_note_status); unset: as its verdict says. */
  status?: 'open' | 'resolved';
  still?: string;
  /** The judged stretch as it looked then (a small MP4) and a strip of its frames; kept after fixes and deletes. */
  clip?: string;
  strip?: string;
  /** What it was judged on is gone (deleted, or a linked video moved); the clip and snapshot remain. */
  gone?: boolean;
  guard?: { rule: string; how?: string };
  promoted?: { asset?: string; template?: string };
  createdAt: string;
};
/** A review comment on a moment or a stretch (`add_note`). */
export type Note = {
  id: string;
  t: number;
  to?: number;
  text: string;
  author: string;
  /** On a library item that is not a composition, as kind:name (ops/note-on.ts): t..to its own seconds, region its own pixels. */
  on?: string;
  /** Who wrote it: a person or an agent, their account, device and program. */
  by?: Who;
  status: 'open' | 'resolved';
  resolution?: string;
  scene?: string;
  layer?: string;
  /** The elements it is about when it is about several (picked together, or inside a circled region). */
  layers?: string[];
  /** The part of the frame circled (composition pixels; an item's own pixels). */
  region?: Region;
  /** A track picked: every element showing the same asset. */
  track?: string;
  /** What else it points at (@ in the annotation field), each kind:id. */
  mentions?: string[];
  /** What a note says of the moment: bad or good. */
  verdict?: 'good' | 'bad';
  /** A good or bad mark (it is also in the examples, with its snapshot): the same record, listed once. */
  mark?: boolean;
  /** Kept for the batch the person hands an agent at once (handFeedback): no agent sees it yet. */
  held?: boolean;
  /** Handed to the built-in agent: no agent outside MOGA sees it. */
  toChat?: boolean;
  /** The conversation on the note: fixes (with the change each made) and follow-ups. */
  thread?: { id?: string; author: 'person' | 'agent'; by?: Who; text: string; at: string; commit?: string; status?: 'resolved' | 'open' | 'accepted' }[];
  /** How many of its messages this person has not read (inbox, mark_read). */
  unread?: number;
  /** The person's verdict on the last fix. */
  review?: 'waiting' | 'accepted' | 'rejected';
  /** What an accepted fix set: an agent may not set it back. */
  keep?: { path: string; rejected: unknown; accepted: unknown }[];
  /** Every change an agent made for it and what the person made of each: the accepted one fixed it. */
  attempts?: Attempt[];
  /** The change (commit) it is about: written on a step of the history. */
  about?: string;
  /** Fields of what it is about changed after it was said: it may be out of date. */
  changed?: number;
  /** What it is about is gone: it has no place on the timeline. */
  lost?: boolean;
};
/** Who wrote a note or a reply (core/types.ts Who). */
export type Who = { kind: 'person' | 'agent'; user?: { id: string; name: string }; device?: { id: string; name: string }; client?: string; chat?: string };
export type Origin = { project: string; projectName?: string; name: string; version?: string };
export type Timeline = {
  /** Where this copy came from, when it was taken from another project. */
  from?: Origin | null;
  /** The composition this timeline is of, or null for an asset seen on its own. */
  composition: string | null;
  asset: string | null;
  reference?: string | null;
  /** A sound under media/ played on its own clock. */
  media?: string | null;
  duration: number;
  fps: number;
  width: number;
  height: number;
  /** The compositions nested inline, with the label and icon each was given (ui/labels.ts). */
  camera?: boolean;
  rowParams?: Record<string, import('./param-data').Params>;
  /** Captured by refresh when this window asked for rowParams. */
  paramsVersion?: string;
  paramsRequest?: number;
  elementOrder?: string[];
  sequenceTiming?: Record<string, string | null>;
  compositions?: {
    camera?: boolean;
    shared?: boolean;
    id: string;
    parent: string | null;
    start: number;
    end: number;
    transition: string;
    label?: string;
    icon?: string;
  }[];
  scenes: { id: string; start: number; end: number; transition: string; label?: string; icon?: string }[];
  /** composition: the composition a nested layer shows (null for any other track). */
  tracks: {
    track: string;
    asset: string | null;
    composition?: string | null;
    type: string;
    /** A component layer drawing one of the project's own components: its tag (what pack_component packs). */
    component?: string;
    /** A group (an inline composition): its own colour label and icon. */
    group?: { label?: string; icon?: string };
    /** name: what the element is called (unique in its composition), when it has one. */
    parts: { sound?: boolean; parent?: string; scene: string; layer: string; name?: string; start: number; end: number }[];
  }[];
  examples: Example[];
  notes: Note[];
};
/** What the timeline operation answers: the compositions nested in this one, and each track's parts by element. */
export type TimelineAnswer = Omit<Timeline, 'scenes' | 'tracks'> & {
  compositions: NonNullable<Timeline['compositions']>;
  tracks: (Omit<Timeline['tracks'][number], 'parts'> & {
    parts: { sound?: boolean; in: string; element: string; name?: string; start: number; end: number }[];
  })[];
};
/**
 * The timeline as the panels read it: a row for each composition nested directly in this one (or one row for the
 * composition itself when it nests none), and each part with the row it is in. The timeline rebuild around nested
 * compositions replaces this with the answer itself.
 */
export function timelineOf(t: TimelineAnswer): Timeline {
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
export type Info = {
  id: string;
  dir: string;
  name: string;
  /** A few lines on what the project is for (project_settings). */
  about?: string;
  /** label and icon: what the composition was given (ui/labels.ts reads them, with the defaults). */
  compositions: { name: string; title: string; duration: number; label?: string; icon?: string }[];
  assets: string[];
  langs: string[];
  /** How many media files are still to come from the web it was opened from (fetch_media). */
  later?: number;
  /** The project package it was opened from. */
  from?: { package: string; version: string };
  /** The public link it is a view of: opened from it, nothing in it changes (ops/cloud-share.ts shareOpen). */
  view?: ShareView;
  /** The cover picked by hand (set_cover): a composition at t, or a file kept with the project. */
  cover?: { composition: string; t?: number | string } | { media: string; t?: number };
};
/** What a project opened from a public link remembers of it (ops/project.ts ShareView). */
export type ShareView = {
  hub: string;
  token: string;
  project: string;
  name: string;
  publisher?: string;
  include: string[];
  allow_copy: boolean;
  allow_download?: boolean;
  size: number;
  opened: string;
};
export type Media = { path: string; name: string; kind: 'image' | 'audio' | 'subtitle' | 'lut'; bytes: number };
export type Reference = { path: string; name: string; duration: number; fps: number; width: number; height: number; good: string[]; bad: string[] };
/** A product codebase linked to the project (list_codebases). */
export type Codebase = { name: string; path: string; missing?: boolean; branch?: string; files: number; tokens: string[]; components: number; styles: number };
export type Template = { name: string; kind: 'clip' | 'track' | 'composition'; duration: number; description: string; from?: string };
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
export type Commit = {
  id: string;
  parent: string | null;
  at: string;
  author: { kind: 'agent' | 'person'; surface?: string; by?: { chat: string; message: string }; client?: string; session?: string };
  op: string;
  message: string;
  changes: { path: string; before: string | null; after: string | null }[];
  snapshot?: string;
  /** The feedback (note or mark ids) the agent said this change answers. */
  feedback?: string[];
  /** The device it was made on, and whether live sync brought it from another device. */
  device?: { id: string; name: string };
  synced?: boolean;
};
export type FieldChange = { path: string; before?: unknown; after?: unknown };
/** Where an element is in a version: its scene's span, when it comes in, a moment it has landed. */
/** clear: when the composition it is in has finished its transition in (ops/review.ts). */
export type Place = { start: number; end: number; enter: number; at: number; clear?: number };
/** One element a change touched (ops/review.ts): a layer, a scene, a composition's settings, an asset or a file. */
export type Unit = {
  id: string;
  file: string;
  kind: 'layer' | 'scene' | 'composition' | 'asset' | 'file';
  composition?: string;
  asset?: string;
  scene?: string;
  layer?: string;
  status: 'added' | 'removed' | 'changed';
  /** How to compare it: nothing before, nothing after, the same moment looks different, it moved in time, or both. */
  change: 'added' | 'removed' | 'restyled' | 'retimed' | 'both';
  before?: Place;
  after?: Place;
  fields: FieldChange[];
  start?: number;
  end?: number;
  at?: number;
  now: 'after' | 'before' | 'moved';
  decision?: 'accepted' | 'rolled_back';
  note?: string;
  /** A layer moved here from another scene: the scene it was in. */
  was?: { scene: string };
  /** Where the film plays differently for it, on the clock both sides play on (ops/plays.ts): none when it plays the same. */
  plays?: { from: number; to: number; status: 'added' | 'removed' | 'changed' }[];
  /** The feedback this element's change answers, as the agent named it: keeping it resolves that feedback. */
  feedback?: FeedbackLink[];
  /** Fields a later edit changed again: taking the element back leaves them as they are unless forced (ops/review.ts). */
  conflicts?: { path: string; before: unknown; after: unknown; now: unknown }[];
};
export type FeedbackLink = { id: string; text: string; status: 'open' | 'resolved'; verdict?: 'good' | 'bad'; author: string; composition?: string };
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
export type Changes = { from: string; to: string; units: Unit[]; basis?: Basis[] };
/**
 * What a change was based on, as the agent named it (`basis` on its operations): a rule, the taste, a piece of
 * feedback, an earlier change… (ops/refs.ts), in brief, with the elements it shaped and the commits that named it.
 */
export type Basis = {
  ref: string;
  kind: 'rule' | 'taste' | 'feedback' | 'commit' | 'composition' | 'asset' | 'template' | 'reference' | 'media' | 'skill';
  id: string;
  title: string;
  summary?: string;
  tags?: string[];
  /** It is not there any more (a deleted asset). */
  gone?: true;
  units: string[];
  commits: string[];
};
/** A ref in full (lookup): its brief, and what it holds. */
export type RefDetail = Omit<Basis, 'units' | 'commits'> & { detail: Record<string, unknown> | undefined };
/** One agent's run of changes that waits for a look: a reply in a conversation here, or an agent outside (MCP, CLI). */
export type Batch = {
  from: string;
  to: string;
  at: string;
  by: { chat: string; message: string } | null;
  client?: string;
  surface?: string;
  commits: string[];
  messages: string[];
  units: number;
  pending: Unit[];
};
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

export type ProjectEntry = {
  id: string;
  dir: string;
  name: string;
  openedAt: string;
  missing?: boolean;
  found?: string;
  working?: boolean;
  /** The project package it was opened from. */
  from?: { package: string; version: string };
  /** The indexed folder it is kept in, if any (the Home's sidebar lists each). */
  folder?: string;
  /** Its cover in each theme, relative to its folder (project_cover makes them). */
  cover?: { light?: string; dark?: string };
  /** How many compositions it has. */
  compositions?: number;
};
