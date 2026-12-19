// @moga/extension, what a view of an extension imports besides `nsh` (docs/decisions/tool-panels.md, "Views"). It runs in
// the extension's own sandbox.
import { host, signal } from 'nsh';

/** Where the person is in the Studio. */
export type MogaContext = {
  /** The open composition (compositions/<name>.tsx), or null. */
  path: string | null;
  /** The selected element, as read_tsx and set_tsx_attrs name it, or null. */
  element: string | null;
  /** Seconds in the composition. */
  playhead: number;
  theme: 'light' | 'dark';
};
const context = signal<MogaContext>({ path: null, element: null, playhead: 0, theme: 'light' });
host.on('moga', (c) => context.set(c as MogaContext));

/** Read in a component, it follows the Studio: `moga().element`. */
export const moga = (): MogaContext => context();

export type Answer = {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  text(): string;
  json<T = unknown>(): T;
  /** A picture or sound as an address `Image` and `Audio` take. */
  dataUrl(): string;
};
/** Asks an address on a host that extension.json names in `grants.network` and the person accepted. It goes out from MOGA,
 * since a view has no network of its own. A redirect is answered, not followed; an answer holds at most 16 MB. */
export async function fetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Answer> {
  const r = await call<{ status: number; headers: Record<string, string>; text?: string; base64?: string }>('fetch', { ...init, url });
  const text = () => {
    if (r.text === undefined) throw new Error('This answer is not text');
    return r.text;
  };
  return {
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    headers: r.headers,
    text,
    json: <T>() => JSON.parse(text()) as T,
    dataUrl: () => {
      if (r.base64 === undefined) throw new Error('This answer is text');
      return `data:${r.headers['content-type'] ?? 'application/octet-stream'};base64,${r.base64}`;
    },
  };
}

/** Runs one of MOGA's operations, when extension.json asks for it and the person let it. Rejects with why it was refused. */
export const call = <T = unknown>(operation: string, input: Record<string, unknown> = {}): Promise<T> =>
  host.call('moga', { operation, input }, { timeout: 0 }) as Promise<T>;
