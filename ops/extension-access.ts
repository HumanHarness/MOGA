// What stands between an extension and the operations (docs/decisions/tool-panels.md). The host opens a lease for an
// enabled extension in the project it is shown in and runs operations with it (ops/operation.ts runAsExtension).
// ops/registry.ts asks `admit` before anything else is done with such a call: before the project is recovered or
// converted, before an agent's presence, and before the input is checked or logged. It is asked again under the project's
// lock just before a write, and before a read's answer goes back. A person's or an agent's own call carries no lease and
// is not affected.
import fs from 'node:fs';
import path from 'node:path';
import { coded, type ErrorCode } from '../core/error-code.ts';
import { GRANTABLE, isGrantable, reachesHost, type Grantable } from '../core/extension-manifest.ts';
import { log, newRef, type LoggedError } from '../core/log.ts';
import type { Context } from './context.ts';
import { valueOf } from '../core/tsx-values.ts';
import { Lease } from './extension-lease.ts';
import { onAccessChanged, projectKey, standing } from './extensions.ts';

/** The leases openLease made that have not ended. */
const open = new Set<Lease>();

/** Why a lease no longer holds, or null while it does. */
function ended(lease: Lease): 'extension/stale' | 'extension/incompatible' | null {
  if (!open.has(lease)) return 'extension/stale';
  const s = standing(lease.extension, lease.project);
  if (s?.why) return 'extension/incompatible';
  return s?.grant?.id === lease.grant && s.runs?.hash === lease.hash ? null : 'extension/stale';
}
onAccessChanged.add(() => {
  for (const l of open) if (ended(l)) l.end();
});

/** Opens a lease for an extension the person enabled in this project. For the host: the extension's code never holds it. */
export function openLease(id: string, dir: string): Lease {
  const project = projectKey(dir);
  const s = standing(id, project);
  if (s?.why) throw refusal(id, undefined, 'extension/incompatible');
  if (!s?.grant || !s.runs) throw refusal(id, undefined, 'extension/denied', 'The extension is not enabled in this project.');
  const lease = new Lease(id, project, s.runs.hash, s.grant.id, s.grant.operations, s.grant.network);
  open.add(lease);
  lease.signal.addEventListener('abort', () => open.delete(lease), { once: true });
  return lease;
}

// The lease follows awaits, so an operation that runs another with a context it made itself is still the extension's. In
// the browser nothing follows awaits (web/src/node/async_hooks.ts shows one call's value to every other running then, which
// would hold a person's edit to an extension's grant), so there only the context carries it.
type Store = { getStore(): Lease | undefined; run<T>(l: Lease, fn: () => T): T };
const carried: Store | undefined = (() => {
  const m = (globalThis as { process?: { getBuiltinModule?(m: string): any } }).process?.getBuiltinModule?.('node:async_hooks');
  return m?.AsyncLocalStorage ? new m.AsyncLocalStorage() : undefined;
})();

/** Refuses a lease that no longer holds: for what an extension asks that is no operation (ops/panel/fetch.ts). */
export function holds(lease: Lease) {
  const no = ended(lease);
  if (no) throw refusal(lease.extension, undefined, no);
}

/** Whether this call is an extension's. */
export const forExtension = (ctx: Context): boolean => leaseOf(ctx) !== undefined;
/** The extension this call is made for. */
export const leaseOf = (ctx: Context): Lease | undefined => ctx.extension ?? carried?.getStore();

/** Runs fn as the extension's, when the context says so. */
export const withLease = <T>(ctx: Context, fn: () => T): T => (ctx.extension && carried ? carried.run(ctx.extension, fn) : fn());

/** What an extension may put in each operation's input. Anything else (the feedback an edit answers, a field added to the
 * operation later) is the person's and the agent's to say until it is listed here. */
const INPUT: Record<Grantable, readonly string[]> = {
  read_tsx: ['path'],
  performance_keys: ['takes', 'channel', 'low', 'high', 'glideMs'],
  set_tsx_attrs: ['path', 'sets', 'expected'],
  edit_tsx: ['path', 'edit'],
  write_tsx_nodes: ['path', 'layer', 'edit'],
  bring_media: ['url', 'name'],
};
type Sets = { path?: unknown; sets?: unknown };
/** Whether a panel's edit stays on the attributes the person bound, and writes only numbers there. */
function bound({ path: rel, sets }: Sets, { reach }: Lease): boolean {
  if (reach === 'compositions') return typeof rel === 'string';
  if (!reach || rel !== reach.path || !Array.isArray(sets)) return false;
  return sets.every((x: { element?: unknown; attr?: unknown; value?: unknown } | null) => {
    if (x?.element !== reach.element || typeof x.attr !== 'string' || !reach.attrs.includes(x.attr) || typeof x.value !== 'string') return false;
    const v = valueOf(x.value);
    return v.kind === 'number' || (v.kind === 'keys' && v.numeric);
  });
}
function within(name: Grantable, input: unknown, lease: Lease, dir: string): boolean {
  if (input === undefined || input === null) return true;
  if (typeof input !== 'object' || !Object.keys(input).every((k) => INPUT[name].includes(k))) return false;
  if (name === 'set_tsx_attrs' && !bound(input as Sets, lease)) return false;
  if ((name === 'edit_tsx' || name === 'write_tsx_nodes') && lease.reach !== 'compositions') return false;
  if (name === 'bring_media') return lease.reach === 'compositions' && reachesHost(lease.hosts, String((input as { url?: unknown }).url));
  const { path: rel } = input as { path?: unknown };
  if (rel === undefined || !INPUT[name].includes('path')) return true;
  if (typeof rel !== 'string' || !/^compositions\/[^\\]+\.tsx$/.test(rel) || rel.split('/').some((s) => s === '' || s === '.' || s === '..')) return false;
  try {
    // a link out of the compositions would reach a file the person never put in them
    return fs.realpathSync(path.join(dir, rel)).startsWith(path.join(fs.realpathSync(dir), 'compositions') + path.sep);
  } catch {
    // no such file: the operation says so
    return true;
  }
}

/** Lets an extension's call go on, or refuses it. `op` is the operation's own name, undefined when there is none. */
export function admit(ctx: Context, op: string | undefined, input?: unknown) {
  if (!forExtension(ctx)) return;
  for (const lease of new Set([ctx.extension, carried?.getStore()])) {
    if (lease === undefined) continue;
    const no = why(lease, ctx, op, input);
    if (no) throw refusal(lease instanceof Lease ? lease.extension : undefined, op, no);
  }
}
function why(lease: Lease, ctx: Context, op: string | undefined, input: unknown): 'extension/denied' | 'extension/stale' | 'extension/incompatible' | null {
  if (!(lease instanceof Lease)) return 'extension/denied';
  const dir = ctx.project?.dir;
  if (!dir || projectKey(dir) !== lease.project) return 'extension/stale';
  return ended(lease) ?? (isGrantable(op) && lease.operations.includes(op) && within(op, input, lease, dir) ? null : 'extension/denied');
}

const SAYS = {
  'extension/denied': (op: string) =>
    `The extension may not do this (${op}). It may ask for ${GRANTABLE.join(', ')}, each within its project, and a panel edits only the numbers the person bound.`,
  'extension/stale': () => 'The extension was turned off, updated or its project closed. Open it again.',
  'extension/incompatible': () => 'The extension does not work with this version of MOGA.',
} satisfies Partial<Record<ErrorCode, (op: string) => string>>;

/** The one line a refusal leaves in the log: which extension, which operation, which code. The input may hold the
 * person's work and the name asked for may be anything, so neither is there. With its reference on it, the error is
 * not logged again by whoever catches it (core/log.ts logError). */
function refusal(extension: string | undefined, op: string | undefined, code: keyof typeof SAYS, says = SAYS[code](op ?? 'unknown')): Error {
  const name = extension ?? 'unknown';
  const e: LoggedError = coded(code, { name }, says);
  e.ref = newRef();
  log('warn', 'extension.refused', { ok: false, ref: e.ref, data: { extension: name, operation: op ?? 'unknown', code } });
  return e;
}
