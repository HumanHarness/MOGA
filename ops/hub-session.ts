// Who MOGA Hub calls go as (ops/hub.ts): the person signed in on this computer (hub.json in the MOGA home), or MOGA.
// A person who runs the Hub (staff) acts as MOGA per action, signed in as themselves: their calls then carry
// x-moga-as: moga and the Hub records who did it (hub/who.ts, hub/audit.ts). MOGA's admin token (MOGA_HUB_TOKEN) is
// only an override for a local Hub and tests, never needed. A person signed in acts as themselves unless an action asks
// for MOGA (as: 'moga', asMoga; MOGA's own scripts, actAsMoga), so their cloud saves, live sync and packages never land
// in MOGA's space; reviewing, trusting and plans go as the staff member themselves (adminAuthed).
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { HubPlan } from '../core/types.ts';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
let hubOverride: string | undefined;
/** Sets the Hub URL explicitly for this runtime (used by web/src/moga.ts, since browser builds fold process.env). */
export function setHubUrl(url: string | undefined) {
  hubOverride = url?.trim() ? url.trim().replace(/\/+$/, '') : undefined;
}
export const hubUrl = () => (hubOverride ?? env().MOGA_HUB_URL ?? 'https://hub.trymoga.app').replace(/\/$/, '');

export type Session = { hub: string; token: string; user: HubUser };
/** creator: may ask for a package to be listed on the Marketplace (an invite code from trymoga.app, hub_creator) */
export type HubUser = { id: string; name: string; email?: string; avatar?: string; plan?: HubPlan; staff?: boolean; creator?: boolean };

const sessionFile = () => path.join(home(), 'hub.json');
/** The session signed in on this computer, for the Hub in use. */
export function session(): Session | null {
  try {
    const s = JSON.parse(fs.readFileSync(sessionFile(), 'utf8')) as Session;
    return s.hub === hubUrl() && s.token ? s : null;
  } catch {
    return null;
  }
}
export function saveSession(s: Session | null) {
  fs.mkdirSync(home(), { recursive: true });
  if (s) writeFileAtomic(sessionFile(), JSON.stringify(s, null, 2), { mode: 0o600 });
  else fs.rmSync(sessionFile(), { force: true });
}
const admin = () => env().MOGA_HUB_TOKEN || undefined;
/** Whether the person signed in here runs the Hub, as the Hub last said (sign-in, hub_me); the Hub checks it again. */
const staff = () => !!session()?.user.staff;
/** Who an action goes as: the person signed in ('self'), or MOGA ('moga': a staff member acting for MOGA). */
export type HubAs = 'self' | 'moga';
export const HUB_AS = ['self', 'moga'] as const;
const NEEDS = 'acting as MOGA needs a person who runs the Hub signed in here (hub_sign_in), or MOGA_HUB_TOKEN for a local Hub';
let moga = false;
/** This process acts as MOGA even when someone is signed in here: MOGA's own publishing scripts, which run once and
 * exit. Anywhere else a person signed in acts as that person unless an action asks for MOGA. */
export function actAsMoga() {
  if (!admin() && !session()) throw new Error(NEEDS);
  moga = true;
}
const asMogaHere = new AsyncLocalStorage<boolean>();
/** Runs fn with its Hub calls going as `as` says; unsaid, a name under @moga/ (which only MOGA publishes) goes as MOGA
 * when this computer can (a staff member signed in, or the token), anything else as the person. */
export function asMoga<T>(as: HubAs | undefined, name: string | undefined, fn: () => Promise<T>): Promise<T> {
  const m = as ? as === 'moga' : name?.startsWith('@moga/') && (staff() || !!admin()) ? true : undefined;
  if (m && !admin() && !session()) return Promise.reject(new Error(NEEDS));
  return m === undefined ? fn() : asMogaHere.run(m, fn);
}
/** Runs fn as MOGA when the name is MOGA's (@moga/) and this computer can, else as the person. */
export const asMogaFor = <T>(name: string | undefined, fn: () => Promise<T>): Promise<T> => asMoga(undefined, name, fn);
const mogaNow = () => asMogaHere.getStore() ?? moga;
/** MOGA goes through the staff member signed in here (audited as them); the token only when nobody who runs the Hub is. */
const viaSession = () => !!session() && (staff() || !admin());
/** The token Hub calls send: as MOGA, the staff member's session (with x-moga-as) or MOGA's admin token; else the
 * person signed in here, else the token. */
export const token = () => (mogaNow() ? (viaSession() ? session()!.token : admin()) : session()?.token || admin());
/** Whether Hub calls go as MOGA itself rather than as a person. */
export const actingAsMoga = () => (mogaNow() && (viaSession() || !!admin())) || (!session() && !!admin());
const bearer = (t: string | undefined): Record<string, string> => (t ? { authorization: `Bearer ${t}` } : {});
export const authed = (): Record<string, string> => ({ ...bearer(token()), ...(mogaNow() && viaSession() ? { 'x-moga-as': 'moga' } : {}), ...surfaceHeader() });
/** Which of MOGA's surfaces is calling (the Studio's server, the command line, an agent's MCP server), so the Hub counts
 * what each costs (hub/usage.ts; registry.ts says which surface runs the call). A tab says nothing: a header of its own would cost every plain request a preflight. */
export const calledFrom: { surface?: () => string | undefined } = {};
export const surfaceHeader = (): Record<string, string> => {
  const g = globalThis as { document?: unknown; WorkerGlobalScope?: unknown };
  if (g.document !== undefined || g.WorkerGlobalScope !== undefined) return {};
  return { 'x-moga-surface': calledFrom.surface?.() ?? 'node' };
};
/** Reviewing, trusting, people and plans (hub_review, hub_trust, hub_users, hub_plan): the staff member signed in here
 * as themselves; MOGA's admin token only when nobody who runs the Hub is signed in. */
export const adminAuthed = (): Record<string, string> => bearer(staff() ? session()!.token : admin() || token());
