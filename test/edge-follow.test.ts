// Replay with SEED=2310 STEPS=2000 node --import ./test/home.ts --test test/edge-follow.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeFollowController } from '../studio/features/edge-follow-state.ts';
import { rng, virtualClock } from './live-room.ts';

virtualClock();

const release = { key: 'r', code: 'KeyR' };
function windowState() {
  const state = { saved: false, held: false, time: 1, writes: 0 };
  const preview = edgeFollowController({
    saved: () => state.saved,
    save: (on) => {
      state.writes++;
      state.saved = on;
    },
    held: (source) => {
      state.held = !!source;
    },
    read: () => state.time,
    seek: (time) => {
      state.time = time;
    },
  });
  return { preview, state };
}

test('trimming leaves the playhead alone by default, even if it changed while the edge was held', () => {
  const { preview, state } = windowState();
  const edge = { edge: 'head', fps: 30 } as const;
  preview.draw(edge, 3);
  assert.equal(state.time, 1);
  state.time = 2;
  preview.end(edge);
  assert.equal(state.time, 2);
});

test('a quick trim is temporary, even across repeat, a different key release and a late cleanup', () => {
  const { preview, state } = windowState();
  const head = { edge: 'head', fps: 24 } as const;
  const tail = { edge: 'tail', fps: 24 } as const;
  preview.down('r', 0);
  preview.draw(head, 2);
  preview.down('r', 25);
  preview.up({ key: 'Shift', code: 'ShiftLeft' }, 40);
  assert.equal(state.time, 2);
  preview.end(head);
  assert.equal(state.time, 1);
  preview.draw(tail, 3);
  preview.end(head);
  assert.equal(state.time, 3 - 1 / 24);
  preview.up(release, 90);
  assert.deepEqual(state, { saved: false, held: false, time: 1, writes: 0 });
});

test('releasing a remapped shortcut, cancelling a press and holding the button', () => {
  const { preview, state } = windowState();
  preview.down('mod+shift+/', 0);
  preview.up({ key: '?', code: 'Slash' }, 120);
  assert.equal(state.saved, true);
  preview.down('mod+r', 200);
  preview.up({ key: 'Meta', code: 'MetaLeft' }, 450);
  preview.down('r', 500);
  preview.up({ ...release, cancelled: true }, 510);
  preview.down(null, 600);
  assert.equal(preview.buttonUp(900), false);
  assert.deepEqual(state, { saved: true, held: false, time: 1, writes: 1 });
});

test('Escape or window blur cancels the grip before release and ignores the late key up', () => {
  const { preview, state } = windowState();
  const edge = { edge: 'head', fps: 30 } as const;
  let cancelled = 0;
  preview.begin(edge, () => {
    cancelled++;
    preview.end(edge);
  });
  preview.down('r', 40);
  preview.draw(edge, 2);
  assert.equal(state.time, 2);
  assert.equal(preview.blur(), true);
  assert.equal(preview.blur(), false);
  preview.up(release, 70);
  assert.equal(cancelled, 1);
  assert.deepEqual(state, { saved: false, held: false, time: 1, writes: 0 });
});

const seed = Number(process.env.SEED ?? 2310);
const steps = Number(process.env.STEPS ?? 2000);
for (const layout of ['layers', 'tracks'] as const)
  test(`edge follow monkey ${layout} SEED=${seed} STEPS=${steps}`, () => {
    const random = rng(seed + (layout === 'tracks' ? 1 : 0));
    const { preview, state } = windowState();
    const fps = layout === 'tracks' ? 24 : 30;
    const element = layout === 'tracks' ? 'v1/title' : 'title';
    let drag: { edge: 'head' | 'tail'; fps: number; element: string } | undefined;
    let frame = 0;
    let rest = fps;
    let writes = 0;
    let key: 'up' | 'tap' | 'hold' = 'up';
    let now = 0;
    const trace: string[] = [];
    const covered = new Set<string>();
    function step() {
      const choices = new Set(['toggle']);
      if (key === 'up') choices.add('down');
      else {
        choices.add('release').add('cancelKey').add('repeat').add('otherUp');
        if (key === 'tap') choices.add('wait');
      }
      if (drag || key !== 'up') choices.add('blur');
      if (drag) choices.add('move').add('drop').add('cancel');
      else choices.add('head').add('tail').add('seek');
      const op = [...choices][Math.floor(random() * choices.size)]!;
      trace.push(op);
      covered.add(op);
      switch (op) {
        case 'seek':
          rest = Math.floor(random() * fps);
          state.time = rest / fps;
          break;
        case 'toggle':
          preview.toggle();
          writes++;
          key = 'up';
          break;
        case 'down':
          preview.down('r', now);
          key = drag ? 'hold' : 'tap';
          break;
        case 'wait':
          now += 250;
          key = 'hold';
          break;
        case 'repeat':
          preview.down('r', now);
          break;
        case 'otherUp':
          preview.up({ key: 'a', code: 'KeyA' }, now);
          break;
        case 'release':
        case 'cancelKey':
          preview.up({ ...release, cancelled: op === 'cancelKey' }, now);
          if (key === 'tap' && op === 'release') writes++;
          key = 'up';
          break;
        case 'head':
        case 'tail':
        case 'move':
          if (op !== 'move') drag = { edge: op, fps, element };
          frame = fps * 2 + Math.floor(random() * fps);
          preview.draw(drag!, frame / fps);
          if (key !== 'up') key = 'hold';
          break;
        case 'drop':
        case 'cancel':
          preview.end(drag);
          drag = undefined;
          break;
        case 'blur':
          preview.blur();
          drag = undefined;
          key = 'up';
          preview.up(release, now);
          break;
      }
      const saved = writes % 2 === 1;
      const following = key === 'up' ? saved : !saved;
      if (drag && key !== 'up') covered.add(following ? 'invertOn' : 'invertOff');
      const expected = drag && following ? frame - Number(drag.edge === 'tail') : rest;
      assert.equal(state.saved, saved);
      assert.equal(state.writes, writes);
      assert.equal(state.held, key !== 'up');
      assert.equal(Math.round(state.time * fps), expected);
    }
    try {
      for (let i = 0; i < steps; i++) step();
      preview.blur();
      assert.equal(state.held, false);
      assert.equal(state.time, rest / fps);
      // A short replay can stop at any step. Only the default run promises to exercise every operation.
      if (seed !== 2310 || steps !== 2000) return;
      for (const op of [
        'seek',
        'toggle',
        'down',
        'release',
        'wait',
        'repeat',
        'otherUp',
        'cancelKey',
        'head',
        'tail',
        'move',
        'drop',
        'cancel',
        'blur',
        'invertOn',
        'invertOff',
      ])
        assert.ok(covered.has(op), 'missing ' + op);
    } catch (cause) {
      throw new Error(`SEED=${seed} STEPS=${steps} ${layout}, step ${trace.length}, last operations: ${trace.slice(-30).join(' ')}`, { cause });
    }
  });
