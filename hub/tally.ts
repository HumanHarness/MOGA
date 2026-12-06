// A package's tally: its downloads and module loads, counted in a Durable Object of its own and written to D1 at most
// once a minute, so a busy package costs D1 one batch a minute instead of a write per download (docs/decisions/hub.md#popularity).
// The visitors it has seen today are kept here too, as an HMAC of their IP under the tally's own salt for the day; the
// salts and visitors of days before yesterday are deleted.
//
//   salts(day, salt)          a random salt per UTC day
//   visitors(day, visitor)    who downloaded on that day (the HMAC, never the IP)
//   pending(k, n)             counted and not yet in D1: imports, module_loads, dl:<day>, ml:<day>
import { type Env } from './base.ts';
import { dayOf } from './listing.ts';
import type { Sql } from './space.ts';

/** How many UTC days of salts and visitors are kept: today's, and yesterday's for a request that straddles midnight. */
export const VISITOR_DAYS = 2;
/** How long counts wait before they are written to D1. */
export const FLUSH_MS = 60_000;

export type TallyAsk = { op: 'download'; name: string; ip: string } | { op: 'load'; name: string };

export class TallyCore {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(`CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS visitors (day TEXT NOT NULL, visitor TEXT NOT NULL, PRIMARY KEY (day, visitor))`);
    sql.all(`CREATE TABLE IF NOT EXISTS pending (k TEXT PRIMARY KEY, n INTEGER NOT NULL)`);
    sql.all(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)`);
  }

  private add(k: string, n = 1) {
    this.sql.all(`INSERT INTO pending (k, n) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET n = n + excluded.n`, k, n);
  }

  /** Counts one ask; true when it counted something (a download from a visitor already seen today does not). */
  async count(a: TallyAsk): Promise<boolean> {
    this.sql.all(`INSERT INTO meta (k, v) VALUES ('name', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, a.name);
    const day = dayOf();
    if (a.op === 'load') {
      this.sql.all(`INSERT INTO pending (k, n) VALUES ('module_loads', 1) ON CONFLICT (k) DO UPDATE SET n = n + 1`);
      this.add(`ml:${day}`);
      return true;
    }
    const visitor = await hmac(this.saltOf(day), a.ip);
    if (!this.sql.all(`INSERT INTO visitors (day, visitor) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING 1`, day, visitor).length) return false;
    this.add('imports');
    this.add(`dl:${day}`);
    return true;
  }

  /** The day's salt, made by its first download, which also lets the older days' salts and visitors go. */
  private saltOf(day: string): string {
    const kept = this.sql.all(`SELECT salt FROM salts WHERE day = ?`, day)[0];
    if (kept) return String(kept.salt);
    const salt = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const oldest = dayOf(VISITOR_DAYS - 1);
    this.sql.all(`INSERT INTO salts (day, salt) VALUES (?, ?)`, day, salt);
    this.sql.all(`DELETE FROM salts WHERE day < ?`, oldest);
    this.sql.all(`DELETE FROM visitors WHERE day < ?`, oldest);
    return salt;
  }

  /** The days whose salts (and visitors) are kept. */
  days(): string[] {
    return this.sql.all(`SELECT day FROM salts ORDER BY day`).map((r) => String(r.day));
  }
  visitors(): unknown[] {
    return this.sql.all(`SELECT * FROM visitors`);
  }

  /** Writes what was counted to D1 and forgets it. */
  async flush(env: Env) {
    const name = this.sql.all(`SELECT v FROM meta WHERE k = 'name'`)[0]?.v as string | undefined;
    const rows = this.sql.all(`SELECT k, n FROM pending`).map((r) => ({ k: String(r.k), n: Number(r.n) }));
    if (!name || !rows.length) return;
    const stmts = rows.flatMap(({ k, n }) => {
      if (k === 'imports' || k === 'module_loads') return [env.DB.prepare(`UPDATE packages SET ${k} = ${k} + ? WHERE name = ?`).bind(n, name)];
      const table = k.startsWith('dl:') ? 'downloads' : 'module_loads';
      // a package deleted since is not counted back into being
      return [
        env.DB.prepare(
          `INSERT INTO ${table} (name, day, count) SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM packages WHERE name = ?)
           ON CONFLICT (name, day) DO UPDATE SET count = count + excluded.count`,
        ).bind(name, k.slice(3), n, name),
      ];
    });
    await env.DB.batch(stmts);
    for (const { k, n } of rows) this.sql.all(`UPDATE pending SET n = n - ? WHERE k = ?`, n, k);
    this.sql.all(`DELETE FROM pending WHERE n <= 0`);
  }
}

async function hmac(salt: string, ip: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// What a Durable Object is given, as far as the tally uses it (Cloudflare's own types are not a dependency here).
type DOState = {
  storage: {
    sql: { exec(q: string, ...a: unknown[]): { toArray(): Record<string, unknown>[] } };
    transactionSync<T>(fn: () => T): T;
    getAlarm(): Promise<number | null>;
    setAlarm(t: number): Promise<void>;
  };
};

/** The tally as Cloudflare runs it: counts as they come, written to D1 by an alarm FLUSH_MS after the first. */
export class Tally {
  private core: TallyCore;
  private state: DOState;
  private env: Env;
  constructor(state: DOState, env: Env) {
    const s = state.storage;
    this.state = state;
    this.env = env;
    this.core = new TallyCore({ all: (q, ...a) => s.sql.exec(q, ...a).toArray(), tx: (fn) => s.transactionSync(fn) });
  }
  async fetch(req: Request): Promise<Response> {
    const counted = await this.core.count((await req.json()) as TallyAsk);
    if (counted && (await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + FLUSH_MS);
    return Response.json({ counted });
  }
  async alarm() {
    await this.core.flush(this.env);
  }
}

/** Asks a package's tally to count; true when it counted (a download, once per visitor and day). */
export async function tally(env: Env, a: TallyAsk): Promise<boolean> {
  const t = env.TALLIES;
  if (!t) throw new Error('this Hub has no TALLIES binding');
  const r = await t.get(t.idFromName(a.name)).fetch(new Request('https://tally/', { method: 'POST', body: JSON.stringify(a) }));
  return ((await r.json()) as { counted: boolean }).counted;
}
