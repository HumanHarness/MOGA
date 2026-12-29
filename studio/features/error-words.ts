// What a person reads for an error: an error MOGA gave a code (core/error-code.ts) is said in the Studio's language
// with its values; any other error keeps its message as written. The message itself stays on the error, and goes
// with the reference when the error is copied (error-notice.ts errorReport).
import { t as tr } from 'nsh/i18n';
import { errorCode, type ErrorCode } from '../../core/error-code.ts';
import { size } from './sizes';

/** The locale key that words a code: `element/locked` is `error.element_locked`. */
export const errorKey = (code: ErrorCode) => `error.${code.replace('/', '_')}` as Parameters<typeof tr>[0];

/** Values sent as a number of bytes, written as the Studio writes sizes. */
const SIZES: Partial<Record<ErrorCode, string[]>> = { 'cloud/full': ['used', 'quota'], 'export/disk': ['short'] };

export function errorWords(e: unknown): string {
  const c = errorCode(e);
  if (c?.code === 'cloud/full' && !(c.args.used && c.args.quota)) return tr('cloud.space_full'); // an older Hub's, without its numbers
  if (c) return tr(errorKey(c.code), sized(c.code, c.args));
  return String((e as Error | undefined)?.message ?? e);
}

function sized(code: ErrorCode, args: Record<string, string>): Record<string, string> {
  const out = { ...args };
  for (const k of SIZES[code] ?? []) if (out[k] && Number.isFinite(Number(out[k]))) out[k] = size(Number(out[k]));
  return out;
}
