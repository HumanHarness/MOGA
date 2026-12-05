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

(globalThis as { mogaBoot?: { step: typeof step; fail: typeof fail } }).mogaBoot = { step, fail };
step('download');

// a step that takes long says so, once a second, until the tile goes
const ticker = setInterval(() => {
  if (!log?.isConnected) return clearInterval(ticker);
  const s = Math.round((performance.now() - since) / 1000);
  if (!failed && s >= 8) wait!.textContent = say('web.boot.waiting', { s });
}, 1000);

// a script that did not load (its error does not bubble: caught on the way down), or an error thrown while one ran
addEventListener(
  'error',
  (e) => {
    const t = e.target;
    if (t instanceof HTMLScriptElement) fail(say('web.boot.not_loaded', { file: new URL(t.src, location.href).pathname }));
    else if (e instanceof ErrorEvent && e.message) fail(e.message.replace(/^Uncaught /, ''));
  },
  true,
);
addEventListener('unhandledrejection', (e) => {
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
