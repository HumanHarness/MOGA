// The web Studio's first script (DP9). It starts MOGA in this page (the project, the registry, the HTTP surface of
// serve.ts behind the service worker), then starts the Studio: the NSH app packaged from studio/, unchanged, which
// talks to this origin as the desktop app talks to `moga serve`.
import { addSink, log, setSource } from '../../core/log.ts';
import { keepAlive } from './alive.ts';
import { steadyComposition } from './ime.ts';
import { quietMenu } from '../../runtime/quiet-menu.ts';
import { channel } from './rpc.ts';
import { stageHandlers } from './stage-host.ts';
import { mixHandlers } from './audio-mix.ts';
import { registerServiceWorker } from './sw-register.ts';
import { settingsText } from './words.ts';
import type { BootStep } from './boot-tile.ts';
import theme from '../../studio/theme.json';
import themes from '../../studio/themes.json';

/** The loading tile's progress line (src/boot-tile.ts, run before this script). */
const progress = (globalThis as { mogaBoot?: { step(s: BootStep): void; fail(error: string): void } }).mogaBoot;

type Ask = { moga: 'request'; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };

/** Where MOGA's engine runs: a worker of this tab, or (?engine=page, a browser without module workers) the page. */
const inWorker = new URLSearchParams(location.search).get('engine') !== 'page' && typeof Worker !== 'undefined';

async function run() {
  setSource('web');
  // the projects live in this site's storage: asked to be kept, the browser does not clear it when the disk runs short
  // (only the person can); what is kept within its share is budget.ts's part
  void navigator.storage?.persist?.().catch(() => false);
  if (inWorker) await startWorker();
  else await startInPage();
  navigator.serviceWorker.startMessages();
  // the Studio's requests must pass the service worker: on a first visit it takes over this page as it activates
  // (clients.claim); a hard reload (Shift+F5) loads the page past a worker already active, which never claims it on
  // its own, so the page asks it to
  if (!navigator.serviceWorker.controller) {
    progress?.step('worker');
    const claimed = new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
    (await navigator.serviceWorker.ready).active?.postMessage('claim');
    await claimed;
  }
  (globalThis as { mogaInPage?: boolean }).mogaInPage = true;
  // the web version is open to anyone: only a production build made with VITE_MOGA_BETA=1 asks for an invite code
  // (studio/features/beta.tsx); the released desktop app stays in the beta
  (globalThis as { mogaBeta?: boolean }).mogaBeta = import.meta.env.PROD && import.meta.env.VITE_MOGA_BETA === '1';
  hearStage();
  // the Studio's own start script, named by the packaged page
  progress?.step('studio');
  const nsh = document.querySelector<HTMLScriptElement>('script[data-nsh-start]')!.dataset.nshStart!;
  // against the page's base, not its address: a public link (/s/<token>) is the same page under another path
  await import(/* @vite-ignore */ new URL(nsh, document.baseURI).href);
  handOver();
  followGround();
  steadyComposition();
}

/** The stage is a web view, which NSH draws as a sandboxed frame with an origin of its own. The browser lets such a frame
 * start sound (the composition's music, runtime/sound.ts) only when the page grants it autoplay; without it the stage's
 * AudioContext never runs and every composition plays silent here, while the desktop app plays its sound. Each frame
 * gets the grant as it is made, before NSH loads anything into it. */
function hearStage() {
  const make = document.createElement.bind(document) as (tag: string, o?: ElementCreationOptions) => HTMLElement;
  document.createElement = ((tag: string, o?: ElementCreationOptions) => {
    const el = make(tag, o);
    if (el instanceof HTMLIFrameElement) el.allow = 'autoplay *';
    return el;
  }) as typeof document.createElement;
}

/** The tile shown while the Studio loaded (vite.config.ts bootTile) stays on top until the launch animation has drawn
 * its own tile, then glides onto it if the two are not in the same place (a browser whose toolbars change the page's
 * height centres them differently) and only then goes, so nothing blinks or jumps between them. Asked for less motion
 * there is no animation, and the Studio itself takes over. */
function handOver() {
  const boot = document.getElementById('moga-boot');
  const tile = boot?.querySelector('svg');
  if (!boot || !tile) return;
  const splash = () => document.querySelector<HTMLElement>('[data-testid="splash-logo"]');
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    boot.remove();
  };
  const done = () => {
    obs.disconnect();
    clearTimeout(late);
    // two frames: the splash's mark is a canvas, painted on the frame after it is laid out
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const to = splash()?.getBoundingClientRect();
        const from = tile.getBoundingClientRect();
        const dx = to ? to.left + to.width / 2 - (from.left + from.width / 2) : 0;
        const dy = to ? to.top + to.height / 2 - (from.top + from.height / 2) : 0;
        if (Math.hypot(dx, dy) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return go();
        tile.style.transition = 'transform 320ms cubic-bezier(.2,0,0,1)';
        tile.style.transform = `translate(${dx}px, ${dy}px)`;
        tile.addEventListener('transitionend', go, { once: true });
        setTimeout(go, 500);
      }),
    );
  };
  const obs = new MutationObserver(() => splash() && done());
  const late = setTimeout(done, 6000);
  if (splash()) done();
  else obs.observe(document.body, { childList: true, subtree: true });
}

/**
 * The browser's bar and an installed app's status bar (iPad, iPhone, Android) take the Studio's ground, as the Studio
 * shows it: dark when it is dark, whether the system is or Settings picked it, in the colour scheme Settings picked.
 * The page's theme-color tags (vite.config.ts) follow only the system, so the bar stayed light over a dark Studio. NSH
 * marks the effective look on its root (`nsh-dark`); the scheme is in the Studio's settings.
 */
function followGround() {
  const root = document.querySelector('.nsh-root');
  if (!root) {
    const wait = new MutationObserver(() => document.querySelector('.nsh-root') && (wait.disconnect(), followGround()));
    return wait.observe(document.body, { childList: true, subtree: true });
  }
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  const meta = metas[0] ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
  metas.slice(1).forEach((m) => m.remove());
  meta.removeAttribute('media');
  const schemes = themes.schemes as Record<string, Record<'light' | 'dark', Record<string, string>>>;
  const ground = () => {
    const dark = root.classList.contains('nsh-dark') ? 'dark' : 'light';
    let id = '';
    try {
      id = (JSON.parse(localStorage.getItem('nsh:app.moga.studio:moga.settings') || '{}') as { scheme?: string }).scheme ?? '';
    } catch {
      /* no storage: the default scheme */
    }
    const bg = schemes[id]?.[dark]?.background ?? theme.cssVars[dark].background!;
    if (meta.content !== bg) meta.content = bg;
    // what shows round the Studio (the safe areas, an overscroll) is the same ground
    document.documentElement.style.background = bg;
  };
  ground();
  // a look picked in Settings changes NSH's root; a scheme picked there is written to the settings
  new MutationObserver(ground).observe(root, { attributes: true, attributeFilter: ['class'] });
  addEventListener('storage', ground);
  setInterval(ground, 2000);
}

/** MOGA in a worker (engine-worker.ts): this page answers what needs its document, and hands the worker each request
 * the service worker forwards. */
async function startWorker() {
  progress?.step('worker');
  await registerServiceWorker();
  const worker = new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module', name: 'moga-engine' });
  channel(worker, { ...stageHandlers, ...mixHandlers });
  // this page's own log lines (a crash noticed at start, a stage's error) go to the engine, whose log a report sends
  addSink((e) => worker.postMessage({ moga: 'log', entry: e }));
  progress?.step('project');
  const started = new Promise<void>((ok, fail) => {
    const on = (e: MessageEvent) => {
      const d = e.data as { moga?: string; error?: string; hubUrl?: string };
      if (d?.moga === 'started') {
        (globalThis as { mogaHubUrl?: string }).mogaHubUrl = d.hubUrl;
        ok();
      } else if (d?.moga === 'failed') fail(new Error(d.error));
      else return;
      worker.removeEventListener('message', on);
    };
    worker.addEventListener('message', on);
    worker.addEventListener('error', (e) => fail(new Error(e.message || 'the engine worker failed to start')), { once: true });
  });
  worker.postMessage({ moga: 'start', search: location.search, settings: settingsText() });
  // the Studio's language, picked in Settings (its frame writes localStorage; this page hears it)
  addEventListener('storage', () => worker.postMessage({ moga: 'settings', settings: settingsText() }));
  await started;
  ended();
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as Ask;
    if (d?.moga !== 'request') return;
    worker.postMessage(d, [e.ports[0]]);
  });
}

/** MOGA in this page, as before the worker (loaded only then: the page's own script stays small). */
async function startInPage() {
  const [{ start, contextOf, registry }, { server }, { flush, PROJECT }, { startAnalytics }] = await Promise.all([
    import('./moga.ts'),
    import('./serve.ts'),
    import('./store.ts'),
    import('../../ops/analytics.ts'),
  ]);
  await start((s) => progress?.step(s));
  ended();
  // events reach PostHog only for a person who said yes (Settings › Diagnostics, or the question on first launch);
  startAnalytics();
  const handle = server({ registry, projectDir: PROJECT, contextOf });
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as Ask;
    if (d?.moga !== 'request') return;
    const port = e.ports[0];
    const closed = new AbortController();
    port.onmessage = (m) => m.data === 'close' && closed.abort();
    handle(
      d,
      {
        head: (status, headers) => port.postMessage({ head: [status, headers] }),
        chunk: (b) => port.postMessage({ chunk: b }),
        end: () => {
          port.postMessage({ end: true });
          // what the request wrote (a provider's key, a chat) is in browser storage before the next one
          void flush();
        },
      },
      closed.signal,
    );
  });
}

// from the loading tile on: a right click shows the Studio's menus, a field's or a selection's, never the browser's own
quietMenu(window);

run().catch((e: Error) => {
  progress?.fail(e.message);
  const s = document.getElementById('status');
  if (s && !progress) s.textContent = `MOGA could not start: ${e.message}`;
  console.error(e);
});

/** The last page of this tab died without unloading (web/src/alive.ts): say so in the log, which a person sends with a
 * report (Settings › Diagnostics). On screen, it is what they saw as the app starting over. */
function ended() {
  const last = keepAlive({
    store: sessionStorage,
    visible: () => document.visibilityState === 'visible',
    what: () => document.title,
    onHide: (f) => addEventListener('pagehide', (e) => !(e as PageTransitionEvent).persisted && f()),
    onVisibility: (f) => document.addEventListener('visibilitychange', f),
  });
  if (!last) return;
  log(last.visible ? 'warn' : 'info', last.visible ? 'web.reload-after-crash' : 'web.reload-after-background', {
    data: { ago: Date.now() - last.at, ranFor: last.at - last.started, what: last.what ?? null },
  });
}
