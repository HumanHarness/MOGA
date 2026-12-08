// A space's cloud renders (docs/decisions/hub.md#cloud-renders): videos a render wrote, kept in the space for its
// people to download, whoever rendered them (a person in the Studio, or an agent on any computer). Kept in the space's
// own SQLite beside what it holds; D1 keeps none.
//
//   renders(id, name, size, sha256, type, project, composition, by, secret, state, created)
//
// A cloud render's bytes are chunks like a save's, held by the space under scope o:<id>. Adding one takes its room
// first (a reservation, as a live-synced room's upload does: refused before its first chunk when it does not fit) and
// lists it as uploading; once every chunk is on the Hub it is ready and its reservation is let go, so it never lapses.
// An upload left half way lapses with its reservation a day after its last chunk, its row with it. Deleting one lets
// go of its chunks and its row in one step of the space.

type Row = Record<string, unknown>;

export type RenderState = 'uploading' | 'ready';
export type CloudRender = {
  id: string;
  /** the file's name, as it is downloaded */
  name: string;
  size: number;
  sha256: string;
  /** its media type (video/mp4, video/webm, video/quicktime…) */
  type: string;
  /** the cloud project it was rendered from, if any */
  project: string | null;
  /** the composition it was rendered from, if known */
  composition: string | null;
  /** who sent it: a person (person), or an agent (agent) */
  by: 'person' | 'agent';
  /** the file's chunk hashes, in order */
  chunks: string[];
  state: RenderState;
  created: string;
};

export type RenderAsk =
  /** the space's cloud renders, newest first (uploading ones too) */
  | { op: 'renders' }
  /** one, with the secret its download links are signed with */
  | { op: 'render'; id: string }
  /** lists one as uploading and takes its room (scope o:<id>) unless the space would go over limit */
  | {
      op: 'render_add';
      row: Omit<CloudRender, 'state'> & { secret: string };
      limit: number | null;
    }
  /** every chunk is on the Hub: ready, and its reservation let go so it never lapses */
  | { op: 'render_done'; id: string }
  /** lets go of its chunks and its row */
  | { op: 'render_drop'; id: string };
export type RenderAnswer = {
  renders?: CloudRender[];
  render?: (CloudRender & { secret: string }) | null;
};

export const renderScope = (id: string) => `o:${id}`;
/** Whether an ask is one of these (SpaceCore hands it here). */
export const isRenderAsk = (a: { op: string }): a is RenderAsk => a.op === 'renders' || a.op.startsWith('render_') || a.op === 'render';

/** A cloud render's chunks with their sizes: every one 32 MB (projects.ts CHUNK) but the last. */
const CHUNK = 32 * 1024 * 1024;
export const renderItems = (r: { size: number; chunks: string[] }) =>
  r.chunks.map((hash, i) => ({ hash, size: i < r.chunks.length - 1 ? CHUNK : r.size - CHUNK * (r.chunks.length - 1) }));

/** What the space does for its renders: take room as a reservation, let a reservation or a scope go, its bytes used. */
export type RenderHooks = {
  reserve(scope: string, items: { hash: string; size: number }[], limit: number | null): { used: number; ok?: boolean; adds?: number };
  unreserve(scope: string): void;
  unlink(scope: string): void;
  used(): number;
  tx<T>(fn: () => T): T;
};

const shape = (r: Row): CloudRender & { secret: string } => ({
  id: String(r.id),
  name: String(r.name),
  size: Number(r.size),
  sha256: String(r.sha256),
  type: String(r.type),
  project: (r.project as string | null) ?? null,
  composition: (r.composition as string | null) ?? null,
  by: r.by === 'agent' ? 'agent' : 'person',
  chunks: JSON.parse(String(r.chunks)) as string[],
  state: r.state === 'ready' ? 'ready' : 'uploading',
  created: String(r.created),
  secret: String(r.secret),
});
const pub = ({ secret: _s, ...r }: CloudRender & { secret: string }): CloudRender => r;

export class RenderList {
  private sql: { all(q: string, ...a: unknown[]): Row[] };
  constructor(sql: { all(q: string, ...a: unknown[]): Row[] }) {
    this.sql = sql;
    sql.all(
      `CREATE TABLE IF NOT EXISTS renders (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, type TEXT NOT NULL,
       project TEXT, composition TEXT, by TEXT NOT NULL, chunks TEXT NOT NULL, secret TEXT NOT NULL, state TEXT NOT NULL, created TEXT NOT NULL)`,
    );
  }
  list(): CloudRender[] {
    return this.sql.all(`SELECT * FROM renders ORDER BY created DESC, id`).map((r) => pub(shape(r)));
  }
  get(id: string) {
    const r = this.sql.all(`SELECT * FROM renders WHERE id = ?`, id)[0];
    return r ? shape(r) : null;
  }
  add(r: Omit<CloudRender, 'state'> & { secret: string }) {
    this.sql.all(
      `INSERT INTO renders (id, name, size, sha256, type, project, composition, by, chunks, secret, state, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?) ON CONFLICT (id) DO NOTHING`,
      r.id,
      r.name,
      r.size,
      r.sha256,
      r.type,
      r.project,
      r.composition,
      r.by,
      JSON.stringify(r.chunks),
      r.secret,
      r.created,
    );
  }
  ready(id: string) {
    this.sql.all(`UPDATE renders SET state = 'ready' WHERE id = ?`, id);
  }
  drop(id: string) {
    this.sql.all(`DELETE FROM renders WHERE id = ?`, id);
  }
  /** A reservation lapsed (Space.alarm): a render left half way goes with it. */
  lapsed(scope: string) {
    if (scope.startsWith('o:')) this.drop(scope.slice(2));
  }
  answer(a: RenderAsk, h: RenderHooks): RenderAnswer & { used: number; ok?: boolean; adds?: number } {
    if (a.op === 'renders') return { used: h.used(), renders: this.list() };
    if (a.op === 'render') return { used: h.used(), render: this.get(a.id) };
    if (a.op === 'render_add') {
      if (this.get(a.row.id)) return { used: h.used(), ok: true, adds: 0 };
      const r = h.reserve(renderScope(a.row.id), renderItems(a.row), a.limit);
      if (r.ok) this.add(a.row);
      return r;
    }
    return h.tx(() => {
      h.unreserve(renderScope(a.id));
      if (a.op === 'render_done') this.ready(a.id);
      else {
        h.unlink(renderScope(a.id));
        this.drop(a.id);
      }
      return { used: h.used(), ok: true, render: this.get(a.id) };
    });
  }
}
