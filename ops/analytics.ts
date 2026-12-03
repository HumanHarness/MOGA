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
  error_hit: ['where', 'surface'],
  agent_turn_finished: ['engine', 'ok', 'ms', 'tools'],
  agent_tool_used: ['tool', 'ok'],
  agent_asked: ['tool'],
  preview_load_failed: [],
  logs_exported: ['scope'],
} as const;
export type EventName = keyof typeof EVENTS;

/** A short name, never free text: letters, digits and a few separators, at most 64 characters. */
const NAME = /^[\w.:@-]{1,64}$/;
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

/** Sends one event, when the person said yes. Returns whether it was taken. */
export function track(event: string, props: Record<string, unknown> = {}): boolean {
  if (blocked()) return false;
  const c = read();
  if (c.enabled !== true) return false;
  const p = clean(event, props);
  if (!p) return false;
  queue.push({
    event,
    // anonymous: no person profile, no IP kept with the event
    properties: { ...p, distinct_id: c.id, $process_person_profile: false, $ip: null, $lib: 'moga', os: platform() },
    timestamp: new Date().toISOString(),
  });
  if (queue.length >= 20) void flush();
  else if (!timer) {
    timer = setTimeout(() => void flush(), 10_000);
    // a command that is done does not wait for it: what is left goes out before the process exits
    (timer as { unref?: () => void }).unref?.();
  }
  return true;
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

/** The events a log entry stands for: only steps that changed something, agent steps and errors. */
export function eventOf(e: Entry): [EventName, Record<string, unknown>] | null {
  if (e.lvl === 'error') return [e.ev === 'stage.load' ? 'preview_load_failed' : 'error_hit', { where: e.ev, surface: e.surface }];
  if (e.ev.startsWith('op.')) return ['operation_ran', { op: e.ev.slice(3), surface: e.surface, ok: e.ok !== false, ms: e.ms }];
  if (e.ev === 'agent.turn_end') return ['agent_turn_finished', { ok: e.ok !== false, ms: e.ms, tools: e.data?.tools }];
  if (e.ev === 'agent.tool') return ['agent_tool_used', { tool: e.data?.tool, ok: e.ok !== false }];
  if (e.ev === 'agent.ask') return ['agent_asked', { tool: e.data?.tool }];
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
