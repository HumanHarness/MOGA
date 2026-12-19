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

/** Runs one of MOGA's operations, when extension.json asks for it and the person let it. Rejects with why it was refused. */
export const call = <T = unknown>(operation: string, input: Record<string, unknown> = {}): Promise<T> =>
  host.call('moga', { operation, input }, { timeout: 0 }) as Promise<T>;
