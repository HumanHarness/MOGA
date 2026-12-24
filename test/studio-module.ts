// A module of the Studio run on its own in Node, with what it imports stood in by a test: signals are plain values, one
// window is open, and anything a test does not name does nothing.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

export const signal = <T>(value: T) => Object.assign(() => value, { set: (next: T) => (value = next), update: (f: (v: T) => T) => (value = f(value)) });
export const noop = () => undefined;
const win = { run: (f: () => unknown) => f() };

/** `file` from studio/features. `own`: what it imports, by name; `inner`: names of it to export too; `seen`: the props of
 * each element it makes; `clock`: timers and `performance` of the test's own. */
export function run(file: string, own: Record<string, unknown>, inner: string[] = [], seen: Record<string, unknown>[] = [], clock: object = {}) {
  const source = readFileSync(new URL('../studio/features/' + file, import.meta.url), 'utf8');
  const { code } = transformSync(source, { loader: file.endsWith('tsx') ? 'tsx' : 'ts', format: 'cjs', jsxFactory: 'jsx' });
  const imports: Record<string, unknown> = {
    signal,
    scoped: signal,
    computed: (f: unknown) => f,
    scopedComputed: (f: unknown) => f,
    untracked: (f: () => unknown) => f(),
    bind: (f: unknown) => f,
    here: () => win,
    perScope: (f: (w: object) => unknown) => {
      const value = f(win);
      return () => value;
    },
    ...own,
  };
  const module = { exports: {} as Record<string, any> };
  runInNewContext(code + inner.map((name) => `;module.exports.${name} = ${name};`).join(''), {
    module,
    require: () => new Proxy(imports, { get: (t, k: string) => t[k] ?? noop }),
    Promise,
    performance,
    setTimeout,
    clearTimeout,
    ...clock,
    If: 'If',
    jsx: (_tag: unknown, props: Record<string, unknown> | null) => (seen.push(props ?? {}), props),
  });
  return module.exports;
}
