// MOGA's engine in a worker of the tab (docs: "Web engine in a worker"): the project, the operations and the HTTP
// surface the Studio talks to, off the page, so that (with web/src/node/handles.ts) a media file can be read from
// browser storage a range at a time instead of being held in memory. The page (boot.ts) starts it and hands it each
// request the service worker forwards, with the port its answer streams back on. What needs a document (a stage in an
// iframe, sound decoded by Web Audio) the worker asks the page for (stage-remote.ts, export.ts).
//   page → { moga: 'start', search, settings, app?, kept? }              ← { moga: 'started', fresh, hubUrl } or { moga: 'failed', error }
//                                                                    ← { moga: 'local', unsaved, kept? } as either changes (local-copy.ts)
//   page → { moga: 'request', method, url, headers, body? } + port    the answer streams on the port, as boot.ts did
//   page → { moga: 'settings', settings }                            the Studio's settings changed (its language)
//   page → { moga: 'log', entry }                                    a line the page logged
// In the phone app (`app`), a request to a plain-http address goes to the page, which has the app send it (app-net.ts).
import './worker-globals.ts';
import { start, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, local, PROJECT, resumeMirror } from './store.ts';
import { log, setSource, type Entry } from '../../core/log.ts';
import { startAnalytics } from '../../ops/analytics.ts';
import { channel } from './rpc.ts';
import { page, setPage } from './page-link.ts';
import { route } from '../../agent/providers.ts';
import { appSends, fetchVia, type NetAnswer } from './app-net.ts';
import { setSettings } from './words.ts';

const me = globalThis as unknown as DedicatedWorkerGlobalScope;
type Ask = { moga: 'request'; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };
type Start = { moga: 'start'; search: string; settings: string | null; app?: boolean; kept?: string | null };

setPage(channel(me));
// whether a change is only in the tab, and the mark of what storage keeps: the page asks before the tab closes, and
// keeps the mark (leave-guard.ts)
local.onChange((h) => me.postMessage({ moga: 'local', ...h }));
let handle: ReturnType<typeof server> | null = null;
const early: MessageEvent[] = [];

me.addEventListener('message', (e: MessageEvent) => {
  const d = e.data as { moga?: string } | null;
  if (d?.moga === 'start') void boot(d as Start);
  else if (d?.moga === 'resume') resumeMirror();
  else if (d?.moga === 'settings') setSettings((d as { settings: string | null }).settings);
  else if (d?.moga === 'log') {
    // a line the page logged (a crash noticed at start, a stage's error): kept in this log, which a report sends
    const { lvl, ev, t: _t, ...rest } = (d as { entry: Entry }).entry;
    log(lvl, ev, rest);
  } else if (d?.moga === 'request') {
    if (handle) answer(e);
    else early.push(e);
  }
});

async function boot(d: Start) {
  try {
    setSettings(d.settings);
    const r = await start(() => {}, { search: d.search, app: d.app, kept: d.kept });
    // the phone app's engine page (engine.ts) logs as the app, which sends its own analytics
    setSource(d.app ? 'app' : 'web');
    if (d.app) {
      const viaApp = fetchVia(
        (id, a) => page().call<NetAnswer>('net.fetch', [id, a]),
        (id) => void page().call('net.close', [id]),
      );
      route.by = (url) => (appSends(url) ? viaApp : null);
    }
    if (!d.app) startAnalytics();
    handle = server({ registry, projectDir: PROJECT, contextOf });
    // the Hub this build talks to, which the Studio reads from the page (studio/features/projects.tsx)
    me.postMessage({ moga: 'started', fresh: r.fresh, hubUrl: (globalThis as { mogaHubUrl?: string }).mogaHubUrl });
    for (const e of early.splice(0)) answer(e);
  } catch (err) {
    me.postMessage({ moga: 'failed', error: (err as Error).message });
  }
}

function answer(e: MessageEvent) {
  const d = e.data as Ask;
  const port = e.ports[0];
  const closed = new AbortController();
  port.onmessage = (m) => m.data === 'close' && closed.abort();
  handle!(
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
}
