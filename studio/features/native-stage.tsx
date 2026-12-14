// The preview drawn natively by MOGA's engine (#1499, prototype on macOS): a GPU view whose renderer (`moga/stage`,
// ext/moga-native/src/stage.rs) draws on the Studio's own device, in place of the engine page in a web view. It takes
// the stage's messages (preview-stage.ts `post`) through the same ref a web view gives, turned into the renderer's
// props, and answers in the page's words (`hello`, `loaded`, `shown`, `time`, `ended`, `error`), so the rest of the
// preview does not know which drew it. Not yet: `tune`, picking and following (`boxes`, `hit`), `solo`, sound.
import { cleanup, gpuView, signal, type WebViewRef } from 'nsh';
import { base } from '../api';
import { bind, here } from '../scope';
import { attachStage, onMessage, releaseStage } from './preview-stage';

type Loaded = { width: number; height: number; fps: number; duration: number };
const makeStage = () =>
  gpuView<
    { load: string | null; t: number; playing: boolean; request: number },
    { loaded: Loaded; error: { message: string }; time: { t: number }; ended: Record<string, never>; shown: { request: number; t: number } }
  >('moga/stage', { props: ['load', 't', 'playing', 'request'], events: ['loaded', 'error', 'time', 'ended', 'shown'] });
/** Made the first time it is shown: only where the native preview runs (macOS), never on the web. */
let made: ReturnType<typeof makeStage> | null = null;
const Stage = (props: Parameters<ReturnType<typeof makeStage>>[0]) => (made ??= makeStage())(props);

type Msg = {
  type: string;
  t?: number;
  request?: number;
  seq?: number;
  composition?: string;
  tsx?: string;
  theme?: string;
  version?: string;
  branch?: string;
};

/** What `/api/engine-source` is asked for a load, as the engine page asks it (runtime/engine-stage.ts `source`). */
function sourceUrl(m: Msg): string {
  const q = new URLSearchParams({
    ...(m.tsx ? { tsx: m.tsx } : { composition: m.composition ?? '', ...(m.theme ? { theme: m.theme } : {}) }),
    ...(m.version !== undefined ? { version: m.version } : {}),
    ...(m.branch !== undefined ? { branch: m.branch } : {}),
  });
  return `${base()}/api/engine-source?${q}`;
}

export function NativeStageView() {
  const w = here();
  const load = signal<string | null>(null);
  const t = signal(0);
  const playing = signal(false);
  const request = signal(0);
  let seq: number | undefined;
  const say = (m: object) => onMessage(JSON.stringify(m));
  // the stage's messages, taken as a web view's page takes them
  const ref = {
    postMessage(data: string) {
      let m: Msg;
      try {
        m = JSON.parse(data);
      } catch {
        return;
      }
      if (m.type === 'load') {
        seq = m.seq;
        playing.set(false);
        // its number first: each load is answered, the same source again too
        load.set(`${m.seq ?? 0} ${sourceUrl(m)}`);
      } else if (m.type === 'frame') {
        playing.set(false);
        t.set(m.t ?? 0);
        if (m.request !== undefined) request.set(m.request);
      } else if (m.type === 'play') {
        t.set(m.t ?? 0);
        playing.set(true);
      }
    },
  } as unknown as WebViewRef;
  attachStage(ref);
  // a page says hello once it runs; the renderer is there as soon as the view is
  queueMicrotask(() => w.run(() => say({ type: 'hello' })));
  cleanup(() => w.run(() => releaseStage(ref)));
  return (
    <Stage
      load={load()}
      t={t()}
      playing={playing()}
      request={request()}
      onLoaded={bind((d: Loaded) => say({ type: 'loaded', engine: true, seq, componentTags: [], ...d }))}
      onError={bind((d: { message: string }) => say({ type: 'error', seq, message: d.message }))}
      onShown={bind((d: { request: number; t: number }) => say({ type: 'shown', ...d }))}
      onTime={bind((d: { t: number }) => say({ type: 'time', t: d.t }))}
      onEnded={bind(() => {
        playing.set(false);
        say({ type: 'ended' });
      })}
      class="absolute inset-0"
      testID="stage"
    />
  );
}
