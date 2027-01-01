// What a click on the frame picks among what is stacked under the pointer (core/pick-under.ts), on the teaser's intro:
// a grain over the whole frame at 0.14, then the headline inside its groups, then the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clicked, entered, landed, pickAnswer, pickableUnder, stacked, type Under } from '../core/pick-under.ts';
import { calledIn } from '../core/preview-boxes.ts';

const chain = ['intro-world', 'intro-frame', 'intro-look', 'intro'];
const under: Under[] = [
  { ids: ['intro-grain', 'intro'], alpha: 0.14 },
  { ids: ['headline', ...chain], alpha: 1 },
  { ids: ['intro-ground', 'intro-frame', 'intro-look', 'intro'], alpha: 1 },
];
const sub: Under[] = [
  { ids: ['intro-grain', 'intro'], alpha: 0.14 },
  { ids: ['sub', ...chain], alpha: 1 },
];

test('a click lands on the topmost thing a person sees there, past a veil; on the veil only when nothing else is there', () => {
  assert.deepEqual(landed(under)?.ids[0], 'headline');
  assert.deepEqual(landed([under[0]!])?.ids[0], 'intro-grain');
  assert.equal(landed([]), undefined);
});

test('a click picks the outermost group; Ctrl/⌘ the element drawn there', () => {
  assert.equal(clicked(under, []), 'intro');
  assert.equal(clicked(under, [], true), 'headline');
  assert.equal(clicked([], []), undefined);
});

test('a double click goes one level in from what is picked, and on an element that holds nothing there, nowhere', () => {
  assert.equal(entered(under, ['intro']), 'intro-look');
  assert.equal(entered(under, ['intro-look']), 'intro-frame');
  assert.equal(entered(under, ['headline']), undefined);
  assert.equal(entered(under, []), undefined);
});

test('inside a group, a click keeps what is picked, and picks a neighbour at its level', () => {
  const headline = { id: 'headline', within: chain };
  // on the picked headline itself
  assert.equal(clicked(under, [headline]), 'headline');
  // on the sub beside it in intro-world
  assert.equal(clicked(sub, [headline]), 'sub');
  // a group picked whole stays picked for a click inside it
  assert.equal(clicked(sub, [{ id: 'intro-look', within: ['intro'] }]), 'intro-look');
  // something picked elsewhere (another scene) leaves the click at the outermost group
  assert.equal(clicked(sub, [{ id: 'card1', within: ['team-world', 'team'] }]), 'intro');
});

test('选择图层 lists what drew each thing, top first, then the groups holding them', () => {
  assert.deepEqual(stacked(under), ['intro-grain', 'headline', 'intro-ground', 'intro', 'intro-world', 'intro-frame', 'intro-look']);
});

test('what the Studio cannot pick is left out of each chain, and a thing none of whose holders it can pick is left out', () => {
  const hidden = new Set(['intro-grain', 'intro-world']);
  assert.deepEqual(
    pickableUnder(under, (id) => !hidden.has(id)),
    [
      { ids: ['intro'], alpha: 0.14 },
      { ids: ['headline', 'intro-frame', 'intro-look', 'intro'], alpha: 1 },
      { ids: ['intro-ground', 'intro-frame', 'intro-look', 'intro'], alpha: 1 },
    ],
  );
  assert.deepEqual(
    pickableUnder([{ ids: ['x'], alpha: 1 }], () => false),
    [],
  );
});

test('a nested composition is picked whole: by a click, by Ctrl/⌘, in 选择图层; a double click on it enters nothing', () => {
  const shot: Under[] = pickableUnder(
    [
      { ids: ['s/face', 's/card', 's/shot', 's', 'act'], alpha: 1, nested: 3 },
      { ids: ['back'], alpha: 1 },
    ],
    () => true,
  );
  assert.deepEqual(shot[0]!.ids, ['s', 'act']);
  assert.equal(clicked(shot, [], true), 's');
  assert.equal(clicked(shot, [{ id: 'act', within: [] }]), 'act');
  assert.equal(entered(shot, ['act']), 's');
  // on the nested composition itself there is no level further in here: the Studio opens it
  assert.equal(entered(shot, ['s']), undefined);
  assert.deepEqual(stacked(shot), ['s', 'back', 'act']);
});

test('a click passes what a locked element drew, and does not pick the group that holds it instead', () => {
  const group: Under[] = [
    { ids: ['cover', 'card'], alpha: 1 },
    { ids: ['title', 'card'], alpha: 1 },
    { ids: ['ground'], alpha: 1 },
  ];
  const free = (locked: string[]) => pickableUnder(group, () => true, locked);
  assert.equal(clicked(free(['cover']), [], true), 'title');
  assert.ok(!stacked(free(['cover'])).includes('cover'));
  // the group locked: nothing in it is in the way
  assert.equal(clicked(free(['cover', 'title', 'card']), []), 'ground');
});

test('a stage answers a pick with the stack, its boxes and what holds each element picked', async () => {
  const box = { x: 0, y: 0, w: 10, h: 10 };
  const owners = Object.fromEntries(['intro-grain', 'headline', 'intro-ground', ...chain].map((id) => [id, 'teaser']));
  const asked: string[][] = [];
  const got = await pickAnswer(
    under,
    (id) => id in owners,
    async (ids) => {
      asked.push(ids);
      return ids.map((id) => ({ id, box, within: id === 'headline' ? [...chain, 'not-pickable'] : [] }));
    },
    owners,
    ['headline'],
    [],
    ['intro-ground'],
  );
  assert.deepEqual(
    got.layers.filter((l) => l.page).map((l) => l.layer),
    ['intro-ground'],
    'a page says itself what is under the point',
  );
  assert.equal(got.scene, 'teaser');
  assert.deepEqual(
    got.layers.map((l) => l.layer),
    stacked(under),
  );
  assert.deepEqual(got.within, { headline: chain });
  assert.equal(asked.length, 1);
  assert.equal(clicked(got.under, [{ id: 'headline', within: got.within.headline! }]), 'headline');
});

test('solo and hide name an element as the timeline does: by its id, its track, or its path of ids', () => {
  const second = { id: 'box', within: ['g'], track: 'v2' };
  for (const name of ['box', 'v2', 'g/box', 'v2/g/box']) assert.equal(calledIn([name], second), true, name);
  for (const name of ['v1/box', 'g', 'h/box', 'abox']) assert.equal(calledIn([name], second), false, name);
});
