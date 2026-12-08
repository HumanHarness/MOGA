// The preview's stage: its web view, the part of the frame that shows (preview-zoom.tsx), and the mark the native
// check looks for once it has drawn.
import { View } from 'nsh';
import { spot } from '../ui/spot';
import { ready, stageHtml } from './preview-stage';
import { StageView } from './stage-view';

export function StageFrame() {
  return (
    <View ref={spot('stage-frame')} class="absolute inset-0 overflow-hidden" testID="stage-frame">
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
