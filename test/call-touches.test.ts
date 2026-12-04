// The elements a reply's calls touched, for the chips under each call in the conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { touchesOf } from '../studio/features/call-touches.ts';
import type { ToolCall, Unit } from '../studio/api.ts';

const unit = (layer: string, status: Unit['status'], composition = 'teaser'): Unit =>
  ({
    id: `${composition}:${layer}`,
    file: `compositions/${composition}.json`,
    kind: 'layer',
    composition,
    layer,
    status,
    change: 'restyled',
    fields: [],
    now: 'after',
  }) as Unit;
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
    call('run', { calls: [{ name: 'set_motion', input: { composition: 'teaser', elements: ['a', 'b'] } }] }),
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
