// The web view MOGA runs in on the phone app (in-app.ts): the engine page, out of sight and never touched, kept for as
// long as the app runs. It is mounted once, beside the first window's content.
import { View, WebView, type WebViewRef } from 'nsh';
import { connect, enginePage, engineFailed, heard, inApp } from '../in-app';
import { note } from '../log';

/** One point square and see-through: a web view laid out at no size never loads its page on some systems. */
const HIDDEN = { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 } as const;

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
            engineFailed.set(e.message);
            note('error', 'studio.in_app.failed', { data: { message: e.message, code: e.code ?? null } });
          }}
        />
      </View>
    </If>
  );
}
