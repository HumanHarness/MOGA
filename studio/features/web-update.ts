// A new web version, offered as a reload. The desktop app updates with NSH's updater (update.tsx); the web version is
// whatever the site serves, so a reload is all an update takes. A tab, and above all an installed web app (Add to Home
// Screen, Chrome's Install), can stay open for days without one: the system keeps it in memory and brings it back as
// it was. So the page asks the site which version it serves (/version.json, never cached) when it comes back to the
// front and every half hour, and when that is not the version it runs, the snack bar says so with 刷新, and stays
// until it is pressed (or another notice takes its place; the next check brings it back).
//
// web/vite.config.ts names the version: a hash of the built site, in the page (<meta name="moga-build">) and in
// /version.json. A development run has neither and never asks.
import { platform } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { notice, tell } from '../store';

const EVERY = 30 * 60 * 1000;
/** Coming back to the front checks again only after this long, so switching tabs back and forth asks once. */
const AGAIN = 60 * 1000;

type Page = {
  document?: {
    visibilityState: string;
    querySelector(s: string): { getAttribute(n: string): string | null } | null;
    addEventListener(e: string, f: () => void): void;
  };
  location?: { reload(): void };
  fetch?: typeof fetch;
  parent?: Page;
};

/** The page around the app: the app runs in a realm of its own (an iframe), the page (its <meta>, its visibility, its
 * address) is around it. */
function page(): Page {
  const self = globalThis as Page;
  try {
    return self.parent?.document ? self.parent : self;
  } catch {
    return self;
  }
}

/** The version this page runs, from its <meta name="moga-build">, or null (a development run, not the web). */
export function pageBuild(): string | null {
  if (platform.os !== 'web') return null;
  return page().document?.querySelector('meta[name="moga-build"]')?.getAttribute('content') || null;
}

/** The version the site serves now, or null when it cannot say (offline, a site without /version.json). */
export async function servedBuild(url = '/version.json', get: typeof fetch = fetch): Promise<string | null> {
  try {
    const r = await get(url, { cache: 'no-store' });
    if (!r.ok) return null;
    const b = ((await r.json()) as { build?: unknown }).build;
    return typeof b === 'string' && b ? b : null;
  } catch {
    return null;
  }
}

/** Whether the site serves another version than `running`: only a version it names counts, never a failed ask. */
export const isNewer = (running: string | null, served: string | null) => !!running && !!served && served !== running;

/** Called once from the app: on the web, checks for a new version as the page comes back and every half hour. */
export function watchForNewBuild() {
  const running = pageBuild();
  if (!running) return;
  const top = page();
  const reload = () => top.location?.reload();
  // asked by the page: the app's realm has an opaque origin, which the site would refuse
  const get = top.fetch ? top.fetch.bind(top) : fetch;
  let last = 0;
  let found = false;
  const check = async () => {
    last = Date.now();
    if (!found) found = isNewer(running, await servedBuild('/version.json', get));
    // shown again after another notice took its place
    if (found && notice()?.text !== tr('update.web_new')) tell(tr('update.web_new'), { label: tr('update.web_reload'), run: reload }, true);
  };
  setInterval(() => void check(), EVERY);
  top.document?.addEventListener('visibilitychange', () => {
    if (top.document?.visibilityState === 'visible' && Date.now() - last > AGAIN) void check();
  });
}
