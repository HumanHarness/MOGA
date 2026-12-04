// A model a service will not answer for now: too many requests (rate) or its quota or balance used up (quota). The
// service's refusal is read once (status, Retry-After and the reset headers, the error's words) and kept per service and
// model, so the reply says why it stopped and when to try again, and the model picker marks the model until then. A
// model that answers again is no longer marked.

export type LimitKind = 'rate' | 'quota';
export type Limit = {
  kind: LimitKind;
  provider: string;
  model: string;
  /** When it can be tried again (ms since 1970), when the service said. */
  until?: number;
  /** The service's own words. */
  detail?: string;
};

const QUOTA =
  /insufficient[_ ]?(quota|balance|credits?|funds)|quota|exceeded your current|billing|out of credits|credit balance|payment required|usage limit|monthly (limit|allowance)|weekly limit|resource[_ ]?exhausted/i;

/** A duration a header or body says: seconds ("30", "1.5"), Go's "1m30s" / "250ms", or an HTTP date. */
function duration(v: string | null | undefined, now: number): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) * 1000;
  const parts = [...s.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
  if (parts.length && parts.map((p) => p[0]).join('') === s)
    return parts.reduce((t, [, n, u]) => t + Number(n) * (u === 'ms' ? 1 : u === 's' ? 1000 : u === 'm' ? 60_000 : 3_600_000), 0);
  const at = Date.parse(s);
  return Number.isFinite(at) ? Math.max(0, at - now) : undefined;
}

/** A reset time: epoch seconds or milliseconds (OpenRouter's x-ratelimit-reset), an ISO date, or a duration. */
function reset(v: string | null | undefined, now: number): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d{12,}$/.test(s)) return Number(s);
  if (/^\d{10}(\.\d+)?$/.test(s)) return Number(s) * 1000;
  if (/^\d{4}-\d\d-\d\d/.test(s)) {
    const at = Date.parse(s);
    return Number.isFinite(at) ? at : undefined;
  }
  const d = duration(s, now);
  return d === undefined ? undefined : now + d;
}

const rec = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});

/** What a refused answer means: a rate limit or a used-up quota, and until when; null for any other failure. */
export function readLimit(
  status: number,
  headers: { get(name: string): string | null },
  body: unknown,
  now = Date.now(),
): { kind: LimitKind; until?: number; detail?: string } | null {
  const err = rec(rec(body).error);
  const detail = String(err.message ?? rec(body).message ?? (typeof rec(body).error === 'string' ? rec(body).error : '') ?? '').slice(0, 300) || undefined;
  const words = `${err.type ?? ''} ${err.code ?? ''} ${err.status ?? ''} ${detail ?? ''}`;
  const quota = status === 402 || (status === 429 && QUOTA.test(words)) || (status === 403 && QUOTA.test(words));
  if (status !== 429 && !quota) return null;
  const after = duration(headers.get('retry-after'), now);
  // Gemini says when in its error's details (RetryInfo.retryDelay), OpenCode Go's usage says resetsAt
  const retryDelay = (Array.isArray(err.details) ? err.details : []).map((d: unknown) => rec(d).retryDelay).find(Boolean);
  const until =
    (after !== undefined ? now + after : undefined) ??
    reset(headers.get('x-ratelimit-reset'), now) ??
    reset(headers.get('x-ratelimit-reset-requests'), now) ??
    reset(headers.get('x-ratelimit-reset-tokens'), now) ??
    (retryDelay ? now + (duration(String(retryDelay), now) ?? 0) : undefined) ??
    reset(err.resetsAt ?? err.resets_at ?? rec(body).resetsAt, now);
  return { kind: quota ? 'quota' : 'rate', ...(until && until > now ? { until } : {}), ...(detail ? { detail } : {}) };
}

/** A refused model call, with what it means. */
export class LimitError extends Error {
  readonly limit: Limit;
  constructor(limit: Limit) {
    const when = limit.until ? ` until ${new Date(limit.until).toISOString()}` : '';
    super(
      limit.kind === 'quota'
        ? `${limit.model} has used up its quota on ${limit.provider}${when}${limit.detail ? `: ${limit.detail}` : ''}`
        : `${limit.model} is rate limited on ${limit.provider}${when}${limit.detail ? `: ${limit.detail}` : ''}`,
    );
    this.name = 'LimitError';
    this.limit = limit;
  }
}

/** A rate limit the service gave no time for is taken to last this long. */
export const RATE_HOLD = 60_000;
const held = new Map<string, Limit & { at: number }>();
const key = (provider: string, model: string) => `${provider}\u0001${model}`;

export function noteLimit(l: Limit, now = Date.now()) {
  held.set(key(l.provider, l.model), { ...l, at: now });
}
export function clearLimit(provider: string, model: string) {
  held.delete(key(provider, model));
}
/** The limit a model is under now, if any: a rate limit ends at its time (or a minute on); a used-up quota stays until
 * its time, or until the model answers again. */
export function limitOf(provider: string, model: string, now = Date.now()): Limit | undefined {
  const l = held.get(key(provider, model));
  if (!l) return undefined;
  const end = l.until ?? (l.kind === 'rate' ? l.at + RATE_HOLD : Infinity);
  if (end <= now) {
    held.delete(key(provider, model));
    return undefined;
  }
  const { at: _at, ...limit } = l;
  return limit;
}

/** What a failed reply keeps of its error: its words, and the limit when it was one (the reply in chat says it plainly). */
export type Failure = { error?: string; limit?: Limit };
export const failure = (e: Error): Failure => ({ error: e.message, ...(e instanceof LimitError ? { limit: e.limit } : {}) });
