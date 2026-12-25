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
import { pickSourceInBrowser } from './folder';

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
/** The product's source, a folder linked where it is (never copied): @ then reaches its files and folders, its
 * components and design tokens.
 * A folder dropped on the library is linked the same way. */
export const linking = scoped(false);
export const codePath = scoped('');
export async function linkCodebase() {
  const p = codePath().trim();
  if (p) await link(async () => ({ path: p }));
}
/** The library's 文件夹: the desktops take the folder's path; a browser asks for the folder itself, whose source is copied
 * into the project on this device (picked again, brought up to date). */
export const addFolder = () => (WEB ? link(pickSourceInBrowser) : linking.set(true));

async function link(ask: () => Promise<{ path: string } | { name: string; files: { path: string; data: string }[] } | null>) {
  const at = here();
  try {
    const from = await ask();
    if (!from) return;
    const c = await rpc('link_codebase', from, at);
    at.run(() => tell(tr('files' in from ? 'library.codebase_copied' : 'library.codebase_linked', { name: c.name, n: c.files })));
    at.run(() => {
      linking.set(false);
      codePath.set('');
    });
  } catch (e) {
    at.run(() => tellError(errorWords(e), e));
  }
  await at.run(browse);
}
