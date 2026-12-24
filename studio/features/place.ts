// Where a window is, as an address (core/place-link.ts, docs/decisions/hub.md#place-links): the web version keeps the
// project, the tab in front and the change looked at in its address bar, so a reload comes back to them instead of the
// start screen, and the address can be copied; a moga:// link, or a link an agent made with the `link` operation,
// opens the same place in the desktop app. A web page opened at a cloud project offers to open it in the desktop app
// when it came from a link, and carries on in the browser.
import { openUrl, signal, UrlScheme } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, projectId, WEB, type ProjectEntry } from '../api';
import { activeTab, info, launching, loadVersions, openTab, playhead, tell, tellError, versions } from '../store';
import { here } from '../scope';
import { DESKTOP_LINK, opensProject, parsePlace, placeHref, type Place } from '../../core/place-link.ts';
import { cloudProject } from './cloud-sync';
import { lookAt } from './history';
import { openCompare } from './review';
import { goTo, openLinkedCloud } from './projects';
import { openComparison } from './version-grid';
import { focusedMap } from './graph-focus';
import { openProperty } from './open-property';
import { RELEASES } from './download';
import { errorWords } from './error-words';
import { homeHref, readHome } from '../../core/home-link.ts';

/** The address this page was opened at: what it names is opened as the app starts (App.tsx start). */
export const incoming: Place = WEB ? parsePlace(UrlScheme.url() ?? (globalThis as unknown as { top?: { location: { href: string } } }).top?.location.href) : {};

/** The project this window is in, as an address names it: `projectId` is empty for the one the server (or the web's tab)
 * started with, which has an id all the same. */
export const localProject = () => projectId() || info()?.id;

/** Where this window is now: nothing on the start screen. */
export function placeNow(): Place {
  if (launching() !== false) return {};
  const local = localProject();
  if (!local) return {};
  const t = activeTab();
  const c = t?.compare;
  return {
    project: cloudProject() ?? undefined,
    local,
    tab:
      t?.kind === 'tsx' && !c?.grid && t.name.startsWith('compositions/')
        ? { kind: 'composition', name: t.name.slice('compositions/'.length).replace(/\.tsx$/, '') }
        : t && (t.kind === 'composition' || t.kind === 'asset' || t.kind === 'reference') && !c?.grid
          ? { kind: t.kind, name: t.name }
          : undefined,
    ...(t?.kind === 'tsx' && !c && focusedMap()?.path === t.name ? { element: focusedMap()!.element, attr: focusedMap()!.attr } : {}),
    ...(c?.grid?.every((s) => s.composition && s.id && s.id !== 'now')
      ? { compare: c.grid.map((s) => ({ composition: s.composition!, version: s.id, branch: s.branch })) }
      : {}),
    // a version against the one before it is named by the version alone, as an agent's link names it
    diff:
      c && !c.grid && !c.chat && c.to
        ? versions().some((v) => v.id === c.to && v.parent === c.from)
          ? { to: c.to }
          : { from: c.from || undefined, to: c.to }
        : undefined,
  };
}

const ready = signal(false);
/** The address bar follows the window from now on (the place it was opened at is open). */
export const addressReady = () => ready.set(true);
let last = '';
/** Puts where the first window is into the web page's address (launch.ts calls it as that changes). */
export function writeAddress(p: Place) {
  if (!WEB || !ready()) return;
  const now = globalThis.top?.location.href ?? UrlScheme.url();
  if (!now) return;
  const home = readHome(now);
  if (home && !opensProject(p)) return void (last = now);
  const href = placeHref(home && home !== 'home' ? homeHref(now, 'home') : now, p);
  if (href === last || href === now) return void (last = href);
  last = href;
  void UrlScheme.setUrl(href);
}

/** Opens what a place names in this window: its project (the copy on this computer, else the cloud project, signed in
 * first), then its tab, the change it looks at and its time. True once the project is open. */
export async function goToPlace(p: Place): Promise<boolean> {
  const w = here();
  if (!opensProject(p)) return false;
  const list = await rpc('list_projects', {}, w).catch(() => [] as ProjectEntry[]);
  const local = p.local && list.some((e) => e.id === p.local && !e.missing) ? p.local : '';
  try {
    if (local) {
      if (w.run(localProject) !== local) await w.run(() => goTo(local));
      w.run(() => launching.set(false));
    } else if (p.project) {
      if (!(await w.run(() => openLinkedCloud(p.project!)))) return false;
      w.run(() => launching.set(false));
    } else {
      w.run(() => tellError(tr('place.not_here')));
      return false;
    }
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
    return false;
  }
  await w.run(() => showPlace(p));
  return true;
}

/** The tab, change and time a place names, in the project open now. */
export async function showPlace(p: Place) {
  const w = here();
  const names = w.run(() => info());
  if (p.compare) {
    w.run(() => openComparison(p.compare!, p.t));
    return;
  }
  if (p.tab) {
    const there =
      p.tab.kind === 'composition'
        ? names?.compositions.some((c) => c.name === p.tab!.name)
        : p.tab.kind === 'asset'
          ? names?.assets.includes(p.tab.name)
          : true;
    const comp = p.tab.kind === 'composition' && names?.compositions.find((c) => c.name === p.tab!.name);
    if (comp && 'format' in comp && comp.format === 'tsx') {
      if (p.element && !p.diff) return w.run(() => openProperty(comp.name, p.element!, p.attr, p.t));
      w.run(() => openTab({ kind: 'tsx', name: 'compositions/' + comp.name + '.tsx' }));
    } else if (there) w.run(() => openTab({ kind: p.tab!.kind, name: p.tab!.name }));
    else w.run(() => tell(tr('place.tab_gone', { name: p.tab!.name })));
  }
  if (p.diff) {
    const d = p.diff;
    if (d.from)
      w.run(() =>
        openCompare({ at: p.t, from: d.from!, to: d.to, title: tr('place.diff_title'), composition: p.tab?.kind === 'composition' ? p.tab.name : undefined }),
      );
    else {
      await w.run(loadVersions);
      const c = w.run(() => versions().find((v) => v.id === d.to));
      if (c?.parent) w.run(() => lookAt(c, p.t));
      else w.run(() => tell(tr('place.version_gone')));
    }
  }
  if (p.t !== undefined) w.run(() => playhead.set(p.t!));
}

/** On the web, opened at a cloud project from a link (not a reload): offers to open the same place in the desktop app,
 * while the page carries on with it. */
export function offerDesktop(p: Place) {
  if (!WEB || !p.project) return;
  const w = here();
  tell(tr('place.open_desktop'), { label: tr('place.open_desktop_action'), run: () => void w.run(() => openInDesktop(placeNow().local ? placeNow() : p)) });
}

/** Opens a place in the desktop app (moga://); where nothing opens it, offers the app's download. */
export async function openInDesktop(p: Place) {
  const w = here();
  const opened = await openUrl(placeHref(DESKTOP_LINK, p)).then(
    (r) => r.opened,
    () => false,
  );
  if (!opened) w.run(() => tell(tr('place.no_desktop'), { label: tr('place.get_desktop'), run: () => void openUrl(RELEASES).catch(() => {}) }));
}

/** The desktop app: every moga:// link the system hands it (the one that launched it too) opens its place here. */
export function followLinks() {
  if (WEB) return;
  const w = here();
  UrlScheme.on('open', (e: { url: string }) => {
    const p = parsePlace(e.url);
    if (!p.local && !p.project) return;
    const window = w.closed ? here() : w;
    void window.run(() => goToPlace(p));
  });
}
