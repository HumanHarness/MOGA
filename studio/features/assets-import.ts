// The library's side of bringing files in (the import module, imports.tsx, moves the bytes): the lately-brought-in rows
// shown first, and linking a codebase folder. Split from assets.tsx.
import { op } from '../api';
import { untracked } from 'nsh';
import { info, loadProject, tell, tellError } from '../store';
import { t as tr } from 'nsh/i18n';
import { here, scopeEffect, scoped } from '../scope';
import { browse, fresh } from './assets-library';
import { importLater, onImported, type Later } from './imports';

/** What came in shows first in the library, marked new; the project's summary is read again too (an imported
 * composition's tab is named by its title, as its row is). Told by the import module once a batch is in. */
onImported(async (got) => {
  const w = here();
  fresh.set([...got, ...fresh().filter((x) => !got.some((g) => g.path === x.path))].slice(0, 20));
  await loadProject();
  await w.run(browse);
});
/** A project opened from the web (a sample, a public project) opens before its large media are in: they come now, each
 * a placeholder with its bar in the library and the rail's ring counting them all. Once per project in each window. */
const bringing = new Set<string>();
scopeEffect(() => {
  const i = info();
  if (i?.later) untracked(() => void bringLater(i.id));
});
async function bringLater(id: string) {
  const w = here();
  const key = `${w.key}:${id}`;
  if (bringing.has(key)) return;
  bringing.add(key);
  try {
    await importLater(await op<Later[]>('fetch_media', { list: true }));
  } catch {
    // listed again the next time the project is read
  } finally {
    bringing.delete(key);
  }
}
/** The product's source, a folder linked where it is (never copied) or a Git repository cloned: @ then reaches its
 * files and folders, its components and design tokens.
 * A folder dropped on the library is linked the same way. */
export const linking = scoped(false);
export const codePath = scoped('');
export async function linkCodebase() {
  const p = codePath().trim();
  if (!p) return;
  const at = here();
  try {
    // a repository is cloned, a folder linked where it is; any other web address is a site to take the look from
    const repo =
      /^(ssh:\/\/|git@)/.test(p) ||
      /^https?:\/\/(www\.)?(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/]+\/[^/]+/.test(p) ||
      /^https?:\/\/.+\.git\/?$/.test(p);
    if (/^https?:\/\//.test(p) && !repo) {
      tell(tr('library.site_opening', { url: p }));
      const w = await op<{ name: string; title: string }>('add_site', { url: p });
      at.run(() => tell(tr('library.site_added', { title: w.title || w.name, name: w.name })));
    } else {
      if (repo) tell(tr('library.cloning', { url: p }));
      const c = await op<{ name: string; files: number }>('link_codebase', repo ? { url: p } : { path: p });
      at.run(() => tell(tr('library.codebase_linked', { name: c.name, n: c.files })));
    }
    at.run(() => {
      linking.set(false);
      codePath.set('');
    });
  } catch (e) {
    at.run(() => tellError((e as Error).message, e));
  }
  await at.run(browse);
}
