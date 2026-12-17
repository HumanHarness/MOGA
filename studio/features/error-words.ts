// What a person reads for an error: an error MOGA gave a code (core/error-code.ts) is said in the Studio's language
// with its values; any other error keeps its message as written. The message itself stays on the error, and goes
// with the reference when the error is copied (error-notice.ts errorReport).
import { t as tr } from 'nsh/i18n';
import { errorCode, type ErrorCode } from '../../core/error-code.ts';

/** The locale key that words a code: `element/locked` is `error.element_locked`. */
export const errorKey = (code: ErrorCode) => `error.${code.replace('/', '_')}` as Parameters<typeof tr>[0];

export function errorWords(e: unknown): string {
  const c = errorCode(e);
  if (c) return tr(errorKey(c.code), c.args);
  return String((e as Error | undefined)?.message ?? e);
}
