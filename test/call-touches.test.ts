// The elements a reply's calls touched, for the chips under each call in the conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placesOf, comparisonsOf, itemsOf, touchesOf, type ToolCall, type Unit } from '../studio/features/call-touches.ts';

const unit = (layer: string, status: Unit['status'], composition = 'teaser'): Unit => ({ kind: 'layer', composition, layer, status });
const call = (name: string, input: unknown, ok = true): ToolCall => ({ name, input, ok });

test('a call names what it read, added, edited and removed', () => {
  const got = touchesOf([
    call('look', { composition: 'teaser', element: 'headline', t: 1 }),
    call('mcp__moga__set_props', { composition: 'teaser', element: 'cta', props: { fill: 'x' } }),
    call('patch_composition', {
      name: 'teaser',
      patch: [
        { op: 'add', path: '/elements/-', value: { id: 'badge', type: 'text' } },
        { op: 'remove', path: '/elements/sticker' },
        { op: 'replace', path: '/elements/hero/props/x', value: 3 },
      ],
    }),
    call('add_code', { composition: 'teaser', id: 'orbit', html: '<p>' }),
    call('edit_elements', { composition: 'outro', elements: [{ element: 'logo' }], align: { elements: [['a', 'b']], edge: 'top' } }),
    call('look', { composition: 'teaser', element: '@camera' }),
  ]);
  assert.deepEqual(got, [
    [{ composition: 'teaser', id: 'headline', kind: 'read' }],
    [{ composition: 'teaser', id: 'cta', kind: 'edited' }],
    [
      { composition: 'teaser', id: 'badge', kind: 'added' },
      { composition: 'teaser', id: 'sticker', kind: 'removed' },
      { composition: 'teaser', id: 'hero', kind: 'edited' },
    ],
    [{ composition: 'teaser', id: 'orbit', kind: 'added' }],
    [
      { composition: 'outro', id: 'logo', kind: 'edited' },
      { composition: 'outro', id: 'a', kind: 'edited' },
      { composition: 'outro', id: 'b', kind: 'edited' },
    ],
    [],
  ]);
});

test('a failed call touched nothing, and run is the calls it ran', () => {
  const got = touchesOf([
    call('set_props', { composition: 'teaser', element: 'cta' }, false),
    call('run', { calls: [{ name: 'set_props', input: { composition: 'teaser', elements: ['a', 'b'] } }] }),
  ]);
  assert.deepEqual(got, [
    [],
    [
      { composition: 'teaser', id: 'a', kind: 'edited' },
      { composition: 'teaser', id: 'b', kind: 'edited' },
    ],
  ]);
});

test('the change list makes sure, and gives what a whole composition written changed', () => {
  const got = touchesOf(
    [
      call('set_props', { composition: 'teaser', element: 'cta' }),
      call('put_composition', { name: 'teaser', doc: {} }),
      call('set_props', { composition: 'teaser', element: 'cta' }),
      call('set_props', { composition: 'teaser', element: 'old' }),
    ],
    [unit('cta', 'added'), unit('title', 'changed'), unit('old', 'removed'), unit('x', 'changed', 'outro')],
  );
  assert.deepEqual(got, [
    [{ composition: 'teaser', id: 'cta', kind: 'added' }],
    [{ composition: 'teaser', id: 'title', kind: 'edited' }],
    [{ composition: 'teaser', id: 'cta', kind: 'edited' }],
    [{ composition: 'teaser', id: 'old', kind: 'removed' }],
  ]);
});

test('an element named by its name is the element of that name', () => {
  const got = touchesOf([call('edit_elements', { composition: 'teaser', elements: [{ element: 'Title' }] })], [], (_, id) =>
    id === 'Title' ? 'headline' : id,
  );
  assert.deepEqual(got, [[{ composition: 'teaser', id: 'headline', kind: 'edited' }]]);
});

test('a call names the compositions, moments, assets, references, skills and rules it worked on', () => {
  const got = itemsOf([
    call('look', { composition: 'teaser', t: [1, '2.5'], element: 'cta' }),
    call('look', { composition: 'teaser', t: '[3]' }),
    call('new_composition', { name: 'outro', format: '1080p' }),
    call('set_props', { composition: 'teaser', element: 'cta' }),
    call('lint', { composition: 'teaser' }),
    call('look', { reference: 'refs/ad.mp4', t: 4 }),
    call('lookup', { ref: ['skill:brief', 'rule:layout/collision', 'feedback:x'] }),
    call('get_asset', { name: 'card' }),
    call('delete_composition', { name: 'old' }),
  ]);
  assert.deepEqual(got, [
    [
      { kind: 'composition', name: 'teaser', change: 'read', t: 1 },
      { kind: 'composition', name: 'teaser', change: 'read', t: 2.5 },
    ],
    [{ kind: 'composition', name: 'teaser', change: 'read', t: 3 }],
    [{ kind: 'composition', name: 'outro', change: 'added' }],
    [{ kind: 'composition', name: 'teaser', change: 'edited' }],
    [{ kind: 'composition', name: 'teaser', change: 'read' }],
    [{ kind: 'reference', name: 'refs/ad.mp4', change: 'read', t: 4 }],
    [
      { kind: 'skill', name: 'brief', change: 'read' },
      { kind: 'rule', name: 'layout/collision', change: 'read' },
    ],
    [{ kind: 'asset', name: 'card', change: 'read' }],
    [{ kind: 'composition', name: 'old', change: 'removed' }],
  ]);
});

test('a reply reopens each confirmed comparison in order, including single and batched run calls', () => {
  const a = { composition: 'intro', version: 'v1', title: 'First' };
  const b = { composition: 'intro', version: 'v2' };
  const c = { composition: 'end', version: 'v2' };
  const d = { composition: 'end', version: 'v3' };
  const first = { compare: [a, b], t: 2.25 };
  const second = { compare: [c, a, b] };
  const third = { compare: [b, a, c, d], t: 0 };
  assert.deepEqual(
    comparisonsOf([
      call('mcp__moga__show_in_studio', first),
      call('run', { name: 'show_in_studio', input: second }),
      call('mcp__moga__run', { calls: [{ name: 'look' }, { name: 'show_in_studio', input: third }] }),
    ]),
    [first, second, third],
  );
});

test('a saved comparison keeps each branch and exact version even when branches share a base or the same edit', () => {
  const base = { composition: 'intro', version: 'v1' };
  const a = { ...base, branch: 'Warm & sunny' };
  const b = { ...base, branch: '冷色', title: 'B' };
  const head = { ...a, version: 'f'.repeat(64) };
  const input = { compare: [b, base, a, head], t: 1.5 };
  const show = { name: 'show_in_studio', input };
  assert.deepEqual(comparisonsOf([call('run', show)]), [input]);
  assert.deepEqual(comparisonsOf([call('mcp__moga__run', { calls: [show] })]), [input]);
  assert.deepEqual(comparisonsOf([call('show_in_studio', { compare: [a, { ...a, title: 'Duplicate' }] })]), []);
});

test('an invalid branch reference cannot turn into a working or history source on replay', () => {
  const saved = { composition: 'intro', version: 'v1' };
  const alternatives = [
    ...['', ' ', ' A', 'A ', 'A'.repeat(121), 1, false, null].map((branch) => ({ ...saved, branch })),
    { composition: 'intro', branch: 'A' },
    { ...saved, branch: 'A', version: 'now' },
  ];
  assert.deepEqual(comparisonsOf(alternatives.map((item) => call('show_in_studio', { compare: [{ ...saved, version: 'v2' }, item] }))), []);
});

test('a failed, unconfirmed or unpinned call never offers an approximation', () => {
  const a = { composition: 'intro', version: 'v1' };
  const b = { composition: 'intro', version: 'v2' };
  const input = { compare: [a, b] };
  const show = { name: 'show_in_studio', input };
  assert.deepEqual(
    comparisonsOf([
      show,
      { ...show, ok: false },
      call('mcp__other__show_in_studio', input),
      call('run', { calls: [show] }, false),
      call('run', { calls: [{ ...show, ok: false }] }),
      call('show_in_studio', { composition: 'intro' }),
      call('show_in_studio', { ...input, composition: 'other' }),
      ...[undefined, null, [a], [a, a], [a, b, null], [a, b, a, b, a]].map((compare) => call('show_in_studio', { compare })),
      ...[{}, { version: 'now' }, { version: '' }, { version: 2 }, { version: 'v2', title: 42 }].map((item) =>
        call('show_in_studio', { compare: [a, { composition: 'end', ...item }] }),
      ),
      ...[-1, '2', NaN, Infinity].map((t) => call('show_in_studio', { ...input, t })),
    ]),
    [],
  );
});

test('chat opens the linked attribute and version pair, skipping failures', () => {
  const ref = { composition: 'linear', element: 'twin', attr: 'yaw', t: 0.5 };
  assert.deepEqual(
    placesOf([
      call('link', ref),
      call('link', ref, false),
      call('link', { composition: 'linear', diff: 'abc..def' }),
      call('link', { composition: 'linear', diff: '..' }),
    ]),
    [ref, { composition: 'linear', diff: { from: 'abc', to: 'def' } }],
  );
});

test('camera calls cite the camera, the subject is only read, rejected batches have no links', () => {
  const camera = { composition: 'film', camera: 'orbit' };
  assert.deepEqual(
    touchesOf([call('camera_rig', camera), call('run', { name: 'move_camera', input: camera }), call('look_at', { ...camera, elements: ['kiko'] })]),
    [
      [{ composition: 'film', id: 'orbit', kind: 'read' }],
      [{ composition: 'film', id: 'orbit', kind: 'edited' }],
      [
        { composition: 'film', id: 'orbit', kind: 'edited' },
        { composition: 'film', id: 'kiko', kind: 'read' },
      ],
    ],
  );
  assert.deepEqual(placesOf([call('run', { calls: [{ name: 'link', input: { composition: 'film', element: 'orbit', attr: 'lens' } }] }, false)]), []);
});

test('a comparison link replays the versions its answer pinned, never a version it left to the server', () => {
  const asked = { compare: [{ composition: 'dir-a' }, { composition: 'main', branch: 'Warm', title: 'Warm' }], t: 1 };
  const pinned = [
    { composition: 'dir-a', version: 'c1' },
    { composition: 'main', version: 'h1', branch: 'Warm', title: 'Warm' },
  ];
  const result = { desktop: 'moga://x', compare: pinned };
  const want = [{ compare: pinned, t: 1 }];
  assert.deepEqual(comparisonsOf([{ ...call('link', asked), result }]), want);
  assert.deepEqual(comparisonsOf([{ ...call('run', { name: 'link', input: asked }), result }]), want);
  // a failed call, a batch (whose answer is its steps') or a result that pins "now" offers nothing
  assert.deepEqual(
    comparisonsOf([
      { ...call('link', asked, false), result },
      { ...call('run', { calls: [{ name: 'link', input: asked }] }), result },
      { ...call('link', asked), result: { compare: [pinned[0], { ...pinned[1], version: 'now' }] } },
      call('link', asked),
    ]),
    [],
  );
});
