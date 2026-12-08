// The chunk ledger (docs/decisions/hub.md#chunk-ledger): for each chunk on the Hub, its size and how many spaces hold
// it, kept in Durable Objects named by the first hex digits of the chunk's hash, so no write about a chunk touches D1.
// WIDTH digits name a shard (256 shards); a shard can split into 16 by one more digit, row by row, while it keeps
// answering: it forwards to its child only what it no longer holds itself. formal/ledger/Ledger.tla checks it
// (`pnpm verify:ledger`): the sweep never deletes bytes a space or a listed package holds, and a split never loses or
// doubles a count, even cut off half way.
//
//   chunks(hash, size, created, spaces, released, doomed)
//     size      0 until the bytes came (a chunk reserved before its upload is counted first)
//     created   when an upload last claimed it, or a publish touched it: not swept within the hour after
//     released  when its count last fell to 0: not swept within the hour after (a save may have just read it there)
//     doomed    when the sweep chose it: from then a count-up, a claim or a put is refused until the sweep drops it
//     dek, kid, nonce  the chunk's data key wrapped with HUB_DATA_KEY, that key's id, and the CTR nonce (at-rest.ts):
//               chosen once by the first upload, so every upload of the same bytes seals them the same; changing the
//               Hub's key wraps dek again here (rekey) and never touches the bytes
//   meta(k, v)  split: '' | 'splitting' | 'split'; loaded: D1's rows of the shard (before the ledger) were taken
//
// A count-up a save, a room's media or a move asks for needs the bytes there and not doomed (need); a reservation's
// counts a chunk not yet sent. An upload claims its row before it writes the bytes, so the sweep never deletes them
// after; a publish touches its chunks after listing them in D1's package_chunks, which the sweep reads after dooming.
import { json, type Env } from './base.ts';

/** What a shard needs of SQLite (as a space does): a statement's rows, and a transaction. */
type Sql = { all(q: string, ...a: unknown[]): Record<string, unknown>[]; tx<T>(fn: () => T): T };

/** How many hex digits of a chunk's hash name its shard. */
export const WIDTH = 2;
/** How long a chunk let go, claimed or touched is kept before the sweep may take it. */
export const GRACE_MS = 3_600_000;

type Row = {
  hash: string;
  size: number;
  created: string;
  spaces: number;
  released: string | null;
  doomed: string | null;
  dek?: string | null;
  kid?: string | null;
  nonce?: string | null;
};
/** A chunk's sealing, as at-rest.ts keeps it here. */
export type ChunkKey = { dek: string; kid: string; nonce: string };

export type LedgerAsk =
  | { op: 'count'; hashes: string[]; by: 1 | -1; need?: string[]; at: string }
  | { op: 'claim'; hash: string; at: string }
  | { op: 'put'; hash: string; size: number }
  | { op: 'touch'; hashes: string[]; at: string }
  | { op: 'sizes'; hashes: string[] }
  | { op: 'doom'; before: string; at: string; limit: number }
  | { op: 'spare'; hashes: string[]; at: string }
  | { op: 'drop'; hashes: string[] }
  | { op: 'adopt'; rows: Row[] }
  | { op: 'row'; hash: string }
  | { op: 'key'; hash: string; key: ChunkKey; at: string }
  | { op: 'rekey'; rows: (ChunkKey & { hash: string; was: string })[] }
  | { op: 'stale'; kid: string; limit: number }
  | { op: 'split' };
export type LedgerAnswer = {
  refused?: string[];
  retry?: boolean;
  missing?: string[];
  sizes?: Record<string, number>;
  hashes?: string[];
  row?: Row | null;
  /** key: the chunk's sealing, the one asked for if it had none; stale: rows sealed with another key */
  key?: ChunkKey;
  keys?: (ChunkKey & { hash: string })[];
};

const isHash = (h: string) => /^sha256-[0-9a-f]{64}$/.test(h);
/** The shard of WIDTH digits a chunk is counted in (a split one forwards to its children). */
export const shardOf = (hash: string) => hash.slice(7, 7 + WIDTH);
/** Every shard of WIDTH digits. */
export const SHARDS = Array.from({ length: 16 ** WIDTH }, (_, i) => i.toString(16).padStart(WIDTH, '0'));

/** One shard's rows, in its own SQLite. */
export class LedgerCore {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(
      `CREATE TABLE IF NOT EXISTS chunks (hash TEXT PRIMARY KEY, size INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL,
       spaces INTEGER NOT NULL DEFAULT 0, released TEXT, doomed TEXT)`,
    );
    sql.all(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)`);
    const cols = new Set(sql.all(`PRAGMA table_info(chunks)`).map((c) => String(c.name)));
    for (const c of ['dek', 'kid', 'nonce']) if (!cols.has(c)) sql.all(`ALTER TABLE chunks ADD COLUMN ${c} TEXT`);
  }
  meta(k: string): string {
    return String(this.sql.all(`SELECT v FROM meta WHERE k = ?`, k)[0]?.v ?? '');
  }
  setMeta(k: string, v: string) {
    this.sql.all(`INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, k, v);
  }
  row(hash: string): Row | null {
    const r = this.sql.all(`SELECT * FROM chunks WHERE hash = ?`, hash)[0] as Row | undefined;
    if (!r) return null;
    // a chunk sealed before the ledger kept keys (or never) has none: its row reads as it did
    if (r.dek === null) for (const c of ['dek', 'kid', 'nonce'] as const) delete r[c];
    return r;
  }
  /** Whether the bytes are here for a count-up or a save to rely on. */
  private present(hash: string) {
    const r = this.row(hash);
    return !!r && Number(r.size) > 0 && !r.doomed;
  }

  /** Answers an ask about rows held here. */
  answer(a: Exclude<LedgerAsk, { op: 'split' }>): LedgerAnswer {
    return this.sql.tx(() => {
      if (a.op === 'row') return { row: this.row(a.hash) };
      if (a.op === 'key') {
        // the first upload's key is the chunk's: a second upload of the same bytes seals them with it too
        this.sql.all(`INSERT INTO chunks (hash, created) VALUES (?, ?) ON CONFLICT (hash) DO NOTHING`, a.hash, a.at);
        this.sql.all(`UPDATE chunks SET dek = ?, kid = ?, nonce = ? WHERE hash = ? AND dek IS NULL`, a.key.dek, a.key.kid, a.key.nonce, a.hash);
        const r = this.row(a.hash)!;
        return { key: { dek: String(r.dek), kid: String(r.kid), nonce: String(r.nonce) } };
      }
      if (a.op === 'rekey') {
        // only over the wrapping it read: a key wrapped again meanwhile is left as it is
        for (const r of a.rows) this.sql.all(`UPDATE chunks SET dek = ?, kid = ? WHERE hash = ? AND dek = ?`, r.dek, r.kid, r.hash, r.was);
        return {};
      }
      if (a.op === 'stale')
        return {
          keys: this.sql
            .all(`SELECT hash, dek, kid, nonce FROM chunks WHERE dek IS NOT NULL AND kid != ? ORDER BY hash LIMIT ?`, a.kid, a.limit)
            .map((r) => ({ hash: String(r.hash), dek: String(r.dek), kid: String(r.kid), nonce: String(r.nonce) })),
        };
      if (a.op === 'sizes') return { sizes: Object.fromEntries(a.hashes.filter((h) => this.present(h)).map((h) => [h, Number(this.row(h)!.size)])) };
      if (a.op === 'count') {
        if (a.by > 0) {
          const need = new Set(a.need ?? []);
          const refused = a.hashes.filter((h) => (need.has(h) ? !this.present(h) : !!this.row(h)?.doomed));
          if (refused.length) return { refused };
          for (const h of a.hashes)
            this.sql.all(
              `INSERT INTO chunks (hash, created, spaces) VALUES (?, ?, 1) ON CONFLICT (hash) DO UPDATE SET spaces = spaces + 1, released = NULL`,
              h,
              a.at,
            );
        } else
          for (const h of a.hashes)
            this.sql.all(`UPDATE chunks SET spaces = max(spaces - 1, 0), released = CASE WHEN spaces <= 1 THEN ? ELSE released END WHERE hash = ?`, a.at, h);
        return {};
      }
      if (a.op === 'claim') {
        if (this.row(a.hash)?.doomed) return { retry: true };
        this.sql.all(`INSERT INTO chunks (hash, created) VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET created = excluded.created`, a.hash, a.at);
        return {};
      }
      if (a.op === 'put') {
        if (this.row(a.hash)?.doomed) return { retry: true };
        this.sql.all(
          `INSERT INTO chunks (hash, size, created) VALUES (?, ?, ?) ON CONFLICT (hash) DO UPDATE SET size = excluded.size WHERE chunks.size = 0`,
          a.hash,
          a.size,
          new Date().toISOString(),
        );
        return {};
      }
      if (a.op === 'touch') {
        const missing = a.hashes.filter((h) => !this.present(h));
        if (!missing.length) for (const h of a.hashes) this.sql.all(`UPDATE chunks SET created = ? WHERE hash = ?`, a.at, h);
        return { missing };
      }
      if (a.op === 'doom') {
        // nobody holds it, nobody claimed or let it go within the hour; one a sweep chose an hour ago and never dropped
        // (cut off) is chosen again
        const hashes = this.sql
          .all(
            `SELECT hash FROM chunks WHERE spaces = 0 AND created < ? AND (released IS NULL OR released < ?) AND (doomed IS NULL OR doomed < ?)
             ORDER BY hash LIMIT ?`,
            a.before,
            a.before,
            a.before,
            a.limit,
          )
          .map((r) => String(r.hash));
        for (const h of hashes) this.sql.all(`UPDATE chunks SET doomed = ? WHERE hash = ?`, a.at, h);
        return { hashes };
      }
      if (a.op === 'spare') {
        for (const h of a.hashes) this.sql.all(`UPDATE chunks SET doomed = NULL, created = ? WHERE hash = ?`, a.at, h);
        return {};
      }
      if (a.op === 'drop') {
        for (const h of a.hashes) this.sql.all(`DELETE FROM chunks WHERE hash = ? AND doomed IS NOT NULL`, h);
        return {};
      }
      // a split copies each row whole: copied again after a cut-off, it is the same row
      for (const r of a.rows)
        this.sql.all(
          `INSERT INTO chunks (hash, size, created, spaces, released, doomed, dek, kid, nonce) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hash) DO UPDATE SET size = excluded.size, created = excluded.created, spaces = excluded.spaces,
           released = excluded.released, doomed = excluded.doomed, dek = excluded.dek, kid = excluded.kid, nonce = excluded.nonce`,
          r.hash,
          r.size,
          r.created,
          r.spaces,
          r.released,
          r.doomed,
          r.dek ?? null,
          r.kid ?? null,
          r.nonce ?? null,
        );
      return {};
    });
  }

  /** D1's rows of this shard from before the ledger, in one step with marking them taken: a row the ledger has already
   * (counted since) keeps its own count, plus D1's. */
  take(rows: Omit<Row, 'doomed'>[]) {
    this.sql.tx(() => {
      if (this.meta('loaded')) return;
      for (const r of rows)
        this.sql.all(
          `INSERT INTO chunks (hash, size, created, spaces, released) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (hash) DO UPDATE SET size = max(size, excluded.size), spaces = spaces + excluded.spaces`,
          r.hash,
          r.size,
          r.created,
          r.spaces,
          r.released,
        );
      this.setMeta('loaded', '1');
    });
  }

  has(hash: string) {
    return !!this.row(hash);
  }
  /** Up to n rows to move to the children. */
  some(n: number): Row[] {
    return this.sql.all(`SELECT * FROM chunks ORDER BY hash LIMIT ?`, n) as unknown as Row[];
  }
  remove(hashes: string[]) {
    for (const h of hashes) this.sql.all(`DELETE FROM chunks WHERE hash = ?`, h);
  }
}

/** How a shard reaches another (its children) and D1 (the rows kept there before the ledger). */
type Send = (shard: string, a: LedgerAsk) => Promise<LedgerAnswer>;

/** A shard answering one ask at a time: what it holds itself, and what it gave its children forwarded to them. */
export class LedgerHost {
  private core: LedgerCore;
  private name: string;
  private send: Send;
  private env: Env;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(core: LedgerCore, name: string, send: Send, env: Env) {
    this.core = core;
    this.name = name;
    this.send = send;
    this.env = env;
  }
  answer(a: LedgerAsk): Promise<LedgerAnswer> {
    const run = this.queue.then(() => this.run(a));
    this.queue = run.catch(() => {});
    return run;
  }

  private child = (hash: string) => this.name + hash.charAt(7 + this.name.length);
  /** Where a row is answered for: here while whole, or while splitting and the row is still here; else the child. */
  private here(hash: string) {
    const s = this.core.meta('split');
    return s === '' || (s === 'splitting' && this.core.has(hash));
  }

  private async run(a: LedgerAsk): Promise<LedgerAnswer> {
    await this.load();
    if (a.op === 'split') {
      if (!this.core.meta('split')) this.core.setMeta('split', 'splitting');
      await this.move();
      return {};
    }
    if (a.op === 'stale') {
      const own = this.core.meta('split') === 'split' ? [] : (this.core.answer(a).keys ?? []);
      if (!this.core.meta('split')) return { keys: own };
      const kids = await Promise.all([...'0123456789abcdef'].map((d) => this.send(this.name + d, a)));
      return { keys: [...own, ...kids.flatMap((k) => k.keys ?? [])].slice(0, a.limit) };
    }
    if (a.op === 'doom') {
      const own = this.core.meta('split') === 'split' ? [] : (this.core.answer(a).hashes ?? []);
      if (!this.core.meta('split')) return { hashes: own };
      const kids = await Promise.all([...'0123456789abcdef'].map((d) => this.send(this.name + d, a)));
      return { hashes: [...own, ...kids.flatMap((k) => k.hashes ?? [])] };
    }
    if (a.op === 'adopt') return this.core.answer(a);
    const hashes = a.op === 'claim' || a.op === 'put' || a.op === 'row' || a.op === 'key' ? [a.hash] : a.op === 'rekey' ? a.rows.map((r) => r.hash) : a.hashes;
    const local = hashes.filter((h) => this.here(h));
    const away = new Map<string, string[]>();
    for (const h of hashes) if (!this.here(h)) away.set(this.child(h), [...(away.get(this.child(h)) ?? []), h]);
    const parts: { hs: string[]; r: LedgerAnswer }[] = [];
    if (local.length || !away.size) parts.push({ hs: local, r: this.core.answer(only(a, local)) });
    // a count-up refused anywhere is taken nowhere: refused here, it is not asked of the children; refused by one, what
    // the others took is counted back down
    if (a.op === 'count' && a.by > 0 && parts[0]?.r.refused?.length) return parts[0].r;
    for (const [kid, hs] of away) parts.push({ hs, r: await this.send(kid, only(a, hs)) });
    // a row a split copied to a child before it was cut off is dropped there too: else that copy would answer that
    // the bytes are there after the sweep deleted them (formal/ledger, DropCopy)
    if (a.op === 'drop' && this.core.meta('split') === 'splitting') {
      const copies = new Map<string, string[]>();
      for (const h of local) copies.set(this.child(h), [...(copies.get(this.child(h)) ?? []), h]);
      for (const [kid, hs] of copies) await this.send(kid, { op: 'drop', hashes: hs });
    }
    const refused = parts.flatMap((p) => p.r.refused ?? []);
    if (a.op === 'count' && a.by > 0 && refused.length) {
      const taken = parts.filter((p) => !p.r.refused?.length).flatMap((p) => p.hs);
      if (taken.length) await this.run({ op: 'count', hashes: taken, by: -1, at: a.at });
      return { refused };
    }
    const all = parts.map((p) => p.r);
    return {
      refused: refused.length ? refused : undefined,
      retry: all.some((p) => p.retry) || undefined,
      missing: a.op === 'touch' ? all.flatMap((p) => p.missing ?? []) : undefined,
      sizes: a.op === 'sizes' ? Object.assign({}, ...all.map((p) => p.sizes ?? {})) : undefined,
      row: a.op === 'row' ? (all.find((p) => p.row)?.row ?? null) : undefined,
      key: a.op === 'key' ? all.find((p) => p.key)?.key : undefined,
    };
  }

  /** Moves every row to its child, a batch at a time, each copied whole and then let go of here; split once none is
   * left. Cut off between the copy and the letting go, the next run copies it again (formal/ledger, Adopt). */
  private async move() {
    while (this.core.meta('split') === 'splitting') {
      const rows = this.core.some(100);
      if (!rows.length) {
        this.core.setMeta('split', 'split');
        break;
      }
      const by = new Map<string, Row[]>();
      for (const r of rows) by.set(this.child(r.hash), [...(by.get(this.child(r.hash)) ?? []), r]);
      for (const [kid, rs] of by) await this.send(kid, { op: 'adopt', rows: rs });
      this.core.remove(rows.map((r) => r.hash));
    }
  }

  /** Takes the shard's rows D1 kept before the ledger (migration 0032: legacy_chunks), once, then lets them go. */
  private async load() {
    if (this.core.meta('loaded') || !this.env.DB || this.name.length !== WIDTH) return;
    const like = `sha256-${this.name}%`;
    const { results } = await this.env.DB.prepare(
      `SELECT hash, size, created_at AS created, spaces, released_at AS released FROM legacy_chunks WHERE hash LIKE ?`,
    )
      .bind(like)
      .all<Omit<Row, 'doomed'>>();
    this.core.take(results);
    await this.env.DB.prepare(`DELETE FROM legacy_chunks WHERE hash LIKE ?`).bind(like).run();
  }
}

/** The ask for these hashes only. */
function only(a: LedgerAsk, hashes: string[]): Exclude<LedgerAsk, { op: 'split' }> {
  if (a.op === 'claim' || a.op === 'put' || a.op === 'row' || a.op === 'key') return a;
  if (a.op === 'rekey') return { ...a, rows: a.rows.filter((r) => hashes.includes(r.hash)) };
  if (a.op === 'count' || a.op === 'touch' || a.op === 'sizes' || a.op === 'spare' || a.op === 'drop') return { ...a, hashes } as never;
  return a as never;
}

// ---- the Worker's side ------------------------------------------------------------------------------------------

type Ledgers = { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };

/** Sends one ask to a shard. */
export async function ledgerAsk(env: Env, shard: string, a: LedgerAsk): Promise<LedgerAnswer> {
  const l = env.LEDGERS as Ledgers | undefined;
  if (!l) throw new Error('this Hub has no LEDGERS binding');
  const r = await l.get(l.idFromName(shard)).fetch(new Request(`https://ledger/${shard}`, { method: 'POST', body: JSON.stringify(a) }));
  if (!r.ok) throw new Error(`ledger ${shard}: ${r.status} ${await r.text()}`);
  return (await r.json()) as LedgerAnswer;
}

const byShard = (hashes: string[]) => {
  const m = new Map<string, string[]>();
  for (const h of new Set(hashes)) if (isHash(h)) m.set(shardOf(h), [...(m.get(shardOf(h)) ?? []), h]);
  return m;
};

/** Counts these chunks up (+1) or down (-1) for one space; need: the ones whose bytes must be there. A count-up
 * refused in any shard (bytes missing, or the sweep taking them) is taken in none: answers the refused. */
export async function countChunks(env: Env, hashes: string[], by: 1 | -1, need: string[] = []): Promise<string[]> {
  const at = new Date().toISOString();
  const parts = [...byShard(hashes)];
  const asked = await Promise.all(
    parts.map(async ([s, hs]) => ({ hs, r: await ledgerAsk(env, s, { op: 'count', hashes: hs, by, need: need.filter((h) => hs.includes(h)), at }) })),
  );
  const refused = asked.flatMap((x) => x.r.refused ?? []);
  if (by > 0 && refused.length) {
    const taken = asked.filter((x) => !x.r.refused?.length).flatMap((x) => x.hs);
    if (taken.length) await countChunks(env, taken, -1);
  }
  return refused;
}

/** The bytes of these chunks the Hub has (and is not deleting), by hash. */
export async function chunkSizes(env: Env, hashes: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(
    [...byShard(hashes)].map(async ([s, hs]) => {
      for (const [h, n] of Object.entries((await ledgerAsk(env, s, { op: 'sizes', hashes: hs })).sizes ?? {})) out.set(h, n);
    }),
  );
  return out;
}

/** Claims a chunk's row before its bytes are written: false while the sweep is taking it (send it again shortly). */
export const claimChunk = async (env: Env, hash: string) => !(await ledgerAsk(env, shardOf(hash), { op: 'claim', hash, at: new Date().toISOString() })).retry;
/** The bytes came: false while the sweep is taking it. */
export const landChunk = async (env: Env, hash: string, size: number) => !(await ledgerAsk(env, shardOf(hash), { op: 'put', hash, size })).retry;
/** A publish listed these chunks: kept an hour more, or the ones missing (or being taken) answered. */
export async function touchChunks(env: Env, hashes: string[]): Promise<string[]> {
  const at = new Date().toISOString();
  const parts = await Promise.all([...byShard(hashes)].map(([s, hs]) => ledgerAsk(env, s, { op: 'touch', hashes: hs, at })));
  return parts.flatMap((p) => p.missing ?? []);
}
/** A publish's pieces, listed in package_chunks just before, touched: null, or the 409 that has the missing sent again. */
export async function touchPieces(env: Env, pieces: string[]): Promise<Response | null> {
  const lost = pieces.length ? await touchChunks(env, pieces) : [];
  if (!lost.length) return null;
  return json({ error: `send its media again: ${lost.length} chunk(s) were being cleaned up on the Hub`, missing: lost }, 409, 'no-store');
}
/** A chunk's row, as the ledger has it (tests, MOGA). */
export const chunkRow = async (env: Env, hash: string) => (await ledgerAsk(env, shardOf(hash), { op: 'row', hash })).row ?? null;

/** Deletes chunks nobody holds, shard by shard: the shard dooms what nobody holds or touched within the hour, D1 says
 * which a package or a project not yet carried over still lists (spared), the rest's bytes go, then their rows. One
 * sweep at a time (the daily cron). */
export async function sweepChunks(env: Env, spared: (hashes: string[]) => Promise<Set<string>>, now = Date.now(), shards = SHARDS) {
  for (const s of shards) {
    for (let round = 0; round < 20; round++) {
      const at = new Date().toISOString();
      const doomed = (await ledgerAsk(env, s, { op: 'doom', before: new Date(now - GRACE_MS).toISOString(), at, limit: 500 })).hashes ?? [];
      if (!doomed.length) break;
      const keep = await spared(doomed);
      if (keep.size) await ledgerAsk(env, s, { op: 'spare', hashes: [...keep], at });
      const gone = doomed.filter((h) => !keep.has(h));
      if (gone.length) {
        await env.BLOBS.delete(gone.map((h) => `chunks/${h.slice(7)}`));
        await ledgerAsk(env, s, { op: 'drop', hashes: gone });
      }
      if (doomed.length < 500) break;
    }
  }
}

/** A chunk's sealing (at-rest.ts): the one it has, or `key` made its own if it has none. */
export const chunkKey = async (env: Env, hash: string, key: ChunkKey) =>
  (await ledgerAsk(env, shardOf(hash), { op: 'key', hash, key, at: new Date().toISOString() })).key!;
/** Up to `limit` of a shard's chunks sealed with a key other than `kid`. */
export const staleKeys = async (env: Env, shard: string, kid: string, limit: number) => (await ledgerAsk(env, shard, { op: 'stale', kid, limit })).keys ?? [];
/** Wraps again: each row's dek, over the wrapping `was` it was read with. */
export const rekeyChunks = (env: Env, shard: string, rows: (ChunkKey & { hash: string; was: string })[]) => ledgerAsk(env, shard, { op: 'rekey', rows });

/** Splits a shard into 16 (MOGA, when one grows too busy): it keeps answering while its rows move. */
export const splitShard = (env: Env, shard: string) => ledgerAsk(env, shard, { op: 'split' });

/** The shard as Cloudflare runs it: LedgerHost over the object's own SQLite, its name from the request's path. */
export class Ledger {
  private host: LedgerHost | null = null;
  private state: { storage: { sql: { exec(q: string, ...a: unknown[]): { toArray(): Record<string, unknown>[] } }; transactionSync<T>(fn: () => T): T } };
  private env: Env;
  constructor(state: Ledger['state'], env: Env) {
    this.state = state;
    this.env = env;
  }
  async fetch(req: Request): Promise<Response> {
    const name = new URL(req.url).pathname.slice(1);
    const s = this.state.storage;
    this.host ??= new LedgerHost(
      new LedgerCore({ all: (q, ...a) => s.sql.exec(q, ...a).toArray(), tx: (fn) => s.transactionSync(fn) }),
      name,
      (shard, a) => ledgerAsk(this.env, shard, a),
      this.env,
    );
    return Response.json(await this.host.answer((await req.json()) as LedgerAsk));
  }
}
