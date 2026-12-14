// The Chromium (CEF) the desktop app downloads the first time the preview draws a live <Html> page (ops/cef.ts,
// server/pages.ts): heard on the project's event stream (live.ts) and shown in the snack bar, which stays while it
// downloads and says when it is ready or why it failed. The preview draws without the pages meanwhile.
import { t as tr } from 'nsh/i18n';
import { tell } from '../store';

/** ops/cef.ts's CefEvent: how far a download is, that it is done, or why it failed. */
export type CefEvent = { done: number; total: number } | { ready: true } | { error: string };

export function chromiumHeard(e: CefEvent) {
  if ('error' in e) return tell(tr('chromium.failed', { why: e.error }), undefined, true);
  if ('ready' in e) return tell(tr('chromium.ready'));
  const pct = e.total ? Math.floor((e.done / e.total) * 100) : 0;
  tell(tr('chromium.downloading', { pct: String(pct) }), undefined, true);
}
