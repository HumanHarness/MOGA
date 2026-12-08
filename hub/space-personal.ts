// What a person keeps for themselves, in their own space (docs/decisions/hub.md#personal-spaces): their profile, their
// curve presets and their favorite packages, in the space's SQLite beside what it holds.
//
//   meta profile                                       name, picture, email, when made and last changed (the stamp);
//                                                      meta quota: MOGA's own setting of their storage, if any
//   meta indexed, index_due                            whether the Marketplace shows them (they published, are a
//                                                      creator, or MOGA trusts them), so D1's users row carries their
//                                                      name and picture for its cards; whether that row is owed the
//                                                      profile as it is now. The space alone writes it, whole and
//                                                      stamped, at once and by its alarm until D1 takes it; D1 keeps it
//                                                      only from a newer stamp (formal/profile/Profile.tla)
//
//   curve_presets(id, name, ease, updated, deleted)   ops/curve-preset-format.ts: for each id the later copy is kept, and
//                                                      a deleted one keeps its row so the deletion reaches the other
//                                                      computers, whose copy is older
//   favorites(name, title, born, created)              the packages they keep; born: when the package was made, so one
//                                                      deleted and its name taken by another is not kept by them
//   fans_out(name, keep, v, born)                      what the package's tally has not yet taken (tally.ts): the space
//                                                      sends it at once and, by its alarm, until the tally answers
//
// A package's count of who keeps it is its tally's (formal/fans/Fans.tla): each change of a person's favorite carries a
// number the space counts up (meta fans_v), and the tally takes only a newer one, so a message lost, sent twice or
// late leaves the count right once the space has sent the last.
import { MAX_PRESETS, merge, type MyCurvePreset } from '../ops/curve-preset-format.ts';
import type { Env } from './base.ts';
import type { LegacyPerson } from './legacy.ts';

type Row = Record<string, unknown>;
type Sql = { all(q: string, ...a: unknown[]): Row[]; tx<T>(fn: () => T): T };

export type Favorite = { name: string; title: string; born: string; created: string };
/** A change the package's tally has not taken: keep or not, its number, and the package it is for (by when made). */
export type FanOut = { name: string; keep: boolean; v: number; born: string };

/** What a package's tally is told (tally.ts TallyCore.fan): a person keeps the package made at born, or not, as change
 * v of theirs. */
export type FanAsk = { op: 'fan'; name: string; user: string; keep: boolean; v: number; born: string };

/** Tells a package's tally of a person's change of whether they keep it: how many keep it now. */
export async function fan(env: Env, a: FanAsk): Promise<number> {
  const t = env.TALLIES;
  if (!t) throw new Error('this Hub has no TALLIES binding');
  const r = await t.get(t.idFromName(a.name)).fetch(new Request('https://tally/', { method: 'POST', body: JSON.stringify(a) }));
  if (!r.ok) throw new Error(`tally: ${r.status}`);
  return ((await r.json()) as { count: number }).count;
}

/** A person's profile, as their space keeps it. avatar: R2 key of a picture they chose (avatars/<id>), or the URL their
 * sign-in brought. updated: when it last changed, ISO, each change later than the one before (D1's stamp). */
export type Profile = { name: string; avatar: string | null; email: string | null; created: string; updated: string };

export type PersonalAsk =
  /** their profile (null before they first signed in); signin: as WorkOS has them, which makes it the first time and
   * after takes a new picture link unless they chose one of their own; set: their own change */
  | { op: 'profile'; user: string; signin?: { name: string; avatar: string | null; email: string | null }; set?: { name?: string; avatar?: string | null } }
  /** the Marketplace shows them from now (they publish, redeem a creator's invite, or MOGA trusts them): D1's row is owed */
  | { op: 'index'; user: string }
  /** D1's row took the profile stamped updated: owed no more, unless it changed since */
  | { op: 'index_sent'; updated: string }
  /** MOGA's own setting of their storage in bytes (set; null: their plan's), or read it */
  | { op: 'quota'; set?: number | null }
  /** their curve presets, after merging sent (a computer's list) in: refused (nothing kept) past MAX_PRESETS live */
  | { op: 'presets'; sent?: MyCurvePreset[] }
  /** their favorites, newest first */
  | { op: 'favorites' }
  /** keep a package (title, born: as it is now) or let it go; changed: false when it was already so */
  | { op: 'favorite'; user: string; name: string; keep: boolean; title?: string; born?: string }
  /** the package's tally took change v of name: owed no more, unless a newer one came since */
  | { op: 'fans_sent'; name: string; v: number };
export type PersonalAnswer = {
  profile?: Profile | null;
  /** D1's row is owed the profile (indexed and changed since it last took it) */
  indexDue?: boolean;
  quota?: number | null;
  presets?: MyCurvePreset[];
  refused?: boolean;
  favorites?: Favorite[];
  changed?: boolean;
  owed?: FanOut[];
  /** how many keep the package now, as its tally answered (none when it did not: the alarm tells it again) */
  count?: number;
};

export class Personal {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(
      `CREATE TABLE IF NOT EXISTS curve_presets (id TEXT PRIMARY KEY, name TEXT NOT NULL, ease TEXT NOT NULL, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`,
    );
    sql.all(`CREATE TABLE IF NOT EXISTS favorites (name TEXT PRIMARY KEY, title TEXT NOT NULL, born TEXT NOT NULL, created TEXT NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS fans_out (name TEXT PRIMARY KEY, keep INTEGER NOT NULL, v INTEGER NOT NULL, born TEXT NOT NULL)`);
  }

  /** Whose space this is, as the first favorite named it: the tally counts them by it. */
  self(): string | null {
    return (this.sql.all(`SELECT v FROM meta WHERE k = 'self'`)[0]?.v as string | undefined) ?? null;
  }

  private meta(k: string): unknown {
    return this.sql.all(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v;
  }
  private setMeta(k: string, v: unknown) {
    if (v === undefined) this.sql.all(`DELETE FROM meta WHERE k = ?`, k);
    else this.sql.all(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
  }
  profile(): Profile | null {
    const p = this.meta('profile');
    return p ? (JSON.parse(String(p)) as Profile) : null;
  }
  /** D1's users row is owed the profile as it is now. */
  indexDue(): boolean {
    return !!this.meta('index_due');
  }

  private profileAnswer(a: Extract<PersonalAsk, { op: 'profile' | 'index' | 'index_sent' | 'quota' }>): PersonalAnswer {
    if (a.op === 'quota') {
      if (a.set !== undefined) this.setMeta('quota', a.set === null ? undefined : a.set);
      const q = this.meta('quota');
      return { quota: q === undefined ? null : Number(q) };
    }
    if (a.op === 'index_sent') {
      if (this.profile()?.updated === a.updated) this.setMeta('index_due', undefined);
      return { profile: this.profile(), indexDue: this.indexDue() };
    }
    this.sql.all(`INSERT INTO meta (k, v) VALUES ('self', ?) ON CONFLICT (k) DO NOTHING`, a.user);
    const had = this.profile();
    if (a.op === 'index') {
      if (!this.meta('indexed')) {
        this.setMeta('indexed', 1);
        if (had) this.setMeta('index_due', 1);
      }
      return { profile: had, indexDue: this.indexDue() };
    }
    let next = had;
    if (a.signin) {
      const w = a.signin;
      // the picture from Google or GitHub is a link WorkOS hands out again at each sign-in, and an old one stops
      // answering: it is taken again each time, unless the person chose a picture of their own (avatars/)
      if (!had) next = { name: w.name, avatar: w.avatar, email: w.email, created: '', updated: '' };
      else if (had.email !== w.email || (w.avatar && !String(had.avatar ?? '').startsWith('avatars/') && had.avatar !== w.avatar))
        next = { ...had, email: w.email, avatar: w.avatar && !String(had.avatar ?? '').startsWith('avatars/') ? w.avatar : had.avatar };
    }
    if (a.set && next)
      next = { ...next, ...(a.set.name !== undefined ? { name: a.set.name } : {}), ...(a.set.avatar !== undefined ? { avatar: a.set.avatar } : {}) };
    if (next && next !== had) {
      // each change stamped later than the one before, so D1 can tell a newer row from a late one
      const t = new Date(Math.max(Date.now(), had ? Date.parse(had.updated) + 1 : 0)).toISOString();
      next = { ...next, created: had?.created || t, updated: t };
      this.setMeta('profile', JSON.stringify(next));
      if (this.meta('indexed')) this.setMeta('index_due', 1);
    }
    return { profile: next, indexDue: this.indexDue() };
  }

  /** The person's own data kept in D1 before spaces kept it was taken (or there was none). */
  carried(): boolean {
    return !!this.meta('carried');
  }

  /** Takes what D1 kept of the person (legacy.ts), once, keeping anything the space has already: their profile and
   * storage setting unless set here, each favorite not kept here (its tally owed it, so the package counts it), their
   * curve presets merged in as a computer's list is. */
  carry(user: string, l: LegacyPerson | null) {
    this.sql.tx(() => {
      this.sql.all(`INSERT INTO meta (k, v) VALUES ('self', ?) ON CONFLICT (k) DO NOTHING`, user);
      if (l?.profile && !this.profile()) {
        const t = new Date().toISOString();
        this.setMeta('profile', JSON.stringify({ ...l.profile, created: t, updated: t }));
      }
      if (l?.listed && !this.meta('indexed')) {
        this.setMeta('indexed', 1);
        if (this.profile()) this.setMeta('index_due', 1);
      }
      if (l?.quota != null && this.meta('quota') === undefined) this.setMeta('quota', l.quota);
      let v = Number(this.meta('fans_v') ?? 0);
      for (const f of l?.favorites ?? []) {
        if (this.sql.all(`SELECT 1 FROM favorites WHERE name = ?`, f.name).length) continue;
        // a package deleted since is listed by its title; only one still there is counted by its tally
        this.sql.all(`INSERT INTO favorites (name, title, born, created) VALUES (?, ?, ?, ?)`, f.name, f.title || f.name, f.born ?? '', f.created_at);
        if (!f.born) continue;
        v += 1;
        this.sql.all(
          `INSERT INTO fans_out (name, keep, v, born) VALUES (?, 1, ?, ?) ON CONFLICT (name) DO UPDATE SET keep = 1, v = excluded.v, born = excluded.born`,
          f.name,
          v,
          f.born,
        );
      }
      this.setMeta('fans_v', v);
      if (l?.presets.length)
        this.presets(
          l.presets.map((p) => ({
            id: p.id,
            name: p.name,
            ease: JSON.parse(p.ease),
            updated: Number(p.updated),
            ...(p.deleted ? { deleted: true as const } : {}),
          })),
        );
      this.setMeta('carried', 1);
    });
  }

  /** What the tally is still owed. */
  owed(): FanOut[] {
    return this.sql.all(`SELECT * FROM fans_out ORDER BY v`).map((r) => ({ name: String(r.name), keep: !!r.keep, v: Number(r.v), born: String(r.born) }));
  }

  answer(a: PersonalAsk): PersonalAnswer {
    if (a.op === 'profile' || a.op === 'index' || a.op === 'index_sent' || a.op === 'quota') return this.profileAnswer(a);
    if (a.op === 'presets') return this.presets(a.sent);
    if (a.op === 'favorites') return { favorites: this.sql.all(`SELECT * FROM favorites ORDER BY created DESC, name`).map((r) => r as unknown as Favorite) };
    if (a.op === 'fans_sent') {
      this.sql.all(`DELETE FROM fans_out WHERE name = ? AND v = ?`, a.name, a.v);
      return { owed: this.owed() };
    }
    this.sql.all(`INSERT INTO meta (k, v) VALUES ('self', ?) ON CONFLICT (k) DO NOTHING`, a.user);
    const had = this.sql.all(`SELECT born FROM favorites WHERE name = ?`, a.name)[0];
    // kept already as it is now, or not kept: nothing changes, and the tally is owed nothing new
    if (a.keep ? had && String(had.born) === a.born : !had) return { changed: false, owed: this.owed() };
    const born = a.keep ? a.born! : String(had!.born);
    if (a.keep)
      this.sql.all(
        `INSERT INTO favorites (name, title, born, created) VALUES (?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET title = excluded.title, born = excluded.born, created = excluded.created`,
        a.name,
        a.title ?? a.name,
        born,
        new Date().toISOString(),
      );
    else this.sql.all(`DELETE FROM favorites WHERE name = ?`, a.name);
    const v = Number(this.sql.all(`SELECT v FROM meta WHERE k = 'fans_v'`)[0]?.v ?? 0) + 1;
    this.sql.all(`INSERT INTO meta (k, v) VALUES ('fans_v', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, v);
    this.sql.all(
      `INSERT INTO fans_out (name, keep, v, born) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET keep = excluded.keep, v = excluded.v, born = excluded.born`,
      a.name,
      a.keep ? 1 : 0,
      v,
      born,
    );
    return { changed: true, owed: this.owed() };
  }

  private list(): MyCurvePreset[] {
    return this.sql.all(`SELECT * FROM curve_presets ORDER BY updated DESC, id`).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      ease: JSON.parse(String(r.ease)),
      updated: Number(r.updated),
      ...(r.deleted ? { deleted: true as const } : {}),
    }));
  }

  /** Merges a computer's list into the kept one, in one step of the space: two computers syncing at once both land. */
  private presets(sent?: MyCurvePreset[]): PersonalAnswer {
    const had = this.list();
    if (!sent) return { presets: had };
    const kept = merge(had, sent);
    const live = kept.filter((p) => !p.deleted).length;
    if (live > MAX_PRESETS && live > had.filter((p) => !p.deleted).length) return { presets: had, refused: true };
    const before = new Map(had.map((p) => [p.id, p.updated]));
    for (const p of kept)
      if (before.get(p.id) !== p.updated)
        this.sql.all(
          `INSERT INTO curve_presets (id, name, ease, updated, deleted) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET name = excluded.name, ease = excluded.ease, updated = excluded.updated, deleted = excluded.deleted`,
          p.id,
          p.name,
          JSON.stringify(p.ease),
          p.updated,
          p.deleted ? 1 : 0,
        );
    return { presets: this.list() };
  }
}

/** Sends what a person's space owes, in its turn: each package's tally the changes of their favorites it has not taken
 * (counts: as each tally answered), and D1's users row the profile as it is now, stamped (formal/profile). What does
 * not land stays owed, and the space's alarm sends it again. */
export async function sendOwed(p: Personal, env: Env): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const user = p.self();
  if (!user) return counts;
  if (env.TALLIES)
    for (const o of p.owed()) {
      try {
        counts[o.name] = await fan(env, { op: 'fan', name: o.name, user, keep: o.keep, v: o.v, born: o.born });
        p.answer({ op: 'fans_sent', name: o.name, v: o.v });
      } catch {
        // the alarm tells it again
      }
    }
  const prof = p.profile();
  if (env.DB && prof && p.indexDue()) {
    try {
      await env.DB.prepare(
        `INSERT INTO users (id, name, avatar, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, updated_at = excluded.updated_at
         WHERE excluded.updated_at > users.updated_at`,
      )
        .bind(user, prof.name, prof.avatar, prof.created, prof.updated)
        .run();
      p.answer({ op: 'index_sent', updated: prof.updated });
    } catch {
      // the alarm writes it again
    }
  }
  return counts;
}
