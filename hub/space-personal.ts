// What a person keeps for themselves, in their own space (docs/decisions/hub.md#personal-spaces): their curve presets
// and their favorite packages, in the space's SQLite beside what it holds. D1 keeps no row per person for either.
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

type Row = Record<string, unknown>;
type Sql = { all(q: string, ...a: unknown[]): Row[] };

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

export type PersonalAsk =
  /** their curve presets, after merging sent (a computer's list) in: refused (nothing kept) past MAX_PRESETS live */
  | { op: 'presets'; sent?: MyCurvePreset[] }
  /** their favorites, newest first */
  | { op: 'favorites' }
  /** keep a package (title, born: as it is now) or let it go; changed: false when it was already so */
  | { op: 'favorite'; user: string; name: string; keep: boolean; title?: string; born?: string }
  /** the package's tally took change v of name: owed no more, unless a newer one came since */
  | { op: 'fans_sent'; name: string; v: number };
export type PersonalAnswer = {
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

  /** What the tally is still owed. */
  owed(): FanOut[] {
    return this.sql.all(`SELECT * FROM fans_out ORDER BY v`).map((r) => ({ name: String(r.name), keep: !!r.keep, v: Number(r.v), born: String(r.born) }));
  }

  answer(a: PersonalAsk): PersonalAnswer {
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
