// The web Studio's first script (DP9). It starts MOGA in this page (the project, the registry, the HTTP surface of
// serve.ts behind the service worker), then starts the Studio: the NSH app packaged from studio/, unchanged, which
// talks to this origin as the desktop app talks to `moga serve`.
import { start, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, PROJECT } from './store.ts';
import { setSource } from '../../core/log.ts';
import { startAnalytics } from '../../ops/analytics.ts';
import type { BootStep } from './boot-tile.ts';

/** The loading tile's progress line (src/boot-tile.ts, run before this script). */
const progress = (globalThis as { mogaBoot?: { step(s: BootStep): void; fail(error: string): void } }).mogaBoot;

type Ask = { moga: 'request'; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };

async function run() {
  await start((s) => progress?.step(s));
  setSource('web');
  // events reach PostHog only for a person who said yes (Settings › Diagnostics, or the question on first launch)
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
  navigator.serviceWorker.startMessages();
  // the Studio's requests must pass the service worker: on a first visit it takes over this page (clients.claim)
  if (!navigator.serviceWorker.controller) {
    progress?.step('worker');
    await new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
  }
  (globalThis as { mogaInPage?: boolean }).mogaInPage = true;
  // the deployed web version is in the beta: the Studio asks for an invite code (studio/features/beta.tsx); a dev run
  // does not, nor a build made with VITE_MOGA_BETA=0 once the beta is over
  (globalThis as { mogaBeta?: boolean }).mogaBeta = import.meta.env.PROD && import.meta.env.VITE_MOGA_BETA !== '0';
  // the Studio's own start script, named by the packaged page
  progress?.step('studio');
  const nsh = document.querySelector<HTMLScriptElement>('script[data-nsh-start]')!.dataset.nshStart!;
  await import(/* @vite-ignore */ new URL(nsh, location.href).href);
  handOver();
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

run().catch((e: Error) => {
  progress?.fail(e.message);
  const s = document.getElementById('status');
  if (s && !progress) s.textContent = `MOGA could not start: ${e.message}`;
  console.error(e);
});
