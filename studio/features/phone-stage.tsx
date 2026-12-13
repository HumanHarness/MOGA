// The stage at the top of a phone's window (features/phone.tsx), always there as in an editor: a 16:9 area that shows
// what the open tab plays, whatever section or the conversation is under it. It has no play bar: a swipe sideways moves
// through time (the area's width is the whole film), and a tap plays or pauses. While 批注 is open a tap picks the
// element under it instead, outlined as on the desktop's preview, and the swipe still scrubs.
import { DEFAULT_ICON } from '../ui/labels';
import { cleanup, computed, signal, Text, View, WebView, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { base } from '../api';
import { bind, here } from '../scope';
import { docItem, duration, mediaFile, playhead, playing, selection, stamp, timeline } from '../store';
import { Icon } from '../ui/icon';
import { Empty } from '../ui/surface';
import { toggleLayer } from './feedback';
import { openPhonePreview } from './phone-mode';
import { Outlines, showing, StageSkeleton, still } from './preview';
import { fileWaiting, MediaStage } from './preview-media';
import { attachStage, onMessage, pickAt, ready, stageHtml, stageSrc } from './preview-stage';
import { stagePage } from './stage-page';
import { docTitle } from './tabs';

/** How far a finger moves before a press is a swipe through time, not a tap. */
const SLOP = 8;

/** The area's height for its width: 16:9, as a film is mostly made. */
const AREA = 9 / 16;

/** `small`: half as tall, while the keyboard is up, so what is typed into has room under it and the picture stays in
 * sight. */
export function PhoneStage(props: { picking: boolean; small?: boolean }) {
  const w = here();
  let mounted = true;
  cleanup(() => {
    mounted = false;
  });
  const width = signal(0);
  const height = computed(() => Math.round(width() * AREA * (props.small ? 0.5 : 1)));
  // the frame fits the area at the composition's own aspect, centred
  const frame = computed(() => {
    const fw = timeline()?.width ?? 16;
    const fh = timeline()?.height ?? 9;
    const k = Math.max(0, Math.min(width() / fw, height() / fh));
    const fwidth = Math.floor(fw * k),
      fheight = Math.floor(fh * k);
    return { left: Math.floor((width() - fwidth) / 2), top: Math.floor((height() - fheight) / 2), width: fwidth, height: fheight };
  });
  const d = () => duration() || 1;

  // a swipe sideways moves time from where it was; a press that did not move is a tap
  const scrubbing = signal(false);
  let x0 = 0;
  let t0 = 0;
  const grant = (e: { locationX: number }) => {
    x0 = e.locationX;
    t0 = playhead();
  };
  const move = (e: { locationX: number }) => {
    const dx = e.locationX - x0;
    if (!scrubbing() && Math.abs(dx) < SLOP) return;
    if (!scrubbing()) {
      scrubbing.set(true);
      playing.set(false);
    }
    playhead.set(Math.max(0, Math.min(d(), t0 + (dx / Math.max(1, width())) * d())));
  };
  const tap = async (x: number, y: number) => {
    if (!props.picking) return playing.set(!playing());
    playing.set(false);
    const f = frame();
    const k = f.width / (timeline()?.width ?? 1920);
    if (!k || x < f.left || y < f.top || x > f.left + f.width || y > f.top + f.height) return;
    const r = await pickAt((x - f.left) / k, (y - f.top) / k);
    if (!r || !mounted || !props.picking) return;
    w.run(() => {
      if (!r.layers.length) return selection.set(null);
      toggleLayer(r.scene, r.layers[0]!.layer, r.layers[0]!.box);
    });
  };
  const release = (e: { locationX: number; locationY: number }) => {
    if (scrubbing()) return scrubbing.set(false);
    void tap(e.locationX, e.locationY);
  };

  const plays = () => showing() && !still() && !fileWaiting();
  return (
    <View
      class="w-full overflow-hidden bg-surface-container-lowest"
      style={{ height: height() }}
      onLayout={bind((e) => width.set(e.bounds.size.width))}
      testID="phone-stage"
    >
      <If when={plays()} else={<Rest />}>
        <View class="absolute overflow-hidden" style={frame()} testID="phone-stage-frame">
          <If when={stageHtml()}>
            <WebView
              ref={bind(attachStage)}
              src={stageSrc() || undefined}
              html={stageSrc() ? undefined : stageHtml()}
              baseUrl={`${base()}/runtime/${stagePage()}.html`}
              scrollable={false}
              onMessage={bind((e) => onMessage(e.data))}
              class="absolute inset-0"
              testID="stage"
            />
          </If>
          <If when={ready()}>
            <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
          </If>
          <Outlines width={frame().width} />
        </View>
        {/* the whole area takes the finger, the frame and the bands beside it alike */}
        <View
          class="absolute inset-0"
          onStartShouldSetResponder={() => true}
          onResponderGrant={grant}
          onResponderMove={move}
          onResponderRelease={release}
          onResponderTerminate={() => scrubbing.set(false)}
          accessibilityLabel={playing() ? tr('preview.pause') : tr('preview.play')}
          testID="phone-stage-touch"
        />
        {/* where the film is, as a hairline along the foot: no bar to drag, the picture is the bar */}
        <View
          class="absolute bottom-0 left-0 h-0.5 bg-primary"
          style={{ width: (playhead() / d()) * width(), pointerEvents: 'none' }}
          testID="phone-stage-progress"
        />
        <If when={scrubbing()}>
          <View class="absolute inset-x-0 bottom-(--space-3) items-center" style={{ pointerEvents: 'none' }}>
            <View class="h-7 justify-center rounded-(--radius-full) bg-inverse-surface px-(--space-3)">
              <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-inverse-on-surface" testID="phone-stage-time">
                {`${stamp(playhead())} / ${stamp(d())}`}
              </Text>
            </View>
          </View>
        </If>
        <If when={!ready()}>
          <View class="absolute" style={frame()}>
            <StageSkeleton />
          </View>
        </If>
      </If>
    </View>
  );
}

/** The area when nothing plays: a picture or a sound shown there, a text a press away from its own page, or nothing open. */
function Rest(): JSX.Element {
  return (
    <If when={showing()} else={<Empty icon={DEFAULT_ICON} title={tr('preview.empty_title')} body={tr('preview.empty_body')} />}>
      <If when={docItem()} else={<MediaStage path={mediaFile()} />}>
        <View class="flex-1 items-center justify-center px-(--space-6)">
          <Press
            onPress={() => openPhonePreview(true)}
            accessibilityLabel={docTitle(docItem())}
            class="w-full flex-row items-center gap-(--space-3) rounded-(--radius-xl) bg-surface-container px-(--space-4) py-(--space-4)"
            testID="phone-stage-doc"
          >
            <Icon name="file-text" size={20} tone="muted-foreground" />
            <Text class="min-w-0 flex-1 truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground">
              {docTitle(docItem())}
            </Text>
            <Icon name="chevron-right" size={20} tone="muted-foreground" />
          </Press>
        </View>
      </If>
    </If>
  );
}
