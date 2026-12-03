// Usage analytics (FR12): which parts of MOGA people use and where they get stuck, sent only for a person who said yes.
// The Studio asks once, on first launch; until then, and after a no, nothing leaves the computer. The answer and an
// anonymous id are kept in the MOGA home (analytics.json), so the app, the command line and agents' tool servers all
// follow the same answer.
//
// Events come from a fixed list (EVENTS), each with the properties it may carry. A property is a number, a boolean or
// a short name (an operation, a tool, a section): never text a person wrote, a file or project name, a path or a
// message. Most events are derived from the event log (core/log.ts): an operation that changed something, an agent
// turn, a tool call, an error by where it happened. The Studio adds a few of its own through `track`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { home } from './projects.ts';
import { addSink, type Entry } from '../core/log.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** PostHog's public project key (HumanHarness org, project 783515, US): write-only, safe to ship. Empty: analytics is off
 * and the Studio does not ask. */
const DEFAULT_KEY = 'phc_CEwAPYkWvmERbZ74izQDkJrf7EUWsMUdyR27KXcygjwA';
const DEFAULT_HOST = 'https://us.i.posthog.com';
const env = () => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const key = () => env().MOGA_POSTHOG_KEY ?? DEFAULT_KEY;
const host = () => (env().MOGA_POSTHOG_HOST ?? DEFAULT_HOST).replace(/\/$/, '');

/** Every event MOGA may send, and the properties each may carry. */
export const EVENTS = {
  app_opened: ['platform', 'version', 'web', 'ui_lang'],
  settings_opened: ['section'],
  operation_ran: ['op', 'surface', 'ok', 'ms'],
  /** An error, wherever it happened: the step (op.search, studio.op.look), the process, the error's type and the
   * reference the person sees beside it (E-7F3A), so a report and its event can be matched. Each also goes out as a
   * `$exception` for PostHog's error tracking (see exceptionOf). */
  error_hit: ['where', 'surface', 'src', 'kind', 'ref', 'version'],
  /** One model call, from the usage ledger's line (ops/usage.ts): which service and model, its tokens by kind, its cost. */
  model_called: [
    'engine',
    'provider_kind',
    'model_id',
    'billing',
    'input_tokens',
    'output_tokens',
    'cache_read_tokens',
    'cache_write_tokens',
    'reasoning_tokens',
    'cost_usd',
    'cost_source',
  ],
  /** An agent turn ended: its engine, the last model it used, and the tokens and cost of all its model calls. */
  agent_turn_finished: [
    'engine',
    'provider_kind',
    'model_id',
    'ok',
    'ms',
    'tools',
    'calls',
    'input_tokens',
    'output_tokens',
    'cache_read_tokens',
    'cache_write_tokens',
    'cost_usd',
    'cost_source',
  ],
  agent_tool_used: ['tool', 'ok'],
  agent_asked: ['tool'],
  preview_load_failed: [],
  logs_exported: ['scope'],
} as const;
export type EventName = keyof typeof EVENTS;

/** A short name, never free text: letters, digits and a few separators, at most 64 characters. */
const NAME = /^[\w.:@-]{1,64}$/;

/** The services whose models are named as they are; any other (a custom endpoint, a local server) is `other`, and its
 * model, which the person typed, is never sent. */
const PROVIDERS = new Set([
  'deepseek',
  'opencode-go',
  'openrouter',
  'anthropic',
  'openai',
  'gemini',
  'google',
  'xai',
  'groq',
  'mistral',
  'moonshot',
  'zhipu',
  'qwen',
  'siliconflow',
  'volcengine',
  'together',
  'fireworks',
]);
/** The kind of service a model call went to, and the model's id when it is one of a known service's. */
export function modelOf(provider: unknown, model: unknown): { provider_kind: string; model_id?: string } {
  const p = typeof provider === 'string' ? provider.toLowerCase() : '';
  if (!PROVIDERS.has(p)) return { provider_kind: p ? 'other' : 'unknown', ...(model ? { model_id: 'other' } : {}) };
  const m = typeof model === 'string' ? model.toLowerCase() : '';
  return { provider_kind: p.replace(/-/g, '_'), ...(m ? { model_id: NAME.test(m) ? m : 'other' } : {}) };
}
/** Keeps only the properties an event may carry, and only values that cannot hold a person's words. */
export function clean(event: string, props: Record<string, unknown> = {}): Record<string, string | number | boolean> | null {
  const allowed = (EVENTS as Record<string, readonly string[]>)[event];
  if (!allowed) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const k of allowed) {
    const v = props[k];
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else if (typeof v === 'string' && NAME.test(v)) out[k] = v;
  }
  return out;
}

type Consent = { enabled: boolean | null; id: string; at?: string };
const file = () => path.join(home(), 'analytics.json');
let cached: { c: Consent; read: number } | null = null;

function read(): Consent {
  if (cached && Date.now() - cached.read < 30_000) return cached.c;
  let c: Consent;
  try {
    c = JSON.parse(fs.readFileSync(file(), 'utf8')) as Consent;
  } catch {
    c = { enabled: null, id: crypto.randomUUID() };
  }
  cached = { c, read: Date.now() };
  return c;
}

/** Off in tests, CI and when the person or the build turned it off, whatever the answer. */
const blocked = () => !key() || !!env().CI || env().MOGA_ANALYTICS === '0' || !!env().NODE_TEST_CONTEXT;

/** Whether analytics can run here, and the person's answer (null: not asked yet). */
export function analyticsStatus() {
  const c = read();
  return { available: !blocked(), enabled: c.enabled, events: Object.keys(EVENTS) };
}

/** Saves the person's answer; a no also drops what is waiting to be sent. */
export function setAnalytics(enabled: boolean) {
  const c = { ...read(), enabled, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(c, null, 2));
  cached = { c, read: Date.now() };
  if (!enabled) queue.length = 0;
  return analyticsStatus();
}

const queue: { event: string; properties: Record<string, unknown>; timestamp: string }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
const platform = () => (globalThis as { process?: { platform?: string } }).process?.platform ?? 'web';

/** Whether events may go out now: analytics can run here and the person said yes. The anonymous id, when they may. */
function consented(): string | null {
  if (blocked()) return null;
  const c = read();
  return c.enabled === true ? c.id : null;
}

function enqueue(id: string, event: string, p: Record<string, unknown>) {
  queue.push({
    event,
    // anonymous: no person profile, no IP kept with the event
    properties: { ...p, distinct_id: id, $process_person_profile: false, $ip: null, $lib: 'moga', os: platform() },
    timestamp: new Date().toISOString(),
  });
  if (queue.length >= 20) void flush();
  else if (!timer) {
    timer = setTimeout(() => void flush(), 10_000);
    // a command that is done does not wait for it: what is left goes out before the process exits
    (timer as { unref?: () => void }).unref?.();
  }
}

/** Sends one event, when the person said yes. Returns whether it was taken. An `error_hit` also goes out as a
 * `$exception` (its `stack` prop, the error's stack as text, gives the frames). */
export function track(event: string, props: Record<string, unknown> = {}): boolean {
  const id = consented();
  if (!id) return false;
  const p = clean(event, props);
  if (!p) return false;
  enqueue(id, event, p);
  if (event === 'error_hit') enqueue(id, '$exception', exceptionOf(p, props.stack));
  return true;
}

/** The folders MOGA's own code sits in: a path is kept from the last of them on, nothing before it (a home folder, a
 * person's name). */
const OWN = new Set(['ops', 'core', 'agent', 'runtime', 'server', 'cli', 'mcp', 'studio', 'web', 'hub', 'packages', 'node_modules']);
function ownPath(file: string): string | null {
  const parts = file.split(/[\\/]/);
  for (let k = parts.length - 2; k >= 0; k--) if (OWN.has(parts[k])) return parts.slice(k).join('/');
  return null;
}
/** One line of a stack, as a frame without the folders it sits in; null for a line that is not a frame. */
export function frameOf(line: string) {
  // V8 ("    at fn (file:1:2)"), or JavaScriptCore and SpiderMonkey ("fn@file:1:2"), as a desktop webview writes it
  const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line) ?? /^\s*([^@\s]*)@(.+?):(\d+):(\d+)\s*$/.exec(line);
  if (!m) return null;
  const file = m[2].replace(/^file:\/\//, '').replace(/\?.*$/, '');
  const own = ownPath(file);
  const name = own ?? file.split(/[\\/]/).pop() ?? '';
  const fn = m[1] && NAME.test(m[1].replace(/^async /, '')) ? m[1].replace(/^async /, '') : '?';
  return {
    platform: 'custom',
    lang: 'javascript',
    function: fn,
    filename: name.slice(-120),
    lineno: +m[3],
    colno: +m[4],
    in_app: !!own && !own.startsWith('node_modules'),
    resolved: true,
  };
}

/** An error as PostHog's error tracking takes it: its type, where it happened and its stack's frames (functions, MOGA's
 * own file paths, lines), never its message, which may carry a person's words or a path. Grouped by type, place and
 * the first frame of MOGA's own code. */
export function exceptionOf(p: Record<string, string | number | boolean>, stack?: unknown): Record<string, unknown> {
  const type = typeof p.kind === 'string' ? p.kind : 'Error';
  const where = typeof p.where === 'string' ? p.where : 'unknown';
  const frames = (typeof stack === 'string' ? stack.split('\n') : []).flatMap((l) => frameOf(l) ?? []).slice(0, 20);
  const top = frames.find((f) => f.in_app);
  return {
    ...p,
    $exception_list: [
      {
        type,
        value: where,
        mechanism: { handled: true, synthetic: false },
        // PostHog wants the innermost call last
        ...(frames.length ? { stacktrace: { type: 'resolved', frames: frames.reverse() } } : {}),
      },
    ],
    $exception_level: 'error',
    $exception_fingerprint: [type, where, top ? `${top.filename}:${top.function}` : ''].join('|'),
    $issue_name: `${type} in ${where}`.slice(0, 255),
  };
}

/** Sends what is waiting. A failure drops it: analytics never retries into a person's bandwidth. */
export async function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (!queue.length || blocked()) return;
  const batch = queue.splice(0);
  try {
    await fetch(`${host()}/batch/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: key(), batch }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    /* offline or blocked: these are not sent */
  }
}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/** The events a log entry stands for: only steps that changed something, agent steps, model calls and errors. */
export function eventOf(e: Entry): [EventName, Record<string, unknown>] | null {
  const d = e.data ?? {};
  if (e.lvl === 'error') {
    if (e.ev === 'stage.load') return ['preview_load_failed', {}];
    return ['error_hit', { where: e.ev, surface: e.surface, src: e.src, kind: d.kind, ref: e.ref, stack: d.stack }];
  }
  if (e.ev.startsWith('op.')) return ['operation_ran', { op: e.ev.slice(3), surface: e.surface, ok: e.ok !== false, ms: e.ms }];
  if (e.ev === 'agent.model_call')
    return [
      'model_called',
      {
        engine: d.engine,
        ...modelOf(d.provider, d.model),
        billing: d.billing,
        input_tokens: count(d.input),
        output_tokens: count(d.output),
        cache_read_tokens: count(d.cacheRead),
        cache_write_tokens: count(d.cacheWrite),
        reasoning_tokens: count(d.reasoning),
        ...(typeof d.cost === 'number' ? { cost_usd: d.cost } : {}),
        cost_source: d.costSource ?? 'unknown',
      },
    ];
  if (e.ev === 'agent.turn_end')
    return [
      'agent_turn_finished',
      {
        engine: d.engine,
        ...(d.provider || d.model ? modelOf(d.provider, d.model) : {}),
        ok: e.ok !== false,
        ms: e.ms,
        tools: d.tools,
        calls: d.calls,
        input_tokens: d.inputTokens,
        output_tokens: d.outputTokens,
        cache_read_tokens: d.cacheRead,
        cache_write_tokens: d.cacheWrite,
        ...(typeof d.cost === 'number' ? { cost_usd: d.cost } : {}),
        cost_source: d.costSource,
      },
    ];
  if (e.ev === 'agent.tool') return ['agent_tool_used', { tool: d.tool, ok: e.ok !== false }];
  if (e.ev === 'agent.ask') return ['agent_asked', { tool: d.tool }];
  return null;
}

/** Turns this process's log into analytics events, for as long as it runs. */
export function startAnalytics() {
  const stop = addSink((e) => {
    const ev = eventOf(e);
    if (ev) track(ev[0], ev[1]);
  });
  const g = globalThis as { process?: { on(e: string, f: () => void): void } };
  g.process?.on?.('beforeExit', () => void flush());
  return stop;
}
