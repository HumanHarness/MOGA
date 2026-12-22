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
