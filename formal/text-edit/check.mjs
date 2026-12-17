// Model-checks formal/text-edit/TextEdit.tla with TLC (formal/tlc.mjs): a text edited where it is drawn
// (studio/features/text-edit.tsx) while another composition comes to the front.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'TextEdit', {
  TextEdit: 'pass',
  // before #1801: the hidden field's blur wrote the words through editTsx into the composition now in front
  Before: 'OwnFile violated',
});
