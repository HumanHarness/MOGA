// The web Studio's first script (DP9). It starts MOGA in this page (the project, the registry, the HTTP surface of
// serve.ts behind the service worker), then starts the Studio: the NSH app packaged from studio/, unchanged, which
// talks to this origin as the desktop app talks to `moga serve`.
import { start, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, PROJECT } from './store.ts';

type Ask = { moga: 'request'; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };

async function run() {
  await start();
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
  if (!navigator.serviceWorker.controller)
    await new Promise<void>((ok) => navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true }));
  (globalThis as { mogaInPage?: boolean }).mogaInPage = true;
  // the Studio's own start script, named by the packaged page
  const nsh = document.querySelector<HTMLScriptElement>('script[data-nsh-start]')!.dataset.nshStart!;
  await import(/* @vite-ignore */ new URL(nsh, location.href).href);
  // the launch animation has taken over from the tile shown while the Studio loaded (vite.config.ts bootTile)
  setTimeout(() => document.getElementById('moga-boot')?.remove(), 4000);
}

run().catch((e: Error) => {
  const s = document.getElementById('status');
  if (s) s.textContent = `MOGA could not start: ${e.message}`;
  console.error(e);
});
