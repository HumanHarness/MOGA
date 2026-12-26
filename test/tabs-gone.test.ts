// A deleted composition, asset or reference video closes the preview tabs that show it, and the right tab comes to
// the front (studio/features/tabs-gone.ts; the Studio's closeTabsWhere and drop-gone.ts act on it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinations, sameVersion, frontAfter, missing, pinNow, renamedTab, renamedTo, shows, showsAny } from '../studio/features/tabs-gone.ts';

test('a deleted composition takes its own tab and the tabs of its elements, nothing else', () => {
  const g = { kind: 'composition', name: 'teaser' } as const;
  assert.equal(shows({ kind: 'tsx', name: 'compositions/teaser.tsx' }, g), true);
  assert.equal(shows({ kind: 'doc', name: 'layer:teaser#s1#headline' }, g), true);
  assert.equal(shows({ kind: 'tsx', name: 'compositions/teaser-slash.tsx' }, g), false);
  assert.equal(shows({ kind: 'doc', name: 'layer:teaser-slash#s1#headline' }, g), false);
  assert.equal(shows({ kind: 'doc', name: 'skill:teaser' }, g), false);
});

test('a deleted reference takes only its own tab', () => {
  assert.equal(shows({ kind: 'reference', name: 'media/ref.mov' }, { kind: 'reference', name: 'media/ref.mov' }), true);
  assert.equal(shows({ kind: 'media', name: 'media/ref.mov' }, { kind: 'reference', name: 'media/ref.mov' }), false);
  assert.equal(
    showsAny({ kind: 'reference', name: 'b' }, [
      { kind: 'composition', name: 'a' },
      { kind: 'reference', name: 'b' },
    ]),
    true,
  );
});

test('what an agent deleted is found among the open tabs and pins, once each, with a pin of an asset from an earlier MOGA', () => {
  const open = [
    { kind: 'tsx', name: 'compositions/teaser.tsx' },
    { kind: 'doc', name: 'layer:gone#s1#title' },
    { kind: 'tsx', name: 'compositions/gone.tsx' },
    { kind: 'asset', name: 'old' },
    { kind: 'reference', name: 'media/ref.mov' },
    { kind: 'doc', name: 'rule:pace' },
  ] as const;
  assert.deepEqual(missing([...open], { compositions: [{ name: 'teaser' }] }), [
    { kind: 'composition', name: 'gone' },
    { kind: 'asset', name: 'old' },
  ]);
  assert.deepEqual(missing([...open], { compositions: [{ name: 'teaser' }, { name: 'gone' }] }), [{ kind: 'asset', name: 'old' }]);
});

test('a pin of a composition or its element from an earlier MOGA opens the tab that shows it now', () => {
  assert.deepEqual(pinNow({ kind: 'composition', name: 'shots/first' }), { kind: 'tsx', name: 'compositions/shots/first.tsx' });
  assert.deepEqual(pinNow({ kind: 'doc', name: 'layer:main#s1#title' }), { kind: 'tsx', name: 'compositions/main.tsx', only: 'title' });
  for (const same of [
    { kind: 'doc', name: 'rule:pace' },
    { kind: 'tsx', name: 'compositions/main.tsx' },
  ])
    assert.equal(pinNow(same), same);
});

test('the tab in front stays in front, else the next one left after it, else the last one', () => {
  const keep = (gone: number[]) => (j: number) => !gone.includes(j);
  // tabs 0..4, tab 3 in front
  assert.equal(frontAfter(5, 3, keep([1])), 2); // a tab before it closes: it moves up one
  assert.equal(frontAfter(5, 3, keep([4])), 3); // one after it closes: it stays where it is
  assert.equal(frontAfter(5, 3, keep([3])), 3); // it closes: the one after it (old 4) comes to the front
  assert.equal(frontAfter(5, 3, keep([3, 4])), 2); // it and all after it close: the last one left
  assert.equal(frontAfter(5, 0, keep([0, 2])), 0); // the first closes: old 1 comes to the front
  assert.equal(frontAfter(5, 3, keep([0, 1, 2, 3, 4])), -1); // none left
});

// a rename moves the file unchanged: the same content hash leaves one path and arrives at another in one commit
const moved = (from: string, to: string, hash = 'h1') => ({
  changes: [
    { path: from, before: hash, after: null },
    { path: to, before: null, after: hash },
  ],
});
const has = (compositions: string[]) => ({ compositions: compositions.map((name) => ({ name })) });

test('a renamed composition is found under its new name, through later renames', () => {
  const main = { kind: 'composition', name: 'main' } as const;
  assert.equal(renamedTo(main, [moved('compositions/main.json', 'compositions/promo.json')], has(['promo'])), 'promo');
  // newest first: main → promo, then promo → final
  const chain = [moved('compositions/promo.json', 'compositions/final.json', 'h2'), moved('compositions/main.json', 'compositions/promo.json')];
  assert.equal(renamedTo(main, chain, has(['final'])), 'final');
});

test('a deleted one is not renamed: no new file with its content, a new name gone again, or an older rename of the name', () => {
  const main = { kind: 'composition', name: 'main' } as const;
  const deleted = { changes: [{ path: 'compositions/main.json', before: 'h1', after: null }] };
  assert.equal(renamedTo(main, [deleted], has(['other'])), undefined);
  // a different composition written in the same change is not where it went
  const other = { changes: [...deleted.changes, { path: 'compositions/promo.json', before: null, after: 'h9' }] };
  assert.equal(renamedTo(main, [other], has(['promo'])), undefined);
  assert.equal(renamedTo(main, [moved('compositions/main.json', 'compositions/promo.json')], has([])), undefined);
  // renamed long ago, made again under the old name, then deleted: the last removal decides
  assert.equal(renamedTo(main, [deleted, moved('compositions/main.json', 'compositions/x.json', 'h0')], has(['x'])), undefined);
  assert.equal(renamedTo(main, [], has(['promo'])), undefined);
});

test('a rename points a composition tab and its element tabs at the new name, nothing else', () => {
  assert.deepEqual(renamedTab({ kind: 'tsx', name: 'compositions/main.tsx' }, 'composition', 'main', 'promo'), { kind: 'tsx', name: 'compositions/promo.tsx' });
  assert.deepEqual(renamedTab({ kind: 'doc', name: 'layer:main#s1#title' }, 'composition', 'main', 'promo'), { kind: 'doc', name: 'layer:promo#s1#title' });
  const same = { kind: 'doc', name: 'layer:main-2#s1#title' };
  assert.equal(renamedTab(same, 'composition', 'main', 'promo'), same);
  const video = { kind: 'reference', name: 'main' };
  assert.equal(renamedTab(video, 'composition', 'main', 'promo'), video);
});

test('a TSX rename rewrites the root id, follows chains and leaves same-named components alone', () => {
  const main = { kind: 'composition', name: 'main' } as const;
  const tab = { kind: 'tsx', name: 'compositions/main.tsx' };
  const component = { kind: 'tsx', name: 'components/main.tsx' };
  assert.deepEqual(missing([tab, component, tab], has([])), [main]);
  assert.ok(shows(tab, main));
  assert.ok(!shows(component, main));
  assert.equal(renamedTab(component, 'composition', 'main', 'intro'), component);
  assert.equal(renamedTab(tab, 'composition', 'main', 'intro').name, 'compositions/intro.tsx');
  const rename = {
    op: 'rename',
    changes: [
      { path: tab.name, before: 'old', after: null },
      { path: 'compositions/intro.tsx', before: null, after: 'new' },
      { path: 'compositions/intro.graph.json', before: null, after: 'layout' },
      { path: 'compositions/parent.tsx', before: 'a', after: 'b' },
    ],
  };
  assert.equal(renamedTo(main, [rename], has(['intro'])), 'intro');
  assert.equal(renamedTo(main, [{ op: 'rename', ...moved('compositions/intro.tsx', 'compositions/end.tsx') }, rename], has(['end'])), 'end');
  assert.equal(renamedTo(main, [{ ...rename, op: 'put_composition' }], has(['intro'])), undefined);
  assert.equal(
    renamedTo(main, [{ ...rename, changes: [...rename.changes, { path: 'compositions/other.tsx', before: null, after: 'x' }] }], has(['intro', 'other'])),
    undefined,
  );
  assert.equal(renamedTo(main, [{ changes: [{ path: 'compositions/intro.tsx', before: 'new', after: null }] }, rename], has(['intro'])), undefined);
});

test('a later history page cannot justify removing a tab from an earlier listing', () => {
  assert.equal(sameVersion('B', 'C', 'C'), false);
  assert.equal(sameVersion('B', 'B', 'C'), false);
  assert.equal(sameVersion('C', 'B', 'C'), false);
  assert.equal(sameVersion('C', 'C', 'C'), true);
});

test('old A follows its origin, new A stays put, and actual deletion ends that lifetime', () => {
  const a = 'compositions/a.tsx',
    b = 'compositions/b.tsx';
  const old = { kind: 'tsx', name: a, origin: 'first' };
  const next = { ...old, origin: 'second' };
  const to = destinations({ ...has(['a', 'b']), tsxOrigins: { [a]: 'second', [b]: 'first' } }, []);
  assert.deepEqual(to(old), { ...old, name: b });
  assert.equal(to(next), next);
  assert.equal(destinations({ ...has(['a']), tsxOrigins: { [a]: 'second' } }, [])(old), null);
});

test('a failed identity read follows only later moves, even when the old name is already reused', () => {
  const a = 'compositions/a.tsx';
  const b = 'compositions/b.tsx';
  const tab = { kind: 'tsx', name: a, unverifiedSince: 'opened' };
  const move = {
    id: 'move',
    op: 'rename',
    changes: [
      { path: a, before: 'old', after: null },
      { path: b, before: null, after: 'moved' },
    ],
  };
  const at = { id: 'opened', changes: [] };
  const listing = has(['a', 'b']);
  const cached = { kind: 'tsx', name: a, origin: 'opened:' + a };
  assert.deepEqual(destinations(listing, [move, at])(cached), { ...cached, name: b });
  assert.equal(destinations(listing, [move])(cached), null);
  const moved = { ...tab, name: b, unverifiedSince: 'move' };
  assert.deepEqual(destinations(listing, [move, at])(tab), moved);
  const second = { ...move, id: 'second', changes: [move.changes[0]!, { path: 'compositions/c.tsx', before: null, after: 'c' }] };
  assert.deepEqual(destinations(has(['a', 'b', 'c']), [second, move, at])(tab), moved);
  assert.equal(destinations(listing, [at, move])(tab), tab);
  assert.equal(destinations(listing, [move])(tab), null);
  assert.equal(destinations(listing, [{ changes: [move.changes[0]!] }, at])(tab), null);
});
