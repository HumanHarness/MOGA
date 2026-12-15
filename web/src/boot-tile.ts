// The page's loading tile (vite.config.ts bootTile), inlined in the page before anything else runs. It plays the M3
// Expressive loading indicator while the browser fetches the Studio: the same shapes, pace and wall clock as the
// Studio's launch mark (studio/ui/indicator.ts, drawn by studio/ui/logo.tsx), so the launch takes over on the frame the
// tile was showing. Asked for less motion, the tile keeps the still soft-burst.
//
// Under it, the start says where it is (`mogaBoot.step`, called by boot.ts), how long a step has waited, and what
// stopped it: a script that did not load, an error thrown while one ran, or the Studio's own failure (#status), with
// Reload, and the start screen when a link opened the page. Each step is logged to the console with the time since the page opened.
import { indicatorNow } from '../../studio/ui/indicator.ts';
import { pickLanguage } from '../../studio/languages.ts';

export type BootStep = 'download' | 'worker' | 'project' | 'studio';

/** Set once the start has failed: the mark stops where it is, and the steps stop changing. */
let failed = false;

const path = document.querySelector<SVGPathElement>('#moga-boot path');
if (path && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const box = path.ownerSVGElement!.viewBox.baseVal;
  const size = Number(path.dataset.size);
  const o = (box.width - size) / 2;
  const draw = () => {
    if (!path.isConnected || failed) return;
    const { shape, angle } = indicatorNow();
    let d = '';
    for (let i = 0; i < shape.length; i += 2) d += `${i ? 'L' : 'M'}${(o + shape[i]! * size).toFixed(1)} ${(o + shape[i + 1]! * size).toFixed(1)}`;
    path.setAttribute('d', `${d}Z`);
    path.setAttribute('transform', `rotate(${angle.toFixed(2)} ${box.width / 2} ${box.height / 2})`);
    requestAnimationFrame(draw);
  };
  draw();
}

// the words (studio/locales/web.yml web.boot.*), in the language the Studio will show (web/src/words.ts picks the same)
const words = JSON.parse(document.getElementById('moga-boot-words')?.textContent || '{}') as Record<string, Record<string, string>>;
const chosen = () => {
  try {
    return (JSON.parse(localStorage.getItem('nsh:app.moga.studio:moga.settings') || '{}') as { ui?: string }).ui ?? null;
  } catch {
    return null;
  }
};
const lang = pickLanguage([chosen(), ...navigator.languages], Object.keys(words['web.boot.download'] ?? { en: '' }));
const say = (key: string, args: Record<string, string | number> = {}) =>
  (words[key]?.[lang] ?? words[key]?.en ?? key).replace(/%\{(\w+)\}/g, (m, k: string) => (k in args ? String(args[k]) : m));

const log = document.getElementById('moga-boot-log');
const line = document.getElementById('moga-boot-step');
const wait = document.getElementById('moga-boot-wait');
const reload = document.getElementById('moga-boot-reload');
const home = document.getElementById('moga-boot-home');
let since = performance.now();

function step(s: BootStep) {
  if (failed || !log?.isConnected) return;
  console.info(`[moga boot] ${s} +${Math.round(performance.now())} ms`);
  since = performance.now();
  line!.textContent = say(`web.boot.${s}`);
  wait!.textContent = '';
}

function fail(error: string) {
  console.error(`[moga boot] failed +${Math.round(performance.now())} ms: ${error}`);
  if (failed || !log?.isConnected) return;
  failed = true;
  log.dataset.failed = '';
  line!.textContent = say('web.boot.failed', { error });
  wait!.textContent = '';
  reload!.textContent = say('web.boot.reload');
  reload!.hidden = false;
  reload!.onclick = () => location.reload();
  // a link that opened something (app.trymoga.app/?open=, a project's address) can fail on every reload: the start
  // screen alone, at the app's own address, is always a way out
  if (home && (location.pathname !== '/' || location.search || location.hash)) {
    home.textContent = say('web.boot.home');
    home.hidden = false;
    home.onclick = () => location.replace(`${location.origin}/`);
  }
}

/** This browser cannot draw MOGA (no WebGPU adapter, web/src/boot.ts): the start stops and names the browsers that can.
 * Reloading does not change that, so no Reload. */
function noWebGpu() {
  console.error(`[moga boot] no WebGPU adapter +${Math.round(performance.now())} ms`);
  if (failed || !log?.isConnected) return;
  failed = true;
  log.dataset.failed = '';
  log.dataset.noWebgpu = '';
  line!.textContent = say('web.boot.no_webgpu');
  wait!.textContent = say('web.boot.browsers');
}

(globalThis as { mogaBoot?: { step: typeof step; fail: typeof fail; noWebGpu: typeof noWebGpu } }).mogaBoot = { step, fail, noWebGpu };
step('download');

// a step that takes long says so, once a second, until the tile goes
const ticker = setInterval(() => {
  if (!log?.isConnected) return clearInterval(ticker);
  const s = Math.round((performance.now() - since) / 1000);
  if (!failed && s >= 8) wait!.textContent = say('web.boot.waiting', { s });
}, 1000);

// For some seconds after a deploy, Cloudflare machines answer with different versions: the page can come from one and
// its scripts from another that lacks them (404). A script of this site that did not download is asked for again by
// loading the page again, a few times over about half a minute, before the start says it failed. The tries are counted
// in this tab's sessionStorage, and forgotten two minutes after the first (a later failure gets its own tries; a file
// that is missing for good fails after the last try, as before, and Reload then tries once more).
const RETRY_WAITS = [1000, 2000, 4000, 8000, 8000];
const RETRY_KEY = 'moga.boot.retries';
const RETRY_FORGET_MS = 2 * 60_000;
function retried(): number[] {
  try {
    const at = JSON.parse(sessionStorage.getItem(RETRY_KEY) || '[]') as number[];
    return at.length && Date.now() - at[0]! < RETRY_FORGET_MS ? at : [];
  } catch {
    return [];
  }
}
let retrying = false;
/** Loads the page again for a script of this site that did not download; false when the tries are used up. */
function retry(file: string): boolean {
  if (retrying) return true;
  if (failed || !log?.isConnected) return false;
  const at = retried();
  if (at.length >= RETRY_WAITS.length) return false;
  try {
    sessionStorage.setItem(RETRY_KEY, JSON.stringify([...at, Date.now()]));
  } catch {
    return false; // no storage: the tries could not be counted, and the page would reload for ever
  }
  retrying = true;
  console.warn(`[moga boot] ${file} did not download, loading the page again (try ${at.length + 1} of ${RETRY_WAITS.length})`);
  line!.textContent = say('web.boot.retrying', { file });
  wait!.textContent = '';
  setTimeout(() => location.reload(), RETRY_WAITS[at.length]);
  return true;
}
/** A script this site serves that did not download: its path, or null. */
function missing(e: Event | PromiseRejectionEvent): string | null {
  if (e.target instanceof HTMLScriptElement) {
    const u = new URL(e.target.src, location.href);
    return u.origin === location.origin ? u.pathname : null;
  }
  // a script imported while one ran: Chrome "Failed to fetch dynamically imported module: <url>", Firefox "error
  // loading dynamically imported module: <url>", Safari "Importing a module script failed."
  const r = (e as PromiseRejectionEvent).reason as { message?: string } | undefined;
  const m = /dynamically imported module:?\s*(\S+)|^Importing a module script failed/i.exec(String(r?.message ?? ''));
  if (!m) return null;
  if (!m[1]) return 'a script';
  try {
    const u = new URL(m[1], location.href);
    return u.origin === location.origin ? u.pathname : null;
  } catch {
    return null;
  }
}

// a script that did not load (its error does not bubble: caught on the way down), or an error thrown while one ran
addEventListener(
  'error',
  (e) => {
    const t = e.target;
    if (t instanceof HTMLScriptElement) {
      const file = missing(e);
      if (file && retry(file)) return;
      fail(
        say('web.boot.not_loaded', {
          file: new URL(t.src, location.href).pathname,
        }),
      );
    } else if (e instanceof ErrorEvent && e.message) fail(e.message.replace(/^Uncaught /, ''));
  },
  true,
);
addEventListener('unhandledrejection', (e) => {
  const file = missing(e);
  if (file && retry(file)) return;
  const r = e.reason as { message?: string } | undefined;
  fail(String(r?.message ?? r));
});
// the Studio's own loader writes its failure into #status, under the tile
const status = document.getElementById('status');
if (status)
  new MutationObserver(() => {
    const text = status.textContent?.trim();
    if (text) fail(text);
  }).observe(status, { childList: true, subtree: true, characterData: true });
