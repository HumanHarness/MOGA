// A component or a composition of MOGA Hub, playing before it is imported: on a stage of its own (the stage's page, as
// compare.tsx loads it), at its own size, with its default props, from market_preview (ops/market-preview.ts), under the
// preview's own play bar and gestures (market-player.tsx). The preview's 素材预览 tab (market-preview.tsx) shows it as
// large as fits; an item's own view and a package's (market-item-detail.tsx, market-detail.tsx) as wide as the page
// (`inline`), so the Home's 素材市场 plays it with no project open.
import { effect, signal, Text, View, WebView, type WebViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Empty } from '../ui/surface';
import { op, base, inAppStage } from '../api';
import { mode } from '../store';
import { bind, here, scoped, scopeEffect } from '../scope';
import type { HubItem } from './market-items';
import { ownTime, Player } from './market-player';

type BodyWheel = NonNullable<Parameters<typeof Player>[0]['bodyWheel']>;

/** What can play on a stage: a component or a composition (market_preview). */
export const staged = (i: Pick<HubItem, 'kind'>) => i.kind === 'component' || i.kind === 'composition';

// the stage's page (as compare.tsx loads it): fetched once, or the service worker's page in the phone app
const html = scoped('');
const stageSrc = () => inAppStage(base());
scopeEffect(() => {
  const at = base();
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
  const own = ownTime();
  const post = (m: object) => web?.postMessage(JSON.stringify(m));
  const w = here();
  void op<{ doc: { meta?: { width?: number; height?: number } }; tokens: unknown; duration?: number }>('market_preview', {
    name: props.i.package.name,
    item: `${props.i.kind}:${props.i.name}`,
  }).then(
    (r) => w.run(() => doc.set(r)),
    (e: Error) => w.run(() => failed.set(e.message)),
  );
  const load = () => doc() && post({ type: 'load', doc: doc()!.doc, tokens: doc()!.tokens, theme: mode() });
  effect(() => {
    doc();
    if (web) load();
  });
  effect(() => post({ type: 'theme', theme: mode() }));
  effect(() => {
    if (ready()) post({ type: 'frame', t: own.at() });
  });
  // its own clock: a step a frame while it plays, from the start again at its end
  effect(() => {
    if (!own.playing() || !ready()) return;
    const step = 1 / own.time.fps();
    const timer = setInterval(() => own.at.set(own.length() > 0 && own.at() + step >= own.length() ? 0 : own.at() + step), 1000 * step);
    return () => clearInterval(timer);
  });
  const message = (data: string) => {
    let m: { type: string; duration?: number; message?: string };
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m.type === 'hello') load();
    else if (m.type === 'loaded') {
      own.length.set(m.duration && m.duration > 0 ? m.duration : (doc()?.duration ?? 0));
      ready.set(true);
    } else if (m.type === 'error') failed.set(m.message ?? '');
  };
  const meta = () => (doc()?.doc as { meta?: { width?: number; height?: number } } | undefined)?.meta;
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
            {html() ? (
              <WebView
                ref={(r) => (web = r)}
                src={stageSrc() || undefined}
                html={stageSrc() ? undefined : html()}
                baseUrl={`${base()}/runtime/stage.html`}
                scrollable={false}
                onMessage={bind((e) => message(e.data))}
                class="absolute inset-0"
                testID="market-preview-webview"
              />
            ) : null}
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
