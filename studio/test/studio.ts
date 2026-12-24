// The Studio as a test opens it: on a desktop, past the first run, on the `moga serve` that MOGA_SERVER names
// (scripts/studio-ui.ts gives each test file one of its own; else the one on the default port). A test that is on
// studio/test/ci.txt runs in CI without a window. The same test takes its pictures with `--target`.
import { open as openApp, type App } from 'nsh/test';
import { saved } from './pictures';

export { THEMES } from './pictures';

export type Studio = App & {
  /** The composition is on the preview: drawn, where a platform draws it. */
  staged(options?: { timeout?: number }): Promise<void>;
};

const STORED = {
  'moga.server': process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790',
  'moga.ask-analytics': 'off',
  'moga.launcher': 'off',
  'moga.onboarded': '1',
  'moga.setup': 'done',
  'moga.seen-version': '9.9.9',
};

/** `open` of nsh/test with what a test of the whole Studio needs, each overridden by the test's own `options`. Its
 * `screenshot` is `picture` (pictures.ts). */
export async function open(entry: string, options: Parameters<typeof openApp>[1] = {}): Promise<Studio> {
  const app = (await openApp(entry, { platform: 'macos', network: 'live', ...options, storage: { ...STORED, ...options?.storage } })) as Studio;
  const shoot = app.screenshot.bind(app);
  app.screenshot = async (path) => {
    let bytes = new Uint8Array();
    await saved(async () => (bytes = (await shoot(path)) as Uint8Array<ArrayBuffer>));
    return bytes;
  };
  app.staged = async (o) => app.waitFor((await saved(() => shoot())) ? 'id:stage-ready' : 'id:stage', o);
  return app;
}
