// The preview's stage: its web view, the part of the frame that shows (preview-zoom.tsx), and the mark the native
// check looks for once it has drawn.
import { View } from 'nsh';
import { spot } from '../ui/spot';
import { ready } from './preview-stage';
import { stageHtml } from './stage-page';
import { StageView } from './stage-view';

/** The web view follows its mask throughout a panel resize. Releasing the handle changes no outer transform. */
export function StageFrame(props: {
  /** A zoom or pan under way (preview-zoom.tsx): the stage keeps the size it was drawn at, moved and scaled. */
  gliding?: () => { width: number; height: number; x: number; y: number; k: number } | null;
}) {
  const style = () => {
    const g = props.gliding?.();
    if (!g) return undefined;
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
