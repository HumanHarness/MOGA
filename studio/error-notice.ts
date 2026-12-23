// An error said at the bottom of the window. A notice (`tell` in store.ts) goes after a few seconds; an error stays until
// the person closes it, since they may need to read it twice, report it or look for why, with what that takes right
// there: the error to copy (what was said, the message, its reference in the log, where it happened) and the log to
// download (`export_logs` for its reference). A newer error takes its place; notices keep showing beside it.
import { platform } from 'nsh';
import { here, perScope, scoped } from './scope';
import { noteError, type RefError } from './log';
import { WEB } from './api';

export type ErrorNotice = {
  /** What the person reads: in their language, often with the message inside. */
  text: string;
  /** The error's own words. */
  message: string;
  /** Its reference in the log (Settings › Diagnostics, `moga logs <ref>`). */
  ref: string;
  /** More to copy with it (the preview's diagnosis). */
  details?: () => string;
  at: string;
};
export const errorNotice = scoped<ErrorNotice | null>(null);
/** A short word on what just happened (撤回了…, 引用了…), shown for a moment at the bottom of the window as a snack bar:
 * above all when it happened in another panel than the one pressed. `action` offers one step on (撤回, 去看看). One that `stays`
 * does so until it is closed, which calls `closed`, or another takes its place. */
export type Notice = { text: string; action?: { label: string; run: () => void }; stays?: boolean; closed?: () => void };
export const notice = scoped<Notice | null>(null);
const noticeTimer = perScope(() => ({ id: undefined as ReturnType<typeof setTimeout> | undefined, kept: undefined as string | undefined }));
export function tell(text: string, action?: Notice['action'], stay: boolean | (() => void) = false /* until closed (which calls it), pressed or replaced */) {
  const s = here();
  if (!action && noticeTimer().kept === text) {
    noticeTimer().kept = undefined;
    return;
  }
  noticeTimer().kept = undefined;
  notice.set({ text, action, ...(stay ? { stays: true } : {}), ...(typeof stay === 'function' ? { closed: stay } : {}) });
  clearTimeout(noticeTimer().id);
  if (!stay) noticeTimer().id = setTimeout(() => s.run(() => notice.set(null)), action ? 6000 : 3000);
}
/** Shows a notice and prevents a follow-up `tell(keepFor)` from the same failed call from overwriting it. */
export function tellOnce(text: string, keepFor: string, action?: Notice['action'], stay = false) {
  const s = here();
  tell(text, action, stay);
  noticeTimer().kept = keepFor;
  queueMicrotask(() => {
    if (!s.closed)
      s.run(() => {
        if (noticeTimer().kept === keepFor) noticeTimer().kept = undefined;
      });
  });
}
/** Errors said already in other words (features/read-only.tsx: a change refused on a project this device only views),
 * not said again as an error. */
export const toldElsewhere: { is?: (e: Error) => boolean } = {};

/** Says an error until it is closed. `err` is what was thrown (an operation's error keeps MOGA's reference), or a
 * message; without one the text is the error. */
export function tellError(text: string, err?: unknown, details?: () => string) {
  if (err instanceof Error && toldElsewhere.is?.(err)) return;
  const e = err instanceof Error ? (err as RefError) : new Error(err === undefined ? text : String(err));
  const ref = (e as RefError).ref ?? noteError('studio.error', e);
  errorNotice.set({ text, message: e.message, ref, details, at: new Date().toISOString() });
}

/** The error as a person pastes it into a report. */
export function errorReport(n: ErrorNotice): string {
  const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent;
  const lines = [n.text];
  if (n.message && n.message !== n.text) lines.push(n.message);
  lines.push('', `ref: ${n.ref}`, `when: ${n.at}`, `app: ${WEB ? 'web' : 'desktop'} · ${platform.os}`);
  if (ua) lines.push(`browser: ${ua}`);
  const more = n.details?.();
  if (more) lines.push('', more);
  return lines.join('\n');
}
