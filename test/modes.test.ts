// Chat modes, sequences and recipes: an editing chat cuts footage end to end with its sound and rippled trims, a recipe
// builds its elements with the craft in them from a few params, and a chat in a mode gets its tools and brief.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editShots, layout, readMusic, readShots, type Media } from '../ops/sequence.ts';
import { bind, build, recipes, signature } from '../ops/recipes.ts';
import { registry } from '../ops/registry.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { toolset } from '../agent/toolset.ts';
import { MODE_TOOLS, modeNote } from '../agent/modes.ts';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const frame = { width: 1920, height: 1080, fps: 30, bpm: 120 };
const files: Record<string, Media> = {
  'a.webm': { duration: 10, audio: true, still: false },
  'b.webm': { duration: 4, audio: false, still: false },
  'c.webp': { audio: false, still: true },
};
const media = (src: string) => ({ media: files[src.replace(/^media\//, '')], ref: `media/${src.replace(/^media\//, '')}` });

test('a sequence lays shots end to end, each clip with its own sound, and a trim ripples the rest', () => {
  const laid = layout(
    [
      { src: 'a.webm', in: 2, dur: 3 },
      { src: 'b.webm', dur: '2b' },
      { src: 'c.webp', dur: 2 },
    ],
    {},
    frame,
    media,
    new Set(),
  );
  const shots = laid.track.elements!.filter((l) => l.type !== 'audio');
  assert.deepEqual(
    shots.map((l) => [l.id, l.start, l.end]),
    [
      ['a', 0, 3],
      ['b', 3, 4],
      ['c', 4, 6],
    ],
  );
  // only the clip with sound gets an audio element, from the same place in the file, with a click-guard fade
  const sound = laid.track.elements!.filter((l) => l.type === 'audio');
  assert.deepEqual(
    sound.map((l) => [l.id, l.start, l.end, l.props?.in]),
    [['a-sound', 0, 3, 2]],
  );
  assert.ok(Number(sound[0].props?.fadeOut) > 0);
  // read back and trim the first: the others move up, nothing is left between them
  const again = editShots(readShots(laid.track), { change: [{ shot: 'a', dur: 2 }] });
  const relaid = layout(again, {}, frame, media, new Set());
  assert.deepEqual(
    relaid.track.elements!.filter((l) => l.type !== 'audio').map((l) => [l.id, l.start, l.end]),
    [
      ['a', 0, 2],
      ['b', 2, 3],
      ['c', 3, 5],
    ],
  );
  assert.equal(relaid.length, 5);
});

test("J and L cuts move a shot's sound, cutaways keep the sound under them, music ducks under speech", () => {
  const laid = layout(
    [
      { id: 'one', src: 'a.webm', in: 0, dur: 4, lag: 1 },
      { id: 'two', src: 'a.webm', in: 5, dur: 4, lead: 0.5 },
    ],
    { overlays: [{ src: 'b.webm', at: 1, dur: 2 }], music: { src: 'c.webp', volume: 0.8, duck: 0.25 } },
    frame,
    (src) => (src === 'c.webp' ? { media: { audio: true, still: false, duration: 30 }, ref: 'media/music.mp3' } : media(src)),
    new Set(),
  );
  const el = (id: string) => laid.track.elements!.find((l) => l.id === id)!;
  assert.deepEqual([el('one-sound').start, el('one-sound').end], [0, 5]);
  assert.deepEqual([el('two-sound').start, el('two-sound').end, el('two-sound').props?.in], [3.5, 8, 4.5]);
  const over = el('cut-over');
  assert.equal(over.elements![0].start, 1);
  assert.ok(!over.elements!.some((l) => l.type === 'audio'), 'a cutaway is silent by default');
  // speech plays throughout: the bed is ducked under all of it, and reads back with its volumes
  assert.ok(laid.music.every((m) => m.props?.volume === 0.25));
  assert.equal(readMusic(laid.music)?.src, 'media/music.mp3');
});

test('a roll moves one cut and nothing else', () => {
  const shots = editShots(
    [
      { id: 'a', src: 'a.webm', in: 0, dur: 3 },
      { id: 'b', src: 'a.webm', in: 5, dur: 3 },
      { id: 'c', src: 'b.webm', dur: 2 },
    ],
    { change: [{ shot: 'a', roll: 0.5 }] },
  );
  assert.deepEqual(
    shots.map((s) => [s.id, s.in, s.dur]),
    [
      ['a', 0, 3.5],
      ['b', 5.5, 2.5],
      ['c', undefined, 2],
    ],
  );
});

test('snap rounds shots to whole beats', () => {
  const laid = layout(
    [
      { src: 'a.webm', dur: 1.3 },
      { src: 'b.webm', dur: 0.4 },
    ],
    { snap: true },
    frame,
    media,
    new Set(),
  );
  assert.deepEqual(
    laid.track.elements!.filter((l) => l.type !== 'audio').map((l) => l.end),
    [1.5, 2],
  );
});

test('a recipe is called like a function: its signature, its params checked, its elements prefixed and timed', async () => {
  const all = await recipes(REPO, REPO);
  const lt = all.find((r) => r.name === 'lower-third')!;
  assert.equal(signature('lower-third', lt.recipe), 'lower-third(name, role?, side="left", hold?)');
  assert.throws(() => bind('lower-third', lt.recipe, {}), /needs name/);
  assert.throws(() => bind('lower-third', lt.recipe, { name: 'A', colour: 'red' }), /takes no colour/);
  const out = build('lower-third', lt.recipe, { name: 'Vain', role: 'MOGA 创始人', hold: 4 }, frame, 'who', 2);
  assert.ok(out.elements.every((l) => l.id.startsWith('who-') && l.start === 2));
  assert.ok(out.end > 6 && out.end < 8);
  // every key on a whole frame
  for (const l of out.elements) for (const m of l.motion ?? []) assert.ok(Math.abs(Math.round(Number(m.at) * 30) - Number(m.at) * 30) < 0.03);
  // every built-in recipe builds from its required params alone
  const sample: Record<string, unknown> = { name: 'A', title: 'Title', text: 'Words', items: ['one', 'two'], src: 'media/x.webm', lines: [{ text: 'hi' }] };
  for (const r of all) {
    const p = Object.fromEntries(
      Object.entries(r.recipe.params)
        .filter(([, x]) => !x.optional && x.default === undefined)
        .map(([k]) => [k, sample[k]]),
    );
    assert.ok(build(r.name, r.recipe, p, frame, r.name, 0).elements.length, r.name);
  }
});

test('a chat in a mode gets its tools from the start and its brief with the recipes as signatures', async () => {
  const all = [...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })), ...FILE_TOOLS];
  const sent = (mode?: 'motion' | 'edit') =>
    toolset(all, '', undefined, mode)
      .functions()
      .map((f) => f.function.name);
  for (const n of MODE_TOOLS.edit) assert.ok(sent('edit').includes(n), n);
  assert.ok(!sent().includes('sequence') && !sent().includes('use_recipe'));
  const edit = await modeNote('edit', REPO, REPO);
  assert.match(edit, /Mode: video editing/);
  assert.match(edit, /subtitles\(lines: \[…\], size\?\)/);
  assert.doesNotMatch(edit, /title-card\(/);
  assert.match(await modeNote('motion', REPO, REPO), /title-card\(title, subtitle\?/);
  assert.equal(await modeNote(undefined, REPO, REPO), '');
});

test("motion instructions: follow takes a leader's motion later, wiggle is seeded noise, stretch keeps volume", async () => {
  const { compile, layerProps } = await import('../core/core.ts');
  const tokens = JSON.parse((await import('node:fs')).readFileSync(path.join(REPO, 'tokens/tokens.json'), 'utf8'));
  const c = compile(
    {
      version: 2,
      meta: { width: 1920, height: 1080, fps: 30, theme: 'light', duration: 3 },
      elements: [
        {
          id: 'a',
          type: 'shape',
          props: { x: 100, y: 100, w: 50, h: 50 },
          anim: [{ prop: 'x', from: 100, to: 1100, at: 0, dur: 1, ease: 'linear' }],
          stretch: 1,
        },
        { id: 'b', type: 'shape', props: { x: 100, y: 300, w: 50, h: 50 }, follow: { of: 'a', delay: 0.5 } },
        { id: 'w', type: 'shape', props: { x: 500, y: 500, w: 50, h: 50 }, wiggle: { freq: 2, amp: 10 } },
      ],
    } as never,
    tokens,
  );
  const at = (id: string, t: number) =>
    layerProps(
      c.groups[0].layers.find((l) => l.id === id)!,
      t,
      c,
    );
  // b is where a was half a second earlier, on its own row
  assert.ok(Math.abs(at('b', 0.75).x - at('a', 0.25).x) < 1);
  assert.equal(at('b', 0.75).y, 300);
  assert.ok(Math.abs(at('b', 2).x - 1100) < 1);
  // the same frame wiggles the same way, within its amplitude, and moves
  assert.equal(at('w', 1.2).x, at('w', 1.2).x);
  assert.ok(Math.abs(at('w', 1.2).x - 500) <= 10 && at('w', 0.3).x !== at('w', 1.3).x);
  // moving at 1000 px/s: stretched along x, volume kept; at rest: none
  const st = at('a', 0.5).stretch;
  assert.ok(st && Math.abs(st.angle) < 1 && st.sx > 1 && Math.abs(st.sx * st.sy - 1) < 1e-9);
  assert.equal(at('a', 2).stretch, undefined);
});
