// The market preview tab (素材预览): one tab at most in the preview's tab column, as the compare tab is, showing a MOGA Hub
// item large before it is imported. Pressing a Marketplace card's 预览 (or its own view's) opens it, or shows another
// item in the same tab, where it was. A video plays and a sound is heard (market-item-detail.tsx's stages); a picture
// shows whole; a component or a composition plays on a stage of its own, at its own size, with its default props, from
// market_preview (ops/market-preview.ts: the Hub's live preview of a component, a throwaway copy of a bundle's
// composition under the MOGA home's cache), with ▶/❚❚ and a bar to move through it. Nothing of it is in the project, its
// history, its undo or its library: the tab shows no stage of the project, no selection, feedback, crop or comment.
// Its row says what it is and where it comes from, with 导入 (exactly that item, hub_import items) and ✕.
import { cleanup, effect, signal, Text, View, WebView, type WebViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { Slider } from '../ui/scrub';
import { Empty } from '../ui/surface';
import { op, base, inAppStage } from '../api';
import { activeTab, closeTab, mode, tabs } from '../store';
import { bind, here, scoped, scopeEffect } from '../scope';
import { ItemAction, ItemChip, keyOf, lengthOf, type HubItem } from './market-items';
import { PictureStage, SoundStage, VideoStage } from './market-item-detail';
import { itemLook } from './package-kinds';
import { sounding, stopSound } from './listen';
import { MediaStage } from './preview-media';

/** The market preview tab in front, if it is. */
export const marketOn = () => activeTab()?.kind === 'market';
const shown = () => (marketOn() ? ((activeTab()!.market as HubItem | undefined) ?? null) : null);

/** What can play on a stage: a component or a composition (market_preview). */
const staged = (i: HubItem) => i.kind === 'component' || i.kind === 'composition';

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

/** A component or a composition from the Hub, on a stage of its own, its own clock: ▶/❚❚ and a bar to move through it. */
function ItemStage(props: { i: HubItem }) {
  let web: WebViewRef | null = null;
  const doc = signal<{ doc: unknown; tokens: unknown; duration?: number } | null>(null);
  const failed = signal('');
  const ready = signal(false);
  const t = signal(0);
  const length = signal(0);
  const playing = signal(true);
  const size = signal({ width: 0, height: 0 });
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
    if (ready()) post({ type: 'frame', t: t() });
  });
  // its own clock: 30 steps a second while it plays, from the start again at its end
  effect(() => {
    if (!playing() || !ready()) return;
    const timer = setInterval(() => t.set(length() > 0 && t() + 1 / 30 >= length() ? 0 : t() + 1 / 30), 1000 / 30);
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
      length.set(m.duration && m.duration > 0 ? m.duration : (doc()?.duration ?? 0));
      ready.set(true);
    } else if (m.type === 'error') failed.set(m.message ?? '');
  };
  const meta = () => (doc()?.doc as { meta?: { width?: number; height?: number } } | undefined)?.meta;
  const aspect = () => (meta()?.width && meta()?.height ? meta()!.width! / meta()!.height! : 16 / 9);
  // the largest frame of its own shape that fits the room
  const frame = () => {
    const { width, height } = size();
    const h = Math.min(height, width / aspect());
    return { width: h * aspect(), height: h };
  };
  return (
    <View class="flex-1 gap-(--space-3)">
      <View class="flex-1 items-center justify-center" onLayout={bind((e) => size.set({ width: e.bounds.size.width, height: e.bounds.size.height }))}>
        {failed() ? (
          <Empty icon="cloud-alert" title={tr('market.preview.failed')} body={failed()} />
        ) : (
          <View class="overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest" style={frame()} testID="market-preview-stage">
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
        )}
      </View>
      <View class="flex-row items-center gap-(--space-3)">
        <IconButton
          icon={playing() ? 'pause' : 'play'}
          label={tr(playing() ? 'market.media.pause' : 'market.media.play', { title: props.i.title })}
          variant="filled"
          disabled={!ready()}
          onPress={() => playing.set(!playing())}
          testID="market-preview-play"
        />
        <View class="flex-1">
          <Slider
            value={t()}
            min={0}
            max={length() || 1}
            step={1 / 30}
            onStart={() => playing.set(false)}
            onChange={t.set}
            time
            label={tr('preview.heard')}
            text={lengthOf(t())}
            testID="market-preview-bar"
          />
        </View>
        <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground" testID="market-preview-time">
          {`${lengthOf(t())} / ${lengthOf(length())}`}
        </Text>
      </View>
    </View>
  );
}

/** The tab's content: what the item is and where it comes from, 导入 and ✕, then the item itself, large. */
export function MarketPreview() {
  const importing = signal('');
  const found = signal<HubItem[] | null>(null);
  // its own word on whether it is in, kept as the tab shows another item
  effect(() => {
    const i = shown();
    if (i && !found()?.some((x) => keyOf(x) === keyOf(i))) found.set([...(found() ?? []), i]);
  });
  const item = () => {
    const i = shown()!;
    return found()?.find((x) => keyOf(x) === keyOf(i)) ?? i;
  };
  const close = () => closeTab(tabs().findIndex((t) => t.kind === 'market'));
  // leaving the tab (another tab, closing it) stops what it plays
  cleanup(() => {
    if (sounding() && sounding() === shown()?.audio) stopSound();
  });
  const look = () => itemLook(shown()!);
  return (
    <View class="flex-1 gap-(--space-3) px-(--space-7) pb-(--space-3)" testID="market-preview">
      <View class="gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <ItemChip i={shown()!} />
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr('market.from', { pack: shown()!.package.title || shown()!.package.name })}
          </Text>
          <ItemAction m={{ importing, found }} i={item()} />
          <IconButton icon="x" label={tr('market.preview.close')} size="sm" onPress={close} testID="market-preview-close" />
        </View>
        <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground" testID="market-preview-title">
          {shown()!.title}
        </Text>
      </View>
      {/* drawn again for each item the tab shows */}
      {((i: HubItem) =>
        staged(i) ? (
          <ItemStage i={i} />
        ) : look() === 'video' && i.file ? (
          <View class="flex-1 justify-center">
            <VideoStage i={i} />
          </View>
        ) : look() === 'music' || look() === 'sfx' ? (
          <View class="flex-1 justify-center">
            <SoundStage i={i} />
          </View>
        ) : (
          <View class="flex-1 justify-center">
            <PictureStage i={i} />
          </View>
        ))(shown()!)}
    </View>
  );
}

/** Where the preview shows a still thing: the market preview tab's item, else a picture or a sound under media/. */
export function StillMedia(props: { path: string }) {
  return <>{marketOn() && shown() ? <MarketPreview /> : <MediaStage path={props.path} />}</>;
}
