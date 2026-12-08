// The audit trail, kept first in the space of whoever acted (docs/decisions/hub.md#audit): a staff member's own space,
// MOGA's for its admin token, a person's for what opens their project to the public. Each record is numbered there and
// copied to D1's global trail, which MOGA reads, by the space's alarm a moment after the action and again until D1
// takes it; D1 keeps a record once by its space and number (formal/audit/Audit.tla). The action never waits on D1.
//
//   audit(seq, at, actor, as_moga, action, target, detail, sent)
import type { Env } from './base.ts';

type Row = Record<string, unknown>;
type Sql = { all(q: string, ...a: unknown[]): Row[] };

export type AuditRecord = { at: string; actor: string; asMoga: boolean; action: string; target: string; detail: Record<string, unknown> | null };

export type AuditAsk =
  /** a record of an action done by this space's person (space: its id, as D1 names where it came from) */
  | { op: 'audit_add'; space: string; record: AuditRecord }
  /** D1 took record seq: owed no more */
  | { op: 'audit_sent'; seq: number };
export type AuditAnswer = { seq?: number };

export class AuditLog {
  private sql: Sql;
  constructor(sql: Sql) {
    this.sql = sql;
    sql.all(
      `CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, as_moga INTEGER NOT NULL,
       action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT, sent INTEGER NOT NULL DEFAULT 0)`,
    );
  }

  answer(a: AuditAsk): AuditAnswer {
    if (a.op === 'audit_sent') {
      this.sql.all(`UPDATE audit SET sent = 1 WHERE seq = ?`, a.seq);
      return {};
    }
    this.sql.all(`INSERT INTO meta (k, v) VALUES ('self', ?) ON CONFLICT (k) DO NOTHING`, a.space);
    const r = a.record;
    const seq = this.sql.all(
      `INSERT INTO audit (at, actor, as_moga, action, target, detail) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq`,
      r.at,
      r.actor,
      r.asMoga ? 1 : 0,
      r.action,
      r.target,
      r.detail ? JSON.stringify(r.detail) : null,
    )[0]!.seq;
    return { seq: Number(seq) };
  }

  /** The records D1 has not taken, oldest first. */
  owed(): Row[] {
    return this.sql.all(`SELECT * FROM audit WHERE sent = 0 ORDER BY seq LIMIT 50`);
  }
}

/** Copies what the space owes the global trail to D1, each kept once by (src, seq); what does not land stays owed. */
export async function sendAudit(log: AuditLog, src: string | null, env: Env) {
  if (!src || !env.DB) return;
  for (const r of log.owed()) {
    try {
      await env.DB.prepare(
        `INSERT INTO audit (at, actor, as_moga, action, target, detail, src, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (src, seq) DO NOTHING`,
      )
        .bind(r.at, r.actor, r.as_moga, r.action, r.target, r.detail, src, r.seq)
        .run();
      log.answer({ op: 'audit_sent', seq: Number(r.seq) });
    } catch {
      return; // the alarm sends it again
    }
  }
}
