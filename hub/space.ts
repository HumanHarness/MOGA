// A space: whose cloud storage the Hub counts (docs/decisions/hub.md#quota). Today each person has one, named by
// their id; an organization will be one too, named by its own id, its members sharing its quota, its seats and its
// content. A space is a Durable Object with its own SQLite: what it holds and the bytes that come to, kept as each
// holding comes and goes, so a quota check reads one row and never scans, and checking and taking room are one step.
//
//   holds(hash, size, n)   each content the space keeps, counted once however often it is used (n: by how many scopes)
//   refs(scope, hash)      what uses it: s:<snapshot>, r:<project> (a live-synced room's files now), v:<package hash>
//                          (a private package's version, or one waiting for review: its file as pkg:<hash>, and its
//                          media's chunks). The record of which chunks a snapshot and a room use: D1 keeps none.
//   gone(project, hash)    chunks a room's files stopped pointing at: kept 30 days outside the quota (a deleted file
//                          can come back), readable by the project's owner, then let go by the daily cron
//   meta(k, v)             used: the bytes held; built: when the space was last rebuilt from D1; seats (for later)
//   sessions(token_hash)   a person's own space: the sessions they signed in with, so checking a token reads no D1;
//                          their organizations and roles (space-orgs.ts) also say what they may act for
//   members(user, role)    an organization's space: who belongs, and its profile (space-orgs.ts)
//
// D1 keeps one count per chunk: how many spaces hold it (chunks.spaces). The sweep deletes a chunk only when no space
// and no package holds it, so a space counts a chunk up before it keeps it and down after it lets it go: a step cut
// off between the two leaves the count too high, which keeps a chunk too long and never loses one. A space never built
// is built from its packages in D1. A space's packages are put in line with D1 after each publish, and once a day. A
// space lets go of what rooms let go 30 days ago, and of lapsed reservations, by its own alarm (Space.alarm): no cron
// has to know every space.
//
// It also keeps the list of its cloud projects (space-projects.ts), and a person's curve presets and favorites
// (space-personal.ts), telling each package's tally who keeps it (tally.ts).
import { type Env, type Role } from './base.ts';
import { orgStateOf } from './org-life.ts';
import { orgAfter, owed, paymentOf, prepaidAfter, type OrgSubEvent, type PrepaidEvent, type PrepaidRecord } from './org-pay.ts';
import { subAfter, type SubEvent, type SubMode, type SubscriptionRecord } from './sub-life.ts';
import { ProjectList, type ListAnswer, type ListAsk } from './space-projects.ts';
import { isRenderAsk, RenderList, renderItems, type RenderAnswer, type RenderAsk } from './space-renders.ts';
import { Personal, sendOwed, type PersonalAnswer, type PersonalAsk } from './space-personal.ts';
import { dropLegacyPerson, legacyPerson } from './legacy.ts';
import { OrgRecords, type Member, type OrgsAnswer, type OrgsAsk } from './space-orgs.ts';
import { AuditLog, sendAudit, type AuditAnswer, type AuditAsk, type AuditRecord } from './space-audit.ts';
import { chunkSizes, countChunks } from './ledger.ts';
export { chunkSizes };

export type { Role, Member };
export type { SubEvent, SubscriptionRecord, SubscriptionStatus, TestSubEvent, TestSubscriptionRecord } from './sub-life.ts';
export type { BillingInterval, OrgProfile, OrgSubEvent, OrgSubscription, PaidPlan, PayKind, PrepaidEvent, PrepaidRecord } from './org-pay.ts';
export { addMonths } from './org-pay.ts';

export type Item = { hash: string; size: number };
export type Gone = { project: string; hash: string; at: string };
type Row = Record<string, unknown>;

/** What the space needs of SQLite: a statement's rows, and a transaction (undone when fn throws). */
export interface Sql {
  all(q: string, ...a: unknown[]): Row[];
  tx<T>(fn: () => T): T;
}

export type Ask =
  | ListAsk
  | RenderAsk
  | { op: 'used' }
  /** keep these for scope; refused (nothing kept) when the space would go over limit; dry: only say what it adds */
  | { op: 'link'; scope: string; items: Item[]; limit?: number | null; dry?: boolean }
  /** let these go (all the scope's when hashes is left out); keep: a room's, kept 30 days as gone; drop: also forget
   * the project's gone ones (the project is deleted) */
  | { op: 'unlink'; scope: string; hashes?: string[]; keep?: boolean; drop?: boolean }
  /** whether any of these scopes uses hash, or (project) the project's room let it go in the last 30 days */
  | { op: 'reads'; scopes: string[]; project?: string; hash: string }
  /** these scopes' items, to move them to another space */
  | { op: 'export'; scopes: string[] }
  /** lets go what rooms let go before this time, and reservations not used since `reserved` (a day ago) */
  | { op: 'expire'; before: string; reserved?: string }
  /** takes room for one upload before its first chunk (sync.md#media-quota): its chunks, as link with a limit, kept as
   * scope u:<project>:<sha256> until the room links the file (settle) or the reservation lapses */
  | { op: 'reserve'; scope: string; items: Item[]; limit: number | null }
  /** whether the space holds this chunk (a reservation's chunk may be sent though the space is full) and, when it
   * does under a reservation, keeps the reservation alive */
  | { op: 'holds'; hash: string }
  /** a room's files now point at these chunks: the reservations of project whose chunks the room holds are let go */
  | { op: 'settle'; project: string }
  /** a deleted project's reservations, every u:<project>:* scope, let go whether or not the room linked them */
  | { op: 'release'; project: string }
  /** make the scopes starting with prefix exactly these */
  | { op: 'replace'; prefix: string; scopes: Record<string, Item[]> }
  /** forget everything and hold exactly these (and these gone from rooms) */
  | { op: 'reset'; scopes: Record<string, Item[]>; gone?: Gone[] }
  /** a person's session: keep it (login), check it, or end it (logout); hash: the sha256 of its token */
  | { op: 'login' | 'session' | 'logout'; hash: string }
  | OrgsAsk
  /** a person's plan (plans.ts): read it, or change it */
  | { op: 'plan'; set?: Partial<PlanRecord> }
  /** a person's Waffo Test Mode subscription (billing.ts): read it, or apply one verified test event atomically */
  | { op: 'test_sub'; apply?: SubEvent }
  /** a person's live Waffo subscription (billing-live.ts): read it, or apply one verified live event atomically */
  | { op: 'live_sub'; apply?: SubEvent }
  /** an organization's seat subscription: apply one verified event atomically (billing.ts), deduplicated */
  | { op: 'org_event'; event: OrgSubEvent }
  /** a person's prepaid period (billing.ts): read it, or apply one paid one-time order atomically, deduplicated */
  | { op: 'prepaid'; apply?: PrepaidEvent }
  | PersonalAsk
  /** take the person's own data kept in D1 before spaces kept it, if not yet (legacy.ts), and let D1's rows go */
  | { op: 'carry' }
  | AuditAsk;
/** What a person pays for (plans.ts): their plan until when (null: no end), the trial every new account starts with,
 * and storage bought for a while (bytes until when), stacked on the plan's. */
export type PlanRecord = { plan: string; until: string | null; trial: string | null; grants: { bytes: number; until: string }[] };
export type BillingOutcome = 'applied' | 'duplicate' | 'stale' | 'live_plan' | 'review' | 'retry';
export type Answer = Partial<ListAnswer> &
  RenderAnswer &
  OrgsAnswer &
  PersonalAnswer &
  AuditAnswer & {
    used: number;
    ok?: boolean;
    adds?: number;
    rebuild?: true;
    scopes?: Record<string, Item[]>;
    plan?: PlanRecord | null;
    testSub?: SubscriptionRecord | null;
    liveSub?: SubscriptionRecord | null;
    prepaid?: PrepaidRecord | null;
    billingOutcome?: BillingOutcome;
    /** a repeat: whether its order was given something */
    billingGiven?: boolean;
    /** the order was heard to have ended, whatever came since */
    billingEnded?: boolean;
    /** a repeat of a payment that waits, or waited, for review */
    billingHeld?: boolean;
    /** a link's chunks the Hub lacks (or is deleting): nothing was kept */
    missing?: string[];
  };

/** The asks of a person's own data, which their space takes from D1 first (SpaceHost.carry). */
const PERSONAL = new Set<string>(['presets', 'favorites', 'favorite', 'profile', 'index', 'quota']);

/** How long a new account tries Plus (plans.ts TRIAL_DAYS). */
const TRIAL_MS = 14 * 24 * 3_600_000;

/** How long a chunk a room no longer points at is kept (a deleted file can come back). */
export const ROOM_KEEP_MS = 30 * 24 * 3_600_000;
/** How long a reservation lasts after its last chunk (sync.md#media-quota): a device away longer reserves again. */
export const RESERVE_MS = 24 * 3_600_000;

/** A chunk's hash, as D1 counts it (a package's own file, pkg:<hash>, is not one). */
const isChunk = (h: string) => h.startsWith('sha256-');

export class SpaceCore {
  private sql: Sql;
  /** its cloud projects (space-projects.ts) */
  private list: ProjectList;
  /** its cloud renders (space-renders.ts) */
  private renders: RenderList;
  /** a person's own: curve presets, favorites (space-personal.ts) */
  personal: Personal;
  /** its own audit trail, copied to D1's (space-audit.ts) */
  audit: AuditLog;
  /** an organization's profile and roster, a person's organizations (space-orgs.ts) */
  private records: OrgRecords;
  constructor(sql: Sql) {
    this.sql = sql;
    this.list = new ProjectList(sql);
    this.renders = new RenderList(sql);
    sql.all(`CREATE TABLE IF NOT EXISTS holds (hash TEXT PRIMARY KEY, size INTEGER NOT NULL, n INTEGER NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS refs (scope TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (scope, hash))`);
    sql.all(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)`);
    sql.all(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, used_at TEXT NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS gone (project TEXT NOT NULL, hash TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (project, hash))`);
    sql.all(`CREATE TABLE IF NOT EXISTS billing_events (k TEXT PRIMARY KEY, at TEXT NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS reserved (scope TEXT PRIMARY KEY, at TEXT NOT NULL)`);
    this.personal = new Personal(sql);
    this.audit = new AuditLog(sql);
    this.records = new OrgRecords(sql);
  }

  /** chunks the last ask began holding (firsts) and stopped holding (lasts): what D1's counts move by */
  moves = { firsts: [] as string[], lasts: [] as string[] };

  /** held: in use, or gone from a room and still kept */
  private held(h: string): boolean {
    return !!this.sql.all(`SELECT 1 FROM holds WHERE hash = ? UNION ALL SELECT 1 FROM gone WHERE hash = ? LIMIT 1`, h, h).length;
  }
  private heldAll(): Set<string> {
    return new Set(this.sql.all(`SELECT hash FROM holds UNION SELECT hash FROM gone`).map((r) => String(r.hash)));
  }

  /** the chunks an ask would begin holding: D1 counts them up before the space keeps them */
  wouldHold(a: Ask): string[] {
    const items =
      (a.op === 'link' && !a.dry) || a.op === 'reserve'
        ? a.items
        : a.op === 'render_add'
          ? renderItems(a.row)
          : a.op === 'replace' || a.op === 'reset'
            ? Object.values(a.scopes).flat()
            : [];
    const gone = a.op === 'reset' ? (a.gone ?? []).map((g) => g.hash) : [];
    return [...new Set([...items.map((i) => i.hash), ...gone])].filter((h) => isChunk(h) && !this.held(h));
  }

  private org(): Answer {
    return { used: this.used(), ...this.records.org() };
  }

  private session(op: 'login' | 'session' | 'logout', hash: string): Answer {
    const t = new Date().toISOString();
    if (op === 'login') this.sql.all(`INSERT INTO sessions (token_hash, created_at, used_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, hash, t, t);
    // a person's first sign-in starts their trial (plans.ts TRIAL_DAYS of Plus), once
    if (op === 'login' && this.meta('plan') === undefined)
      this.setMeta('plan', JSON.stringify({ plan: 'free', until: null, trial: new Date(Date.now() + TRIAL_MS).toISOString(), grants: [] }));
    if (op === 'logout') this.sql.all(`DELETE FROM sessions WHERE token_hash = ?`, hash);
    if (op !== 'session') return { used: this.used(), ok: true };
    const had = this.sql.all(`SELECT used_at FROM sessions WHERE token_hash = ?`, hash)[0];
    // when it was last used, to the day: enough to tell a live session from a forgotten one, written once a day
    if (had && String(had.used_at).slice(0, 10) !== t.slice(0, 10)) this.sql.all(`UPDATE sessions SET used_at = ? WHERE token_hash = ?`, t, hash);
    return { used: this.used(), ok: !!had, ...(had ? this.records.mine() : {}) };
  }

  private meta(k: string): unknown {
    return this.sql.all(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v;
  }
  private setMeta(k: string, v: unknown) {
    this.sql.all(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
  }
  used(): number {
    return Number(this.meta('used') ?? 0);
  }

  private sub(mode: SubMode): SubscriptionRecord | null {
    const raw = this.meta(`${mode}_sub`);
    return raw ? (JSON.parse(String(raw)) as SubscriptionRecord) : null;
  }

  /** One verified subscription event, each once, and each change of plan once whatever event says it. A test event never
   * touches a person MOGA set a paid plan for. */
  private applySub(mode: SubMode, ev: SubEvent): Answer {
    const key = mode === 'test' ? 'testSub' : 'liveSub';
    return this.sql.tx(() => {
      const cur = this.sub(mode);
      const seen = (k: string) => this.sql.all(`SELECT 1 FROM billing_events WHERE k = ?`, k).length > 0;
      const record = (k: string) => this.sql.all(`INSERT INTO billing_events (k, at) VALUES (?, ?) ON CONFLICT DO NOTHING`, k, ev.now);
      const change = mode === 'test' && ev.change ? JSON.stringify([mode, 'change', ev.externalId]) : null;
      const changed = change !== null && seen(change);
      const changes = ev.eventType === 'subscription.plan_changed';
      if (changes && changed) return { used: this.used(), [key]: cur, billingOutcome: 'duplicate' as const };
      // a change seen but never applied was stale, and is again: a duplicate says it is applied
      if (seen(ev.dedupKey)) return { used: this.used(), [key]: cur, billingOutcome: changes && change ? ('stale' as const) : ('duplicate' as const) };
      const planRaw = this.meta('plan');
      const live = planRaw ? (JSON.parse(String(planRaw)) as PlanRecord) : null;
      if (mode === 'test' && live && live.plan !== 'free' && (!live.until || live.until > ev.now)) {
        return { used: this.used(), [key]: cur, billingOutcome: 'live_plan' as const };
      }
      record(ev.dedupKey);
      const next = subAfter(mode, cur, ev, mode === 'test' && !changes && (!change || changed));
      if (next === 'stale') return { used: this.used(), [key]: cur, billingOutcome: 'stale' as const };
      if (change) record(change);
      this.setMeta(`${mode}_sub`, JSON.stringify(next));
      return { used: this.used(), [key]: next, billingOutcome: 'applied' as const };
    });
  }

  /** One verified payment event for this organization's seats, applied as org-pay.ts says, each event once. */
  private applyOrgEvent(ev: OrgSubEvent): Answer {
    return this.sql.tx(() => {
      const { org: had, members } = this.org();
      const once = ev.kind === 'prepaid' || ev.kind === 'seats' ? JSON.stringify([ev.mode, ev.orderId]) : null;
      const change = ev.kind === 'change' && ev.eventType === 'subscription.plan_changed' ? JSON.stringify([ev.mode, 'change', ev.externalId]) : null;
      const receipt = once ?? change;
      const seen = (key: string) => this.sql.all('SELECT 1 FROM billing_events WHERE k = ?', key).length > 0;
      const record = (key: string) => this.sql.all('INSERT INTO billing_events (k, at) VALUES (?, ?) ON CONFLICT DO NOTHING', key, ev.now);
      const payment = receipt ? null : paymentOf(ev);
      const ended = JSON.stringify([ev.mode, 'ended', ev.orderId]);
      // how far this order was given; the order paying now says so itself when it is from before this was kept
      const upto = JSON.stringify([ev.mode, 'until', ev.orderId]);
      const until =
        (this.sql.all('SELECT at FROM billing_events WHERE k = ?', upto)[0]?.at as string | undefined) ??
        (had?.sub?.orderId === ev.orderId && had.sub.eventAt ? had.sub.periodEnd : null);
      // looked at before the event's own id: a delivery cut off before D1 heard of it says the same again
      if (payment && seen('review:' + payment)) return { ...this.org(), billingOutcome: 'review' as const, billingHeld: true };
      if (ev.settled || (receipt ? seen(receipt) : seen(ev.dedupKey)))
        return { ...this.org(), billingOutcome: 'duplicate' as const, billingGiven: !!until, billingEnded: seen(ended) };
      if (receipt && seen('review:' + receipt)) return { ...this.org(), billingOutcome: 'review' as const, billingHeld: true };
      if (receipt && ev.occupancy && (this.records.revision() !== ev.occupancy.revision || this.records.inviting()))
        return { ...this.org(), billingOutcome: 'retry' as const };
      if (ev.eventType === 'subscription.canceled') record(ended);
      const fresh = !seen(ev.dedupKey);
      record(ev.dedupKey);
      const bare = payment && !ev.periodEnd ? 'paid:' + payment : null;
      const given = bare ? seen(bare) : !!payment && !!until && ev.periodEnd! <= until;
      const over = !once && ev.eventType !== 'subscription.canceled' && (ev.ended || seen(ended));
      let next = !had || !fresh || given || over ? ('stale' as const) : orgAfter(had, ev);
      // a charge that went through and opens nothing is as good as not applied
      if (payment && next !== 'stale' && orgStateOf(next, ev.now) === 'suspended') next = 'stale';
      if (next === 'stale' && fresh && !once && !(bare && given) && owed(had ?? null, ev, until)) {
        record('review:' + (receipt ?? payment));
        return { ...this.org(), billingOutcome: 'review' as const };
      }
      if (bare) record(bare);
      if (receipt && (once || next !== 'stale')) {
        const taken = (members?.length ?? 0) + (ev.occupancy?.invitations ?? 0);
        if (next === 'stale' || ev.seats < taken || (change && (ev.review || (ev.quote && ev.quote.base !== had?.seats)))) {
          record('review:' + receipt);
          return { ...this.org(), billingOutcome: 'review' as const };
        }
        record(receipt);
      }
      if (next === 'stale') return { ...this.org(), billingOutcome: 'stale' as const, billingGiven: given, billingEnded: seen(ended) };
      if (payment && next.sub?.periodEnd)
        this.sql.all('INSERT INTO billing_events (k, at) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET at = excluded.at', upto, next.sub.periodEnd);
      this.setMeta('org', JSON.stringify(next));
      return { ...this.org(), billingOutcome: 'applied' as const };
    });
  }

  private prepaid(): PrepaidRecord | null {
    const raw = this.meta('test_prepaid');
    return raw ? (JSON.parse(String(raw)) as PrepaidRecord) : null;
  }

  /** One paid one-time order for this person's own plan, applied as org-pay.ts says, each order once. */
  private applyPrepaid(ev: PrepaidEvent): Answer {
    return this.sql.tx(() => {
      const cur = this.prepaid();
      // the provider may tell of one order under several event ids; Hubs before this kept only those
      const keys = [ev.dedupKey, JSON.stringify(['test', ev.orderId])];
      if (cur?.orderId === ev.orderId || this.sql.all(`SELECT 1 FROM billing_events WHERE k IN (?, ?)`, ...keys).length)
        return { used: this.used(), prepaid: cur, billingOutcome: 'duplicate' as const };
      for (const k of keys) this.sql.all(`INSERT INTO billing_events (k, at) VALUES (?, ?) ON CONFLICT DO NOTHING`, k, ev.now);
      const next = prepaidAfter(cur, ev);
      if (next === 'stale') return { used: this.used(), prepaid: cur, billingOutcome: 'stale' as const };
      this.setMeta('test_prepaid', JSON.stringify(next));
      return { used: this.used(), prepaid: next, billingOutcome: 'applied' as const };
    });
  }

  answer(a: Ask): Answer {
    this.moves = { firsts: [], lasts: [] };
    if (a.op === 'login' || a.op === 'session' || a.op === 'logout') return this.session(a.op, a.hash);
    if (a.op === 'projects' || a.op === 'project' || a.op === 'project_add' || a.op === 'project_set' || a.op === 'project_drop')
      return { used: this.used(), ...this.list.answer(a) };
    if (a.op === 'invite' || a.op === 'org' || a.op === 'member' || a.op === 'orgs' || a.op === 'hand' || a.op === 'ending')
      return { used: this.used(), ...this.records.answer(a) };
    if (a.op === 'audit_add' || a.op === 'audit_sent') return { used: this.used(), ...this.audit.answer(a) };
    if (PERSONAL.has(a.op) || a.op === 'fans_sent' || a.op === 'index_sent') return { used: this.used(), ...this.personal.answer(a as PersonalAsk) };
    if (a.op === 'plan') {
      const had = this.meta('plan');
      if (a.set)
        this.setMeta('plan', JSON.stringify({ plan: 'free', until: null, trial: null, grants: [], ...(had ? JSON.parse(String(had)) : {}), ...a.set }));
      const now = this.meta('plan');
      return {
        used: this.used(),
        plan: now ? (JSON.parse(String(now)) as PlanRecord) : null,
        testSub: this.sub('test'),
        liveSub: this.sub('live'),
        prepaid: this.prepaid(),
      };
    }
    if (a.op === 'test_sub') return a.apply ? this.applySub('test', a.apply) : { used: this.used(), testSub: this.sub('test') };
    if (a.op === 'live_sub') return a.apply ? this.applySub('live', a.apply) : { used: this.used(), liveSub: this.sub('live') };
    if (a.op === 'org_event') return this.applyOrgEvent(a.event);
    if (a.op === 'prepaid') return a.apply ? this.applyPrepaid(a.apply) : { used: this.used(), prepaid: this.prepaid() };
    if (a.op === 'reset') return this.reset(a.scopes, a.gone ?? []);
    if (this.meta('built') === undefined) return { used: 0, rebuild: true };
    if (a.op === 'used') return { used: this.used() };
    if (a.op === 'link') return this.link(a.scope, a.items, a.limit ?? null, !!a.dry);
    if (a.op === 'unlink') return this.sql.tx(() => (this.unlink(a.scope, a.hashes, !!a.keep, !!a.drop), { used: this.used() }));
    if (a.op === 'reads') return { used: this.used(), ok: this.reads(a.scopes, a.hash, a.project) };
    if (a.op === 'export') return { used: this.used(), scopes: this.export(a.scopes) };
    if (a.op === 'expire') return this.sql.tx(() => this.expire(a.before, a.reserved));
    if (a.op === 'reserve') return this.reserve(a.scope, a.items, a.limit);
    if (a.op === 'holds') return { used: this.used(), ok: this.holds(a.hash) };
    if (a.op === 'settle') return this.sql.tx(() => this.settle(a.project));
    if (a.op === 'release') return this.sql.tx(() => this.settle(a.project, true));
    if (a.op === 'replace') return this.replace(a.prefix, a.scopes);
    if (isRenderAsk(a)) return this.renders.answer(a, this.renderHooks);
    throw new Error(`a space does not answer ${a.op}`);
  }

  private link(scope: string, items: Item[], limit: number | null, dry: boolean): Answer {
    // what the space does not hold yet; a space answers one ask at a time, so nothing comes between this and keeping it
    const fresh = new Map(items.filter((i) => !this.sql.all(`SELECT 1 FROM holds WHERE hash = ?`, i.hash).length).map((i) => [i.hash, i.size]));
    const adds = [...fresh.values()].reduce((n, s) => n + s, 0);
    const used = this.used();
    if (adds && limit !== null && used + adds > limit) return { used, ok: false, adds };
    if (!dry) this.sql.tx(() => this.add(scope, items));
    return { used: this.used(), ok: true, adds };
  }

  private add(scope: string, items: Item[]) {
    let used = this.used();
    for (const i of items) {
      if (this.sql.all(`SELECT 1 FROM refs WHERE scope = ? AND hash = ?`, scope, i.hash).length) continue;
      if (isChunk(i.hash) && !this.held(i.hash)) this.moves.firsts.push(i.hash);
      this.sql.all(`INSERT INTO refs (scope, hash) VALUES (?, ?)`, scope, i.hash);
      // a file the room let go came back: in use again, not gone
      if (scope.startsWith('r:')) this.sql.all(`DELETE FROM gone WHERE project = ? AND hash = ?`, scope.slice(2), i.hash);
      const had = this.sql.all(`SELECT n FROM holds WHERE hash = ?`, i.hash)[0];
      if (had) this.sql.all(`UPDATE holds SET n = n + 1 WHERE hash = ?`, i.hash);
      else {
        this.sql.all(`INSERT INTO holds (hash, size, n) VALUES (?, ?, 1)`, i.hash, i.size);
        used += i.size;
      }
    }
    this.setMeta('used', used);
  }

  private unlink(scope: string, hashes?: string[], keep = false, drop = false) {
    const gone = hashes ?? this.sql.all(`SELECT hash FROM refs WHERE scope = ?`, scope).map((r) => String(r.hash));
    const project = scope.startsWith('r:') ? scope.slice(2) : null;
    let used = this.used();
    const t = new Date().toISOString();
    for (const h of gone) {
      if (!this.sql.all(`SELECT 1 FROM refs WHERE scope = ? AND hash = ?`, scope, h).length) continue;
      this.sql.all(`DELETE FROM refs WHERE scope = ? AND hash = ?`, scope, h);
      if (keep && project)
        this.sql.all(`INSERT INTO gone (project, hash, at) VALUES (?, ?, ?) ON CONFLICT (project, hash) DO UPDATE SET at = excluded.at`, project, h, t);
      const had = this.sql.all(`SELECT n, size FROM holds WHERE hash = ?`, h)[0]!;
      if (Number(had.n) > 1) this.sql.all(`UPDATE holds SET n = n - 1 WHERE hash = ?`, h);
      else {
        this.sql.all(`DELETE FROM holds WHERE hash = ?`, h);
        used -= Number(had.size);
        if (isChunk(h) && !this.held(h)) this.moves.lasts.push(h);
      }
    }
    if (drop && project) this.letGo(this.sql.all(`DELETE FROM gone WHERE project = ? RETURNING hash`, project));
    this.setMeta('used', used);
  }

  /** gone rows just deleted: the chunks among them the space no longer holds at all */
  private letGo(rows: Row[]) {
    for (const h of new Set(rows.map((r) => String(r.hash)))) if (isChunk(h) && !this.held(h)) this.moves.lasts.push(h);
  }

  /** When something here next needs letting go (expire), as a time; null when nothing does. */
  due(): number | null {
    const g = this.sql.all(`SELECT min(at) AS at FROM gone`)[0]?.at;
    const r = this.sql.all(`SELECT min(at) AS at FROM reserved`)[0]?.at;
    // a package's tally not yet told of a favorite, D1's row of the profile, or D1's audit trail: now (Space.wake)
    const owed = this.personal.owed().length || this.personal.indexDue() || this.audit.owed().length ? Date.now() : NaN;
    const t = [g ? Date.parse(String(g)) + ROOM_KEEP_MS : NaN, r ? Date.parse(String(r)) + RESERVE_MS : NaN, owed].filter((x) => !Number.isNaN(x));
    return t.length ? Math.min(...t) : null;
  }

  private expire(before: string, reserved?: string): Answer {
    this.letGo(this.sql.all(`DELETE FROM gone WHERE at < ? RETURNING hash`, before));
    // a reservation no chunk came for in a day: its device is away; it reserves again when back
    if (reserved)
      for (const r of this.sql.all(`DELETE FROM reserved WHERE at < ? RETURNING scope`, reserved)) {
        this.unlink(String(r.scope));
        this.renders.lapsed(String(r.scope)); // a cloud render left half way goes with its reservation
      }
    return { used: this.used() };
  }

  private renderHooks = {
    reserve: (scope: string, items: Item[], limit: number | null) => this.reserve(scope, items, limit),
    unreserve: (scope: string) => void this.sql.all(`DELETE FROM reserved WHERE scope = ?`, scope),
    unlink: (scope: string) => this.unlink(scope),
    used: () => this.used(),
    tx: <T>(fn: () => T) => this.sql.tx(fn),
  };

  private reserve(scope: string, items: Item[], limit: number | null): Answer {
    const r = this.link(scope, items, limit, false);
    if (r.ok)
      this.sql.all(`INSERT INTO reserved (scope, at) VALUES (?, ?) ON CONFLICT (scope) DO UPDATE SET at = excluded.at`, scope, new Date().toISOString());
    return r;
  }

  private holds(hash: string): boolean {
    const under = this.sql.all(`SELECT r.scope FROM refs r JOIN reserved x ON x.scope = r.scope WHERE r.hash = ?`, hash).map((r) => String(r.scope));
    for (const scope of under) this.sql.all(`UPDATE reserved SET at = ? WHERE scope = ?`, new Date().toISOString(), scope);
    return !!this.sql.all(`SELECT 1 FROM holds WHERE hash = ?`, hash).length;
  }

  /** all: release, every reservation of the project whether or not the room links it */
  private settle(project: string, all = false): Answer {
    const room = `r:${project}`;
    for (const r of this.sql.all(`SELECT scope FROM reserved WHERE substr(scope, 1, ?) = ?`, project.length + 3, `u:${project}:`)) {
      const scope = String(r.scope);
      const left = this.sql.all(
        `SELECT 1 FROM refs a WHERE a.scope = ? AND NOT EXISTS (SELECT 1 FROM refs b WHERE b.scope = ? AND b.hash = a.hash) LIMIT 1`,
        scope,
        room,
      );
      if (!all && left.length) continue;
      this.sql.all(`DELETE FROM reserved WHERE scope = ?`, scope);
      this.unlink(scope);
    }
    return { used: this.used() };
  }

  private reads(scopes: string[], hash: string, project?: string): boolean {
    if (scopes.some((s) => this.sql.all(`SELECT 1 FROM refs WHERE scope = ? AND hash = ?`, s, hash).length)) return true;
    return !!project && !!this.sql.all(`SELECT 1 FROM gone WHERE project = ? AND hash = ?`, project, hash).length;
  }

  private export(scopes: string[]): Record<string, Item[]> {
    const out: Record<string, Item[]> = {};
    for (const s of scopes) {
      const rows = this.sql.all(`SELECT r.hash, h.size FROM refs r JOIN holds h ON h.hash = r.hash WHERE r.scope = ?`, s);
      if (rows.length) out[s] = rows.map((r) => ({ hash: String(r.hash), size: Number(r.size) }));
    }
    return out;
  }

  private replace(prefix: string, scopes: Record<string, Item[]>): Answer {
    return this.sql.tx(() => {
      const had = this.sql.all(`SELECT DISTINCT scope FROM refs WHERE substr(scope, 1, ?) = ?`, prefix.length, prefix).map((r) => String(r.scope));
      for (const s of had) if (!(s in scopes)) this.unlink(s);
      for (const [s, items] of Object.entries(scopes)) this.add(s, items);
      return { used: this.used() };
    });
  }

  private reset(scopes: Record<string, Item[]>, gone: Gone[]): Answer {
    return this.sql.tx(() => {
      const before = this.heldAll();
      this.sql.all(`DELETE FROM refs`);
      this.sql.all(`DELETE FROM holds`);
      this.sql.all(`DELETE FROM gone`);
      this.setMeta('used', 0);
      for (const [s, items] of Object.entries(scopes)) this.add(s, items);
      for (const g of gone) this.sql.all(`INSERT INTO gone (project, hash, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, g.project, g.hash, g.at);
      this.setMeta('built', new Date().toISOString());
      const after = this.heldAll();
      this.moves = {
        firsts: [...after].filter((h) => isChunk(h) && !before.has(h)),
        lasts: [...before].filter((h) => isChunk(h) && !after.has(h)),
      };
      return { used: this.used() };
    });
  }
}

// What a Durable Object is given, as far as the space uses it (Cloudflare's own types are not a dependency here).
type DOState = {
  storage: {
    sql: { exec(q: string, ...a: unknown[]): { toArray(): Row[] } };
    transactionSync<T>(fn: () => T): T;
    getAlarm(): Promise<number | null>;
    setAlarm(t: number): Promise<void>;
  };
};

/** A space answering asks one at a time, the chunk ledger's counts moved around each (ledger.ts): up before it keeps a
 * chunk, down after it lets one go (and back down for one it was to keep and did not, over its quota). A link (a save, a
 * room's media, a move) needs the bytes there: refused by the ledger (missing, or the sweep taking them), it keeps
 * nothing and answers which (missing), so the save sends them again. */
export class SpaceHost {
  private core: SpaceCore;
  private env: Env;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(core: SpaceCore, env: Env) {
    this.core = core;
    this.env = env;
  }
  answer(a: Ask): Promise<Answer> {
    const run = this.queue.then(() => this.run(a));
    this.queue = run.catch(() => {});
    return run;
  }
  /** Answers an ask (owner: whose space; their data D1 kept before is taken first); a favorite's tally hears at once. */
  async handle(a: Ask, owner?: string): Promise<Answer> {
    if (owner && (a.op === 'carry' || PERSONAL.has(a.op)) && (await this.carry(owner, a.op === 'carry'))) await this.sendOwed();
    if (a.op === 'carry') return { used: 0 };
    const r = await this.answer(a);
    if (a.op === 'favorite' && r.changed) r.count = (await this.sendOwed())[a.name];
    else if (r.indexDue) await this.sendOwed();
    return r;
  }
  /** Takes the person's own data kept in D1 (legacy.ts) in the space's turn, once (formal/carry/Carry.tla), then lets
   * D1's rows go; drop: let them go though it was taken before (a carry cut off before D1 heard). True when it took any. */
  carry(user: string, drop = false): Promise<boolean> {
    const run = this.queue.then(async () => {
      if (!this.env.DB || !user.startsWith('user_') || (this.core.personal.carried() && !drop)) return false;
      const was = this.core.personal.carried();
      const l = was ? null : await legacyPerson(this.env, user);
      if (!was) this.core.personal.carry(user, l);
      if (l || drop) await dropLegacyPerson(this.env, user);
      return !!l;
    });
    this.queue = run.catch(() => {});
    return run;
  }
  /** When the space next has something to let go or send (SpaceCore.due). */
  due() {
    return this.core.due();
  }
  /** Sends what a person's space owes (space-personal.ts sendOwed), in the space's turn; what does not land is sent
   * again by the space's alarm. Answers each package's favorite count as its tally gave it. */
  sendOwed(): Promise<Record<string, number>> {
    const run = this.queue.then(async () => {
      await sendAudit(this.core.audit, this.core.personal.self(), this.env);
      return sendOwed(this.core.personal, this.env);
    });
    this.queue = run.catch(() => {});
    return run;
  }
  private async run(a: Ask): Promise<Answer> {
    const counts = !!this.env.DB;
    const pre = counts ? this.core.wouldHold(a) : [];
    if (pre.length) {
      const missing = await countChunks(this.env, pre, 1, a.op === 'link' ? pre : []);
      if (missing.length) return { used: this.core.used(), ok: false, adds: 0, missing };
    }
    let r: Answer;
    try {
      r = this.core.answer(a);
    } catch (e) {
      if (pre.length) await countChunks(this.env, pre, -1);
      throw e;
    }
    const { firsts, lasts } = this.core.moves;
    const kept = new Set(firsts);
    const down = [...pre.filter((h) => !kept.has(h)), ...lasts];
    if (counts && down.length) await countChunks(this.env, down, -1);
    return r;
  }
}

/** The space as Cloudflare runs it: SpaceCore over the object's own SQLite, asked over fetch (POST an Ask). */
export class Space {
  private host: SpaceHost;
  private state: DOState;
  constructor(state: DOState, env: Env) {
    const s = state.storage;
    this.state = state;
    this.host = new SpaceHost(new SpaceCore({ all: (q, ...a) => s.sql.exec(q, ...a).toArray(), tx: (fn) => s.transactionSync(fn) }), env);
  }
  async fetch(req: Request): Promise<Response> {
    const r = await this.host.handle((await req.json()) as Ask, req.headers.get('x-space') ?? undefined);
    // what it owes (an audit record, a favorite, its profile's row) goes out in a moment, off the asker's request
    await this.wake(2_000);
    return Response.json(r);
  }
  /** Lets go what rooms let go 30 days ago and reservations a day old, then sleeps until the next is due. */
  async alarm() {
    await this.host.answer({
      op: 'expire',
      before: new Date(Date.now() - ROOM_KEEP_MS).toISOString(),
      reserved: new Date(Date.now() - RESERVE_MS).toISOString(),
    });
    await this.host.sendOwed();
    // what did not land is tried again in a minute
    await this.wake(60_000);
  }
  /** Wakes when something is next due, no sooner than `after` from now; an alarm set for later is brought forward. */
  private async wake(after: number) {
    const due = this.host.due();
    if (due === null) return;
    const t = Math.max(due, Date.now() + after);
    const at = await this.state.storage.getAlarm();
    if (at === null || at > t) await this.state.storage.setAlarm(t);
  }
}

const group = (rows: { scope: string; hash: string; size: number }[], into: Record<string, Item[]> = {}) => {
  for (const r of rows) (into[r.scope] ??= []).push({ hash: r.hash, size: Number(r.size) });
  return into;
};

/** The scopes of a space's packages as D1 has them: each private version, or one waiting for review. */
async function packageScopes(env: Env, owner: string): Promise<Record<string, Item[]>> {
  const counted = `SELECT v.hash, max(v.size) AS size FROM versions v JOIN packages k ON k.name = v.name
    WHERE k.owner = ? AND (k.visibility = 'private' OR v.state = 'pending') GROUP BY v.hash`;
  const files = await env.DB.prepare(`SELECT 'v:' || hash AS scope, 'pkg:' || hash AS hash, size FROM (${counted})`)
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  const pieces = await env.DB.prepare(`SELECT 'v:' || package AS scope, hash, size FROM package_chunks WHERE package IN (SELECT hash FROM (${counted}))`)
    .bind(owner)
    .all<{ scope: string; hash: string; size: number }>();
  return group(pieces.results, group(files.results));
}

/** What a space holds when it is first built: its packages, as D1 has them. */
async function builtFrom(env: Env, owner: string): Promise<{ scopes: Record<string, Item[]>; gone: Gone[] }> {
  return { scopes: await packageScopes(env, owner), gone: [] };
}

/** Sends one ask to the space of `owner`, as it is. */
async function send(env: Env, owner: string, a: Ask): Promise<Answer> {
  const spaces = env.SPACES;
  if (!spaces) throw new Error('this Hub has no SPACES binding');
  const stub = spaces.get(spaces.idFromName(owner));
  const req = new Request('https://space/', { method: 'POST', body: JSON.stringify(a), headers: { 'x-space': owner } });
  return (await (await stub.fetch(req)).json()) as Answer;
}

/** Reads or writes a space's list of its cloud projects (space-projects.ts). */
export const listAsk = (env: Env, owner: string, a: ListAsk) => send(env, owner, a) as Promise<Answer & ListAnswer>;

/** Keeps, checks or ends a person's session in their own space; a session checked says their organizations too. */
export const session = (env: Env, user: string, op: 'login' | 'session' | 'logout', hash: string) => send(env, user, { op, hash });

/** A person's plan in their own space (plans.ts). */
export const planAsk = (env: Env, user: string, set?: Partial<PlanRecord>) => send(env, user, { op: 'plan', set });

/** A person's Waffo Test Mode subscription in their own space (billing.ts). */
export const testSubAsk = (env: Env, user: string, apply?: SubEvent) => send(env, user, { op: 'test_sub', apply });

/** A person's live Waffo subscription in their own space (billing-live.ts). */
export const liveSubAsk = (env: Env, user: string, apply?: SubEvent) => send(env, user, { op: 'live_sub', apply });

/** A person's prepaid period in their own space (billing.ts): read it, or apply one paid one-time order. */
export const prepaidAsk = (env: Env, user: string, apply?: PrepaidEvent) => send(env, user, { op: 'prepaid', apply });

/** Applies one verified seat-subscription event to an organization's space (billing.ts). */
export const orgEventAsk = (env: Env, org: string, event: OrgSubEvent) => send(env, org, { op: 'org_event', event });

/** Keeps an audit record in the space of whoever acted, to be copied to D1's trail (space-audit.ts). */
export const auditAsk = (env: Env, space: string, record: AuditRecord) => send(env, space, { op: 'audit_add', space, record });

/** Asks a person's space about their curve presets and favorites (space-personal.ts). */
export const personalAsk = (env: Env, user: string, a: PersonalAsk) => send(env, user, a);

/** Has a person's space take what D1 kept of their own data before spaces kept it, and D1 let it go (legacy.ts). */
export const carryAsk = (env: Env, user: string) => send(env, user, { op: 'carry' });

/** Asks a space about its organization, or a person's space about their organizations (orgs.ts). */
export const orgAsk = (env: Env, space: string, a: OrgsAsk) => send(env, space, a);

/** Asks the space of `owner` (a person's id or an organization's); one never built is built from D1 first. */
async function ask(env: Env, owner: string, a: Ask): Promise<Answer> {
  const r = await send(env, owner, a);
  if (!r.rebuild) return r;
  await send(env, owner, { op: 'reset', ...(await builtFrom(env, owner)) });
  return send(env, owner, a);
}

/** The bytes a space keeps. */
export const spaceUsed = async (env: Env, owner: string) => (await ask(env, owner, { op: 'used' })).used;

/** Keeps items for scope in owner's space unless it would go over limit (null: no limit); dry only answers. */
export const link = (env: Env, owner: string, scope: string, items: Item[], limit: number | null = null, dry = false) =>
  ask(env, owner, { op: 'link', scope, items, limit, dry }) as Promise<Answer & { ok: boolean; adds: number }>;

/** Asks a space about its cloud renders (space-renders.ts). */
export const renderAsk = (env: Env, owner: string, a: RenderAsk) => ask(env, owner, a);

/** Takes room for one upload's chunks under scope (u:<project>:<sha256>) unless it would go over limit. */
export const reserve = (env: Env, owner: string, scope: string, items: Item[], limit: number | null) =>
  ask(env, owner, { op: 'reserve', scope, items, limit }) as Promise<Answer & { ok: boolean; adds: number }>;

/** Lets go every reservation of a deleted project (u:<project>:*), so its quota comes back at once. */
export const release = (env: Env, owner: string, project: string) => ask(env, owner, { op: 'release', project });

/** Whether owner's space holds this chunk (and keeps a reservation that holds it alive). */
export const holds = async (env: Env, owner: string, hash: string) => !!(await ask(env, owner, { op: 'holds', hash })).ok;

/** Lets a scope go (or only these hashes of it); drop: a deleted project's room, its gone files with it. */
export const unlink = (env: Env, owner: string, scope: string, hashes?: string[], drop = false) => ask(env, owner, { op: 'unlink', scope, hashes, drop });

/** Whether owner's space keeps hash for any of these scopes, or for project's room in the last 30 days. */
export const reads = async (env: Env, owner: string, scopes: string[], hash: string, project?: string) =>
  !!(await ask(env, owner, { op: 'reads', scopes, hash, project })).ok;

/** These scopes' items in owner's space, to move them to another. */
export const exportScopes = async (env: Env, owner: string, scopes: string[]) => (await ask(env, owner, { op: 'export', scopes })).scopes ?? {};

/** Brings a space's packages in line with D1 after any of them was published, changed visibility, decided or deleted. */
export async function syncPackages(env: Env, owner: string | null | undefined) {
  if (owner) await ask(env, owner, { op: 'replace', prefix: 'v:', scopes: await packageScopes(env, owner) });
}

/** A live-synced room's files point at new chunks (added) or stopped pointing at some (gone): the owner's space counts
 * the ones in use, and keeps the gone ones 30 days outside the quota. The room asks it for a live project only, with
 * the owner its record says (room-meta.ts): a project being deleted links nothing more. */
export async function keepRoomBytes(env: Env, project: string, owner: string, added: string[], gone: string[]) {
  if (!env.SPACES) return;
  const p = { owner };
  if (added.length) {
    const sizes = await chunkSizes(env, added);
    await link(
      env,
      p.owner,
      `r:${project}`,
      added.filter((h) => sizes.has(h)).map((h) => ({ hash: h, size: sizes.get(h)! })),
    );
  }
  if (gone.length) await ask(env, p.owner, { op: 'unlink', scope: `r:${project}`, hashes: gone, keep: true });
  // the reservations whose file the room now points at have done their job
  if (added.length) await ask(env, p.owner, { op: 'settle', project });
}

/** The daily cron: puts every publisher's space's packages in line with D1 (the Marketplace is D1's). What rooms let
 * go and lapsed reservations each space lets go by its own alarm (Space.alarm). */
export async function reconcile(env: Env) {
  const { results } = await env.DB.prepare(`SELECT DISTINCT owner FROM packages WHERE owner IS NOT NULL`).all<{ owner: string }>();
  for (const r of results) await syncPackages(env, r.owner);
}
