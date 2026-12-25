// What a tuned value can be set to: the fonts installed on this machine (each family once, hidden faces left out), and a
// composition's colours as it draws them (its scheme and theme pick each token's value).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familiesOf } from '../ops/fonts.ts';

test('a fontconfig list gives each family once, by its first name, hidden faces left out, sorted', () => {
  const text =
    'Inter Display,Inter Display Thin\nInter\nInter Display,Inter Display Medium\n.SF NS Rounded\nNoto Sans CJK JP,Noto Sans CJK JP Bold\r\n\nDejaVu Sans\n';
  assert.deepEqual(familiesOf(text), ['DejaVu Sans', 'Inter', 'Inter Display', 'Noto Sans CJK JP']);
});

// A composition's colours as it draws them: its scheme (seed, variant) and its theme pick each token's value.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';
import { patchJson } from './patch-json.ts';

test("a composition's tokens are in its scheme and theme", async () => {
  process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('new_composition', { name: 'night', theme: 'dark' });
  await patchJson(run, { name: 'night', patch: [{ op: 'add', path: '/meta/seed', value: 'forest-green' }] });
  const primary = async (input: Record<string, unknown>) =>
    ((await run('list_tokens', { type: 'color', ...input })) as { ref: string; value: string; dark: string }[]).find(
      (t) => t.ref === '{md.sys.color.primary}',
    )!;
  const plain = await primary({});
  const green = await primary({ seed: 'forest-green' });
  const night = await primary({ composition: 'night' });
  assert.notEqual(plain.value, green.value);
  assert.equal(night.value, green.dark);
});
