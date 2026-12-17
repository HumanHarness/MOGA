// Model-checks formal/note-files with TLC (formal/tlc.mjs): a folder copied into media/ (ops/registry/import-folder.ts),
// with each protection on and off.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'FolderImport', {
  FolderImport: 'pass',
  FolderBefore: 'NoHalfCopySeen violated',
  ListsPart: 'NoHalfCopySeen violated',
  RemoveFirst: 'IdsResolve violated',
});
