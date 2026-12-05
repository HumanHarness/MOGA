// Follow mode's rules: what the preview follows, how long it stays, and when the person takes over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Dwell, following, takenOver, targetOf, type Target } from '../studio/features/follow-plan.ts';

const at = (composition: string, t?: number): Target => ({ composition, elements: [], ...(t === undefined ? {} : { t }), edit: false });

test('edits and looks are followed; a lint, a search, a read or a removal is not', () => {
  assert.deepEqual(
    targetOf(
      'edit_elements',
      [
        { composition: 'teaser', id: 'a', kind: 'edited' },
        { composition: 'teaser', id: 'b', kind: 'added' },
        { composition: 'teaser', id: 'c', kind: 'removed' },
      ],
      [{ kind: 'composition', name: 'teaser' }],
    ),
    { composition: 'teaser', elements: ['a', 'b'], edit: true },
  );
  assert.deepEqual(targetOf('mcp__moga__look', [{ composition: 'teaser', id: 'cta', kind: 'read' }], [{ kind: 'composition', name: 'teaser', t: 6.2 }]), {
    composition: 'teaser',
    elements: ['cta'],
    t: 6.2,
    edit: false,
  });
  assert.equal(targetOf('lint', [], [{ kind: 'composition', name: 'teaser' }]), null);
  assert.equal(targetOf('search', [], []), null);
  assert.equal(targetOf('get_composition', [{ composition: 'teaser', id: 'cta', kind: 'read' }], [{ kind: 'composition', name: 'teaser' }]), null);
  assert.equal(targetOf('patch_composition', [{ composition: 'teaser', id: 'x', kind: 'removed' }], [{ kind: 'composition', name: 'teaser' }]), null);
});

test('a target shows at once, then none sooner than the dwell; the latest that came during it shows after it', () => {
  const d = new Dwell(1500);
  assert.deepEqual(d.push(at('a'), 0), at('a'));
  // two more during the dwell: the first is skipped, the second waits
  assert.equal(d.push(at('b'), 300), null);
  assert.equal(d.push(at('c'), 900), null);
  assert.equal(d.dueAt(), 1500);
  assert.equal(d.take(1400), null);
  assert.deepEqual(d.take(1500), at('c'));
  assert.equal(d.dueAt(), null);
  // a target after the dwell shows at once
  assert.deepEqual(d.push(at('d'), 3100), at('d'));
  // cleared (paused, the turn ended): what waited is dropped
  assert.equal(d.push(at('e'), 3200), null);
  d.clear();
  assert.equal(d.take(5000), null);
});

test('the person takes over with a pick, a scrub, a tab or play while a reply runs; the end of playback is not a press', () => {
  for (const kind of ['pick', 'tab', 'scrub', 'play', 'stop'] as const) assert.equal(takenOver({ kind, byFollow: false, running: true }), true);
  assert.equal(takenOver({ kind: 'pick', byFollow: true, running: true }), false);
  assert.equal(takenOver({ kind: 'pick', byFollow: false, running: false }), false);
  assert.equal(takenOver({ kind: 'stop', byFollow: false, running: true, atEnd: true }), false);
  assert.equal(following({ on: true, paused: false, previewShown: true }), true);
  assert.equal(following({ on: true, paused: true, previewShown: true }), false);
  assert.equal(following({ on: true, paused: false, previewShown: false }), false);
  assert.equal(following({ on: false, paused: false, previewShown: true }), false);
});
