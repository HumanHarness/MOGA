// Search by what is said (#2436): a line of a transcript is a moment of its own, named by its file and seconds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { transcriptPath } from '../core/transcript.ts';
import { idOf } from '../ops/media-ids.ts';
import { project } from './tsx-cut-project.ts';

const SAID = ['先把水烧开。', '水温到九十二度。', '再慢慢倒进滤杯。'];

function transcribed() {
  const p = project();
  const media = path.join(p.dir, 'media', 'coffee.webm');
  fs.mkdirSync(path.dirname(media), { recursive: true });
  fs.copyFileSync(path.join(import.meta.dirname, '..', 'examples', 'sample', 'media', 'studio-take.webm'), media);
  const id = idOf(p.dir, media)!;
  const write = (lines: string[]) => {
    // each line its own sentence, three seconds apart; each character a word
    const words = lines.flatMap((l, k) => [...l].map((c, n) => ({ text: c, start: k * 3 + n * 0.2, end: k * 3 + (n + 1) * 0.2 })));
    const f = path.join(p.dir, transcriptPath(id));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ version: 1, media: id, hash: '', duration: 10, lang: 'zh', by: 'test', made: '', segments: [], words }));
  };
  return { ...p, id, write };
}

const hits = async (p: ReturnType<typeof transcribed>, q: string) =>
  ((await p.run('search', { q, kind: 'said', composition: undefined })) as { ref: string; title: string }[]).filter((h) => h.ref.startsWith('media:'));

test('a word said once is found as the moment it is said in, and that moment opens with the lines around it', async () => {
  const p = transcribed();
  p.write(SAID);
  const [hit, ...more] = await hits(p, '九十二度');
  assert.equal(more.length, 0);
  assert.match(hit!.title, /九十二度/);
  const [, from, to] = /@([\d.]+)-([\d.]+)$/.exec(hit!.ref)!.map(Number);
  assert.ok(from! >= 3 && from! < 6 && to! > from!, 'the second line, said from 3 s on');
  // where the Studio opens it: the file, at the seconds its ref names
  const { moment } = hit as unknown as { moment: { from: string; file: string; start: number; end: number } };
  assert.deepEqual(moment, { from: 'transcript', file: 'media/coffee.webm', start: from, end: to });
  const open = (await p.run('lookup', { ref: hit!.ref })) as { detail: { said: string; before?: string; after?: string } };
  assert.match(open.detail.before!, /烧开/);
  assert.match(open.detail.after!, /滤杯/);
  // by pinyin too, and not by the file's name
  assert.equal((await hits(p, 'lvbei')).length, 1);
  assert.equal((await hits(p, 'coffee')).length, 0);
});

test('a transcript written again is searched as it is now', async () => {
  const p = transcribed();
  p.write(SAID);
  assert.equal((await hits(p, '滤杯')).length, 1);
  p.write(['先把水烧开。', '水温到九十二度。', '再倒进手冲壶。']);
  assert.equal((await hits(p, '滤杯')).length, 0);
  assert.equal((await hits(p, '手冲壶')).length, 1);
});

test('a subtitle file is searched line by line as it is written, and a line opens with the lines around it', async () => {
  const p = project();
  const f = path.join(p.dir, 'media', 'talk.srt');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const srt = (last: string) =>
    `1\n00:00:01,000 --> 00:00:03,000\nFirst we boil the water.\n\n2\n00:00:04,000 --> 00:00:06,500\nThen it rests\nat ninety-two degrees.\n\n3\n00:00:07,000 --> 00:00:09,000\n${last}\n`;
  fs.writeFileSync(f, srt('And pour it slowly.'));
  const id = idOf(p.dir, f)!;
  const find = async (q: string) =>
    ((await p.run('search', { q, kind: 'said', composition: undefined })) as { ref: string; title: string }[]).filter((h) => h.ref.startsWith(`media:${id}@`));
  const [hit, ...more] = await find('ninety-two');
  assert.equal(more.length, 0);
  assert.equal(hit!.title, 'Then it rests at ninety-two degrees.', 'its two lines read as one');
  const [, from, to] = /@([\d.]+)-([\d.]+)$/.exec(hit!.ref)!.map(Number);
  assert.ok(from! < to! && from! >= 3 && to! <= 7, 'the second cue');
  const open = (await p.run('lookup', { ref: hit!.ref })) as { detail: { before?: string; after?: string } };
  assert.match(open.detail.before!, /boil/);
  assert.match(open.detail.after!, /pour/);
  // the file written again is searched as it is now
  fs.writeFileSync(f, srt('And let it drip.'));
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  assert.equal((await find('pour')).length, 0);
  assert.equal((await find('drip')).length, 1);
  // moved, the same lines are found where the file is now, and open there
  await p.run('move_media', { media: 'media/talk.srt', to: 'media/renamed.srt' });
  const [moved] = (await find('boil')) as unknown as { detail: string; moment: { file: string } }[];
  assert.match(moved!.detail, /renamed\.srt/);
  assert.equal(moved!.moment.file, 'media/renamed.srt');
});

const FILM = (clip: string) => `export default (
  <Composition id="film" timeline="tracks" width={640} height={360} fps={30} duration={12}>
    <Track id="voice">
      ${clip}
    </Track>
  </Composition>
);
`;
// a clip that plays the file from its third second, placed at the composition's second 2
const TAKE = '<Audio id="take" src="media/coffee.webm" start={2} duration={4} offset={3} />';

type Where = { start: number; heard?: { composition: string; element: string; start: number }[]; not_heard?: true; unchecked?: { composition: string }[] };
async function where(p: ReturnType<typeof transcribed>, q: string, files: Record<string, string>) {
  for (const [name, src] of Object.entries(files)) fs.writeFileSync(path.join(p.dir, 'compositions', `${name}.tsx`), src);
  const [hit] = await hits(p, q);
  return ((await p.run('lookup', { ref: hit!.ref })) as { detail: Where }).detail;
}

test('a line of a transcript says where its sound is heard on the timeline, or that the cut leaves it out', async () => {
  const p = transcribed();
  p.write(SAID);
  const kept = await where(p, '九十二度', { film: FILM(TAKE) });
  assert.deepEqual(
    kept.heard?.map((u) => [u.composition, u.element]),
    [['film', 'take']],
  );
  assert.ok(Math.abs(kept.heard![0]!.start - (2 + kept.start - 3)) < 0.05, 'at the second the clip plays it');
  const cut = await where(p, '烧开', {});
  assert.equal(cut.not_heard, true);
  assert.equal(cut.heard, undefined);
});

test('a composition that does not parse or compile is named as unchecked, and the others still answer', async () => {
  const p = transcribed();
  p.write(SAID);
  const broken = await where(p, '九十二度', { film: FILM(TAKE), other: 'export default (<Composition id="other"' });
  assert.deepEqual(
    broken.heard?.map((u) => u.composition),
    ['film'],
  );
  assert.deepEqual(
    broken.unchecked?.map((u) => u.composition),
    ['other'],
  );
  // one that parses and names the file but does not compile is not taken as leaving the line out
  fs.rmSync(path.join(p.dir, 'compositions', 'other.tsx'));
  const wrong = await where(p, '九十二度', { film: FILM(TAKE.replace('/>', 'bogus={{}} />')) });
  assert.equal(wrong.not_heard, undefined);
  assert.deepEqual(
    wrong.unchecked?.map((u) => u.composition),
    ['film'],
  );
});

test('a muted clip is not where a line is heard, and the answer says heard, not used', async () => {
  const p = transcribed();
  p.write(SAID);
  const muted = await where(p, '九十二度', { film: FILM('<Video id="take" src="media/coffee.webm" start={2} duration={4} offset={3} muted={true} />') });
  assert.equal(muted.heard, undefined);
  assert.equal(muted.not_heard, true);
  assert.equal((muted as Record<string, unknown>).unused, undefined, 'never said to be unused: its picture still plays');
});

test('a line of a subtitle file says nothing of where it is heard', async () => {
  const p = transcribed();
  fs.writeFileSync(path.join(p.dir, 'media', 'talk.srt'), '1\n00:00:01,000 --> 00:00:03,000\nFirst we boil the water.\n');
  idOf(p.dir, path.join(p.dir, 'media', 'talk.srt'));
  const d = await where(p, 'boil', { film: FILM(TAKE) });
  const said = d as Record<string, unknown>;
  assert.deepEqual(
    ['heard', 'not_heard', 'unchecked', 'used', 'unused'].filter((k) => k in said),
    [],
  );
});

test('a caption on the timeline is found as the moment the composition shows it, with the captions around it', async () => {
  const p = transcribed();
  const film = (last: string) =>
    FILM(TAKE).replace(
      '</Composition>',
      `  <Track id="captions">
      <Text id="c1" text="Boil the water first." start={1} duration={2} />
      <Text id="c2" text="Ninety-two degrees is right." start={3} duration={2} />
      <Text id="c3" text="${last}" start={5} duration={2} />
    </Track>
  </Composition>`,
    );
  const find = async (q: string) =>
    ((await p.run('search', { q, kind: 'said', composition: undefined })) as { ref: string; title: string }[]).filter((h) => h.ref.startsWith('composition:'));
  fs.writeFileSync(path.join(p.dir, 'compositions', 'film.tsx'), film('Pour it slowly.'));
  const [hit, ...more] = await find('ninety-two');
  assert.equal(more.length, 0);
  assert.match(hit!.ref, /^composition:film\/captions@3(\.0)?-5(\.0)?$/, 'named by the composition, its track and the seconds on its clock');
  assert.deepEqual((hit as unknown as { moment: unknown }).moment, { from: 'caption', file: 'film', start: 3, end: 5 }, 'opened in its composition then');
  const open = (await p.run('lookup', { ref: hit!.ref })) as { detail: { said: string; before?: string; after?: string } };
  assert.match(open.detail.before!, /Boil/);
  assert.match(open.detail.after!, /Pour/);
  // written again, it is searched as it is now; half written, it is passed over and search still answers
  fs.writeFileSync(path.join(p.dir, 'compositions', 'film.tsx'), film('Let it drip.'));
  fs.utimesSync(path.join(p.dir, 'compositions', 'film.tsx'), new Date(), new Date(Date.now() + 5000));
  assert.deepEqual([(await find('pour')).length, (await find('drip')).length], [0, 1]);
  fs.writeFileSync(path.join(p.dir, 'compositions', 'other.tsx'), 'export default (<Composition id="other"');
  assert.equal((await find('drip')).length, 1);
});

const captionHits = async (p: ReturnType<typeof transcribed>, q: string) =>
  ((await p.run('search', { q, kind: 'said', composition: undefined })) as { ref: string; title: string }[]).filter((h) => h.ref.startsWith('composition:'));

test('two people speaking at once are two moments, each opened on its own track', async () => {
  const p = transcribed();
  fs.writeFileSync(
    path.join(p.dir, 'compositions', 'film.tsx'),
    FILM(TAKE).replace(
      '</Composition>',
      `  <Track id="anna">
      <Text id="a0" text="Anna begins." start={0} duration={1} />
      <Text id="a1" text="Anna speaks long" start={1} duration={6} />
    </Track>
    <Track id="ben">
      <Text id="b1" text="Ben interrupts" start={3} duration={2} />
      <Text id="b2" text="Ben again" start={6} duration={1} />
    </Track>
    <Track id="cara">
      <Text id="c1" text="Cara at the same time" start={3} duration={2} />
    </Track>
  </Composition>`,
    ),
  );
  const [ben] = await captionHits(p, 'interrupts');
  const [cara] = await captionHits(p, 'same time');
  assert.notEqual(ben!.ref, cara!.ref, 'the same seconds on another track are another moment');
  const open = async (ref: string) => ((await p.run('lookup', { ref })) as { detail: { said: string; before?: string; after?: string } }).detail;
  const b = await open(ben!.ref);
  assert.equal(b.said, 'Ben interrupts');
  assert.equal(b.before, undefined, 'nothing before it on its own track');
  assert.equal(b.after, 'Ben again');
  assert.equal((await open(cara!.ref)).said, 'Cara at the same time');
});

test('a caption in a group inside a group is at the seconds both groups put it', async () => {
  const p = transcribed();
  fs.writeFileSync(
    path.join(p.dir, 'compositions', 'film.tsx'),
    `export default (
  <Composition id="film" width={640} height={360} fps={30} duration={20}>
    <Group id="outer" start={5} duration={10}>
      <Group id="lines" start={1} duration={8}>
        <Text id="l1" text="Nested words here" start={2} duration={2} />
      </Group>
    </Group>
  </Composition>
);
`,
  );
  const [hit] = await captionHits(p, 'nested');
  assert.match(hit!.ref, /^composition:film\/outer\/lines@8(\.0)?-10(\.0)?$/, 'outer 5 + lines 1 + its own 2');
  const out = (await p.run('export_captions', { track: 'outer/lines', format: 'vtt' })) as { out: string };
  assert.match(fs.readFileSync(path.join(p.dir, out.out), 'utf8'), /00:00:08\.000 --> 00:00:10\.000/, 'export_captions puts it there too');
});

test('a clip whose time is an expression leaves search answering; export_captions of its track still refuses', async () => {
  const p = transcribed();
  const write = (captions: string, other = '') =>
    fs.writeFileSync(
      path.join(p.dir, 'compositions', 'film.tsx'),
      FILM(TAKE + other).replace('</Composition>', `  <Track id="captions">\n      ${captions}\n    </Track>\n  </Composition>`),
    );
  const said = '<Text id="c1" text="Ninety degrees now." start={0} duration={2} />';
  // on the captions' own track: that text is left out, the rest is found
  write(`${said}\n      <Text id="c2" text="Worked out later." start={2 * 3} duration={2} />`);
  assert.equal((await captionHits(p, 'ninety')).length, 1);
  assert.equal((await captionHits(p, 'worked out')).length, 0);
  assert.ok(Array.isArray(await p.run('search', { q: 'ninety', composition: undefined })), 'a search of every kind answers too');
  await assert.rejects(p.run('export_captions', { track: 'captions' }), /c2.*not a number/);
  // on another track
  write(said, '\n      <Audio id="late" src="media/coffee.webm" start={2 * 3} duration={1} />');
  fs.utimesSync(path.join(p.dir, 'compositions', 'film.tsx'), new Date(), new Date(Date.now() + 5000));
  assert.equal((await captionHits(p, 'ninety')).length, 1);
});

test("a file written again with the same lines keeps its stamp, so search's index does not take it again", async () => {
  const p = transcribed();
  p.write(SAID);
  const { saidSources } = await import('../ops/search-said.ts');
  const before = saidSources(p.dir).map((s) => s.stamp);
  // as the web version does on every visit: the same bytes, written again later
  const f = path.join(p.dir, transcriptPath(p.id));
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(f, later, later);
  assert.deepEqual(
    saidSources(p.dir).map((s) => s.stamp),
    before,
  );
  p.write([...SAID, '闷蒸三十秒。']);
  fs.utimesSync(f, new Date(Date.now() + 120_000), new Date(Date.now() + 120_000));
  assert.notDeepEqual(
    saidSources(p.dir).map((s) => s.stamp),
    before,
  );
});
