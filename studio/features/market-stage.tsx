// A component or a composition of MOGA Hub, playing before it is imported: on a stage of its own (the stage's page, as
// compare.tsx loads it), at its own size, with its default props, from market_preview (ops/market-preview.ts), under the
// preview's own play bar and gestures (market-player.tsx). The preview's 素材预览 tab (market-preview.tsx) shows it as
// large as fits; an item's own view and a package's (market-item-detail.tsx, market-detail.tsx) as wide as the page
// (`inline`), so the Home's 素材市场 plays it with no project open. On the desktop the engine draws it natively
// (native-stage.tsx EngineView), the item converted to its source (/api/engine-source?package=, ops/market-source.ts);
// web layers use the engine page. Legacy web items and the phone app receive a stage document.
import { cleanup, effect, signal, Text, View, WebView, type WebViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Empty } from '../ui/surface';
import { EngineView } from './native-stage';
import { supportsNativePreview } from './preview-quality';
import { answerAsk, handsDoc } from './stage-asks';
import { WEB, rpc, base, inAppStage } from '../api';
import { mode } from '../store';
import { bind, here, scoped, scopeEffect } from '../scope';
import type { HubItem } from './market-items';
import { marketStageTarget } from './market-stage-target';
import { ownTime, Player } from './market-player';

type BodyWheel = NonNullable<Parameters<typeof Player>[0]['bodyWheel']>;

/** What can play on a stage: a component or a composition (market_preview). */
export const staged = (i: Pick<HubItem, 'kind'>) => i.kind === 'layer' || i.kind === 'component' || i.kind === 'composition';

/** Drawn by the engine natively: on the desktop, as the preview is. */
const native = () => supportsNativePreview && !handsDoc();

// the stage's page (as compare.tsx loads it): fetched once, or the service worker's page in the phone app
const html = scoped('');
const stageSrc = () => inAppStage(base());
scopeEffect(() => {
  const at = base();
  if (native()) return;
  if (inAppStage(at)) return html.set('in-app');
  fetch(`${at}/runtime/stage.html`)
    .then((r) => r.text())
    .then(html.set)
    .catch(() => html.set(''));
});

/** A component or a composition from the Hub, on a stage of its own, its own clock, under the preview's play bar and
 * gestures (market-player.tsx). */
export function ItemStage(props: { i: HubItem; bodyWheel?: BodyWheel; inline?: boolean }) {
  let web: WebViewRef | null = null;
  const doc = signal<{ doc: unknown; tokens: unknown; duration?: number } | null>(null);
  const failed = signal('');
  const ready = signal(false);
  const { page, engine, target } = marketStageTarget(props.i, WEB, native());
  const layer = page === 'engine-stage';
  const content = layer ? signal('') : html;
  const own = ownTime({ fps: props.i.layer?.fps });
  cleanup(() => {
    web = null;
  });

  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  const w = here();
  /** the size the engine answered it at (natively, there is no document to read it from) */
  const size = signal<{ width: number; height: number } | null>(null);
  let seq = 0;
  if (layer) {
    void fetch(`${base()}/runtime/engine-stage.html`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then(
        (text) => w.run(() => content.set(text)),
        (e: Error) => w.run(() => failed.set(e.message)),
      );
  } else if (!engine)
    void rpc('market_preview', { name: target.package, item: target.item }, w).then(
      (r) => w.run(() => doc.set(r)),
      (e: Error) => w.run(() => failed.set(e.message)),
    );
  const listening = signal(false);
  effect(() => {
    if (!listening()) return;
    const theme = mode();
    if (engine) {
      ready.set(false);
      post({ type: 'load', seq: ++seq, ...target, theme });
    } else if (doc()) post({ type: 'load', doc: doc()!.doc, tokens: doc()!.tokens, theme });
  });
  // A slow device only owes the latest frame when the previous draw finishes.
  let drawing = false;
  let pending: number | undefined;
  const frame = (t: number) => {
    if (drawing) {
      pending = t;
      return;
    }
    drawing = layer;
    post({ type: 'frame', t });
  };
  effect(() => {
    if (ready()) frame(own.at());
  });
  // its own clock: a step a frame while it plays, from the start again at its end
  effect(() => {
    if (!own.playing() || !ready()) return;
    const step = 1 / own.time.fps();
    const timer = setInterval(() => own.at.set(own.length() > 0 && own.at() + step >= own.length() ? 0 : own.at() + step), 1000 * step);
    return () => clearInterval(timer);
  });
  const message = (data: string) => {
    let m: { type: string; id?: number; url?: string; range?: string; seq?: number; duration?: number; width?: number; height?: number; message?: string };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if ((m.type === 'loaded' || m.type === 'error') && engine && m.seq !== undefined && m.seq !== seq) return;
    if (m.type === 'fetch' && layer) answerAsk(m, post);
    else if (m.type === 'shown' && layer) {
      drawing = false;
      const next = pending;
      pending = undefined;
      if (next !== undefined && ready()) frame(next);
    } else if (m.type === 'hello') listening.set(true);
    else if (m.type === 'loaded') {
      if (m.width && m.height) size.set({ width: m.width, height: m.height });
      own.length.set(m.duration && m.duration > 0 ? m.duration : (doc()?.duration ?? 0));
      ready.set(true);
    } else if (m.type === 'error') failed.set(m.message ?? '');
  };
  const meta = () => size() ?? (doc()?.doc as { meta?: { width?: number; height?: number } } | undefined)?.meta;
  const aspect = () => (meta()?.width && meta()?.height ? meta()!.width! / meta()!.height! : 16 / 9);
  return (
    <>
      {failed() ? (
        <View class={props.inline ? 'items-center' : 'flex-1 items-center justify-start'}>
          <Empty icon="cloud-alert" title={tr('market.preview.failed')} body={failed()} />
        </View>
      ) : (
        <Player
          time={own.time}
          aspect={aspect()}
          title={props.i.title}
          ready={ready()}
          inline={props.inline}
          bodyWheel={props.bodyWheel}
          testID="market-preview"
        >
          <View class="absolute inset-0" testID="market-preview-stage">
            <If
              when={native()}
              else={
                <If when={content()}>
                  <WebView
                    ref={(r) => (web = r)}
                    src={stageSrc() || undefined}
                    html={stageSrc() ? undefined : content()}
                    baseUrl={`${base()}/runtime/${page}.html`}
                    scrollable={false}
                    onMessage={bind((e) => message(e.data))}
                    class="absolute inset-0"
                    testID="market-preview-webview"
                  />
                </If>
              }
            >
              <EngineView attach={(r) => (web = r)} onMessage={bind(message)} testID="market-preview-engine" />
            </If>
            {ready() ? null : (
              <View class="absolute inset-0 items-center justify-center" style={{ pointerEvents: 'none' }}>
                <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('common.loading')}</Text>
              </View>
            )}
          </View>
        </Player>
      )}
    </>
  );
}
