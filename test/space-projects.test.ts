// A space's list of its cloud projects (hub/space-projects.ts, docs/decisions/hub.md#project-lists): the plan's limit
// counted and taken in one step, a project being deleted neither listed nor counted, and the space's own alarm due when
// something it keeps is to be let go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memorySql } from '../hub/local.ts';
import { SpaceCore } from '../hub/space.ts';
import type { Listed } from '../hub/space-projects.ts';

const row = (id: string, updated = '2026-12-01'): Listed => ({ id, name: id, latest: null, size: 0, cover: null, created: updated, updated, deleting: null });

test('the limit is counted and taken in one step; one being deleted is neither listed nor counted', () => {
  const s = new SpaceCore(memorySql());
  assert.equal(s.answer({ op: 'project_add', row: row('pja', '2026-12-01'), max: 2 }).ok, true);
  assert.equal(s.answer({ op: 'project_add', row: row('pjb', '2026-12-02'), max: 2 }).ok, true);
  const full = s.answer({ op: 'project_add', row: row('pjc'), max: 2 });
  assert.deepEqual([full.ok, full.count], [false, 2], 'refused past the limit, and nothing kept');
  assert.equal(s.answer({ op: 'project', id: 'pjc' }).project, null);
  assert.equal(s.answer({ op: 'project_add', row: row('pja'), max: 2 }).ok, true, 'one listed already stays as it is');
  s.answer({ op: 'project_set', id: 'pja', set: { latest: 'sn1', size: 10, updated: '2026-12-03' } });
  assert.deepEqual(
    s.answer({ op: 'projects' }).projects!.map((p) => [p.id, p.latest]),
    [
      ['pja', 'sn1'],
      ['pjb', null],
    ],
    'newest change first',
  );
  s.answer({ op: 'project_set', id: 'pja', set: { deleting: '2026-12-04' } });
  assert.deepEqual(
    s.answer({ op: 'projects' }).projects!.map((p) => p.id),
    ['pjb'],
  );
  assert.equal(s.answer({ op: 'project_add', row: row('pjc'), max: 2 }).ok, true, 'its place is free while it is deleted');
  assert.equal(s.answer({ op: 'project', id: 'pja' }).project?.deleting, '2026-12-04', 'still read by its deletion');
  s.answer({ op: 'project_drop', id: 'pja' });
  assert.equal(s.answer({ op: 'project', id: 'pja' }).project, null);
});

test('a space is due to wake when what its rooms let go is 30 days old, or a reservation a day old', () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'reset', scopes: {} });
  assert.equal(s.due(), null, 'nothing to let go, no alarm');
  const k = { hash: 'sha256-' + 'c'.repeat(64), size: 5 };
  s.answer({ op: 'reserve', scope: 'u:pjx:sha256-x', items: [k], limit: null });
  const due = s.due()!;
  assert.ok(Math.abs(due - (Date.now() + 24 * 3_600_000)) < 5_000, 'a day after the reservation');
});
