import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const page = readFileSync(new URL('index.html', import.meta.url), 'utf8');
const source = page.split('<script id="music">')[1].split('</script>')[0];
const { initial, at, arrange, read, pcm, wav, variation } = runInNewContext(source + ';({ initial, at, arrange, read, pcm, wav, variation })', { TextEncoder });
const song = arrange(initial);
const base = pcm(song, song.length);
assert.equal(at(initial, 8), 230400);
assert.equal(song.length, 422400);
assert(song.notes.some((n) => n.kind === 'keys' && n.start === 115200 && n.end === 236400));
for (const [size, fps] of [
  [128, '24'],
  [1024, '30000/1001'],
  [4093, '60'],
]) {
  assert.deepEqual(pcm(song, size, fps), base);
  console.log('PASS', size, fps);
}
assert.deepEqual(read(song, 228333, 237999), base.slice(228333, 237999));
const solo = arrange({ ...initial, bars: [0, 0, 0, 0] });
assert.equal(solo.notes[0].start, 137);
const shifted = arrange({ ...initial, bars: [0, 0, 0, 0], delay: 138 });
assert.deepEqual(read(solo, 137, 2500), read(shifted, 138, 2501));
assert.equal(
  read(solo, 0, 2500).findIndex((x) => x !== 0),
  138,
); // sine starts at zero
assert.notDeepEqual(variation(1), variation(2));
const file = Buffer.from(wav(base));
assert.equal(file.toString('ascii', 0, 4), 'RIFF');
assert.equal(file.readUInt32LE(4), file.length - 8);
assert.equal(file.toString('ascii', 8, 16), 'WAVEfmt ');
assert.equal(file.toString('ascii', 36, 40), 'data');
assert.equal(file.readUInt32LE(24), 48000);
assert.equal(file.readUInt32LE(40), base.byteLength);
assert.equal(file.length, 44 + base.byteLength);
for (let i = 0; i < base.length; i++) assert.equal(file.readInt16LE(44 + 2 * i), base[i]);
console.log('PASS tempo, seek, one-sample shift, variation, WAV SHA256', createHash('sha256').update(file).digest('hex'));
