// Where a video clip holds one frame, hatched over the clip with 定格 on it (docs/decisions/media.md#freeze): a clip at
// speed 0 (freeze_frame cuts one in) all along, and a clip whose tail is dragged past the end of its file from where its
// file ends, as its last frame stays there (the engine keeps it). The stretches come with the rows
// (ops/registry/tsx-read.ts holdsOf); nothing on them is pressed.
import { Canvas, Text, token, View, type CanvasRenderingContext2D } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import type { Look } from '../ui/labels';

/** Wide enough to say what it is. */
const WORDS_PX = 36;

/** Thin diagonal strokes in the clip's colour. */
export function hatch(cx: CanvasRenderingContext2D, w: number, h: number, ink: Parameters<typeof token>[0]) {
  cx.clearRect(0, 0, w, h);
  cx.strokeStyle = token(ink) as string;
  cx.globalAlpha = 0.45;
  cx.lineWidth = 1;
  cx.beginPath();
  for (let x = -h; x < w; x += 5) {
    cx.moveTo(x, h);
    cx.lineTo(x + h, 0);
  }
  cx.stroke();
}

export function HoldSpans(props: { clip: RowClip; x: (t: number) => number; look: Look; picked: boolean }) {
  const look = () => props.look;
  return (
    <>
      {(props.clip.holds ?? []).map((h) => {
        const left = () => props.x(h.start) - props.x(props.clip.start);
        const width = () => props.x(h.end) - props.x(h.start);
        return (
          <View
            class="absolute top-0 bottom-0 justify-center overflow-hidden"
            style={{ left: left(), width: width(), pointerEvents: 'none' }}
            accessibilityLabel={tr('timeline.clip_hold')}
            testID={`timeline-hold-${props.clip.element}`}
          >
            <Canvas class="absolute inset-0" draw={(cx, size) => hatch(cx, size.width, size.height, props.picked ? 'background' : look().ink)} />
            {width() >= WORDS_PX ? (
              <Text
                class={`self-end pr-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${props.picked ? 'text-background' : look().on}`}
              >
                {tr('timeline.clip_hold')}
              </Text>
            ) : null}
          </View>
        );
      })}
    </>
  );
}
