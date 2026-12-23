// Two devices that open one live-synced project of format 2.0 each move it to 3.0 (core/tsx-migrate.ts migrateTree3) and
// go on editing before they hear of each other. Whichever the room hears first, with edits of any texts between, the
// project ends moved once: every text has what the step writes, and both devices' edits. Seeded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAll, diffFiles, parseFile } from '../core/sync-patch.ts';
import { setAttr } from '../core/tsx-attr.ts';
import { migrateFrom } from '../core/tsx-migrate.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import '../ops/tsx-parse.ts';

const FILE = 'compositions/film.tsx';

test('two devices moving one 2.0 project at once end with it moved once, and with both their edits', () => {
  let s = 20261223;
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(from: readonly T[]) => from[Math.floor(r() * from.length)]!;
  let moved = 0;
  for (let round = 0; round < 300; round++) {
    const texts = Array.from({ length: 2 + Math.floor(r() * 5) }, (_, k) => {
      const look = [
        pick([`text="One line"`, `text={"Two\\nlines"}`]),
        pick(['', `align="left"`, `align="right"`, `align="center"`]),
        pick(['', '', `w={200}`]),
        pick(['', '', `anchorX={0}`]),
      ];
      const text = `<Text id="t${k}" ${look.join(' ')} x={160} y={40} />`;
      return pick([text, `<Group id="g${k}">${text}</Group>`]);
    });
    const src = `export default (\n  <Composition id="film" width={320} height={180} fps={30} duration={1}>\n${texts.join('\n')}\n  </Composition>\n);\n`;
    const read = () => ({ [FILE]: parseFile(FILE, src), 'moga.json': { name: 'film', format: '2.0' } });
    const step = migrateFrom(parseFile(FILE, src) as TsxTree, '2.0').tree;
    if (JSON.stringify(step) !== JSON.stringify(parseFile(FILE, src))) moved++;

    // each device: the step, then some edits, each its own attribute so none is the other's
    const edits = [0, 1].map((device) =>
      Array.from(
        { length: Math.floor(r() * 4) },
        () => [`t${Math.floor(r() * texts.length)}`, ['y', 'size'][device]!, `{${10 + Math.floor(r() * 90)}}`] as const,
      ),
    );
    const edited = (tree: TsxTree, device: number) =>
      edits[device]!.reduce((t, [id, attr, value]) => {
        const w = setAttr(t, id, attr, value);
        assert.ok(w.ok);
        return w.tree;
      }, tree);
    const sent = [0, 1].map((device) => diffFiles(read(), { [FILE]: edited(step, device), 'moga.json': { name: 'film', format: '3.0' } }));
    const want = { [FILE]: edited(edited(step, 0), 1), 'moga.json': { name: 'film', format: '3.0' } };
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const room = read();
      for (const device of order) applyAll(room, sent[device]!);
      // attributes have no order: compare them by name
      assert.deepEqual(room, want, `round ${round}, device ${order[0]} first\n${src}`);
    }
  }
  assert.ok(moved > 100, `only ${moved} of the projects had something to move`);
});
