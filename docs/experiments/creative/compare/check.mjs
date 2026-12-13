import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const [, timing, ui] = html.match(/<script id="timing">([\s\S]+?)<\/script>\s*<script>([\s\S]+?)<\/script>/);
new Function(timing + ui);
const { films, local, playlist, seek, advance } = new Function(timing + ';return {films,local,playlist,seek,advance}')();
const [a, b, c, d] = films;
assert.equal(local(b, 239, 'clock').hold, '');
assert.equal(local(b, 240, 'clock').hold, '已结束');
assert.equal(local(b, 240, 'clock').at, 239);
assert.equal(local(b, 0, 'event').hold, '未开始');
for (const f of films) {
  assert.equal(local(f, 359, 'progress').at, f.length - 1);
  assert.equal(local(f, 0, 'progress').at, 0);
  assert.equal(local(f, 180, 'progress').at, Math.round((180 * (f.length - 1)) / 359));
}
for (const f of [a, b, c]) {
  assert.equal(local(f, 75, 'event').at, f.title);
  assert.equal(local(f, 90, 'beat').at, f.beat * 6);
}
for (const mode of ['event', 'beat']) {
  assert.equal(local(d, 57, mode).fallback, true);
  assert.equal(local(d, 57, mode).at, 57);
}
for (const mode of ['clock', 'beat', 'event', 'progress']) {
  const { frames, spans } = playlist(mode, true);
  assert.ok(spans.length >= 2);
  assert.equal(playlist(mode, false).frames.length, 360);
  for (let n = 0; n < 360; n++) {
    const changed = films.some((f) => local(f, n, mode).changed);
    assert.equal(frames.includes(n), changed);
    assert.equal(
      spans.some(([a, b]) => n >= a && n < b),
      changed,
    );
    assert.ok(frames.includes(seek(frames, n)));
  }
  assert.equal(advance(frames, frames.at(-1), 1), frames[0]);
  assert.equal(advance(frames, frames[0], -1), frames.at(-1));
  assert.equal(advance(frames, frames[0], frames.length * 10), frames[0]);
  assert.equal(advance(frames, spans[0][1] - 1, 1), spans[1][0]);
}
console.log('PASS timing, holds, missing markers, changed stretches, seek and loop');
