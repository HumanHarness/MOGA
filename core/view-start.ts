// Starts a view in its sandbox and says it drew itself, or what went wrong: until then the version before it stays
// (ops/panel/view.ts).
import { host, mount, type JSX } from 'nsh';

/** Asked by the Studio every few seconds: NSH stops a sandbox that runs out of memory and says so to nobody. */
host.on('moga-alive', () => void host.call('moga', { alive: true }));

export function start(load: () => Promise<{ default?: unknown }>) {
  void load()
    .then(({ default: view }) => {
      if (typeof view !== 'function') throw new Error('The view’s file exports no component: export default function View() { … }');
      mount(view as () => JSX.Element);
      return host.call('moga', { ready: true });
    })
    .catch((e: unknown) => host.call('moga', { failed: String(e) }));
}
