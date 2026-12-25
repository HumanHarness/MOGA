import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpProject } from './helpers.ts';
import { mixedTasks, queryTask } from '../scripts/bench-tobs.ts';
import { readComposition, type Read } from '../scripts/bench-tsx.ts';

test('the Tobs checks require complete edits, untouched neighbours and exact JSON for a read-only query', async (t) => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  await registry.run('convert_project', {}, createContext(dir));
  const base: Record<string, Read> = { teaser: await readComposition(dir, 'teaser'), 'teaser-slash': await readComposition(dir, 'teaser-slash') };
  assert.equal(queryTask.done(base, base, '[24,-0.4]'), true);
  for (const reply of [undefined, 'Checking…\n[24,-0.4]', '```json\n[24,-0.4]\n```', '[-0.4,24]']) assert.notEqual(queryTask.done(base, base, reply), true);
  for (const task of mixedTasks) {
    const edited = structuredClone(base);
    const attrs = (id: string) => edited[task.open]!.all.find((e) => e.id === id)!.el.attrs;
    assert.notEqual(task.done(edited, base), true);
    if (task.open === 'teaser') {
      Object.assign(attrs('ask'), { size: '{80}', unitY: attrs('ask').unitY!.replace('value: 24', 'value: 36') });
      Object.assign(attrs('cta'), { h: '{108}', y: '{632}' });
      attrs('logo').size = '{148}';
      assert.notEqual(task.done(edited, base), true);
      attrs('url').y = '{82}';
    } else {
      Object.assign(attrs('headline'), { size: '{104}', y: '{484}', unitY: attrs('headline').unitY!.replace('value: 24', 'value: 30') });
      attrs('sub').y = '{604}';
      assert.notEqual(task.done(edited, base), true);
      attrs('sub').unitBlur = attrs('sub').unitBlur!.replace('value: 12', 'value: 8');
    }
    assert.equal(task.done(edited, base), true);
    assert.notEqual(queryTask.done(edited, base, '[24,-0.4]'), true);
    const title = attrs(task.open === 'teaser' ? 'ask' : 'headline');
    const keys = title.unitY!;
    title.unitY = keys.replace('value: 0', 'value: 1');
    assert.notEqual(task.done(edited, base), true);
    title.unitY = keys.replace('{video.motion.ease.char}', 'linear');
    assert.notEqual(task.done(edited, base), true);
    title.unitY = keys;
    title.x = '{812}';
    assert.notEqual(task.done(edited, base), true);
    title.x = '{960}';
    assert.equal(task.done(edited, base), true);
    const other = task.reads.find((name) => name !== task.open)!;
    edited[other]!.tree.root[0]!.attrs.fps = '{25}';
    assert.notEqual(task.done(edited, base), true);
  }
});
