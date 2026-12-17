// Where a clip's sound is quiet (issue 1865): find_silence on a video that plays a tone with two pauses, read with
// ffmpeg, answers them in the file's seconds, ready for cut. On tsx-cut-project.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './tsx-cut-project.ts';

/** Six seconds of a tone, silent from 1 to 2 s and from 3.4 to 4 s, with a picture; with `hiss` (an amplitude), over
 * a noise floor that loud, as a room or a cheap microphone records it. */
function talk(dir: string, hiss = 0) {
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const tone = "[1:a]volume='if(between(t,1,2)+between(t,3.4,4),0,1)':eval=frame";
  // prettier-ignore
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=64x36:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6',
    '-f', 'lavfi', '-i', `anoisesrc=d=6:a=${hiss || 0.0001}`,
    '-filter_complex', hiss ? `${tone}[t];[t][2:a]amix=inputs=2:normalize=0[a]` : `${tone}[a]`,
    '-map', '0:v', '-map', '[a]', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    path.join(dir, 'media', 'talk.mp4'),
  ]);
}

test("find_silence: the quiet stretches of a clip's sound in its file's seconds, which cut takes as they are", async () => {
  const p = project();
  talk(p.dir);
  const s = await p.run('find_silence', { clip: 'talk' });
  assert.ok(s.speech > s.noise, `speech ${s.speech} dB is louder than the noise floor ${s.noise} dB`);
  assert.equal(s.quiet.length, 2, JSON.stringify(s.quiet));
  // each inside a pause, the pad left at its sides
  const pauses = [
    [1, 2],
    [3.4, 4],
  ];
  s.quiet.forEach((q: { from: number; to: number }, k: number) => {
    assert.ok(q.from > pauses[k]![0]! && q.to < pauses[k]![1]! && q.to > q.from, JSON.stringify(q));
  });
  // a pause shorter than min is not one
  const longer = await p.run('find_silence', { clip: 'talk', min: 0.8 });
  assert.equal(longer.quiet.length, 1);
  // a clip further into its file answers in the file's seconds
  const b = await p.run('find_silence', { clip: 'b' });
  assert.deepEqual(b.played, [3, 5]);
  assert.ok(b.quiet.length === 1 && b.quiet[0].from > 3.4 && b.quiet[0].to < 4, JSON.stringify(b.quiet));
  const r = await p.run('cut', { clip: 'talk', ranges: s.quiet });
  assert.equal(r.parts.length, 3);
  assert.ok(r.seconds > 0 && r.seconds < 1.5, String(r.seconds));
});

test('find_silence: without a level, the pauses over a loud noise floor are found from the clip; a level given is kept', async () => {
  const p = project();
  talk(p.dir, 0.05);
  const s = await p.run('find_silence', { clip: 'talk' });
  // the room's hiss is louder than a fixed -40 dB: the level comes from the clip, between its noise and its speech
  assert.ok(s.noise > -40, `the noise floor ${s.noise} dB is above -40`);
  assert.ok(s.level > s.noise && s.level < s.speech, `level ${s.level} between ${s.noise} and ${s.speech}`);
  assert.equal(s.quiet.length, 2, JSON.stringify(s));
  const fixed = await p.run('find_silence', { clip: 'talk', level: -40 });
  assert.equal(fixed.level, -40);
  assert.equal(fixed.quiet.length, 0, 'below -40 dB there is nothing in a room this loud');
});
