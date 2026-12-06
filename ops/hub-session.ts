// Who MOGA Hub calls go as (ops/hub.ts): the session signed in on this computer (hub.json in the MOGA home), or MOGA
// itself with its admin token (MOGA_HUB_TOKEN). A person signed in acts as themselves even when the token is set, so
// their cloud saves, live sync and packages never land in MOGA's space; MOGA's own publishing asks for it (actAsMoga,
// asMogaFor) and its review sends it (adminAuthed).
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { HubPlan } from '../core/types.ts';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
export const hubUrl = () => (env().MOGA_HUB_URL ?? 'https://hub.trymoga.app').replace(/\/$/, '');

export type Session = { hub: string; token: string; user: HubUser };
export type HubUser = { id: string; name: string; email?: string; avatar?: string; plan?: HubPlan; staff?: boolean };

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
let moga = false;
/** This process acts as MOGA (its admin token) even when someone is signed in here: MOGA's own publishing scripts,
 * which run once and exit. Anywhere else a person signed in acts as that person, token or not, so their cloud saves,
 * live sync and packages never land in MOGA's space because the token was in the environment. */
export function actAsMoga() {
  if (!admin()) throw new Error("acting as MOGA needs MOGA's admin token in MOGA_HUB_TOKEN");
  moga = true;
}
const asMogaHere = new AsyncLocalStorage<true>();
/** Runs fn with its Hub calls going as MOGA when its admin token is here and the name is MOGA's (@moga/). */
export const asMogaFor = <T>(name: string | undefined, fn: () => Promise<T>): Promise<T> =>
  name?.startsWith('@moga/') && admin() ? asMogaHere.run(true, fn) : fn();
/** The token Hub calls send: the person signed in here, else MOGA's admin token (first, when acting as MOGA). */
export const token = () => ((moga || asMogaHere.getStore()) && admin()) || session()?.token || admin();
/** Whether Hub calls go as MOGA itself rather than as a person. */
export const actingAsMoga = () => !!admin() && token() === admin();
const bearer = (t: string | undefined): Record<string, string> => (t ? { authorization: `Bearer ${t}` } : {});
export const authed = (): Record<string, string> => bearer(token());
/** MOGA's review (hub_review, hub_trust, hub_users): its admin token when set, whoever is signed in. */
export const adminAuthed = (): Record<string, string> => bearer(admin() || token());
