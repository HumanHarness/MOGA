// Full-screen preview on a phone (features/phone.tsx): opened when a person taps an item in the library or the
// preview button in the conversation, and dismissed with the back arrow to return to the exact section behind it.
// Uses MOGA's own stage page (preview-stage.ts), so what plays on the phone is what renders.
import { cleanup, computed, safeArea, signal, Text, View, WebView } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { base } from '../api';
import { bind } from '../scope';
import { asset, composition, docItem, duration, info, mediaFile, playhead, playing, reference, stamp, timeline } from '../store';
import { IconButton } from '../ui/button';
import { Empty } from '../ui/surface';
import { ExportButton } from './export';
import { closePhonePreview } from './phone-mode';
import { DocStage, PlayBar, showing, StageSkeleton, still } from './preview';
import { fileWaiting, MediaNote, MediaStage } from './preview-media';
import { attachStage, detachStage, looping, onMessage, ready, stageHtml, stageSrc } from './preview-stage';
import { docTitle } from './tabs';
import { TokensPane } from './tokens';

/** The heading shown in the phone preview's top bar for whatever tab is active. */
function activeTitle() {
  if (composition()) return info()?.compositions.find((c) => c.name === composition())?.title ?? composition();
  if (asset()) return asset();
  if (reference()) return reference().split('/').pop() ?? reference();
  if (mediaFile()) return mediaFile().split('/').pop() ?? mediaFile();
  if (docItem()) return docTitle(docItem());
  return tr('panel.preview');
}

/** Compact format line under the title when a composition or asset is loaded. */
function activeMeta() {
  const tl = timeline();
  if (!tl || still()) return '';
  return `${tl.width}×${tl.height} · ${tl.fps} fps · ${tl.duration.toFixed(1)} s`;
}

export function PhonePreview() {
  const room = signal({ width: 0, height: 0 });
  const size = computed(() => {
    const w = timeline()?.width ?? 16;
    const h = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(room().width / w, room().height / h));
    return { width: Math.floor(w * k), height: Math.floor(h * k) };
  });
  const d = computed(() => duration() || 1);
  const close = () => {
    detachStage();
    closePhonePreview();
  };
  cleanup(bind(detachStage));

  return (
    <View class="absolute inset-0 bg-surface-container-low" style={{ paddingTop: safeArea().top }} testID="phone-preview">
      <View class="h-(--panel-header) shrink-0 flex-row items-center gap-(--space-1) px-(--space-2)">
        <IconButton icon="chevron-left" label={tr('settings.back')} onPress={close} testID="phone-preview-back" />
        <View class="min-w-0 flex-1 px-(--space-1)">
          <Text
            class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-semibold text-foreground"
            testID="phone-preview-title"
          >
            {activeTitle()}
          </Text>
          <If when={activeMeta()}>
            <Text
              class="truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
              testID="phone-preview-meta"
            >
              {activeMeta()}
            </Text>
          </If>
        </View>
        <If when={composition() && !reference() && !still()}>
          <ExportButton />
        </If>
      </View>

      <MediaNote />

      <If
        when={!still() && !fileWaiting()}
        else={
          <View class="flex-1" style={{ paddingBottom: Math.max(safeArea().bottom, 16) }}>
            {docItem().startsWith('tokens:') ? <TokensPane /> : docItem() ? <DocStage item={docItem()} /> : <MediaStage path={mediaFile()} />}
          </View>
        }
      >
        <View class="flex-1">
          <View class="flex-1 px-(--space-4) py-(--space-3)">
            <View class="flex-1 items-center justify-center" onLayout={bind((e) => room.set({ width: e.bounds.size.width, height: e.bounds.size.height }))}>
              <If when={showing()} else={<Empty icon="clapperboard" title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
                <View
                  class="overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest"
                  style={{ width: size().width, height: size().height }}
                  testID="phone-stage-frame"
                >
                  <If when={stageHtml()}>
                    <WebView
                      ref={bind(attachStage)}
                      src={stageSrc() || undefined}
                      html={stageSrc() ? undefined : stageHtml()}
                      baseUrl={`${base()}/runtime/stage.html`}
                      scrollable={false}
                      onMessage={bind((e) => onMessage(e.data))}
                      class="absolute inset-0"
                      testID="stage"
                    />
                  </If>
                  <If when={ready()}>
                    <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
                  </If>
                  <If when={!ready()}>
                    <StageSkeleton />
                  </If>
                </View>
              </If>
            </View>
          </View>

          <If when={showing()}>
            <View
              class="mx-(--space-4) gap-(--space-3) rounded-(--radius-xl) bg-surface-container px-(--space-4) py-(--space-3)"
              style={{ marginBottom: Math.max(safeArea().bottom, 16) }}
              testID="phone-preview-controls"
            >
              <PlayBar d={d()} />
              <View class="flex-row items-center justify-between gap-(--space-3)">
                <Text
                  class="min-w-24 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
                  testID="phone-clock"
                >
                  {`${stamp(playhead())} / ${stamp(d())}`}
                </Text>
                <IconButton
                  icon={playing() ? 'pause' : 'play'}
                  label={playing() ? tr('preview.pause') : tr('preview.play')}
                  variant="filled"
                  onPress={() => playing.set(!playing())}
                  testID="phone-play"
                />
                <View class="min-w-24 flex-row justify-end">
                  <IconButton
                    icon="repeat"
                    label={looping() ? tr('preview.loop_off') : tr('preview.loop_on')}
                    variant={looping() ? 'tonal' : 'standard'}
                    onPress={() => looping.set(!looping())}
                    testID="phone-loop"
                  />
                </View>
              </View>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
