// Calls between the tab's page and its engine worker (docs: "Web engine in a worker"). Each side answers the calls
// it has handlers for and can call the other's; a call's answer comes back on the same channel, its transferable parts
// (pictures, bytes) moved, not copied. Messages of other kinds on the channel (the service worker's requests) are left
// to whoever else listens.
type End = { postMessage(m: unknown, transfer?: Transferable[]): void; addEventListener(type: 'message', f: (e: MessageEvent) => void): void };
type Call = { rpc: number; call: string; args: unknown[] };
type Answer = { rpc: number; ok?: unknown; error?: string };
export type Handlers = Record<string, (...args: any[]) => unknown>;

/** A result that moves `transfer` to the caller rather than copying it. */
export const moving = <T>(value: T, transfer: Transferable[]) => ({ [MOVE]: true, value, transfer }) as unknown as T;
const MOVE = '__mogaMove';
const unwrap = (v: unknown): { value: unknown; transfer: Transferable[] } =>
  v && typeof v === 'object' && (v as Record<string, unknown>)[MOVE] ? (v as { value: unknown; transfer: Transferable[] }) : { value: v, transfer: [] };

export function channel(end: End, handlers: Handlers = {}) {
  let next = 0;
  const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  end.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as Partial<Call & Answer> | null;
    if (!d || typeof d.rpc !== 'number') return;
    const id = d.rpc;
    if (typeof d.call === 'string') {
      const f = handlers[d.call];
      Promise.resolve()
        .then(() => {
          if (!f) throw new Error(`no handler for ${d.call}`);
          return f(...(d.args ?? []));
        })
        .then(
          (r) => {
            const { value, transfer } = unwrap(r);
            end.postMessage({ rpc: id, ok: value } satisfies Answer, transfer);
          },
          (err: Error) => end.postMessage({ rpc: id, error: err?.message ?? String(err) } satisfies Answer),
        );
      return;
    }
    const w = waiting.get(d.rpc);
    if (!w) return;
    waiting.delete(d.rpc);
    if ('error' in d && d.error !== undefined) w.fail(new Error(d.error));
    else w.ok(d.ok);
  });
  return {
    /** Calls the other side's handler `name`; `transfer` moves those parts of the arguments. */
    call<T>(name: string, args: unknown[] = [], transfer: Transferable[] = []): Promise<T> {
      const rpc = ++next;
      return new Promise<T>((ok, fail) => {
        waiting.set(rpc, { ok: ok as (v: unknown) => void, fail });
        end.postMessage({ rpc, call: name, args } satisfies Call, transfer);
      });
    },
  };
}
export type Channel = ReturnType<typeof channel>;
