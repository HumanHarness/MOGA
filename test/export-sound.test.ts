// A composition's sound by itself (export_sound, ops/sound-export.ts) and a render's sound written as asked
// (encode.audioCodec): each sound file in its format, rate and bit depth, as long as the stretch asked for, and a
// video with PCM in a ProRes .mov or with no sound at all. The TSX cases need moga-gpu built
// (cd engine && cargo build --release --bin moga-gpu), which mixes the sound; the JSON one mixes with ffmpeg when
// the engine is not built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { audioCodecRefusal, soundFileArgs, soundFileRefusal } from '../ops/encode.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { mixSounds } from '../ops/sound-mix.ts';

const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
    <Audio id="tone" src="tone.wav" start={0.5} volume={0.5} />
  </Composition>
);
`;
const silent = `export default (
  <Composition id="quiet" width={320} height={180} fps={30} duration={2}>
    <Rect id="ground" w={320} h={180} x={160} y={90} fill="#202020" />
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  fs.writeFileSync(path.join(dir, 'compositions', 'quiet.tsx'), silent);
  // two seconds of a 440 Hz tone
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-ac', '2', path.join(dir, 'tone.wav')]);
  return { dir, ctx: createContext(dir) };
}

type Stream = { codec_type: string; codec_name: string; sample_rate?: string; bits_per_raw_sample?: string; bits_per_sample?: number; duration?: string };
function probe(file: string) {
  const r = spawnSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,sample_rate,bits_per_raw_sample,bits_per_sample,duration:format=duration',
      '-of',
      'json',
      file,
    ],
    {
      encoding: 'utf8',
    },
  );
  return JSON.parse(r.stdout) as { streams: Stream[]; format: { duration: string } };
}

test('a sound file is written in the format, rate and depth asked for, and a lossy one takes no depth', () => {
  assert.deepEqual(soundFileArgs({ format: 'wav' }), ['-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2']);
  assert.deepEqual(soundFileArgs({ format: 'wav', depth: 16, rate: 44_100 }), ['-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2']);
  assert.deepEqual(soundFileArgs({ format: 'mp3', kbps: 256 }).slice(0, 4), ['-c:a', 'libmp3lame', '-b:a', '256k']);
  assert.match(soundFileRefusal({ format: 'mp3', depth: 24 }) ?? '', /lossy/);
  assert.match(soundFileRefusal({ format: 'flac', kbps: 192 }) ?? '', /lossless/);
  assert.match(soundFileRefusal({ format: 'opus', rate: 44_100 }) ?? '', /48 kHz/);
  // LAME would round 100 to 96 and cut 512 to 320 without a word
  assert.match(soundFileRefusal({ format: 'mp3', kbps: 100 }) ?? '', /not 100/);
  assert.match(soundFileRefusal({ format: 'mp3', kbps: 512 }) ?? '', /not 512/);
  assert.equal(soundFileRefusal({ format: 'mp3', kbps: 224 }), undefined);
  assert.equal(soundFileRefusal({ format: 'm4a', kbps: 128, rate: 44_100 }), undefined);
  // each video's file carries its own sound
  assert.equal(audioCodecRefusal('pcm', 'prores'), undefined);
  assert.equal(audioCodecRefusal('none', 'h264'), undefined);
  assert.match(audioCodecRefusal('pcm', 'h264') ?? '', /aac or none/);
  assert.match(audioCodecRefusal('aac', 'vp9') ?? '', /opus or none/);
});

const real = engineBinary();
const engine = { skip: !fs.existsSync(real) && 'moga-gpu is not built' };

test('export_sound writes a TSX composition’s sound by itself in each format, as long as the stretch', engine, async () => {
  const { dir, ctx } = project();
  const cases = [
    { format: 'wav', codec: 'pcm_s24le', rate: '48000' },
    { format: 'wav', depth: 16, rate: 44100, codec: 'pcm_s16le' },
    { format: 'flac', codec: 'flac', rate: '48000' },
    { format: 'm4a', kbps: 128, codec: 'aac', rate: '48000' },
    { format: 'mp3', codec: 'mp3', rate: '48000' },
    { format: 'opus', codec: 'opus', rate: '48000' },
  ] as const;
  for (const c of cases) {
    const { codec, ...input } = c;
    const out = `out/film-${c.format}-${'depth' in c ? c.depth : 'x'}.${c.format}`;
    const r = (await registry.run('export_sound', { composition: 'film', to: 3, ...input, out }, ctx)) as { out: string; seconds: number; rate: number };
    assert.equal(r.out, out);
    assert.equal(r.seconds, 3);
    const p = probe(path.join(dir, out));
    const a = p.streams.find((s) => s.codec_type === 'audio')!;
    assert.equal(a.codec_name, codec, c.format);
    assert.equal(a.sample_rate, String(c.rate), `${c.format} rate`);
    assert.equal(p.streams.length, 1, 'sound only');
    // lossy encoders pad a frame at each end
    assert.ok(Math.abs(Number(p.format.duration) - 3) < 0.1, `${c.format}: ${p.format.duration} s`);
  }
  // a part of it: the element's time
  const part = (await registry.run('export_sound', { composition: 'film', element: 'tone' }, ctx)) as { out: string; seconds: number; from: number };
  assert.equal(part.out, 'out/film-tone.wav');
  assert.equal(part.from, 0.5);
  await assert.rejects(registry.run('export_sound', { composition: 'film', format: 'mp3', out: 'out/x.wav' }, ctx), /\.mp3 file/);
  await assert.rejects(registry.run('export_sound', { composition: 'quiet' }, ctx), /nothing sounds/);
});

test('a video linked from outside the project is heard in the export and in the preview', engine, async () => {
  const { dir, ctx } = project();
  const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-linked-')), 'take.mov');
  const inputs = '-f lavfi -i color=red:s=64x64:r=30:d=2 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=2';
  spawnSync(ffmpeg(), `-y -v error ${inputs} -c:v mpeg4 -c:a pcm_s16le -ac 2`.split(' ').concat(clip));
  await registry.run('import_file', { path: clip }, ctx);
  const src = clip.replaceAll('\\', '/');
  fs.writeFileSync(
    path.join(dir, 'compositions', 'linked.tsx'),
    `export default (
  <Composition id="linked" width={64} height={64} fps={30} duration={2}>
    <Video id="take" src="${src}" x={32} y={32} w={64} h={64} />
  </Composition>
);
`,
  );
  const r = (await registry.run('export_sound', { composition: 'linked' }, ctx)) as { out: string; seconds: number };
  assert.equal(r.seconds, 2);
  assert.ok(
    fs
      .readFileSync(path.join(dir, r.out))
      .subarray(1000)
      .some((b) => b !== 0),
    'the tone is in it',
  );

  const server = await listen(createStageHandler(ctx.project), 0);
  try {
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/sound?meta&src=`;
    assert.ok((await fetch(at + encodeURIComponent(src)).then((x) => x.json())).frames >= 48_000);
    // a file nothing links stays unread
    const other = path.join(path.dirname(clip), 'other.mov');
    fs.copyFileSync(clip, other);
    assert.equal((await fetch(at + encodeURIComponent(other))).status, 404);
  } finally {
    server.close();
    fs.rmSync(path.dirname(clip), { recursive: true, force: true });
  }
});

test('a render writes its sound as asked: none leaves it out', engine, async () => {
  const { dir, ctx } = project();
  const none = (await registry.run('render', { composition: 'film', to: 1, encode: { audioCodec: 'none' }, out: 'out/none.mp4' }, ctx)) as { out: string };
  // no sound track (VideoToolbox's files also carry a timecode track, a data stream)
  const kinds = probe(path.join(dir, none.out)).streams.map((s) => s.codec_type);
  assert.ok(kinds.includes('video') && !kinds.includes('audio'), kinds.join());
  const aac = (await registry.run('render', { composition: 'film', to: 1, encode: { audioCodec: 'aac', audio: 128 }, out: 'out/aac.mp4' }, ctx)) as {
    out: string;
  };
  assert.equal(probe(path.join(dir, aac.out)).streams.find((s) => s.codec_type === 'audio')?.codec_name, 'aac');
  await assert.rejects(registry.run('render', { composition: 'film', encode: { audioCodec: 'opus' } }, ctx), /aac or none/);
});

test('a JSON composition’s sound goes out by itself, and under a ProRes picture as 24-bit PCM', async () => {
  const dir = tmpProject();
  const ctx = createContext(dir);
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  spawnSync(ffmpeg(), [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000:duration=2',
    '-ac',
    '2',
    path.join(dir, 'media', 'tone.wav'),
  ]);
  await registry.run(
    'put_composition',
    {
      name: 'clip',
      composition: {
        version: 2,
        meta: { width: 160, height: 90, fps: 30, duration: 1, background: '#202020' },
        elements: [{ id: 'tone', type: 'audio', start: 0, end: 1, props: { src: 'media/tone.wav', in: 0 } }],
      },
    },
    ctx,
  );
  const flac = (await registry.run('export_sound', { composition: 'clip', format: 'flac', depth: 16, rate: 44100 }, ctx)) as { out: string; depth: number };
  assert.equal(flac.depth, 16);
  const f = probe(path.join(dir, flac.out)).streams[0]!;
  assert.deepEqual([f.codec_name, f.sample_rate], ['flac', '44100']);
  // the mix under a picture already encoded, as render puts it there
  const mov = path.join(dir, 'out', 'clip.mov');
  fs.mkdirSync(path.dirname(mov), { recursive: true });
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=160x90:d=1', '-c:v', 'prores_aw', mov]);
  const sounds = [{ src: 'media/tone.wav', at: 0, dur: 1 }];
  await mixSounds(dir, mov, sounds, 0, 1, { codec: 'pcm', kbps: 192 });
  assert.equal(probe(mov).streams.find((s) => s.codec_type === 'audio')?.codec_name, 'pcm_s24le');
});
