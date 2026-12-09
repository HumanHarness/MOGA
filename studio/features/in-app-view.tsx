// The web view MOGA runs in on the phone app (in-app.ts): the engine page, out of sight and never touched, kept for as
// long as the app runs. It is mounted once, beside the first window's content.
import { View, WebView, type WebViewRef } from 'nsh';
import { connect, enginePage, failEngine, heard, inApp } from '../in-app';
import { note } from '../log';

/** Small and all but see-through, never quite hidden: a web view laid out at no size never loads its page on some
 * systems, and one at one point and fully see-through never painted the stage frames it bakes from (WebKit holds still a
 * page it takes for unseen, as it holds an iframe off screen: web/src/stage.ts), so a bake in the app never ended. The
 * size is the bake's stage frame as web/src/stage.ts shrinks it (a 1080p composition at 0.05). */
const HIDDEN = { position: 'absolute', left: 0, top: 0, width: 96, height: 54, opacity: 0.01 } as const;

export function InAppMoga() {
  return (
    <If when={inApp()}>
      <View style={{ ...HIDDEN, pointerEvents: 'none' }} testID="in-app-moga">
        <WebView
          src={enginePage()}
          class="flex-1"
          ref={(r: WebViewRef) => connect((s) => r.postMessage(s))}
          onMessage={(e) => heard(e.data)}
          onError={(e) => {
            failEngine(e.message);
            note('error', 'studio.in_app.failed', { data: { message: e.message, code: e.code ?? null } });
          }}
        />
      </View>
    </If>
  );
}
