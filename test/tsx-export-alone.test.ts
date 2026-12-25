// What a TSX film's export can leave out (issue #2786): its background, kept as alpha in a WebM or a ProRes .mov, and
// everything but one element, cut to where that element is drawn. The videos are the real engine's, read back by ffmpeg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { engineBinary } from '../ops/engine-render.ts';
import { ffmpeg } from '../ops/ffmpeg.ts';
import { alone, noGround } from '../ops/tsx-alone.ts';
import { compileTsx } from '../ops/tsx-compile.ts';

// a red plate half see-through that crosses the frame over a blue background, a green one beside it, and words
const film = `export default (
  <Composition id="film" width={320} height={180} fps={30} duration={1} background="#0000ff">
    <Group id="card" start={0.2} duration={0.6}>
      <Rect id="plate" w={41} h={60} x={[{ at: 0, value: 60 }, { at: 0.6, value: 200 }]} y={90} fill="#ff0000" opacity={0.5} />
    </Group>
    <Rect id="other" w={40} h={40} x={290} y={30} fill="#00ff00" />
    <Text id="words" text="Hello" size={40} x={160} y={150} color="#ffffff" />
    <Audio id="tone" src="tone.wav" />
  </Composition>
);
`;
const project = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-'));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Export', format: '3.0' }));
  fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), film);
  spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', path.join(dir, 'tone.wav')]);
  return dir;
};

test('an element’s box is all of where it is drawn over the range, and the whole frame for one with words', async () => {
  const dir = project();
  const rel = 'compositions/film.tsx';
  const box = (id: string, fromFrame = 6, toFrame = 24) => alone(dir, rel, id, { fromFrame, toFrame }).then((a) => a.crop);
  const all = (await box('plate'))!;
  assert.ok(all.x > 38 && all.x < 41 && all.x + all.w > 210, JSON.stringify(all));
  assert.deepEqual([all.y, all.h], [60, 60]);
  assert.deepEqual(await box('card'), all, 'a group is where what it holds is');
  const first = (await box('plate', 6, 7))!;
  assert.ok(first.w < all.w / 3, 'a shorter range is where it was then');
  assert.equal(await box('words'), undefined);
  await assert.rejects(box('nope'), /"nope" not found/);
});

test('an element drawn past its box is exported whole: its shadow, its stroke, its copies in a Repeat', async () => {
  const dir = project();
  const face = '<Rect id="face" w={40} h={40} x={60} y={60} fill="#ff0000" />';
  const crop = async (inside: string, id: string) => {
    fs.writeFileSync(
      path.join(dir, 'compositions/near.tsx'),
      `export default <Composition id="near" width={320} height={180} fps={30} duration={1}>${inside}</Composition>;`,
    );
    assert.deepEqual((await compileTsx(dir, 'compositions/near.tsx')).diagnostics, []);
    return (await alone(dir, 'compositions/near.tsx', id, { fromFrame: 0, toFrame: 30 })).crop;
  };
  assert.deepEqual(await crop(face, 'face'), { x: 40, y: 40, w: 40, h: 40 });
  const shadow = `<Layer id="card">${face}<Draw id="draw" in={[ref("face")]} /><Shadow id="shade" in={ref("draw")} x={30} y={20} blur={6} /><Output id="out" in={ref("shade")} /></Layer>`;
  assert.equal(await crop(shadow, 'card'), undefined);
  assert.equal(await crop(shadow, 'face'), undefined);
  const repeat = `<Repeat id="row" count={3} x={80}>${face}</Repeat>`;
  assert.equal(await crop(repeat, 'face'), undefined);
  assert.equal(await crop(repeat, 'row'), undefined);
  assert.equal(await crop('<Path id="line" d="M20 20 L90 20" stroke="#ff0000" strokeWidth={12} />', 'line'), undefined);
});

test('an element is named by its id or its path, through a track and into a composition placed in another', async () => {
  const dir = project();
  const rect = (id: string, x: number) => `<Rect id="${id}" w={40} h={60} x={${x}} y={90} fill="#ff0000" />`;
  const at = (name: string, attrs: string, inside: string) =>
    fs.writeFileSync(
      path.join(dir, 'compositions', `${name}.tsx`),
      `${attrs.startsWith('import') ? attrs : ''}export default (
  <Composition id="${name}" width={320} height={180} fps={30} duration={1}${attrs.startsWith('import') ? '' : attrs}>
    ${inside}
  </Composition>
);
`,
    );
  at('cut', ' timeline="tracks"', `<Track id="v1"><Group id="card" duration={1}>${rect('plate', 60)}</Group></Track>`);
  at(
    'outer',
    "import Cut from './cut.tsx';\n\n",
    `<Cut id="intro" />${rect('plate', 200)}<Group id="a">${rect('twin', 30)}</Group><Group id="b">${rect('twin', 90)}</Group>`,
  );
  const of = (film: string, name: string) => alone(dir, `compositions/${film}.tsx`, name, { fromFrame: 0, toFrame: 30 });
  assert.deepEqual(await of('cut', 'v1/card'), { solo: 'card', crop: { x: 40, y: 60, w: 40, h: 60 } });
  assert.deepEqual(await of('outer', 'intro/card/plate'), { solo: 'intro/plate', crop: { x: 40, y: 60, w: 40, h: 60 } });
  assert.deepEqual(await of('outer', 'plate'), { solo: 'plate', crop: { x: 180, y: 60, w: 40, h: 60 } });
  await assert.rejects(of('outer', 'a/twin'), /2 elements of outer have the id "twin"/);
});

test('a film has no background where none is written, or it is transparent', () => {
  const dir = project();
  const f = path.join(dir, 'compositions/film.tsx');
  const rel = 'compositions/film.tsx';
  assert.equal(noGround(dir, rel), false);
  fs.writeFileSync(f, film.replace('background="#0000ff"', 'background="transparent"'));
  assert.equal(noGround(dir, rel), true);
  fs.writeFileSync(f, film.replace(' background="#0000ff"', ''));
  assert.equal(noGround(dir, rel), true);
});

type Streams = { codec_type: string; codec_name: string; width?: number; height?: number }[];
const streams = (f: string): Streams =>
  JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', f], { encoding: 'utf8' }).stdout)
    .streams;
/** Frame n's pixel as straight RGBA. libvpx-vp9 reads a WebM's alpha, which ffmpeg's own VP9 decoder leaves out. */
const pixel = (f: string, n: number, x: number, y: number) => {
  const webm = f.endsWith('.webm') ? ['-c:v', 'libvpx-vp9'] : [];
  const one = `select=eq(n\\,${n}),format=rgba,crop=1:1:${x}:${y}:exact=1`;
  const p = spawnSync(ffmpeg(), ['-v', 'error', ...webm, '-i', f, '-vf', one, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  assert.equal(p.stdout.length, 4, String(p.stderr));
  return [...p.stdout] as [number, number, number, number];
};
const near = (got: number[], want: number[], by: number, what: string) =>
  assert.ok(
    got.every((v, i) => Math.abs(v - want[i]!) <= by),
    `${what}: ${got} is not ${want}`,
  );

const built = { skip: !fs.existsSync(engineBinary()) && 'moga-gpu is not built' };

for (const [codec, ext, sound] of [
  ['vp9', 'webm', 'opus'],
  ['prores', 'mov', 'aac'],
] as const)
  test(`a TSX film goes out as ${codec} with its sound, and with alpha in place of its background`, built, async () => {
    const dir = project();
    const ctx = createContext(dir);
    const run = async (input: object) => {
      const r = (await registry.run('render', { composition: 'film', encode: { codec }, ...input }, ctx)) as { out: string; width: number; height: number };
      return { ...r, file: path.resolve(dir, r.out) };
    };
    const whole = await run({ out: `out/whole.${ext}` });
    assert.deepEqual(
      streams(whole.file).map((s) => s.codec_name),
      [codec, sound],
    );
    // frame 15: 0.3 s into the card, the plate's middle at 130
    near(pixel(whole.file, 15, 20, 20), [0, 0, 255, 255], 12, 'the background');

    const clear = await run({ out: `out/clear.${ext}`, transparent: true });
    assert.equal(pixel(clear.file, 15, 20, 20)[3], 0, 'no background');
    near(pixel(clear.file, 15, 130, 90), [255, 0, 0, 128], 12, 'half a red');
    near(pixel(clear.file, 15, 290, 30), [0, 255, 0, 255], 12, 'the other plate');

    const alone = await run({ element: 'plate', alone: true, transparent: true });
    const [video, ...more] = streams(alone.file);
    assert.deepEqual(more, [], 'one element by itself has no sound');
    assert.deepEqual([video!.width, video!.height], [alone.width, alone.height]);
    assert.ok(alone.width < 200 && alone.height < 70, `${alone.width}×${alone.height}`);
    // 9 frames into it, its middle is at 130 of the film, 38 of which are cut off
    near(pixel(alone.file, 9, 130 - 38, 30), [255, 0, 0, 128], 12, 'the plate where it was');
    assert.equal(pixel(alone.file, 9, 10, 30)[3], 0, 'nothing beside it');

    // a film with a background of nothing keeps its transparency without being asked
    fs.writeFileSync(path.join(dir, 'compositions/film.tsx'), film.replace('#0000ff', 'transparent'));
    const own = await run({ out: `out/own.${ext}` });
    assert.equal(pixel(own.file, 15, 20, 20)[3], 0);
  });

test('an MP4 of one element keeps the background, and has no transparency', built, async () => {
  const dir = project();
  const ctx = createContext(dir);
  const r = (await registry.run('render', { composition: 'film', element: 'plate', alone: true }, ctx)) as { out: string };
  const f = path.resolve(dir, r.out);
  near(pixel(f, 9, 10, 30), [0, 0, 255, 255], 12, 'the background beside it');
  await assert.rejects(registry.run('render', { composition: 'film', transparent: true, encode: { codec: 'h264' } }, ctx), /keeps no transparency/);
});
