// Projects (FR1): every project open is a window of its own. The projects themselves are listed on the start screen
// (全部工程 at the top of the rail); this module moves a window to one, and keeps what a whole project does: go out as
// one .moga file (saved in a chosen folder on the desktop, downloaded on the web), come in from one as a new project,
// or be copied into a project folder. The control bar's 工程 menu and the start screen offer them.
import { modulesOf, readBuilds } from '../../core/component-builds.ts';
import { Picker as Files, Storage, UrlScheme } from 'nsh';
import { rpc, projectId, WEB } from '../api';
import { parsePlace } from '../../core/place-link.ts';
import { toBase64 } from '../../core/base64.ts';
import { exportFile } from './export-files';
import { deliverExport, exportSuccess, fileName, writtenBytes } from './export-delivery';
import { exportDestination } from './folder';
import { pickToWrite, writeProjectFolder } from './picked-folder.ts';
import { launching, loadProject, switchProject, tell, tellError } from '../store';
import { finishSignIn, linkedCloud, openCloud, signInAway } from './cloud-link';
import { restoreHome } from './home-nav';
import { linkedShare, openShare } from './public-share';
import { loadAccount, requireSignIn } from './account';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { moved, openProject, windowOf } from '../windows';
import { errorWords } from './error-words';

/** Moves this window to a project (its start screen does): its tabs, conversation and library are that project's. */
export async function goTo(id: string) {
  const w = here();
  // a project open in another window is not opened twice: that window comes forward, and this one stays as it was
  const other = windowOf(id);
  if (other && other !== w) return void (await openProject(id));
  await switchProject(id);
  moved();
}

/** Copies this project into the chosen folder (the first indexed folder when no system picker is available). */
export async function exportProject() {
  const w = here();
  try {
    if (WEB) return await copyInBrowser();
    const dest = await exportDestination();
    if (!dest) return;
    const e = await rpc('export_project', dest, w);
    await w.run(() => deliverExport(e.dir));
  } catch (e) {
    w.run(() =>
      tellError((e as Error).message === 'say where to (to), or add a folder to index in Settings first' ? tr('projects.add_folder_first') : errorWords(e), e),
    );
  }
}

/** The same from a tab: the person picks the folder in the browser, and the project's files are written into it. */
async function copyInBrowser() {
  const w = here();
  const into = await pickToWrite();
  if (!into) return;
  const { file } = await rpc('pack_project', {}, w);
  const name = fileName(file).replace(/\.moga$/, '');
  const pack = new Uint8Array(await (await w.run(() => writtenBytes(file))).arrayBuffer());
  if (!(await writeProjectFolder(into, name, pack))) throw new Error(tr('projects.copy_exists', { name, dir: into.name }));
  w.run(() => exportSuccess.set({ text: tr('projects.copied_to', { name, dir: into.name }) }));
}

/** The Project menu and Exports panel write the same project package. */
export const packProject = () => exportFile('project');

/** A .moga file picked from the computer opens as a new project, in a window of its own (on the web, in this one).
 * True once it has. */
export async function openPackFile(): Promise<boolean> {
  const w = here();
  const [f] = await Files.pickFiles({ filters: [{ name: tr('projects.pack_filter'), extensions: ['moga', 'zip'] }] });
  if (!f) return false;
  if (!f.file) return w.run(() => (tell(tr('projects.pack_too_large', { name: f.name })), false));
  try {
    const data = toBase64(new Uint8Array(await f.file.arrayBuffer()));
    const p = await rpc('open_pack', { data }, w);
    const s = await openProject(p.id);
    s.run(() => tell(tr('projects.pack_opened', { name: p.name })));
    return true;
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
    return false;
  }
}

/** Where a link may open a project from (openLinked): trymoga.app and its subdomains, this page's configured Hub
 * origin (for UAT/staging builds), or this page's own origin. A project carries code layers, so a link from anywhere
 * else is not followed. */
export function linkedPack(href: string): string | null {
  const open = new URL(href).searchParams.get('open');
  if (!open) return null;
  let u: URL;
  try {
    u = new URL(open, href);
  } catch {
    return null;
  }
  const host = globalThis as { top?: { mogaHubUrl?: string }; mogaHubUrl?: string };
  let hubUrl = host.mogaHubUrl;
  try {
    hubUrl = host.top?.mogaHubUrl ?? hubUrl;
  } catch {
    // An embedded Studio cannot read a cross-origin parent.
  }
  const hubOrigin = URL.canParse(hubUrl ?? '') ? new URL(hubUrl!).origin : '';
  const ours =
    u.origin === new URL(href).origin || (!!hubOrigin && u.origin === hubOrigin) || (u.protocol === 'https:' && /(^|\.)trymoga\.app$/.test(u.hostname));
  return ours ? u.href : null;
}

/** A Hub package's components built (GET /v1/builds/<hash>), by tag: this tab cannot bundle, so a
 * package opened from the Hub (the market's "Open in MOGA Studio") draws with these. None for any other link. */
const isHubBlob = (url: string) => /^\/v1\/blobs\/sha256-[0-9a-f]{64}$/.test(new URL(url).pathname);
async function hubBuilds(url: string): Promise<Record<string, string> | undefined> {
  const u = new URL(url);
  const hash = /^\/v1\/blobs\/(sha256-[0-9a-f]{64})$/.exec(u.pathname)?.[1];
  if (!hash) return undefined;
  try {
    const r = await fetch(`${u.origin}/v1/builds/${hash}`);
    if (!r.ok) return undefined;
    return modulesOf(readBuilds(await r.json(), hash));
  } catch {
    return undefined;
  }
}

/** A project a link opens (app.trymoga.app/?open=, from the site's samples and market), while it comes: its name, then
 * its bytes as they download (total 0 while the size is not known), then setting it up. The snack bar shows it until
 * the project is open or it failed (an error notice says why). */
export type Opening = { name: string; phase: 'downloading' | 'opening'; done: number; total: number };
export const opening = scoped<Opening | null>(null);

/** The name a link gives its project (&name=, as the site's samples and market send it), else its file's name. */
export function linkedName(href: string, url: string): string {
  const given = new URL(href).searchParams.get('name')?.trim();
  if (given) return given.slice(0, 80);
  const file = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
  return /\.moga$/i.test(file) ? file.replace(/\.moga$/i, '') : '';
}

/** Reads a response a chunk at a time, telling how far it has got (total 0 when the server did not say). */
export async function readAll(r: Response, at: (done: number, total: number) => void): Promise<Uint8Array> {
  const total = Number(r.headers.get('content-length')) || 0;
  if (!r.body) {
    const b = new Uint8Array(await r.arrayBuffer());
    at(b.length, total);
    return b;
  }
  const parts: Uint8Array[] = [];
  let done = 0;
  const reader = r.body.getReader();
  at(0, total);
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    parts.push(value);
    done += value.length;
    // a compressed answer can say fewer bytes than come: the size then is not known after all
    at(done, done > total ? 0 : total);
  }
  const out = new Uint8Array(done);
  let o = 0;
  for (const p of parts) out.set(p, (o += p.length) - p.length);
  return out;
}

/** The web build opened as app.trymoga.app/?open=<a .moga file, or a Hub package> (the site's samples and market do):
 * that project opens here (a package as a project of its own, with a composition per component), the first time as a
 * new project, after that the copy made then, with what the person changed in it. The link leaves the
 * address bar either way, so a reload stays on the project. While it comes, the snack bar says so, with its bytes as
 * they download, so a person who arrived from the site sees why they are not in it yet. A project file opens as soon as
 * its documents are in: its large media come after it, each with its bar in the library (importLater). True once it
 * is open. */
export async function openLinked(): Promise<boolean> {
  if (!WEB) return false;
  const owner = here();
  // NSH runs the Studio in a frame of the page: the address is the page's
  const page = (globalThis.top ?? globalThis) as Window;
  // back from the sign-in page a cloud project's address sent the person to: signed in now, the address as it was
  let back: { back: string } | null = null;
  try {
    back = await finishSignIn(
      page.location.href,
      (k) => Storage.getItem(k),
      (k) => Storage.removeItem(k),
    );
  } catch (e) {
    tellError(tr('account.sign_in_failed', { error: errorWords(e) }), e);
  }
  if (back) {
    // through NSH, which keeps the page's address (features/place.ts reads it from there)
    await UrlScheme.setUrl(back.back);
    await loadAccount().catch(() => null);
    if (!owner.closed) owner.run(restoreHome);
  }
  const href = page.location.href;
  const cloud = linkedCloud(href);
  // a reload of a cloud project's address (features/place.ts keeps it there): the copy on this computer the address
  // names is open already
  if (cloud) return (!!projectId() && parsePlace(href).local === projectId()) || openLinkedCloud(cloud);
  // a public link (/s/<token>): what it shows now, view-only, no account needed; the address stays, so a reload or the
  // link sent on shows the latest again (public-share.tsx)
  const shared = linkedShare(href);
  if (shared) return openShared(shared);
  const url = linkedPack(href);
  if (new URL(href).searchParams.has('open')) {
    const clean = new URL(href);
    clean.searchParams.delete('open');
    clean.searchParams.delete('name');
    page.history.replaceState(page.history.state, '', clean.href);
  }
  if (!url) return false;
  const w = here();
  const name = linkedName(href, url);
  const show = (o: Opening | null) => w.run(() => opening.set(o));
  show({ name, phase: 'opening', done: 0, total: 0 });
  try {
    const key = `moga.linked:${url}`;
    const kept = await Storage.getItem(key).catch(() => null);
    const list = await rpc('list_projects', {}, w);
    let id = kept && list.some((p) => p.id === kept && !p.missing) ? kept : '';
    if (!id && !isHubBlob(url)) {
      // a project file: opened as soon as its documents are in; its video and sound come after it, in the library
      show({ name, phase: 'downloading', done: 0, total: 0 });
      id = (await rpc('open_pack', { url }, w)).id;
      await Storage.setItem(key, id).catch(() => {});
    }
    if (!id) {
      show({ name, phase: 'downloading', done: 0, total: 0 });
      const [r, builds] = await Promise.all([fetch(url), hubBuilds(url)]);
      if (!r.ok) throw new Error(tr('projects.link_failed', { status: r.status }));
      const bytes = await readAll(r, (done, total) => show({ name, phase: 'downloading', done, total }));
      show({ name, phase: 'opening', done: 0, total: 0 });
      const p = await rpc('open_pack', { data: toBase64(bytes), url, builds }, w);
      id = p.id;
      await Storage.setItem(key, id).catch(() => {});
    }
    await goTo(id);
    return true;
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
    return false;
  } finally {
    show(null);
  }
}

/** app.trymoga.app/?project=<cloud project> (cloud-link.ts), or a moga:// link naming one: signed in first if need be,
 * then opened, the snack bar saying so meanwhile. The address stays, so a reload comes back to it. True once it is
 * open. */
export async function openLinkedCloud(id: string): Promise<boolean> {
  const w = here();
  if (!(await loadAccount().catch(() => null))) {
    // the web version goes to the sign-in page, which brings it back to this address signed in (openLinked)
    if (WEB) {
      const page = (globalThis.top ?? globalThis) as Window;
      try {
        await signInAway(page, (k, v) => Storage.setItem(k, v));
        return false;
      } catch (e) {
        // the Hub not reached: the sign-in dialog, as before
        console.warn('signing in away failed', e);
      }
    }
    // the start screen stays, with the sign-in over it; signed in, the project opens from there
    requireSignIn(() => void w.run(() => openCloudNow(id).then((ok) => ok && w.run(() => launching.set(false)))));
    return false;
  }
  return openCloudNow(id);
}

/** Opens public link `token` view-only (share_open), the snack bar saying so meanwhile: again into the same folder, so
 * it shows the latest. True once it is open. */
export async function openShared(token: string): Promise<boolean> {
  const w = here();
  w.run(() => opening.set({ name: tr('public.opening'), phase: 'opening', done: 0, total: 0 }));
  try {
    const p = await openShare(token, w);
    await w.run(() => goTo(p.id));
    // the same project, its files new: read again
    await w.run(loadProject);
    return true;
  } catch (e) {
    w.run(() => tellError(tr('public.open_failed', { error: errorWords(e) }), e));
    return false;
  } finally {
    w.run(() => opening.set(null));
  }
}

async function openCloudNow(id: string): Promise<boolean> {
  const w = here();
  w.run(() => opening.set({ name: tr('cloud.link_opening'), phase: 'opening', done: 0, total: 0 }));
  try {
    const p = await openCloud(id, w);
    await w.run(() => goTo(p.id));
    return true;
  } catch (e) {
    w.run(() => tellError(tr('cloud.link_failed', { error: errorWords(e) }), e));
    return false;
  } finally {
    w.run(() => opening.set(null));
  }
}
