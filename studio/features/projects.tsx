// Projects (FR1): every project open is a window of its own. The projects themselves are listed on the start screen
// (全部工程 at the top of the rail); this module moves a window to one, and keeps what a whole project does: go out as
// one .moga file (saved beside the renders on the desktop, downloaded on the web), come in from one as a new project,
// or be copied into the first folder indexed in Settings. The control bar's 工程 menu and the start screen offer them.
import { Picker as Files, Storage } from 'nsh';
import { op, WEB, type ProjectEntry } from '../api';
import { base64 } from '../file-url';
import { download, reveal } from './export';
import { switchProject, tell, tellError } from '../store';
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
      tellError(
        (e as Error).message === 'say where to (to), or add a folder to index in Settings first' ? tr('projects.add_folder_first') : (e as Error).message,
        e,
      ),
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
    w.run(() => tellError((e as Error).message, e));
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
    w.run(() => tellError((e as Error).message, e));
    return false;
  }
}

/** Where a link may open a project from (openLinked): trymoga.app and its subdomains, where the site's samples are, or
 * this page's own origin. A project carries code layers, so a link from anywhere else is not followed. */
export function linkedPack(href: string): string | null {
  const open = new URL(href).searchParams.get('open');
  if (!open) return null;
  let u: URL;
  try {
    u = new URL(open, href);
  } catch {
    return null;
  }
  const ours = u.origin === new URL(href).origin || (u.protocol === 'https:' && /(^|\.)trymoga\.app$/.test(u.hostname));
  return ours ? u.href : null;
}

/** A Hub package's components built (its live preview, GET /v1/stage/<hash>), by tag: this tab cannot bundle, so a
 * package opened from the Hub (the market's "Open in MOGA Studio") draws with these. None for any other link. */
async function hubBuilds(url: string): Promise<Record<string, string> | undefined> {
  const u = new URL(url);
  const hash = /^\/v1\/blobs\/(sha256-[0-9a-f]{64})$/.exec(u.pathname)?.[1];
  if (!hash) return undefined;
  try {
    const r = await fetch(`${u.origin}/v1/stage/${hash}`);
    if (!r.ok) return undefined;
    const s = (await r.json()) as { items: { tag: string; doc?: { components?: Record<string, { code: string }> } }[] };
    return Object.fromEntries(s.items.flatMap((i) => (i.doc?.components?.[i.tag] ? [[i.tag, i.doc.components[i.tag]!.code]] : [])));
  } catch {
    return undefined;
  }
}

/** The web build opened as app.trymoga.app/?open=<a .moga file, or a Hub package> (the site's samples and market do):
 * that project opens here (a package as a project of its own, with a composition per component), the first time as a
 * new project, after that the copy made then, with what the person changed in it. The link leaves the
 * address bar either way, so a reload stays on the project. True once it is open. */
export async function openLinked(): Promise<boolean> {
  if (!WEB) return false;
  // NSH runs the Studio in a frame of the page: the address is the page's
  const page = (globalThis.top ?? globalThis) as Window;
  const url = linkedPack(page.location.href);
  if (new URL(page.location.href).searchParams.has('open')) {
    const clean = new URL(page.location.href);
    clean.searchParams.delete('open');
    page.history.replaceState(page.history.state, '', clean.href);
  }
  if (!url) return false;
  const w = here();
  try {
    const key = `moga.linked:${url}`;
    const kept = await Storage.getItem(key).catch(() => null);
    const list = await op<ProjectEntry[]>('list_projects', {}, w);
    let id = kept && list.some((p) => p.id === kept && !p.missing) ? kept : '';
    if (!id) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(tr('projects.link_failed', { status: r.status }));
      const p = await op<ProjectEntry>('open_pack', { data: base64(new Uint8Array(await r.arrayBuffer())), url, builds: await hubBuilds(url) }, w);
      id = p.id;
      await Storage.setItem(key, id).catch(() => {});
    }
    await goTo(id);
    return true;
  } catch (e) {
    w.run(() => tellError((e as Error).message, e));
    return false;
  }
}
