// The preview's stage page in its web view. Gone (a text, a picture or a compare shown instead, or started again), it
// is released: nothing waits on a page that is no longer there (the covers' hold, the watchdog in preview-stage.ts).
import { cleanup, WebView, type WebViewRef } from 'nsh';
import { base, SERVED } from '../api';
import { bind, here } from '../scope';
import { attachStage, onMessage, releaseStage, stageSrc } from './preview-stage';
import { nativeStageShown, stagePage, stageHtml } from './stage-page';
import { EngineView } from './native-stage';
import { stageViewpoint } from './viewpoint';

export function StageView() {
  // the engine's preview drawn natively (#1499), where the engine page would show. An If, not a ternary: the ternary
  // runs again on every signal the web view reads as it is made (its src), which made a new page each time
  return (
    <If when={nativeStageShown()} else={<WebStageView />}>
      <EngineView attach={attachStage} release={releaseStage} onMessage={onMessage} viewpoint={stageViewpoint} testID="stage" />
    </If>
  );
}

function WebStageView() {
  const w = here();
  let mine: WebViewRef | null = null;
  cleanup(() => w.run(() => releaseStage(mine)));
  return (
    <WebView
      ref={bind((r: WebViewRef | null) => {
        if (r) mine = r;
        attachStage(r);
      })}
      src={stageSrc() || undefined}
      html={stageSrc() ? undefined : stageHtml()}
      baseUrl={`${base()}/runtime/${stagePage()}.html${SERVED ? '?served=1' : ''}`}
      scrollable={false}
      onMessage={bind((e) => onMessage(e.data, mine))}
      class="absolute inset-0"
      testID="stage"
    />
  );
}
