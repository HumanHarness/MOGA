// The audit trail kept first in the space of whoever acted, copied to D1's global trail (hub/space-audit.ts,
// docs/decisions/hub.md#audit, formal/audit/Audit.tla): the action never waits on D1, a record that did not land is
// sent again, and one sent twice is kept once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, memorySql } from '../hub/local.ts';
import { SpaceCore, SpaceHost } from '../hub/space.ts';
import type { Env } from '../hub/worker.ts';

const record = (action: string) => ({ at: new Date().toISOString(), actor: 'user_staff', asMoga: true, action, target: 'pkg', detail: null });

test('a record is kept in the space at once and reaches D1 once, however often it is sent', async () => {
  const env = { DB: d1() } as Env;
  const rows = async () =>
    (await env.DB.prepare(`SELECT action, src, seq FROM audit ORDER BY seq`).all<{ action: string; src: string; seq: number }>()).results;
  const staff = new SpaceHost(new SpaceCore(memorySql()), env);
  const prepare = env.DB.prepare.bind(env.DB);
  let down = true;
  env.DB.prepare = ((q: string) =>
    down && q.startsWith('INSERT INTO audit') ? { bind: () => ({ run: () => Promise.reject(new Error('cut off')) }) } : prepare(q)) as never;
  const kept = await staff.handle({ op: 'audit_add', space: 'user_staff', record: record('unlist') });
  assert.equal(kept.seq, 1, 'numbered in the space');
  await staff.sendOwed();
  assert.deepEqual(await rows(), [], 'D1 did not take it');
  assert.notEqual(staff.due(), null, 'the space owes it, and wakes to send it');
  down = false;
  await staff.handle({ op: 'audit_add', space: 'user_staff', record: record('relist') });
  await staff.sendOwed();
  assert.deepEqual(
    (await rows()).map((r) => [r.action, r.src, r.seq]),
    [
      ['unlist', 'user_staff', 1],
      ['relist', 'user_staff', 2],
    ],
  );
  assert.equal(staff.due(), null);
  // sent again (the space did not hear D1 take it): kept once
  await env.DB.prepare(
    `INSERT INTO audit (at, actor, as_moga, action, target, src, seq) VALUES ('t', 'user_staff', 1, 'unlist', 'pkg', 'user_staff', 1) ON CONFLICT (src, seq) DO NOTHING`,
  ).run();
  assert.equal((await rows()).length, 2);
});
