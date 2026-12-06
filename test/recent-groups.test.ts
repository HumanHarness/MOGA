// The start screen's project list (studio/features/recent-groups.ts): last opened first, split by when it was opened,
// and with words typed, only the projects they match, without sections.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byOpened, filterProjects, groupByOpened, whenOf, withCloud } from '../studio/features/recent-groups.ts';

const NOW = new Date(2026, 11, 3, 15, 0);
const at = (days: number, h = 10) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - days, h).toISOString();
const p = (name: string, openedAt: string, dir = `/work/${name}`) => ({ name, dir, openedAt });

test('the day a project was opened, by the local calendar', () => {
  assert.equal(whenOf(at(0, 0), NOW), 'today');
  assert.equal(whenOf(at(1, 23), NOW), 'yesterday');
  assert.equal(whenOf(at(1, 0), NOW), 'yesterday');
  assert.equal(whenOf(at(2), NOW), 'week');
  assert.equal(whenOf(at(6), NOW), 'week');
  assert.equal(whenOf(at(7), NOW), 'older');
  assert.equal(whenOf('', NOW), 'older');
});

test('last opened first, in sections that have something in them', () => {
  const list = [p('old', at(30)), p('found', ''), p('morning', at(0, 9)), p('now', at(0, 14)), p('tuesday', at(2))];
  assert.deepEqual(
    byOpened(list).map((x) => x.name),
    ['now', 'morning', 'tuesday', 'old', 'found'],
  );
  assert.deepEqual(
    groupByOpened(byOpened(list), NOW).map((g) => [g.when, g.projects.map((x) => x.name)]),
    [
      ['today', ['now', 'morning']],
      ['week', ['tuesday']],
      ['older', ['old', 'found']],
    ],
  );
});

test('words typed keep the projects whose name or folder holds each of them', () => {
  const list = [p('Tobs 宣传片', at(3)), p('MOGA launch', at(0)), p('新品发布', at(1), '/clients/acme/新品发布')];
  assert.deepEqual(
    filterProjects(list, 'moga').map((x) => x.name),
    ['MOGA launch'],
  );
  assert.deepEqual(
    filterProjects(list, '宣传').map((x) => x.name),
    ['Tobs 宣传片'],
  );
  assert.deepEqual(
    filterProjects(list, 'acme 新品').map((x) => x.name),
    ['新品发布'],
  );
  assert.deepEqual(
    filterProjects(list, '  ').map((x) => x.name),
    ['MOGA launch', '新品发布', 'Tobs 宣传片'],
  );
  assert.deepEqual(filterProjects(list, 'nothing'), []);
});

test('cloud projects join the list: one here marks its row, one elsewhere gets a row, and search finds both', () => {
  const local = [
    { ...p('saved', at(0)), id: 'a' },
    { ...p('only-here', at(1)), id: 'b' },
  ];
  const cloud = [
    { id: 'pjsaved', name: 'saved', dir: '/work/saved', updated: at(3), latestSize: 10 },
    { id: 'pjteam', name: 'team film', updated: at(2), latestSize: 20, space: 'org_x' },
    // bound to a folder this list does not have (taken off it): still reachable from the cloud
    { id: 'pjgone', name: 'gone', dir: '/elsewhere/gone', updated: at(9), latestSize: 30 },
  ];
  const rows = withCloud(local, cloud);
  assert.deepEqual(
    rows.map((r) => [r.name, r.cloud ?? null, !!r.remote]),
    [
      ['saved', 'pjsaved', false],
      ['only-here', null, false],
      ['team film', 'pjteam', true],
      ['gone', 'pjgone', true],
    ],
  );
  assert.deepEqual(
    groupByOpened(byOpened(rows), NOW).map((g) => [g.when, g.projects.map((x) => x.name)]),
    [
      ['today', ['saved']],
      ['yesterday', ['only-here']],
      ['week', ['team film']],
      ['older', ['gone']],
    ],
  );
  assert.deepEqual(
    filterProjects(rows, 'team').map((x) => x.name),
    ['team film'],
  );
});
