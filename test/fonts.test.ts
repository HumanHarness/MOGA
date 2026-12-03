// The fonts installed on this machine, as the system lists them: one family each, hidden faces left out, in order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familiesOf } from '../ops/fonts.ts';

test('a fontconfig list gives each family once, by its first name, hidden faces left out, sorted', () => {
  const text =
    'Inter Display,Inter Display Thin\nInter\nInter Display,Inter Display Medium\n.SF NS Rounded\nNoto Sans CJK JP,Noto Sans CJK JP Bold\r\n\nDejaVu Sans\n';
  assert.deepEqual(familiesOf(text), ['DejaVu Sans', 'Inter', 'Inter Display', 'Noto Sans CJK JP']);
});
