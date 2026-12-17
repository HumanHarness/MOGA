// The library's side of bringing files in (the import module, imports.tsx, moves the bytes): the lately-brought-in rows
// shown first, and linking a codebase folder. Split from assets.tsx.
import { rpc, stillInProject, WEB } from '../api';
import { loadProject, tell, tellError } from '../store';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { browse, rememberImported } from './assets-library';
import { notifyColour } from './media-colour';
import { onImported } from './imports';
// the media a project opened from the web still lacks come in through media-state.ts
import './media-state';
import { errorWords } from './error-words';

/** What came in shows first in the library, marked new; the project's summary is read again too (an imported
 * composition's tab is named by its title, as its row is). Told by the import module once a batch is in. */
onImported(async (got) => {
  const w = here();
  const current = stillInProject(w);
  rememberImported(got);
  await loadProject();
  if (current()) await w.run(browse);
  if (current()) w.run(() => notifyColour(got));
});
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
    // cloning runs git, which a tab cannot (agent/web-note.ts DESKTOP_ONLY_INPUTS)
    if (repo && WEB) throw new Error(tr('web.repo_desktop_only'));
    if (/^https?:\/\//.test(p) && !repo) {
      tell(tr('library.site_opening', { url: p }));
      const w = await rpc('add_site', { url: p }, at);
      at.run(() => tell(tr('library.site_added', { title: w.title || w.name, name: w.name })));
    } else {
      if (repo) tell(tr('library.cloning', { url: p }));
      const c = await rpc('link_codebase', repo ? { url: p } : { path: p }, at);
      at.run(() => tell(tr('library.codebase_linked', { name: c.name, n: c.files })));
    }
    at.run(() => {
      linking.set(false);
      codePath.set('');
    });
  } catch (e) {
    at.run(() => tellError(errorWords(e), e));
  }
  await at.run(browse);
}
