import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Example } from '../core/library.ts';
import { formatFile } from '../core/sync-patch.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { edit, file, member, ready, until } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

// Both changes leave from the same revision. Compare the room with the authors' intended
// contributions before checking the two existing copies and a newcomer against that room.
for (const scenario of [
  'first translations',
  'more translations',
  'two notes',
  'first tags',
  'more tags',
  'first replies',
  'more replies',
  'tag and reply',
  'different attributes',
  'same attribute',
  'undo',
  'redo',
]) {
  for (const reverse of [false, true]) {
    test(`concurrent ${scenario}, ${reverse ? 'B' : 'A'} reaches the room first`, async (t) => {
      const room = memoryRoom('owner', undefined, 'org_team');
      const a = member(t, room, 'A', true);
      await ready(room, [a], 1);
      const composition = 'main';
      const note = { composition, t: 1 };
      let id = '';
      if (/tags|repl/.test(scenario)) {
        id = ((await a.run('add_note', { ...note, text: 'Base' })) as { id: string }).id;
        await ready(room, [a], 2);
        if (scenario === 'more tags') await a.run('tag_note', { composition, id, tag: 'Old' });
        if (scenario === 'more replies') await a.run('reply_note', { composition, id, text: 'Old' });
        if (scenario.startsWith('more')) await ready(room, [a], 3);
      }
      if (scenario === 'more translations') {
        await a.run('put_strings', { lang: 'en', strings: { 原文: 'Original' } });
        await ready(room, [a], 2);
      }
      const b = member(t, room, 'B');
      const people = [a, b];
      await ready(room, people, room.saved.rev);
      const reversal = scenario === 'undo' || scenario === 'redo';
      if (reversal) {
        await edit(a, 100);
        await ready(room, people, 2);
        if (scenario === 'redo') {
          await a.run('undo');
          await ready(room, people, 3);
        }
      }
      const rev = room.saved.rev;
      for (const m of people) m.hold(true);
      await Promise.all(
        people.map((m) => {
          const text = m.name;
          if (scenario.endsWith('translations')) return m.run('put_strings', { lang: 'en', strings: { [m === a ? '左' : '右']: text } });
          if (scenario === 'two notes') return m.run('add_note', { ...note, text });
          if (scenario.endsWith('tags') || (scenario === 'tag and reply' && m === a)) return m.run('tag_note', { composition, id, tag: text });
          if (id) return m.run('reply_note', { composition, id, text });
          if (reversal && m === a) return m.run(scenario);
          if (scenario === 'different attributes' && m === b)
            return m.run('set_tsx_attrs', { path: file, sets: [{ element: 'bar', attr: 'y', value: '{400}' }] });
          return edit(m, m === a ? 300 : 400);
        }),
      );
      await until(people, () => people.every((m) => m.up.length === 1));
      const order = reverse ? [b, a] : [a, b];
      for (const m of order) m.up.shift()!();
      for (const m of people) m.hold(false);
      await ready(room, people, rev + 2);
      assert.deepEqual(
        room.applied.slice(rev).map((x) => x.from?.device.id),
        order.map((m) => m.name),
      );
      const cold = member(t, room, 'C');
      const all = [...people, cold];
      await ready(room, all, rev + 2);
      const files = room.saved.files;
      const notes = Object.keys(files).filter((f) => f.startsWith('library/examples/') && f.endsWith('.json'));
      const read = (f: string) => formatFile(f, files[f]);
      for (const f of [file, ...notes, ...(scenario.endsWith('translations') ? ['locales/en.json'] : [])]) {
        for (const m of all) assert.equal(fs.readFileSync(path.join(m.dir, f), 'utf8'), read(f), m.name + ' ' + f);
      }
      if (scenario.endsWith('translations')) {
        assert.deepEqual(JSON.parse(read('locales/en.json')), { ...(scenario.startsWith('more') ? { 原文: 'Original' } : {}), 左: 'A', 右: 'B' });
      } else if (scenario === 'two notes') {
        assert.deepEqual(notes.map((f) => (JSON.parse(read(f)) as Example).note).sort(), ['A', 'B']);
      } else if (id) {
        const stored = JSON.parse(read('library/examples/' + id + '.json')) as Example;
        const old = scenario.startsWith('more') ? ['Old'] : [];
        const both = scenario === 'tag and reply';
        assert.deepEqual([...(stored.tags ?? [])].sort(), both ? ['A'] : scenario.endsWith('tags') ? ['A', 'B', ...old] : []);
        const replies = stored.thread ?? [];
        assert.deepEqual(
          replies.map((r) => r.text),
          both ? ['B'] : scenario.endsWith('replies') ? [...old, ...order.map((m) => m.name)] : [],
        );
        assert.equal(new Set(replies.map((r) => r.id)).size, replies.length);
      } else {
        const attrs = parseTsx(read(file)).root[0]!.children[0]!.children.find((el) => el.id === 'bar')!.attrs;
        assert.equal(attrs.x, scenario === 'different attributes' || (!reversal && reverse) ? '{300}' : '{400}');
        if (scenario === 'different attributes') assert.equal(attrs.y, '{400}');
      }
    });
  }
}
