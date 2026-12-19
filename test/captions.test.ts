// Captions from what is said (core/captions.ts): which words a cut recording still plays and when, and the lines made
// of them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captionLines, heard, lanesOf } from '../core/captions.ts';

/** Words one after another, each `each` seconds long, from `from`. */
const say = (text: string[], from = 0, each = 0.5) => text.map((t, k) => ({ text: t, start: from + k * each, end: from + (k + 1) * each }));
const texts = (w: { text: string }[]) => w.map((x) => x.text);

test('a cut recording keeps the words its clips play, each at the time it is heard', () => {
  const words = say(['a', 'b', 'c', 'd', 'e', 'f']);
  // b, c and d are cut out: two clips end to end
  const one = heard(words, { at: 10, dur: 0.5, in: 0 });
  const two = heard(words, { at: 10.5, dur: 1, in: 2 });
  assert.deepEqual(texts([...one, ...two]), ['a', 'e', 'f']);
  assert.deepEqual([two[0]!.start, two[1]!.end], [10.5, 11.5]);
});

test('a word cut in two is said once, on the side that plays its middle', () => {
  const words = [{ text: 'long', start: 1, end: 2 }];
  const a = heard(words, { at: 0, dur: 1.4, in: 0 });
  const b = heard(words, { at: 1.4, dur: 1, in: 1.4 });
  assert.deepEqual([a.length, b.length], [0, 1]);
  assert.equal(b[0]!.start, 1.4);
});

test('a clip at another speed, or held still, is heard along its time map', () => {
  const words = say(['a', 'b', 'c', 'd']);
  // twice as fast, then held for a second, then at its own speed
  const w = heard(words, {
    at: 5,
    dur: 2.5,
    map: [
      [0, 0],
      [0.5, 1],
      [1.5, 1],
      [2.5, 2],
    ],
  });
  assert.deepEqual(
    w.map((x) => [x.text, x.start, x.end]),
    [
      ['a', 5, 5.25],
      ['b', 5.25, 5.5],
      ['c', 6.5, 7],
      ['d', 7, 7.5],
    ],
  );
});

test('clips one after another share a lane, and speech over speech has its own', () => {
  const s = (at: number, dur: number) => ({ at, dur });
  assert.equal(lanesOf([s(2, 2), s(0, 2), s(4, 1)]).length, 1);
  assert.deepEqual(
    lanesOf([s(0, 4), s(2, 4), s(4, 1)]).map((l) => l.length),
    [2, 1],
  );
});

test('a line ends with its sentence or at a pause, and stays up without blinking or overlapping', () => {
  const words = [...say(['Hello', 'there.']), ...say(['How', 'are', 'you'], 1.2), ...say(['Fine'], 5)];
  const l = captionLines(words, 20, 5.6);
  assert.deepEqual(texts(l), ['Hello there.', 'How are you', 'Fine']);
  assert.equal(l[0]!.end, 1.2, 'a gap too short to see is closed');
  assert.ok(Math.abs(l[1]!.end - 3.1) < 1e-9, 'it lingers a moment after its last word');
  assert.equal(l[2]!.end, 5.6, 'none outlasts the composition');
});

test('a hesitation cut out leaves one line, and a cut to another sentence starts a new one', () => {
  const words = say(['We', 'um', 'go', 'home', 'now.', 'Then', 'sleep']);
  const cut = (spans: [number, number][]) => {
    let at = 0;
    return spans.flatMap(([from, to]) => heard(words, { at: (at += to - from) - (to - from), dur: to - from, in: from }));
  };
  assert.deepEqual(
    texts(
      captionLines(
        cut([
          [0, 0.5],
          [1, 2.5],
        ]),
        20,
        9,
      ),
    ),
    ['We go home now.'],
  );
  assert.deepEqual(
    texts(
      captionLines(
        cut([
          [0, 2],
          [2.5, 3.5],
        ]),
        20,
        9,
      ),
    ),
    ['We um go home', 'Then sleep'],
  );
});

test('a long sentence is broken after a comma and never inside a word', () => {
  const zh = captionLines(
    say(
      [...'今天我们来聊一聊，怎么把一段很长的视频剪得更好看。'].reduce<string[]>(
        (a, c) => (/\p{P}/u.test(c) ? [...a.slice(0, -1), a.at(-1)! + c] : [...a, c]),
        [],
      ),
      0,
      0.2,
    ),
    18,
    99,
  );
  assert.deepEqual(texts(zh), ['今天我们来聊一聊', '怎么把一段很长的视频剪得更好看']);
  const cut = captionLines(say([...'开放时间早上九点至下午五点'], 0, 0.2), 8, 99);
  assert.ok(cut.length > 1 && cut.every((l) => l.text.length <= 8));
  assert.ok(!texts(cut).some((t) => /[时早上下]$/.test(t) && !/(早上|以上)$/.test(t)), texts(cut).join(' / '));
});
