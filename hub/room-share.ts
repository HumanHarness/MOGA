// A project's public link, kept in the project's own room (docs/decisions/hub.md#public-shares): the room is the one
// place that says whether a link opens, and it counts the link's visits for its owner. The link names the room by its
// Durable Object id and proves itself with a secret, `sh_<room id>.<secret>`, so the Worker finds the room without
// reading any table, and D1 is never written when someone opens a link.
//
// The room keeps, beside the project (hub/room.ts):
//   sh:rec                 the link: its secret, what it shows, who last set it, MOGA's take-down reason
//   sh:views               every open by someone outside the project's space, since the link was turned on
//   sh:d:<day>             that UTC day's opens and distinct visitors, kept DAYS days
//   sh:salt:<day>          a random salt for the day; a visitor is an HMAC of their IP under it, never the IP
//   sh:v:<day>:<visitor>   who opened on that day; salts and visitors are deleted after 2 days
// The counts are for the owner alone (Settings and the share dialog); MOGA reads none of them: its own product
// analytics are PostHog's.
//
// The room answers one ask at a time (Room.fetch runs each in its turn), so an open reads and counts in one step and a
// visitor opening twice at once counts once. Resetting mints a new secret, and sharing again after a stop mints one too:
// a link its owner ended never opens again. formal/share/Share.tla checks the three (`pnpm verify:share`).
import { SHARE_PARTS, type SharePart } from '../ops/package-format.ts';
import { LEGACY_LINK } from './legacy.ts';

/** How a room keeps its link: the part of a Durable Object's storage it uses (a Map stands in for it on Node). */
export interface ShareStore {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(o: { prefix: string }): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
}

export type ShareRec = {
  secret: string;
  allow_copy: boolean;
  allow_download: boolean;
  /** the composition it opens on, else the project's first */
  start: string | null;
  include: SharePart[];
  /** MOGA's reason, while it took the link down */
  taken_down: string | null;
  /** who turned it on or last changed it */
  by: string;
  created: string;
  updated: string;
};
export type ShareDay = { day: string; opens: number; visitors: number };
export type ShareStats = { views: number; days: ShareDay[] };

export type ShareAsk =
  | { op: 'get' }
  | { op: 'set'; project: string; by: string; set: Partial<Pick<ShareRec, 'allow_copy' | 'allow_download' | 'start' | 'include'>> }
  | { op: 'stop' }
  | { op: 'reset'; by: string }
  | { op: 'check'; secret: string }
  | { op: 'down'; secret: string; reason: string | null }
  | { op: 'count'; secret: string; ip: string };

/** How many UTC days of daily counts a link keeps (its owner sees the last 30). */
export const DAYS = 90;
/** The secret in a link: 22 base32 letters (110 bits). */
export const SECRET = /^[a-z2-7]{22}$/;
/** A link: the room's Durable Object id (64 hex in Cloudflare; a project's own id on a Hub on Node), then its secret. */
export const SHARE_TOKEN = /^sh_([A-Za-z0-9]{8,64})\.([a-z2-7]{22})$/;

/** The secret a link holds for room (null: not this room's link). A link made before rooms kept links names no room
 * (legacy.ts): its secret alone, checked by the room it was found for. */
export function linkSecret(token: string, room: string | undefined): string | null {
  const old = LEGACY_LINK.exec(token);
  if (old) return old[1]!;
  const m = SHARE_TOKEN.exec(token);
  return m && (!room || m[1] === room) ? m[2]! : null;
}

export const newSecret = () => [...crypto.getRandomValues(new Uint8Array(22))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'.charAt(b & 31)).join('');
export const tokenOf = (room: string, secret: string) => `sh_${room}.${secret}`;
export const dayOf = (at = new Date()) => at.toISOString().slice(0, 10);

/** The same answer for every wrong secret, whatever letter it differs at. */
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmac(salt: string, ip: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip)));
  return Array.from(sig.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class ShareCore {
  private s: ShareStore;
  private now: () => Date;
  constructor(store: ShareStore, now: () => Date = () => new Date()) {
    this.s = store;
    this.now = now;
  }

  /** The link a viewer's token names, when it is this room's (room: its id) and its secret is the link's now (taken
   * down or not). */
  async linkOf(token: string, room: string | undefined): Promise<ShareRec | null> {
    const secret = linkSecret(token, room);
    return secret ? ((await this.answer({ op: 'check', secret })) as { share: ShareRec | null }).share : null;
  }

  /** The link, when the secret is its own (taken down or not: the caller says why it does not open). */
  private async own(secret: string): Promise<ShareRec | null> {
    const rec = await this.s.get<ShareRec>('sh:rec');
    return rec && SECRET.test(secret) && same(rec.secret, secret) ? rec : null;
  }

  async stats(): Promise<ShareStats> {
    const views = (await this.s.get<number>('sh:views')) ?? 0;
    const days = [...(await this.s.list<ShareDay>({ prefix: 'sh:d:' })).values()].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 30);
    return { views, days };
  }

  async answer(a: ShareAsk, project?: string): Promise<unknown> {
    const t = this.now().toISOString();
    switch (a.op) {
      case 'get': {
        const rec = (await this.s.get<ShareRec>('sh:rec')) ?? null;
        return { share: rec, ...(rec ? await this.stats() : { views: 0, days: [] }) };
      }
      case 'set': {
        const had = await this.s.get<ShareRec>('sh:rec');
        const set = a.set;
        const include = set.include ? [...new Set(set.include.filter((x) => (SHARE_PARTS as readonly string[]).includes(x)))].sort() : (had?.include ?? []);
        const rec: ShareRec = {
          // the same link while it lasts; a new one after a stop, so an ended link never opens again
          secret: had?.secret ?? newSecret(),
          allow_copy: set.allow_copy ?? had?.allow_copy ?? true,
          allow_download: set.allow_download ?? had?.allow_download ?? false,
          start: set.start !== undefined ? set.start : (had?.start ?? null),
          include,
          taken_down: had?.taken_down ?? null,
          by: a.by,
          created: had?.created ?? t,
          updated: t,
        };
        // the room's name (its cloud project's id), kept once, as a WebSocket's first join keeps it
        const named = await this.s.get<string>('name');
        await this.s.put({ 'sh:rec': rec, ...(named ? {} : { name: a.project }) });
        return { share: rec, created: !had };
      }
      case 'stop': {
        const had = (await this.s.get<ShareRec>('sh:rec')) ?? null;
        const keys = [...(await this.s.list({ prefix: 'sh:' })).keys()];
        if (keys.length) await this.s.delete(keys);
        return { had };
      }
      case 'reset': {
        const had = await this.s.get<ShareRec>('sh:rec');
        if (!had) return { share: null };
        const rec = { ...had, secret: newSecret(), by: a.by, updated: t };
        await this.s.put({ 'sh:rec': rec });
        return { share: rec, was: had.secret };
      }
      case 'check': {
        const rec = await this.own(a.secret);
        return rec ? { share: rec, project: project ?? (await this.s.get<string>('name')) ?? null } : { share: null };
      }
      case 'down': {
        const rec = await this.own(a.secret);
        if (!rec) return { share: null };
        const next = { ...rec, taken_down: a.reason };
        await this.s.put({ 'sh:rec': next });
        return { share: next, project: (await this.s.get<string>('name')) ?? null };
      }
      case 'count':
        return { counted: await this.count(a.secret, a.ip) };
    }
  }

  /** One open by someone outside the project's space: counted only while the secret is still the link's (checked again
   * here, in the same turn as the count), and once a day per visitor. */
  private async count(secret: string, ip: string): Promise<boolean> {
    const rec = await this.own(secret);
    if (!rec || rec.taken_down) return false;
    const day = dayOf(this.now());
    let salt = await this.s.get<string>(`sh:salt:${day}`);
    if (!salt) {
      salt = newSecret() + newSecret();
      await this.s.put({ [`sh:salt:${day}`]: salt });
      await this.prune(day);
    }
    const visitor = `sh:v:${day}:${await hmac(salt, ip || 'unknown')}`;
    const fresh = !(await this.s.get(visitor));
    const was = (await this.s.get<ShareDay>(`sh:d:${day}`)) ?? { day, opens: 0, visitors: 0 };
    await this.s.put({
      'sh:views': ((await this.s.get<number>('sh:views')) ?? 0) + 1,
      [`sh:d:${day}`]: { day, opens: was.opens + 1, visitors: was.visitors + (fresh ? 1 : 0) },
      ...(fresh ? { [visitor]: 1 } : {}),
    });
    return true;
  }

  /** Lets go of the salts and visitors of days before yesterday, and the daily counts past DAYS. */
  private async prune(today: string) {
    const yesterday = dayOf(new Date(Date.parse(today) - 864e5));
    const oldest = dayOf(new Date(Date.parse(today) - DAYS * 864e5));
    const gone: string[] = [];
    for (const k of (await this.s.list({ prefix: 'sh:salt:' })).keys()) if (k.slice(8) < yesterday) gone.push(k);
    for (const k of (await this.s.list({ prefix: 'sh:v:' })).keys()) if (k.slice(5, 15) < yesterday) gone.push(k);
    for (const k of (await this.s.list({ prefix: 'sh:d:' })).keys()) if (k.slice(5) < oldest) gone.push(k);
    if (gone.length) await this.s.delete(gone);
  }
}

/** A Durable Object's storage, as a Map in memory (a Hub on Node, tests). */
export function memoryStore(): ShareStore & { all: Map<string, unknown> } {
  const all = new Map<string, unknown>();
  return {
    all,
    get: async <T>(k: string) => all.get(k) as T | undefined,
    list: async <T>(o: { prefix: string }) => new Map([...all].filter(([k]) => k.startsWith(o.prefix)).sort(([a], [b]) => (a < b ? -1 : 1))) as Map<string, T>,
    put: async (e: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(e)) all.set(k, structuredClone(v));
    },
    delete: async (keys: string[]) => keys.filter((k) => all.delete(k)).length,
  };
}
