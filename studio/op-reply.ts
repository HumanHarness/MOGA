// The operation API's envelope. An unreadable response is a transport failure, not a failed operation.
export class UnreadableOpReply extends Error {
  readonly retryable: boolean;

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, options);
    this.retryable = (status >= 200 && status < 300) || status === 408 || status === 429 || (status >= 500 && status < 600);
  }
}

export async function jsonReply<T>(response: Response, describe: (status: number) => string): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (cause) {
    throw new UnreadableOpReply(describe(response.status), response.status, { cause });
  }
}

export async function operationResult<T>(response: Response, describe: (status: number) => string): Promise<T> {
  const body = await jsonReply<{ ok?: unknown; result?: T; error?: unknown; ref?: unknown } | null>(response, describe);
  if (body?.ok === false && typeof body.error === 'string') throw Object.assign(new Error(body.error), typeof body.ref === 'string' ? { ref: body.ref } : {});
  if (response.ok && body?.ok === true) return body.result as T;
  throw new UnreadableOpReply(describe(response.status), response.status);
}

/** Retry only reads (preview documents or an existing job); never repeat the operation that created the job. */
export async function retryReadReply<T>(
  read: () => Promise<T>,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((ok) => setTimeout(ok, ms)),
  current: () => boolean = () => true,
): Promise<T> {
  const delays = [400, 800];
  for (const delay of delays) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof UnreadableOpReply && error.retryable)) throw error;
      if (!current()) throw error;
      await wait(delay);
      if (!current()) throw error;
    }
  }
  return read();
}
