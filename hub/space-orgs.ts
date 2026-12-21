// Organizations in a space (space.ts, docs/decisions/hub.md#organizations): an organization's own profile and roster,
// and a person's own record of the organizations they belong to, read from WorkOS (workos.ts) and changed by the Hub.
//
//   meta org                    an organization's name, owner, seats and quota
//   members(user, role, ...)    an organization's roster: who belongs (WorkOS keeps the memberships, the space their roles)
//   meta gone_memberships       an organization's: the WorkOS memberships the Hub removed, so a read of WorkOS that
//                               started before a removal cannot put the person back on the roster (join); the last
//                               GONE_KEPT, and every one still in ending_memberships or kept_out
//   ending_memberships(...)     an organization's: the memberships a removal has to end at WorkOS that WorkOS has not
//                               ended yet (its delete failed), with whose they are, how often a delete failed and why.
//                               Never trimmed, so no read of WorkOS brings the person back however many removals come
//                               after; one that failed for a while (an outage) is tried again later (workos.ts
//                               endMemberships), one WorkOS refused (a 4xx) is kept as refused and tried again only
//                               when that person is invited again; each goes once WorkOS answers that it ended or is gone,
//                               when MOGA's staff clear it (meta kept_out: still kept out, for good), or when an invitation
//                               of its person takes it back (settle: WorkOS still has it, so they rejoin with it)
//   meta orgs, orgs_at, staff   a person's: their organizations and roles, when WorkOS was last read whole, whether they
//                               run the Hub
//   meta orgs_n, orgs_floor,    a person's: the numbers that order what changes that record (formal/access/Roster.tla).
//        orgs_stamps            Each read of WorkOS takes a number before its first page (begin) and each change the
//                               Hub makes (add, put, remove) takes one too. A read is kept only when no read that began
//                               later was kept already (orgs_floor). For an organization the Hub changed after the read
//                               began (orgs_stamps) the read keeps what the Hub said, unless it listed a newer
//                               membership than the change was for (ended and invited again: the roster starts it as a
//                               member); when it listed none there, the Hub's stays and the record is read again before
//                               it is trusted (orgs_at emptied). So a slow read never brings back what a newer read or
//                               the Hub took away, nor takes away what they added, and a role change never gives back an
//                               organization WorkOS ended (put changes only one the record has).
import type { Role } from './base.ts';
import { allowed, orgStateOf } from './org-life.ts';
import { currentSeats, seatLimit, type OrgProfile } from './org-pay.ts';

type Row = Record<string, unknown>;
type Sql = { all(q: string, ...a: unknown[]): Row[]; tx<T>(fn: () => T): T };

export type Member = { user: string; role: Role; membership: string | null };

export type OrgsAsk =
  | { op: 'invite'; token: string; release: true }
  | { op: 'invite'; token: string; release?: false; revision?: number; invitations: number }
  /** Guarded changes require an explicit acknowledgement. Older spaces only understand set. */
  | { op: 'org'; abandon?: boolean; set?: Partial<OrgProfile>; change?: never; expected?: never; firstMembership?: never }
  | { op: 'org'; abandon?: never; set?: never; change: Partial<OrgProfile>; expected: OrgProfile | null; firstMembership?: string }
  /** an organization's member: omit role to check, give a role to change the one they have (ok: whether they were
   * there; membership: the one it changed) or null to remove (ok: removed or not there). A change or a removal of its
   * owner is refused (ok false, owner true): an admin's ask read the roster before a hand-on may have made them the
   * owner. add: put them on the roster with that role (a new organization's owner). join: a read of WorkOS adds a
   * membership it found, as a member, unless the Hub removed that membership; one that is new for a person already
   * here starts them again as a member; ended: on a removal, the WorkOS memberships the Hub ends with it; deleting: the
   * organization is being deleted, so its owner's row goes too */
  | {
      op: 'member';
      user: string;
      role?: Role | null;
      membership?: string;
      add?: boolean;
      join?: boolean;
      revision?: number;
      invitations?: number;
      ended?: string[];
      deleting?: boolean;
    }
  /** an organization handed on by its owner (from) to someone on its roster (to), in one transaction: their row
   * becomes the owner's, the owner's an admin's, and the profile names them, so no failure part way leaves it with two
   * owners or none. ok: handed, or to is from (nothing changes); not ok when from is not its owner or to is not on the
   * roster. membership: to's; was: the former owner's row, when it changed */
  | { op: 'hand'; from: string; to: string }
  /** an organization's memberships a removal still has to end at WorkOS: done, the ones WorkOS has ended (or found
   * gone) since; failed, the ones it failed to end now, and why (lasting: WorkOS refused it, so it is not tried again
   * at each removal); clear, one MOGA's staff stop trying to end, its person kept out all the same (kept); settle,
   * ones an invitation of their person takes back: held or kept no more, and no longer removed, so the next read of
   * WorkOS that lists one puts its person back as a member. Answers those to try again (ending), all of them (held),
   * the cleared ones (kept) and, with clear, the one cleared (cleared: null when it was not held) */
  | {
      op: 'ending';
      done?: string[];
      failed?: { membership: string; error: string; lasting: boolean }[];
      clear?: string;
      settle?: string[];
    }
  /** a person's organizations and roles. begin: a number for a read of WorkOS about to start; set with that ticket:
   * what it read (set without one replaces the record outright), with the membership it found in each (found); the
   * Hub's own change of one: add (a new organization), put (a role, of the membership given, in an organization the
   * record has), remove */
  | {
      op: 'orgs';
      begin?: boolean;
      giftClaim?: { name: string; token: string; check?: boolean; release?: boolean };
      set?: Record<string, Role>;
      found?: Record<string, string>;
      staff?: boolean;
      ticket?: number;
      add?: Change;
      put?: Change;
      remove?: string;
    };

/** The Hub's change of a person's role in one organization: membership is the WorkOS membership it was for (null:
 * the roster knew none). */
type Change = { org: string; role: Role; membership: string | null };
/** The Hub's last change of one organization in a person's record: its number, the role it left (null: removed), the
 * membership it was for, and the number of the Hub adding it, if it did since the last read kept. */
type Stamp = { at: number; role: Role | null; membership: string | null; added?: number };

export type OrgsAnswer = {
  revision?: number;
  reason?: string;
  inviting?: boolean;
  org?: OrgProfile | null;
  members?: Member[];
  ok?: boolean;
  /** the membership a role change was made for */
  membership?: string | null;
  orgs?: Record<string, Role>;
  /** when orgs was last read from WorkOS */
  orgsAt?: string | null;
  /** the person runs MOGA Hub (the org-moga-admin role in MOGA's WorkOS organization), as last read with orgs */
  staff?: boolean;
  /** begin's number for the read */
  ticket?: number;
  /** member: refused because they are the organization's owner */
  owner?: boolean;
  /** hand: the former owner and their membership, null when nobody's row changed */
  was?: { user: string; membership: string | null } | null;
  /** ending: the memberships still to end at WorkOS that are worth trying again (not refused); member with join:
   * given when the membership read is one of those held (the read is refused, and may end them) */
  ending?: string[];
  /** ending: every membership still to end at WorkOS, refused ones too */
  held?: Ending[];
  /** ending: the memberships MOGA's staff stopped trying to end, whose they are; still kept out */
  kept?: Kept[];
  /** ending with clear: the one cleared, as it was held; null when it was not */
  cleared?: Ending | null;
};

/** A membership MOGA's staff stopped trying to end at WorkOS (clear): its person stays out until invited again. */
export type Kept = { membership: string; user: string };

/** A membership a removal still has to end at WorkOS: whose, how many deletes failed, the last one's error, and
 * whether WorkOS refused it (a 4xx: no outage, so it is not tried again at each removal). */
export type Ending = { membership: string; user: string; tries: number; error: string | null; refused: boolean };

/** How many removed memberships an organization remembers: enough for any read still under way. */
const GONE_KEPT = 200;

function seatMessage(limit: { seats: number; since: string }) {
  return `All ${limit.seats} seats from ${limit.since} are taken. Withdraw an invitation or free a seat before inviting.`;
}

export class OrgRecords {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS members (user TEXT PRIMARY KEY, role TEXT NOT NULL, membership TEXT)`);
    sql.all(
      `CREATE TABLE IF NOT EXISTS ending_memberships (membership TEXT PRIMARY KEY, user TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, error TEXT, refused INTEGER NOT NULL DEFAULT 0)`,
    );
  }

  private meta(k: string): unknown {
    return this.sql.all(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v;
  }
  private setMeta(k: string, v: unknown) {
    this.sql.all(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
  }
  private json<T>(k: string, empty: T): T {
    const v = this.meta(k);
    return v === undefined || v === null ? empty : (JSON.parse(String(v)) as T);
  }

  mine(): Pick<OrgsAnswer, 'orgs' | 'orgsAt' | 'staff'> {
    return {
      orgs: this.json<Record<string, Role>>('orgs', {}),
      orgsAt: (this.meta('orgs_at') as string | undefined) ?? null,
      staff: this.meta('staff') === '1',
    };
  }

  revision() {
    return Number(this.meta('invite_revision') ?? 0);
  }

  inviting() {
    const claim = this.json<{ token: string; until: number } | null>('inviting', null);
    return claim && claim.until > Date.now() ? claim : null;
  }

  private invite(a: Extract<OrgsAsk, { op: 'invite' }>): OrgsAnswer {
    return this.sql.tx(() => {
      const held = this.inviting();
      if (a.release) {
        if (held?.token !== a.token) return { ok: false };
        this.setMeta('inviting', 'null');
      } else {
        if (a.revision !== this.revision() || held) return { ok: false };
        const { org, members } = this.org();
        if (!org || !allowed(orgStateOf(org), 'admin', 'invite')) return { ok: false };
        const limit = seatLimit(org);
        if (members!.length + a.invitations >= limit.seats) return { ok: false, reason: seatMessage(limit) };
        this.setMeta('inviting', JSON.stringify({ token: a.token, until: Date.now() + 300_000 }));
      }
      this.setMeta('invite_revision', this.revision() + 1);
      return { ok: true };
    });
  }

  org(): Pick<OrgsAnswer, 'org' | 'members' | 'revision' | 'inviting'> {
    return {
      revision: this.revision(),
      inviting: !!this.inviting(),
      org: currentSeats(this.json<OrgProfile | null>('org', null)),
      members: this.sql.all(`SELECT user, role, membership FROM members ORDER BY rowid`).map((r) => ({
        user: String(r.user),
        role: r.role as Role,
        membership: (r.membership as string | null) ?? null,
      })),
    };
  }

  private next(): number {
    const n = Number(this.meta('orgs_n') ?? 0) + 1;
    this.setMeta('orgs_n', n);
    return n;
  }

  private orgs(a: Extract<OrgsAsk, { op: 'orgs' }>): OrgsAnswer {
    return this.sql.tx(() => {
      // Serialize same-name gifts across Workers. Discard abandoned claims on the next request.
      if (a.giftClaim) {
        const { name, token, check, release } = a.giftClaim;
        const now = Date.now();
        const claims = this.json<{ name: string; token: string; end: number }[]>('gift_claims', []).filter((c) => c.end > now);
        if (check) return { ok: claims.some((c) => c.name === name && c.token === token) };
        if (claims.some((c) => c.name === name && c.token !== token)) return { ok: false };
        const remaining = claims.filter((c) => c.name !== name);
        if (!release) remaining.push({ name, token, end: now + 300_000 });
        this.setMeta('gift_claims', JSON.stringify(remaining));
        return { ok: true };
      }
      if (a.begin) return { ...this.mine(), ticket: this.next() };
      const stamps = this.json<Record<string, Stamp>>('orgs_stamps', {});
      const change = a.add ?? a.put;
      if (change || a.remove) {
        const org = change?.org ?? a.remove!;
        const orgs = this.mine().orgs!;
        const at = this.next();
        // a role change never adds an organization: the record may have dropped it because WorkOS ended the membership
        if (change && (a.add || orgs[org])) orgs[org] = change.role;
        else if (!change) delete orgs[org];
        const added = a.add ? at : stamps[org]?.added;
        stamps[org] = { at, role: change?.role ?? null, membership: change?.membership ?? null, ...(added ? { added } : {}) };
        this.setMeta('orgs', JSON.stringify(orgs));
        this.setMeta('orgs_stamps', JSON.stringify(stamps));
      }
      if (a.set) {
        const ticket = a.ticket ?? this.next();
        if (ticket < Number(this.meta('orgs_floor') ?? 0)) return this.mine();
        const had = this.mine().orgs!;
        const orgs = { ...a.set };
        // an organization this read cannot settle: the record is read again before it is trusted
        let doubt = false;
        for (const [org, s] of Object.entries(stamps)) {
          if (s.at <= ticket) continue;
          // the Hub changed it after this read began
          const found = a.found?.[org];
          if (s.role === null || (found === undefined && !had[org])) delete orgs[org];
          else if (found === undefined) {
            // not listed: gone at WorkOS, or not there yet when this read's page was listed while an older read listed
            // it later (reads list in any order). The Hub's stays until a read that began after it says which
            orgs[org] = had[org]!;
            if ((s.added ?? 0) <= ticket) doubt = true;
          }
          // listed with the membership the change was for, or an older one: what the Hub said; with a newer one
          // (renewed since; WorkOS's ids are ULIDs, a later one sorts after: observed, not documented, hub.md#org-records),
          // what the read said
          else if (s.membership === null || s.membership >= found) orgs[org] = s.role;
        }
        // every change at or before this read is in it: the stamps it passed are no longer needed
        const left = Object.fromEntries(Object.entries(stamps).filter(([, s]) => s.at > ticket));
        this.setMeta('orgs', JSON.stringify(orgs));
        this.setMeta('orgs_stamps', JSON.stringify(left));
        this.setMeta('orgs_floor', ticket);
        this.setMeta('orgs_at', doubt ? null : new Date().toISOString());
        if (a.staff !== undefined) this.setMeta('staff', a.staff ? '1' : '0');
      }
      return this.mine();
    });
  }

  private hand(from: string, to: string): OrgsAnswer {
    return this.sql.tx(() => {
      const org = this.json<OrgProfile | null>('org', null);
      if (!org || org.owner !== from) return { ok: false, was: null };
      const row = this.sql.all(`SELECT membership FROM members WHERE user = ?`, to)[0];
      if (!row) return { ok: false, was: null };
      const membership = (row.membership as string | null) ?? null;
      // to themselves: still the owner, nothing to hand on
      if (to === from) return { ok: true, membership, was: null };
      this.sql.all(`UPDATE members SET role = 'owner' WHERE user = ?`, to);
      const old = this.sql.all(`UPDATE members SET role = 'admin' WHERE user = ? RETURNING membership`, from)[0];
      this.setMeta('org', JSON.stringify({ ...org, owner: to }));
      return { ok: true, membership, was: old ? { user: from, membership: (old.membership as string | null) ?? null } : null };
    });
  }

  /** Whether this person is the organization's owner: its profile names them, or their row says so. */
  private owns(user: string): boolean {
    return (
      this.json<OrgProfile | null>('org', null)?.owner === user || this.sql.all(`SELECT 1 FROM members WHERE user = ? AND role = 'owner'`, user).length > 0
    );
  }

  /** The memberships still to end at WorkOS, oldest first. */
  private held(): Ending[] {
    return this.sql.all(`SELECT membership, user, tries, error, refused FROM ending_memberships ORDER BY rowid`).map((r) => ({
      membership: String(r.membership),
      user: String(r.user),
      tries: Number(r.tries),
      error: r.error == null ? null : String(r.error),
      refused: !!r.refused,
    }));
  }
  /** Those worth trying again: all but the ones WorkOS refused. */
  private ending(): string[] {
    return this.held()
      .filter((h) => !h.refused)
      .map((h) => h.membership);
  }

  /** The memberships staff cleared: never trimmed from gone_memberships, so no read of WorkOS brings them back. */
  private kept(): Kept[] {
    return this.json<Kept[]>('kept_out', []);
  }

  private endingAsk(a: Extract<OrgsAsk, { op: 'ending' }>): OrgsAnswer {
    return this.sql.tx(() => {
      for (const m of a.done ?? []) this.sql.all(`DELETE FROM ending_memberships WHERE membership = ?`, m);
      for (const f of a.failed ?? [])
        this.sql.all(
          `UPDATE ending_memberships SET tries = tries + 1, error = ?, refused = ? WHERE membership = ?`,
          f.error.slice(0, 300),
          f.lasting ? 1 : 0,
          f.membership,
        );
      let cleared: Ending | null | undefined;
      if (a.clear !== undefined) {
        cleared = this.held().find((h) => h.membership === a.clear) ?? null;
        if (cleared) {
          // no longer tried, but still removed: it stays in gone_memberships for good, or a read of WorkOS that
          // lists it once GONE_KEPT later removals have trimmed it would put its person back
          this.sql.all(`DELETE FROM ending_memberships WHERE membership = ?`, a.clear);
          this.setMeta('kept_out', JSON.stringify([...this.kept(), { membership: cleared.membership, user: cleared.user }]));
          const gone = this.json<string[]>('gone_memberships', []);
          if (!gone.includes(a.clear)) this.setMeta('gone_memberships', JSON.stringify([...gone, a.clear]));
        }
      }
      if (a.settle?.length) {
        // an admin invited their person again: the removal of these is taken back, and a read of WorkOS that lists one
        // puts them on the roster as a member (join)
        const back = new Set(a.settle);
        for (const m of back) this.sql.all(`DELETE FROM ending_memberships WHERE membership = ?`, m);
        this.setMeta('kept_out', JSON.stringify(this.kept().filter((k) => !back.has(k.membership))));
        this.setMeta('gone_memberships', JSON.stringify(this.json<string[]>('gone_memberships', []).filter((m) => !back.has(m))));
      }
      const held = this.held();
      return {
        ending: held.filter((h) => !h.refused).map((h) => h.membership),
        held,
        kept: this.kept(),
        ...(cleared !== undefined ? { cleared } : {}),
      };
    });
  }

  answer(a: OrgsAsk): OrgsAnswer {
    if (a.op === 'invite') return this.invite(a);
    if (a.op === 'orgs') return this.orgs(a);
    if (a.op === 'ending') return this.endingAsk(a);
    if (a.op === 'hand') return this.hand(a.from, a.to);
    if (a.op === 'org') {
      // A delayed first write and recovery serialize in the same space, even across restarts.
      if (a.abandon) {
        const current = this.org().org;
        if (current) return { org: current };
        this.setMeta('abandoned', '1');
        return { ok: true };
      }
      // Older spaces interpret set unconditionally. They read a change without applying it.
      const patch = a.change ?? a.set;
      if (patch) {
        if (this.meta('abandoned')) {
          // Older callers ignore a negative acknowledgement and would publish a phantom membership.
          if (a.expected === undefined) throw new Error('organization creation expired');
          return { ok: false };
        }
        const current = this.org().org;
        if (a.expected !== undefined && JSON.stringify(current) !== JSON.stringify(a.expected)) return { ok: false };
        const profile = { ...current, ...patch };
        this.sql.tx(() => {
          this.setMeta('org', JSON.stringify(profile));
          if (a.firstMembership && !current && profile.owner)
            this.answer({ op: 'member', user: profile.owner, role: 'owner', membership: a.firstMembership, add: true });
        });
        return { ...this.org(), ok: true };
      }
      return this.org();
    }
    // a member. A live room checks one person. Do not return the organization's entire roster on every edit.
    if (a.role === undefined)
      return {
        ok: this.sql.all('SELECT 1 FROM members WHERE user = ?', a.user).length > 0,
      };
    if (a.join) {
      const gone = this.json<string[]>('gone_memberships', []);
      // one still to end at WorkOS (refused by WorkOS or not) is refused however long ago it was removed; the read is
      // told what is left to try ending
      if (a.membership && this.held().some((h) => h.membership === a.membership)) return { ...this.org(), ending: this.ending() };
      if (a.membership && gone.includes(a.membership)) return this.org();
      const { org, members } = this.org();
      if (org?.sub && !org.gift && !members!.some((m) => m.user === a.user)) {
        const limit = seatLimit(org);
        if (a.revision !== this.revision() || a.invitations === undefined || this.inviting() || members!.length + a.invitations >= limit.seats)
          return { ...this.org(), ok: false, reason: seatMessage(limit) };
      }
      // a membership other than the one the roster has is a new one (ended at WorkOS, then invited again): it starts
      // as a member, as any invitation does; the owner's stays the owner's
      // nor does an older one replace a newer one another read put here first (WorkOS's ids are ULIDs in time
      // order: observed, not documented, docs/decisions/hub.md#org-records)
      this.sql.all(
        `INSERT INTO members (user, role, membership) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET
           role = CASE WHEN members.role = 'owner' OR members.membership IS NULL THEN members.role ELSE excluded.role END,
           membership = coalesce(excluded.membership, members.membership)
         WHERE members.membership IS NULL OR excluded.membership IS NULL OR excluded.membership >= members.membership`,
        a.user,
        a.role,
        a.membership ?? null,
      );
      return this.org();
    }
    if (a.role === null)
      return this.sql.tx(() => {
        // its owner, by the profile or the roster, leaves only with the organization: the Hub's own memberships are
        // ended at WorkOS after this answers, so a refusal here ends none
        if (!a.deleting && this.owns(a.user)) return { ok: false, owner: true };
        const was = this.sql.all(`DELETE FROM members WHERE user = ? RETURNING membership`, a.user)[0]?.membership;
        const ended = [...(typeof was === 'string' ? [was] : []), ...(a.ended ?? [])];
        // the ones the Hub ends at WorkOS after this answers stay here until WorkOS has ended them
        for (const m of a.ended ?? [])
          this.sql.all(`INSERT INTO ending_memberships (membership, user) VALUES (?, ?) ON CONFLICT (membership) DO NOTHING`, m, a.user);
        if (ended.length) {
          const all = [...new Set([...this.json<string[]>('gone_memberships', []), ...ended])];
          // the last GONE_KEPT, and older ones only while WorkOS still has them
          const pending = new Set([...this.held(), ...this.kept()].map((h) => h.membership));
          const kept = all.filter((m, i) => i >= all.length - GONE_KEPT || pending.has(m));
          this.setMeta('gone_memberships', JSON.stringify(kept));
        }
        return { ...this.org(), ok: true };
      });
    if (a.add)
      this.sql.all(
        `INSERT INTO members (user, role, membership) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET role = excluded.role, membership = coalesce(excluded.membership, membership)`,
        a.user,
        a.role,
        a.membership ?? null,
      );
    else {
      // a role change of someone on the roster, never a new row: one removed since it was asked for stays removed
      // (an upsert made them a member with no membership, holding a seat and keeping the role past a new invitation).
      // Never of its owner: handing on is its own step (hand)
      return this.sql.tx(() => {
        if (this.owns(a.user)) return { ok: false, owner: true };
        const changed = this.sql.all(`UPDATE members SET role = ? WHERE user = ? RETURNING membership`, a.role, a.user)[0];
        return { ...this.org(), ok: !!changed, membership: changed ? ((changed.membership as string | null) ?? null) : null };
      });
    }
    return this.org();
  }
}
