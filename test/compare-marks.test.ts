// What a change did to each row of compare mode's timeline (studio/features/compare-marks.ts): its kind, where it was,
// what is listed and in which order.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Unit } from '../core/change-review.ts';
import type { RowClip, TimelineRow, TimelineRows } from '../core/timeline-edit-rpc.ts';
import { changeRanges, type RangeUnit } from '../studio/features/change-ranges.ts';
import { changesInOrder, countKinds, markRows, markSpan, oldSpan, shownRows, type Mark, type MarkRow } from '../studio/features/compare-marks.ts';

const clip = (element: string, start: number, end: number): RowClip => ({ element, type: 'Video', start, end });
const layer = (id: string, start: number, end: number): TimelineRow =>
  ({ id, label: id, clips: [clip(id, start, end)], layer: id.includes('/') ? { group: id.slice(0, id.lastIndexOf('/')) } : {} }) as TimelineRow;
const track = (id: string, ...clips: RowClip[]): TimelineRow => ({ id, label: id, clips }) as TimelineRow;
const rows = (layout: TimelineRows['layout'], ...r: TimelineRow[]) => ({ layout, fps: 30, duration: 10, rows: r }) as TimelineRows;
const unit = (id: string, status: Unit['status'], fields: Unit['fields'] = [], more: Partial<Unit> = {}) =>
  ({ id, kind: 'layer', composition: 'film', layer: id, status, fields, ...more }) as Unit;
const attr = (name: string, before: string, after: string) => ({ path: `/x/attrs/${name}`, before, after });
const NONE: ReadonlySet<never> = new Set<never>();
const byId = (rs: MarkRow[]) => new Map<string, Mark>(rs.flatMap((r) => r.marks).map((m) => [m.id, m]));

const LAYERS = () => {
  const before = rows('layers', layer('title', 1, 4), layer('intro', 0, 5), layer('intro/logo', 0, 5), layer('intro/old', 0, 2), layer('ground', 0, 10));
  const after = rows('layers', layer('title', 0.4, 4), layer('badge', 2, 3), layer('intro', 0, 5), layer('intro/logo', 0, 5), layer('ground', 0, 10));
  const units = [
    unit('title', 'changed', [attr('start', '{1}', '{0.4}'), attr('size', '{120}', '{168}')]),
    unit('badge', 'added'),
    unit('intro/logo', 'changed', [attr('fill', '"#fff"', '"#000"')]),
    unit('intro/old', 'removed'),
  ];
  return markRows(before, after, units, units, []);
};

test('a layer composition: each row its own mark, a removed layer under the group it was in', () => {
  const marked = LAYERS();
  const m = byId(marked);
  assert.equal(m.get('title')!.kind, 'changed');
  assert.ok(m.get('title')!.moved!.start < 0 && Math.abs(m.get('title')!.moved!.end) < 1e-6, 'it comes in earlier and ends where it did');
  assert.deepEqual(
    m.get('title')!.fields.map((f) => f.attr),
    ['size'],
    'when it plays is said by the bar, not as a value',
  );
  assert.equal(m.get('ground')!.kind, undefined);
  assert.equal(m.get('intro/old')!.kind, 'removed');
  assert.ok(m.get('intro/old')!.before && !m.get('intro/old')!.after);
  assert.equal(m.get('intro')!.inside, 2);
  const ids = marked.map((r) => r.row.id);
  assert.ok(ids.indexOf('intro/old') > ids.indexOf('intro') && ids.indexOf('intro/old') < ids.indexOf('ground'));
  assert.deepEqual({ ...countKinds(marked) }, { changed: 2, added: 1, removed: 1, follows: 0 });
});

test('只看改动 leaves out the rest and says how many; the one looked at stays', () => {
  const o = { layout: 'layers' as const, only: true, hidden: NONE, looked: null, open: NONE };
  const shown = shownRows(LAYERS(), o);
  assert.ok(
    shown.rows.some((r) => r.row.id === 'intro'),
    'what holds a change is shown with it',
  );
  assert.ok(!shown.rows.some((r) => r.row.id === 'ground'));
  assert.equal(shown.left, 1);
  assert.ok(shownRows(LAYERS(), { ...o, looked: 'ground' }).rows.some((r) => r.row.id === 'ground'));
  assert.ok(!shownRows(LAYERS(), { ...o, hidden: new Set(['added' as const]) }).rows.some((r) => r.row.id === 'badge'));
  assert.equal(shownRows(LAYERS(), { ...o, only: false }).left, 0);
});

test('a track composition: what only follows is told from what moved, and a clip put on another track is one change', () => {
  const shifts = [{ at: 4, by: 1 }];
  const before = rows('tracks', track('v2', clip('v2/title', 5, 6)), track('v1', clip('v1/a', 0, 4), clip('v1/b', 4, 7), clip('v1/c', 7, 9)));
  const after = rows(
    'tracks',
    track('v3', clip('v3/title', 6, 7)),
    track('v2'),
    track('v1', clip('v1/a', 0, 4), clip('v1/new', 4, 5), clip('v1/b', 5, 8), clip('v1/c', 8, 9.5)),
  );
  const units = [
    unit('v1/new', 'added'),
    unit('v1/b', 'changed', [attr('start', '{4}', '{5}')], { follows: true }),
    unit('v1/c', 'changed', [attr('start', '{7}', '{8}'), attr('duration', '{2}', '{1.5}')]),
    unit('v2/title', 'removed'),
    unit('v3/title', 'added'),
  ];
  const marked = markRows(before, after, units, units, shifts);
  const m = byId(marked);
  assert.equal(m.get('v1/a')!.kind, undefined);
  assert.equal(m.get('v1/b')!.kind, 'follows');
  assert.ok(m.get('v1/b')!.followed! > 0 && !m.get('v1/b')!.moved);
  assert.ok(Math.abs(m.get('v1/c')!.moved!.start) < 1e-6 && m.get('v1/c')!.moved!.end < 0, 'trimmed by its own amount, not by what it followed');
  assert.equal(m.get('v3/title')!.kind, 'changed');
  assert.equal(m.get('v3/title')!.from, 'v2');
  assert.equal(m.get('v3/title')!.units.length, 2, 'taking it back takes back both ends of the move');
  assert.ok(!m.has('v2/title'));
  const step = changesInOrder(marked, shifts, new Set(['follows' as const])).map((x) => x.id);
  assert.deepEqual(step, ['v1/new', 'v3/title', 'v1/c']);
  assert.deepEqual(oldSpan(m.get('v1/b')!, shifts), { start: 5, end: 8 }, 'lined up by content it was where it is');
  assert.ok(markSpan(m.get('v1/c')!, shifts).end > m.get('v1/c')!.after!.clip.end, 'what was trimmed off is part of where the change is');
});

test('a clip put on another track is one changed stretch on the play bar too, and a different one put in is not', () => {
  const place = (start: number, end: number) => ({ start, end });
  const gone = { status: 'removed' as const, layer: 'v1/title', before: place(5, 6) };
  const came = (id: string) => ({ status: 'added' as const, layer: `v2/${id}`, after: place(6, 7) });
  const of = (units: RangeUnit[], tracks = true) => changeRanges(units, undefined, tracks).map((r) => r.status);
  assert.deepEqual(changeRanges([gone, came('title')], undefined, true), [{ from: 6, to: 7, status: 'changed' }]);
  assert.deepEqual(of([gone, came('logo')]), ['added', 'removed']);
  assert.deepEqual(of([gone, came('title')], false), ['added', 'removed'], 'a layer in another group is not');
});

test('a composition placed in another: what changed inside it is said on its clip, which opens it', () => {
  const placing = (name: string) => ({ ...clip(`v1/${name}`, 0, 4), composition: name });
  const film = rows('tracks', track('v1', placing('intro'), placing('outro')));
  const inside = unit('logo', 'changed', [attr('fill', '"#fff"', '"#000"')], { composition: 'intro' });
  const m = byId(markRows(film, film, [], [inside], []));
  assert.equal(m.get('v1/intro')!.nested, 'intro');
  assert.equal(m.get('v1/intro')!.inside, 1);
  assert.equal(m.get('v1/outro')!.nested, undefined);
});
