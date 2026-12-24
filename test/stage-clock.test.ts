// The native stage's film never goes back by itself (#2734): studio/features/stage-clock.ts against a renderer that
// draws `t` while paused, plays on from it, and is heard late.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AT_START, moved, type StageClock, type StageMove } from '../studio/features/stage-clock.ts';

const at = (moves: StageMove[]) => moves.reduce(moved, AT_START);
const played: StageMove[] = [
  { type: 'play', t: 2 },
  { type: 'time', t: 7.5 },
];
const change: StageMove = { type: 'load', same: true };
const another: StageMove = { type: 'load', same: false };

test('a change to the film that plays does not stop it, nor does the play asked once it has loaded', () => {
  const through = at([...played, change]);
  assert.equal(through.playing, true);
  assert.equal(through.plays, 1);
  const later = moved(through, { type: 'time', t: 7.6 });
  assert.deepEqual(moved(later, { type: 'play', t: 7.6 }), { t: 2, now: 7.6, plays: 1, playing: true, through: false });
  // the playhead moved meanwhile, or a second play of the same time: a play of its own
  assert.equal(moved(later, { type: 'play', t: 3 }).plays, 2);
  assert.equal(moved(moved(later, { type: 'play', t: 7.6 }), { type: 'play', t: 7.6 }).plays, 2);
});

test('another film loaded while one plays holds the picture where the play got to', () => {
  assert.deepEqual(at([...played, another]), { t: 7.5, now: 7.5, plays: 1, playing: false, through: false });
  assert.equal(at([...played, another, another]).t, 7.5);
  assert.equal(at([...played, change, another]).t, 7.5);
  // a change that could not be loaded: paused where it got to
  assert.deepEqual(at([...played, change, { type: 'pause' }]), { t: 7.5, now: 7.5, plays: 1, playing: false, through: false });
});

test('a time drawn as the pause was asked moves nothing, nor does the load after it', () => {
  const paused = at([...played, { type: 'pause' }]);
  const late = moved(paused, { type: 'time', t: 7.6 });
  assert.equal(late.now, 7.5);
  assert.equal(moved(late, change).t, 7.5);
});

test('whatever is asked in whatever order, the film goes back only when it is told to', () => {
  for (let seed = 1; seed <= 300; seed++) {
    let state = seed;
    const random = (below: number) => (state = (state * 48271) % 2147483647) % below;
    let clock: StageClock = AT_START;
    // the renderer: the props it has, and the time it drew last
    let props = clock;
    let drawn = 0;
    const said: string[] = [];
    for (let step = 0; step < 200; step++) {
      const t = random(300) / 30;
      const asked = [change, another, { type: 'pause' }, { type: 'frame', t }, { type: 'play', t }, { type: 'play', t: clock.now }] as StageMove[];
      const move = asked[random(18)];
      const before = props;
      if (move) {
        clock = moved(clock, move);
        said.push(JSON.stringify(move));
      }
      // a prop is told when it changes, a play by its number
      props = clock;
      const from = drawn;
      if (props.plays !== before.plays || props.t !== before.t) drawn = props.t;
      drawn = props.playing ? drawn + (1 + random(3)) / 30 : props.t;
      const told = move?.type === 'frame' || (move?.type === 'play' && props.plays !== before.plays);
      if (!told) assert.ok(drawn >= from - 1e-9, `seed ${seed}: from ${from} back to ${drawn} after ${said.join(', ')}`);
      if (props.playing) clock = moved(clock, { type: 'time', t: drawn });
      if (props.playing && random(40) === 0) {
        clock = moved(clock, { type: 'ended', duration: drawn });
        said.push('ended');
      }
    }
  }
});
