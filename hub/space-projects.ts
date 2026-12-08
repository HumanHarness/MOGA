// A space's cloud projects (docs/decisions/hub.md#project-lists): the list its people see and the count its plan's
// limit reads, kept in the space's own SQLite beside what it holds. D1 keeps no row per project.
//
//   projects(id, name, latest, size, cover, created, updated, deleting)
//
// The project's room says whose it is and whether it is live (room-meta.ts); this list is the space's index of what
// it keeps, written by the same steps after the room: a project made (add, refused past the plan's limit), saved
// (set), moved (the room adds it to the new space and drops it from the old one, in its turn), deleted (hidden when
// its deletion starts, dropped at the end). A project being deleted is neither listed nor counted.

type Row = Record<string, unknown>;

export type Listed = {
  id: string;
  name: string;
  latest: string | null;
  size: number;
  /** R2 key of the picture its owner chose */
  cover: string | null;
  created: string;
  updated: string;
  /** when its deletion started; null while it is live */
  deleting: string | null;
};

export type ListAsk =
  /** the live projects, newest change first */
  | { op: 'projects' }
  /** one project, live or being deleted */
  | { op: 'project'; id: string }
  /** a new project here, refused (nothing kept) when the space already counts max; one listed already stays as it is */
  | { op: 'project_add'; row: Listed; max: number | null }
  | { op: 'project_set'; id: string; set: Partial<Omit<Listed, 'id' | 'created'>> }
  | { op: 'project_drop'; id: string };
export type ListAnswer = { projects?: Listed[]; project?: Listed | null; ok?: boolean; count: number };

const COLS = ['name', 'latest', 'size', 'cover', 'updated', 'deleting'] as const;

export class ProjectList {
  private sql: { all(q: string, ...a: unknown[]): Row[] };
  constructor(sql: { all(q: string, ...a: unknown[]): Row[] }) {
    this.sql = sql;
    sql.all(
      `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, latest TEXT, size INTEGER NOT NULL DEFAULT 0, cover TEXT,
       created TEXT NOT NULL, updated TEXT NOT NULL, deleting TEXT)`,
    );
  }

  /** How many projects the plan's limit counts: the live ones. */
  count() {
    return Number(this.sql.all(`SELECT count(*) AS n FROM projects WHERE deleting IS NULL`)[0]!.n);
  }

  answer(a: ListAsk): ListAnswer {
    if (a.op === 'projects')
      return { projects: this.sql.all(`SELECT * FROM projects WHERE deleting IS NULL ORDER BY updated DESC, id`) as Listed[], count: this.count() };
    if (a.op === 'project') return { project: (this.sql.all(`SELECT * FROM projects WHERE id = ?`, a.id)[0] as Listed) ?? null, count: this.count() };
    if (a.op === 'project_add') {
      if (this.sql.all(`SELECT 1 FROM projects WHERE id = ?`, a.row.id).length) return { ok: true, count: this.count() };
      if (a.max !== null && this.count() >= a.max) return { ok: false, count: this.count() };
      const r = a.row;
      this.sql.all(
        `INSERT INTO projects (id, name, latest, size, cover, created, updated, deleting) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        r.id,
        r.name,
        r.latest,
        r.size,
        r.cover,
        r.created,
        r.updated,
        r.deleting,
      );
      return { ok: true, count: this.count() };
    }
    if (a.op === 'project_set') {
      const keys = COLS.filter((k) => a.set[k] !== undefined);
      if (keys.length) this.sql.all(`UPDATE projects SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => a.set[k]), a.id);
      return { ok: true, count: this.count() };
    }
    this.sql.all(`DELETE FROM projects WHERE id = ?`, a.id);
    return { ok: true, count: this.count() };
  }
}
