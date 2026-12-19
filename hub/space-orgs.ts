// Organizations in a space (space.ts, docs/decisions/hub.md#organizations): an organization's own profile and roster,
// and a person's own record of the organizations they belong to, read from WorkOS (workos.ts) and changed by the Hub.
//
//   meta org                    an organization's name, owner, seats and quota
//   members(user, role, ...)    an organization's roster: who belongs (WorkOS keeps the memberships, the space their roles)
//   meta gone_memberships       an organization's: the WorkOS memberships the Hub removed, so a read of WorkOS that
//                               started before a removal cannot put the person back on the roster (join)
//   meta orgs, orgs_at, staff   a person's: their organizations and roles, when WorkOS was last read whole, whether they
//                               run the Hub
//   meta orgs_n, orgs_floor,    a person's: the numbers that order what changes that record (formal/access/Roster.tla).
//        orgs_stamps            Each read of WorkOS takes a number before its first page (begin) and each change the
//                               Hub makes (put, remove) takes one too. A read is kept only when no read that began later
//                               was kept already (orgs_floor), and it leaves alone each organization the Hub changed
//                               after it began (orgs_stamps), so a slow read never brings back what a newer read or the
//                               Hub took away, nor takes away what they added.
import type { Role } from './base.ts';
import type { OrgProfile } from './org-pay.ts';

type Row = Record<string, unknown>;
type Sql = { all(q: string, ...a: unknown[]): Row[]; tx<T>(fn: () => T): T };

export type Member = { user: string; role: Role; membership: string | null };

export type OrgsAsk =
  /** an organization: make or change its profile (set), and read it with its members */
  | { op: 'org'; set?: Partial<OrgProfile> }
  /** an organization's member: omit role to check, give a role to set it or null to remove. join: a read of WorkOS
   * adds a membership it found, as a member, unless the Hub removed that membership; one that is new for a person
   * already here starts them again as a member;
   * ended: on a removal, the WorkOS memberships the Hub ended with it */
  | {
      op: 'member';
      user: string;
      role?: Role | null;
      membership?: string;
      join?: boolean;
      ended?: string[];
    }
  /** an organization's members as WorkOS has them: new ones join as members, ones gone leave, roles stay */
  | { op: 'members'; list: { user: string; membership: string }[] }
  /** a person's organizations and roles. begin: a number for a read of WorkOS about to start; set with that ticket:
   * what it read (set without one replaces the record outright); put and remove: the Hub's own change of one */
  | {
      op: 'orgs';
      begin?: boolean;
      set?: Record<string, Role>;
      staff?: boolean;
      ticket?: number;
      put?: { org: string; role: Role };
      remove?: string;
    };

export type OrgsAnswer = {
  org?: OrgProfile | null;
  members?: Member[];
  ok?: boolean;
  orgs?: Record<string, Role>;
  /** when orgs was last read from WorkOS */
  orgsAt?: string | null;
  /** the person runs MOGA Hub (the org-moga-admin role in MOGA's WorkOS organization), as last read with orgs */
  staff?: boolean;
  /** begin's number for the read */
  ticket?: number;
};

/** How many removed memberships an organization remembers: enough for any read still under way. */
const GONE_KEPT = 200;

export class OrgRecords {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS members (user TEXT PRIMARY KEY, role TEXT NOT NULL, membership TEXT)`);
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

  org(): Pick<OrgsAnswer, 'org' | 'members'> {
    return {
      org: this.json<OrgProfile | null>('org', null),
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
      if (a.begin) return { ...this.mine(), ticket: this.next() };
      const stamps = this.json<Record<string, number>>('orgs_stamps', {});
      if (a.put || a.remove) {
        const org = a.put?.org ?? a.remove!;
        const orgs = this.mine().orgs!;
        if (a.put) orgs[org] = a.put.role;
        else delete orgs[org];
        stamps[org] = this.next();
        this.setMeta('orgs', JSON.stringify(orgs));
        this.setMeta('orgs_stamps', JSON.stringify(stamps));
      }
      if (a.set) {
        const ticket = a.ticket ?? this.next();
        if (ticket < Number(this.meta('orgs_floor') ?? 0)) return this.mine();
        const had = this.mine().orgs!;
        const orgs = { ...a.set };
        for (const [org, at] of Object.entries(stamps)) {
          if (at <= ticket) continue;
          // the Hub changed it after this read began: keep what the Hub said
          if (had[org]) orgs[org] = had[org];
          else delete orgs[org];
        }
        // every change at or before this read is in it: the stamps it passed are no longer needed
        const left = Object.fromEntries(Object.entries(stamps).filter(([, at]) => at > ticket));
        this.setMeta('orgs', JSON.stringify(orgs));
        this.setMeta('orgs_stamps', JSON.stringify(left));
        this.setMeta('orgs_floor', ticket);
        this.setMeta('orgs_at', new Date().toISOString());
        if (a.staff !== undefined) this.setMeta('staff', a.staff ? '1' : '0');
      }
      return this.mine();
    });
  }

  answer(a: OrgsAsk): OrgsAnswer {
    if (a.op === 'orgs') return this.orgs(a);
    if (a.op === 'org') {
      if (a.set) this.setMeta('org', JSON.stringify({ ...this.org().org, ...a.set }));
      return this.org();
    }
    if (a.op === 'member') {
      // A live room checks one person. Do not return the organization's entire roster on every edit.
      if (a.role === undefined)
        return {
          ok: this.sql.all('SELECT 1 FROM members WHERE user = ?', a.user).length > 0,
        };
      if (a.join) {
        const gone = this.json<string[]>('gone_memberships', []);
        if (a.membership && gone.includes(a.membership)) return this.org();
        // a membership other than the one the roster has is a new one (ended at WorkOS, then invited again): it starts
        // as a member, as any invitation does; the owner's stays the owner's
        this.sql.all(
          `INSERT INTO members (user, role, membership) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET
             role = CASE WHEN members.role = 'owner' OR members.membership IS NULL THEN members.role ELSE excluded.role END,
             membership = coalesce(excluded.membership, members.membership)`,
          a.user,
          a.role,
          a.membership ?? null,
        );
        return this.org();
      }
      if (a.role === null) {
        const was = this.sql.all(`DELETE FROM members WHERE user = ? RETURNING membership`, a.user)[0]?.membership;
        const ended = [...(typeof was === 'string' ? [was] : []), ...(a.ended ?? [])];
        if (ended.length)
          this.setMeta('gone_memberships', JSON.stringify([...new Set([...this.json<string[]>('gone_memberships', []), ...ended])].slice(-GONE_KEPT)));
      } else
        this.sql.all(
          `INSERT INTO members (user, role, membership) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET role = excluded.role, membership = coalesce(excluded.membership, membership)`,
          a.user,
          a.role,
          a.membership ?? null,
        );
      return this.org();
    }
    this.sql.tx(() => {
      const now = new Set(a.list.map((m) => m.user));
      for (const m of this.org().members ?? []) if (!now.has(m.user) && m.role !== 'owner') this.sql.all(`DELETE FROM members WHERE user = ?`, m.user);
      for (const m of a.list)
        this.sql.all(
          `INSERT INTO members (user, role, membership) VALUES (?, 'member', ?) ON CONFLICT (user) DO UPDATE SET membership = excluded.membership`,
          m.user,
          m.membership,
        );
    });
    return this.org();
  }
}
