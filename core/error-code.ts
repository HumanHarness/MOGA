// The errors a person meets most in the Studio carry a stable code and the values it names, so the Studio can say them
// in its language. The message stays as written, in English: it is what an agent and the log read, and what the
// person copies with the error. A code is given where the error is thrown, never found from the message's words.

/** Every code, with the values its words name. */
export const ERROR_CODES = {
  'composition/missing': ['name'],
  'composition/taken': ['name'],
  'element/missing': ['id'],
  'element/taken': ['id'],
  'element/locked': ['id'],
  'element/on_locked_track': ['id', 'n'],
  'track/locked': ['n'],
  'media/memory': [],
  'media/missing': ['name'],
  'asset/missing': ['name'],
  'asset/taken': ['name'],
  'branch/unknown': ['branch'],
  'timeline/changed': [],
  'account/signed_out': [],
  'hub/offline': [],
  'download/cancelled': [],
  'download/gave_up': ['tries'],
  'cloud/full': ['used', 'quota'],
  'sync/access_ended': [],
  'sync/copy_busy': [],
  'sync/upgrade': [],
  'bake/changed': [],
  'bake/compile': [],
  'bake/window': ['element'],
  'bake/limit': [],
  'bake/clock': ['element'],
  'bake/missing': ['element', 'attr'],
  'bake/not_number': ['element', 'attr'],
  'bake/not_expression': ['element', 'attr'],
  'bake/context': ['element', 'attr'],
  'bake/inputs': ['element', 'attr'],
  'bake/none': [],
  'bake/unverified': ['element', 'attr', 'frame'],
  'ask/unknown': [],
  'ask/revoked': [],
  'ask/cancelled': [],
  'ask/taken_over': [],
  'ask/given_up': [],
  'ask/home_read': [],
  'ask/offline': [],
  'camera/focus_target': ['camera'],
  'camera/focus_written': ['camera'],
  'camera/follow_target': ['camera'],
  'camera/follow_written': ['camera'],
  'colour/breaks_delivery': ['display', 'view'],
  'colour/view_not_display': ['display', 'view'],
  'extension/denied': ['name'],
  'extension/stale': ['name'],
  'extension/incompatible': ['name'],
} as const satisfies Record<string, readonly string[]>;

export type ErrorCode = keyof typeof ERROR_CODES;
export type ErrorArgs<C extends ErrorCode = ErrorCode> = { [K in (typeof ERROR_CODES)[C][number]]: string | number | undefined };
/** An error with its code: `code` and `args` go with the message to the caller (server/http.ts `failed`). */
export type CodedError<C extends ErrorCode = ErrorCode> = Error & { code: C; args: ErrorArgs<C> };

export const isErrorCode = (c: unknown): c is ErrorCode => typeof c === 'string' && Object.hasOwn(ERROR_CODES, c);

/** An error that says `message` and carries `code` with its values. */
export function coded<C extends ErrorCode>(code: C, args: ErrorArgs<C>, message: string): CodedError<C> {
  return Object.assign(new Error(message), { code, args });
}

/** A refusal a function answers rather than throws (the TSX edits, core/tsx-attr.ts): why, and its code when it has one. */
export type Refusal = { why: string; code?: ErrorCode; args?: Record<string, string | number | undefined> };

/** A refusal as an error to throw, with its code when it has one. */
export function refused(r: Refusal): Error {
  return r.code ? Object.assign(new Error(r.why), { code: r.code, args: r.args ?? {} }) : new Error(r.why);
}

/** The code and values an error carries, for an answer to send; none for any other error (a file system's ENOENT, a
 * refusal's own code). */
export function errorCode(e: unknown): { code: ErrorCode; args: Record<string, string> } | undefined {
  const c = (e as { code?: unknown } | null)?.code;
  if (!isErrorCode(c)) return undefined;
  const args = (e as { args?: unknown }).args;
  const out: Record<string, string> = {};
  for (const k of ERROR_CODES[c] as readonly string[]) {
    const v = (args as Record<string, unknown> | undefined)?.[k];
    out[k] = typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  }
  return { code: c, args: out };
}
