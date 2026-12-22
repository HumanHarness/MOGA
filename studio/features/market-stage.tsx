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
import { marketStageTarget, readLayer } from './market-stage-target';
import { splashDone } from './splash';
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
export function ItemStage(props: { i: HubItem; bodyWheel?: BodyWheel; inline?: boolean; closing?: () => boolean; onDraw?: (busy: boolean) => void }) {
  let web: WebViewRef | null = null;
  const doc = signal<{ doc: unknown; tokens: unknown; duration?: number } | null>(null);
  const failed = signal('');
  const ready = signal(false);
  const steps = ['start', 'source', 'fonts', 'compile', 'draw'] as const;
  const phase = signal<(typeof steps)[number]>('start');
  const completed = () => steps.indexOf(phase());
  const { page, engine, target } = marketStageTarget(props.i, WEB, native());
  const layer = page === 'engine-stage';
  const content = layer ? signal('') : html;
  const own = ownTime({ fps: props.i.layer?.fps });
  let disposed = false;
  let drawing: number | undefined;
  let pending: number | undefined;
  let request = 0;
  let loadedAt: number | undefined;
  const reset = () => {
    loadedAt = undefined;
    drawing = pending = undefined;
    ready.set(false);
    phase.set('start');
  };
  cleanup(() => {
    disposed = true;
    drawing = pending = undefined;
    web = null;
  });

  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  const w = here();
  const deliver = (fn: () => void) => {
    if (!disposed) w.run(fn);
  };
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
        (text) => deliver(() => content.set(text)),
        (e: Error) => deliver(() => failed.set(e.message)),
      );
  } else if (!engine)
    void rpc('market_preview', { name: target.package, item: target.item }, w).then(
      (r) => deliver(() => doc.set(r)),
      (e: Error) => deliver(() => failed.set(e.message)),
    );
  const listening = signal(0);
  let retryTheme: ReturnType<typeof mode> | undefined;
  effect(() => {
    if (props.closing?.()) return;
    const theme = mode();
    if (retryTheme !== undefined && theme !== retryTheme) {
      retryTheme = undefined;
      failed.set('');
    }
    if (!listening()) return;
    if (engine) {
      reset();
      post({ type: 'load', seq: ++seq, ...target, theme });
    } else if (doc()) post({ type: 'load', doc: doc()!.doc, tokens: doc()!.tokens, theme });
  });
  // A slow device only owes the latest frame when the previous draw finishes.
  const frame = (t: number) => {
    if (drawing) {
      pending = t;
      return;
    }
    if (layer) {
      drawing = ++request;
      props.onDraw?.(true);
    }
    post(layer ? { type: 'frame', t, seq, request: drawing } : { type: 'frame', t });
  };
  effect(() => {
    if (!ready() || props.closing?.()) return;
    const at = own.at();
    // The package load already painted this time. A second draw can outlive the detail.
    if (at !== loadedAt) frame(at);
    loadedAt = undefined;
  });
  // its own clock: a step a frame while it plays, from the start again at its end
  effect(() => {
    if (props.closing?.() || !own.playing() || !ready()) return;
    if (WEB && layer && !splashDone()) return;
    const fps = own.time.fps();
    let timer: ReturnType<typeof setInterval> | undefined;
    let paint: number | undefined;
    const start = () => {
      timer = setInterval(() => {
        const next = (Math.round(own.at() * fps) + 1) / fps;
        own.at.set(own.length() > 0 && next >= own.length() ? 0 : next);
      }, 1000 / fps);
    };
    // The engine painted under the loading cover. Let the host present the uncovered
    // frame before starting its clock, even if layout stalls on first open.
    if (layer && typeof requestAnimationFrame === 'function') {
      paint = requestAnimationFrame((first) => {
        const presented = (now: number) => {
          if (now - first >= 1000 / fps) start();
          else paint = requestAnimationFrame(presented);
        };
        paint = requestAnimationFrame(presented);
      });
    } else start();
    return () => {
      if (paint !== undefined) cancelAnimationFrame(paint);
      if (timer !== undefined) clearInterval(timer);
    };
  });
  const message = (data: string) => {
    if (disposed) return;
    let m: {
      type: string;
      html?: boolean;
      failed?: boolean;
      phase?: string;
      id?: number;
      url?: string;
      range?: string;
      seq?: number;
      request?: number;
      t?: number;
      duration?: number;
      width?: number;
      height?: number;
      message?: string;
    };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.type === 'loading') {
      const next = steps.find((step) => step === m.phase);
      if (layer && listening() && !ready() && m.seq === seq && next && steps.indexOf(next) > completed()) {
        phase.set(next);
        props.onDraw?.(next === 'draw');
      }
      return;
    }
    if (layer && m.type === 'unplayable' && m.html) {
      if (!listening() || m.seq !== seq || (m.request !== undefined && m.request !== drawing)) return;
      m.type = 'error';
      m.message = m.failed ? 'market.preview.htmlFailed' : 'market.preview.htmlUnsupported';
      m.request = drawing;
    }
    const completion = m.type === 'loaded' || m.type === 'error' || m.type === 'shown';
    if (completion && (!listening() || (engine && m.seq !== undefined && m.seq !== seq))) return;
    if (layer && completion) {
      if (m.type === 'shown' || m.request !== undefined) {
        if (drawing === undefined || m.request !== drawing) return;
      } else if ((ready() && !m.html) || m.seq !== seq) return;
    }
    if (layer && completion) {
      props.onDraw?.(false);
      if (disposed || props.closing?.()) return;
    }
    if (m.type === 'fetch' && layer) answerAsk(m, post, (url, init) => readLayer(props.i.package, url, init));
    else if (m.type === 'shown' && layer) {
      drawing = undefined;
      const next = pending;
      pending = undefined;
      if (next !== undefined && ready()) frame(next);
    } else if (m.type === 'hello') {
      if (retryTheme !== undefined) return;
      listening.set(listening() + 1);
    } else if (m.type === 'loaded') {
      if (m.width && m.height) size.set({ width: m.width, height: m.height });
      own.length.set(m.duration && m.duration > 0 ? m.duration : (doc()?.duration ?? 0));
      if (layer) loadedAt = m.t;
      ready.set(true);
    } else if (m.type === 'error') {
      reset();
      // The failure view removes the WebView. Wait for a new hello after a theme change.
      retryTheme = mode();
      listening.set(0);
      failed.set(
        m.message === 'market.preview.htmlUnsupported'
          ? tr('market.preview.htmlUnsupported')
          : m.message === 'market.preview.htmlFailed'
            ? tr('market.preview.htmlFailed')
            : m.message || tr('market.preview.failed'),
      );
    }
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
          progress={layer ? () => completed() / steps.length : undefined}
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
              <View
                class="absolute inset-0 items-center justify-center bg-surface-container-lowest"
                style={{ pointerEvents: 'none' }}
                testID="market-preview-loading"
              >
                <Text
                  class="tabular-nums text-center text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground"
                  testID="market-preview-phase"
                >
                  {layer ? `${completed() + 1}/${steps.length}  ` : ''}
                  {phase() === 'draw'
                    ? tr('market.preview.drawing')
                    : phase() === 'compile'
                      ? tr('market.preview.compile')
                      : phase() === 'fonts'
                        ? tr('market.preview.fonts')
                        : phase() === 'source'
                          ? tr('market.preview.layer')
                          : layer
                            ? tr('market.preview.engine')
                            : tr('common.loading')}
                </Text>
              </View>
            )}
          </View>
        </Player>
      )}
    </>
  );
}
