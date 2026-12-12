// One request to a model service, asked again until it is answered (DP8, decision 0011). A long turn makes dozens of
// requests, and one refused should not end it. Each way a request can fail is its own error:
//   Busy     a 429 or 5xx the service will get over: asked again after its Retry-After, else a growing wait
//   Quiet    no whole answer within RETRY.wait (a connection that went quiet): asked again at once
//   Dropped  the connection dropped ("fetch failed", not an unknown host): asked again after a growing wait
// A used-up quota, or a rate limit longer than WAIT_MAX, is not waited out: the answer goes back at once and the turn
// says so (limits.ts). So does any other answer, and the last one once RETRY.tries are spent. The person's stop
// interrupts the request or the wait.
import { Data, Duration, Effect, Schedule } from 'effect';
import { readLimit } from './limits.ts';

export const RETRY = { tries: 8, ms: 2000, wait: Number(process.env.MOGA_REQUEST_MS ?? 240_000) };
export const WAIT_MAX = 60_000;

export type Answer = { res: Response; body: unknown };
export class Busy extends Data.TaggedError('Busy')<Answer & { after?: number }> {}
export class Quiet extends Data.TaggedError('Quiet')<{ ms: number }> {
  get message() {
    return `no answer within ${this.ms / 1000} s`;
  }
}
export class Dropped extends Data.TaggedError('Dropped')<{ error: Error }> {}
/** A failure not worth asking again for (a refused connection, an unknown host, a blocked page): the turn ends on it. */
export class Failed extends Data.TaggedError('Failed')<{ error: unknown }> {}
type Why = Busy | Quiet | Dropped | Failed;

const dropped = (e: unknown) => (e as Error)?.message === 'fetch failed' && (e as { cause?: { code?: string } }).cause?.code !== 'ENOTFOUND';

/** One try: the answer and its body, or why there is none. */
function attempt(send: (signal: AbortSignal) => Promise<Response>): Effect.Effect<Answer, Why> {
  const ask = Effect.tryPromise({
    try: async (signal) => {
      const res = await send(signal);
      // a body that is not JSON is an empty one, unless the time ran out while it came
      const body = await res.json().catch((e: Error) => (signal.aborted ? Promise.reject(e) : {}));
      return { res, body };
    },
    catch: (e): Why => (dropped(e) ? new Dropped({ error: e as Error }) : new Failed({ error: e })),
  });
  const timed = Effect.timeoutOrElse(ask, { duration: RETRY.wait, orElse: () => Effect.fail(new Quiet({ ms: RETRY.wait })) });
  return Effect.flatMap(timed, (a): Effect.Effect<Answer, Why> => {
    const { res, body } = a;
    if (res.status !== 429 && res.status < 500) return Effect.succeed(a);
    const now = Date.now();
    if (res.status === 429) {
      const limit = readLimit(429, res.headers, body ?? {}, now);
      if (limit && (limit.kind === 'quota' || (limit.until && limit.until - now > WAIT_MAX))) return Effect.succeed(a);
    }
    const after = Number(res.headers.get('retry-after'));
    return Effect.fail(new Busy({ res, body, ...(Number.isFinite(after) && after > 0 ? { after: after * 1000 } : {}) }));
  });
}

/** RETRY.ms, then twice as long each time, up to WAIT_MAX; a Busy answer's Retry-After instead; none after Quiet. */
const backoff = () =>
  Schedule.exponential(RETRY.ms).pipe(
    Schedule.modifyDelay(({ input, duration }) => {
      const why = input as Why;
      if (why._tag === 'Quiet') return Effect.succeed(Duration.zero);
      return Effect.succeed(Math.min(WAIT_MAX, why._tag === 'Busy' && why.after ? why.after : Duration.toMillis(duration)));
    }),
  );

/** Sends a request to a model service until it is answered (see above); `signal` is the person's stop. */
export function post(send: (signal: AbortSignal) => Promise<Response>, signal?: AbortSignal): Promise<Answer> {
  if (signal?.aborted) return Promise.reject(new Error('stopped'));
  const asked = attempt(send).pipe(
    Effect.retry({ schedule: backoff(), times: RETRY.tries - 1, while: (e: Why) => e._tag !== 'Failed' }),
    // the last busy answer is the answer: the turn reads its status and says what the service said
    Effect.catchTag('Busy', (b) => Effect.succeed({ res: b.res, body: b.body })),
  );
  return Effect.runPromise(
    asked.pipe(Effect.mapError((e) => (e._tag === 'Failed' ? e.error : e._tag === 'Dropped' ? e.error : new Error(e.message)))),
    signal ? { signal } : undefined,
  ).catch((e) => {
    throw signal?.aborted ? new Error('stopped') : e;
  });
}
