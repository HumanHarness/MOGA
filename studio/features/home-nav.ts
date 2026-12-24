// Where the Home is: its sidebar picks what the main pane lists, as a file browser's does.
// 首页 (what is going on and the projects opened lately), 最近 (every project, last opened first), 素材市场, each
// indexed folder (the folders a person keeps projects in: indexed_folders), 其他位置 (projects opened from anywhere
// else), 我的云端, 云端成品 (the videos renders sent to the cloud) and each organization's space. The words typed in the sidebar's search list what matches whatever is
// picked. Each window keeps its own (a window, and later a tab, is a Home of its own).
import { batch, signal } from 'nsh';
import { rpc, WEB } from '../api';
import { here, perScope, scoped } from '../scope';
import { readHome, visitHome, type MarketRoute } from '../../core/home-link.ts';
import { account } from './account';

export type HomeView = 'home' | 'recent' | 'market' | 'elsewhere' | 'cloud' | 'renders' | `folder:${string}` | `org:${string}`;

/** What the main pane shows. */
export const homeView = scoped<HomeView>('home');
/** The words typed in the sidebar's search. */
export const homeQuery = scoped('');
// Navigation is an event. Keep the destination until the pane mounts, then
// deliver history changes directly to that window's current pane.
export const marketRoute = perScope(() => {
  let current: MarketRoute = { filter: 'all' };
  let receive: ((route: MarketRoute) => void) | undefined;
  return {
    get: () => current,
    set(route: MarketRoute) {
      current = route;
      receive?.(route);
    },
    listen(fn: (route: MarketRoute) => void) {
      receive = fn;
      fn(current);
      return () => {
        if (receive === fn) receive = undefined;
      };
    },
  };
});
export const homePage = () => (WEB && here().win === 'main' ? globalThis.top : null);

export function restoreHome() {
  const page = homePage();
  const route = page && readHome(page.location.href);
  if (!route) return;
  batch(() => {
    homeQuery.set('');
    if (typeof route !== 'string') marketRoute().set(route);
    homeView.set(typeof route === 'string' ? route : 'market');
  });
}

export function chooseHome(view: HomeView) {
  const page = homePage();
  if (page) {
    const route =
      view === 'market' ? { filter: 'all' as const } : view === 'recent' || view === 'cloud' || view === 'renders' || view === 'elsewhere' ? view : 'home';
    visitHome(page, route);
    homeQuery.set('');
    if (typeof route !== 'string') marketRoute().set(route);
  }
  homeView.set(view);
}

/** The folders this person keeps projects in, as indexed_folders says (one list for every window: they share the server). */
export const indexed = signal<string[]>([]);
export const loadIndexed = () =>
  rpc('indexed_folders', {}).then(
    (l) => indexed.set(l),
    () => {},
  );

/** A folder's last part, as the sidebar names it. */
export const folderName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;

/** The indexed folder a view lists, if it lists one. */
export const viewFolder = (v: HomeView) => (v.startsWith('folder:') ? v.slice(7) : null);
/** The organization a view lists, if it lists one. */
export const viewOrg = (v: HomeView) => (v.startsWith('org:') ? v.slice(4) : null);

/** Whether a cloud project is in one's own space: the Hub names it by one's account id (older ones by none), an
 * organization's by the organization's id. */
export const ownSpace = (space: string | undefined) => !space || space === account()?.id;
