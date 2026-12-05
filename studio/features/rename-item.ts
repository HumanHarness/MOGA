// Renaming a composition, an asset or a project component from a menu (a library row, a preview tab): asks for the new
// name, then `rename` renames it with every use of it (what nests it, shows it or draws it, its folder, its feedback).
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { refresh, tell, tellError } from '../store';
import { askName } from '../ui/ask';
import { here } from '../scope';
import { browse } from './assets-library';

/** What `rename` renames. */
export const RENAMED = new Set(['composition', 'asset', 'component']);

/** Asks for a new name for `name` (shown as `title`) and renames it everywhere it is used. */
export async function renameItem(kind: string, name: string, title = name) {
  const to = await askName({ title: tr('menu.library.rename_ask', { name: title }), body: tr('menu.library.rename_body'), name, action: tr('menu.rename') });
  if (!to) return;
  const w = here();
  try {
    await op('rename', { kind, from: name, to });
    w.run(() => tell(tr('menu.library.renamed', { name: to })));
  } catch (e) {
    w.run(() => tellError((e as Error).message, e));
  }
  await w.run(refresh);
  await w.run(browse);
}
