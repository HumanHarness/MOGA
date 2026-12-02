// Projects (FR1): every project open is a window of its own. The projects themselves are listed on the start screen
// (全部工程 at the top of the rail); this module moves a window to one, and keeps what a whole project does: go out as
// one .moga file (saved beside the renders on the desktop, downloaded on the web), come in from one as a new project,
// or be copied into the first folder indexed in Settings. The library's 导出 and the start screen offer them.
import { Picker as Files } from 'nsh';
import { op, WEB, type ProjectEntry } from '../api';
import { base64 } from '../file-url';
import { download, reveal } from './export';
import { switchProject, tell } from '../store';
import { loadPlugins } from './plugins';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';
import { moved, openProject, windowOf } from '../windows';

/** Moves this window to a project (its start screen does): its tabs, conversation and library are that project's. */
export async function goTo(id: string) {
  const w = here();
  // a project open in another window is not opened twice: that window comes forward, and this one stays as it was
  const other = windowOf(id);
  if (other && other !== w) return void (await openProject(id));
  await switchProject(id);
  moved();
  await w.run(loadPlugins);
}

/** Copies this project into the first folder indexed in Settings. */
export async function exportProject() {
  const w = here();
  try {
    const e = await op<ProjectEntry>('export_project', {});
    w.run(() => tell(tr('projects.exported', { dir: e.dir })));
  } catch (e) {
    w.run(() =>
      tell((e as Error).message === 'say where to (to), or add a folder to index in Settings first' ? tr('projects.add_folder_first') : (e as Error).message),
    );
  }
}

/** This project as one .moga file: beside the renders on the desktop, downloaded on the web. */
export async function packProject() {
  const w = here();
  try {
    const r = await op<{ file: string }>('pack_project', {});
    const name = r.file.split(/[\\/]/).pop()!;
    if (WEB) {
      await w.run(() => download(r.file, name));
      w.run(() => tell(tr('projects.packed_web', { file: name })));
    } else w.run(() => tell(tr('projects.packed', { file: name }), { label: tr('export.show'), run: () => void reveal(r.file) }));
  } catch (e) {
    w.run(() => tell((e as Error).message));
  }
}

/** A .moga file picked from the computer opens as a new project, in a window of its own (on the web, in this one).
 * True once it has. */
export async function openPackFile(): Promise<boolean> {
  const w = here();
  const [f] = await Files.pickFiles({ filters: [{ name: tr('projects.pack_filter'), extensions: ['moga', 'zip'] }] });
  if (!f) return false;
  if (!f.file) return w.run(() => (tell(tr('projects.pack_too_large', { name: f.name })), false));
  try {
    const data = base64(new Uint8Array(await f.file.arrayBuffer()));
    const p = await op<ProjectEntry>('open_pack', { data }, w);
    const s = await openProject(p.id);
    s.run(() => tell(tr('projects.pack_opened', { name: p.name })));
    return true;
  } catch (e) {
    w.run(() => tell((e as Error).message));
    return false;
  }
}
