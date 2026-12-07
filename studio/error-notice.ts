// An error said at the bottom of the window. A notice (`tell` in store.ts) goes after a few seconds; an error stays until
// the person closes it, since they may need to read it twice, report it or look for why, with what that takes right
// there: the error to copy (what was said, the message, its reference in the log, where it happened) and the log to
// download (`export_logs` for its reference). A newer error takes its place; notices keep showing beside it.
import { platform } from 'nsh';
import { scoped } from './scope';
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
