// A Marketplace item that plays before it is imported (a clip, a component, a bundle's composition) plays as the
// preview plays a composition: the same play bar (the lg Slider, played time on the primary colour), the same filled
// ▶/❚❚, and the same gestures on its own clock (time-source.ts): held and dragged sideways it scrubs (a drag across the
// frame is the whole clip) and a tap plays or pauses (preview-time.ts dragTime); two fingers sideways (or Shift + wheel)
// scrub over the frame and around it, and over the frame a mouse wheel too (preview-wheel.ts). In the preview's 素材预览
// tab (`Player`) the frame stands at the top of the room, as a composition's does, the largest of its shape that fits;
// in the Marketplace's own view of an item (`MediaBar` under its frame, market-item-detail.tsx) the frame fills the
// panel's width.
import { signal, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { LinearProgress } from '../ui/progress';
import { Slider } from '../ui/scrub';
import { scrubCursor } from '../ui/cursors';
import { bind } from '../scope';
import { lengthOf } from './market-items';
import { dragTime } from './preview-time';
import { aroundWheel, frameWheel } from './preview-wheel';
import { onFrame, type TimeSource } from './time-source';

/** A clip's or a stage's steps when it does not say its frame rate. */
const FPS = 30;

/** A clock of its own: where it is, how long it is, whether it plays. `onSeek` hears every move a person makes (a clip
 * seeks its player there). */
export function ownTime(o: { length?: number; fps?: number; playing?: boolean; onSeek?: (t: number) => void } = {}) {
  const at = signal(0);
  const length = signal(o.length ?? 0);
  const playing = signal(o.playing ?? true);
  const fps = () => o.fps || FPS;
  const time: TimeSource = {
    at: () => at(),
    seek: (t) => {
      const to = onFrame(t, length() || t, fps());
      at.set(to);
      o.onSeek?.(to);
    },
    length: () => length(),
    playing: () => playing(),
    play: (on) => playing.set(on),
    fps,
  };
  return { time, at, length, playing };
}

/** Reserve seven pixels per label-medium character, including tenths even on a long clip. */
function timeWidth(duration: number) {
  const total = lengthOf(duration).length;
  return 7 * (Math.max('9.9 s'.length, total) + ' / '.length + total);
}

/** ▶/❚❚, the play bar and where it is of how long, as under the preview's frame. `testID` names the row's parts:
 * `<testID>-play`, `-bar`, `-time`. */
export function MediaBar(props: { time: TimeSource; title: string; disabled?: boolean; onDown?: () => void; testID: string }) {
  const time = () => props.time;
  return (
    <View class="flex-row items-center gap-(--space-3)">
      <IconButton
        icon={time().playing() ? 'pause' : 'play'}
        label={tr(time().playing() ? 'market.media.pause' : 'market.media.play', { title: props.title })}
        variant="filled"
        disabled={props.disabled}
        onPress={() => time().play(!time().playing())}
        testID={`${props.testID}-play`}
      />
      {/* how time moves here, on a pause over the bar: as in the preview */}
      <View class="min-w-0 flex-1 flex-row items-center" tooltip={<Hint>{tr('preview.time_hint')}</Hint>}>
        <Slider
          value={time().at()}
          min={0}
          max={time().length() || 1}
          step={1 / time().fps()}
          onStart={() => {
            props.onDown?.();
            time().play(false);
          }}
          onChange={(t) => time().seek(t)}
          label={tr('preview.time')}
          text={lengthOf(time().at())}
          time
          size="lg"
          testID={`${props.testID}-bar`}
          handleTestID={`${props.testID}-handle`}
        />
      </View>
      <Text
        class="shrink-0 text-right tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
        style={{ width: timeWidth(time().length()) }}
        testID={`${props.testID}-time`}
      >{`${lengthOf(time().at())} / ${lengthOf(time().length())}`}</Text>
    </View>
  );
}

/** The gestures on a frame and the room around it, on `time`: `width` is the frame's width. */
export function scrubbing(time: TimeSource, width: () => number, on: () => boolean = () => time.length() > 0) {
  const around = dragTime(width, on, undefined, time);
  return {
    held: around.held,
    /** On the room (or the frame): held and dragged sideways it scrubs, a tap plays or pauses. */
    drag: around.props,
    /** On the body around the frame: only a sideways swipe scrubs. */
    aroundWheel: aroundWheel(width, on, time),
    /** On the frame: the frame's wheel rules. */
    frameWheel: frameWheel(width, on, time),
  };
}

/** The preview tab's player: the frame at the top of the room, the largest of its `aspect` that fits, with `children`
 * drawn in it, and the play bar under it. A press anywhere in the room (the frame too: nothing here is picked) drags
 * time or taps play; a swipe over the frame scrubs by the frame's rules, and anywhere else in the tab by the body's
 * (`bodyWheel`, which the tab puts on its whole body). */
export function Player(props: {
  time: TimeSource;
  aspect: number;
  title: string;
  ready?: boolean;
  progress?: () => number;
  children: JSX.Element;
  /** In a page that scrolls (an item's or a package's own view): the frame as wide as the page, its height from its
   * aspect, rather than the largest that fits the room. */
  inline?: boolean;
  /** Hands the tab the body's wheel listener. */
  bodyWheel?: (wheel: ReturnType<typeof scrubbing>['aroundWheel']) => void;
  testID: string;
}) {
  const room = signal({ width: 0, height: 0 });
  const frame = () => {
    const { width, height } = room();
    if (props.inline) return { width: Math.floor(width), height: Math.floor(width / props.aspect) };
    const h = Math.max(0, Math.min(height, width / props.aspect));
    return { width: Math.floor(h * props.aspect), height: Math.floor(h) };
  };
  const g = scrubbing(props.time, () => frame().width);
  props.bodyWheel?.(g.aroundWheel);
  return (
    <View class={props.inline ? 'gap-(--space-2)' : 'flex-1 gap-(--space-3)'}>
      <View
        class={props.inline ? 'w-full' : 'flex-1 items-center justify-start'}
        style={{ cursor: scrubCursor(g.held()), ...(props.inline ? { aspectRatio: props.aspect } : {}) }}
        onLayout={bind((e) => room.set({ width: e.bounds.size.width, height: e.bounds.size.height }))}
        {...g.drag}
        testID={`${props.testID}-room`}
      >
        <View class="overflow-hidden rounded-(--radius-lg) bg-surface-container-lowest" style={frame()} testID={`${props.testID}-frame`}>
          {props.children}
          {/* over the clip or the stage's web view, so its presses and wheel come here rather than to the player inside */}
          {/* inline, in a page that scrolls: only a sideways swipe scrubs, so the wheel up and down scrolls the page */}
          <View class="absolute inset-0" style={{ cursor: scrubCursor(g.held()) }} onWheel={props.inline ? g.aroundWheel : g.frameWheel} />
        </View>
      </View>
      {props.ready === false ? (
        <View class="h-10 justify-center">
          <LinearProgress value={props.progress} testID={`${props.testID}-progress`} />
        </View>
      ) : (
        <MediaBar time={props.time} title={props.title} testID={props.testID} />
      )}
    </View>
  );
}
