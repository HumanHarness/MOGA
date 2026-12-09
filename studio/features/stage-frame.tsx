// The preview's stage: its web view, the part of the frame that shows (preview-zoom.tsx), and the mark the native
// check looks for once it has drawn.
import { computed, untracked, View } from 'nsh';
import { layoutDragging } from '../ui/collapse';
import { spot } from '../ui/spot';
import { here } from '../scope';
import { ready, sendView, stageHtml } from './preview-stage';
import { StageView } from './stage-view';

/** `size`: the frame's box the stage fills. While a panel or its edge is dragged, the stage keeps the size it had when the
 * drag began, scaled to the box as it goes: laid out and drawn again at each step, a heavy composition's page cannot keep
 * up, and in WebKit (Safari, an iPad) the UI waits on it. Let go, it takes the box's size and is told where the frame is. */
export function StageFrame(props: {
  size: { width: number; height: number };
  /** A zoom or pan under way (preview-zoom.tsx): the stage keeps the size it was drawn at, moved and scaled. */
  gliding?: () => { width: number; height: number; x: number; y: number; k: number } | null;
}) {
  const w = here();
  let kept: { width: number; height: number } | null = null;
  const held = computed(() => {
    if (!layoutDragging()) {
      if (kept) queueMicrotask(() => w.run(sendView));
      kept = null;
      return null;
    }
    kept ??= untracked(() => ({ ...props.size }));
    return kept;
  });
  const style = () => {
    const h = held();
    const g = props.gliding?.();
    if ((!h || !h.width) && g)
      return {
        left: 0,
        top: 0,
        right: undefined,
        bottom: undefined,
        width: g.width,
        height: g.height,
        transform: [{ translateX: g.x }, { translateY: g.y }, { scale: g.k }],
        transformOrigin: 'top left',
      };
    if (!h || !h.width) return undefined;
    const k = props.size.width / h.width;
    return { left: 0, top: 0, right: undefined, bottom: undefined, width: h.width, height: h.height, scale: k, transformOrigin: 'top left' };
  };
  return (
    <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden" style={style()} testID="stage-frame">
      <If when={stageHtml()}>
        <StageView />
      </If>
      {/* the stage says when it has drawn the composition (stage-ready): the native check (test/native.test.tsx) tells a
      stage that never loaded from a picture that misses the WebView */}
      <If when={ready()}>
        <View class="absolute left-0 top-0 h-px w-px" style={{ pointerEvents: 'none' }} testID="stage-ready" />
      </If>
    </View>
  );
}
