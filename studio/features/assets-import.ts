// The library's side of bringing files in (the import module, imports.tsx, moves the bytes): the lately-brought-in rows
// shown first, and adding a folder: of footage, or of code. Split from assets.tsx.
import { rpc, SERVED, stillInProject, WEB } from '../api';
import { loadProject, tell, tellError } from '../store';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { browse, rememberImported } from './assets-library';
import { notifyColour } from './media-colour';
import { importFiles, onImported } from './imports';
// the media a project opened from the web still lacks come in through media-state.ts
import './media-state';
import { errorWords } from './error-words';
import { pickFolder, pickFootageInBrowser, pickSourceInBrowser } from './folder';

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
/** Where no system picker can be asked (Linux, a MOGA on another computer): a footage folder's path is typed instead. */
export const typingFootage = scoped(false);
/** The path typed, for either. */
export const codePath = scoped('');
/** The field's 添加: the folder typed, as what was asked for. */
export async function addTyped() {
  const p = codePath().trim();
  if (!p) return;
  if (!typingFootage()) return link(async () => ({ path: p }));
  typingFootage.set(false);
  codePath.set('');
  await importFiles([footageAt(p)]);
}
const footageAt = (path: string) => ({ name: path.split(/[\\/]/).pop() || path, path });

/** 引用代码文件夹: the desktops link the folder where it is; a browser copies its source into the project on this device
 * (picked again, brought up to date). */
export async function addCodeFolder() {
  if (WEB) return link(pickSourceInBrowser);
  const p = await pickFolder(tr('library.choose_code'));
  typingFootage.set(false);
  if (p === 'unavailable') linking.set(true);
  else if (p) await link(async () => ({ path: p }));
}
/** 添加素材文件夹: every video, picture and sound in it, filed in a library folder of its name. The desktops give the
 * folder's path, so its videos stay where they are; a page in a browser is only given the files. */
export async function addFootageFolder() {
  const w = here();
  try {
    if (WEB || SERVED) {
      const picked = await pickFootageInBrowser();
      if (picked) await w.run(() => importFiles(picked.files, { folder: picked.name }));
      return;
    }
    const p = await pickFolder(tr('library.choose_footage'));
    if (p === 'unavailable') w.run(() => (linking.set(false), typingFootage.set(true)));
    else if (p) await w.run(() => importFiles([footageAt(p)]));
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}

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
