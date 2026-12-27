// The Studio as a test opens it: on a desktop, past the first run, on the `moga serve` that MOGA_SERVER names
// (scripts/studio-ui.ts gives each test file one of its own; else the one on the default port). A test that is on
// studio/test/ci.txt runs in CI without a window. The same test takes its pictures with `--target`.
import { open as openApp, type App } from 'nsh/test';
import { saved } from './pictures';

export { THEMES } from './pictures';

export type Studio = App & {
  /** The composition is on the preview: drawn, where a platform draws it. */
  staged(options?: { timeout?: number }): Promise<void>;
  /** Opens composition `name` from the palette, in its tab. */
  film(name: string): Promise<void>;
  /** What the Studio reads by itself has been read: it asked for nothing for a second. An edit timed before that waits
   * its turn behind the reads of a project just opened. */
  settled(): Promise<void>;
  /** Right-clicks `on` and picks `label` in the menu that opens: the system's on a desktop, else the page's. */
  choose(on: string, label: string): Promise<void>;
};

/** Said or asked again and again while a window is open: never done. */
const ALWAYS = /\/(presence_set|feedback_state|working_projects|cloud_sync_status|analytics|events)$/;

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
  // with no window nothing draws: there the clock says the composition has come, where the stage is there before it
  app.staged = async (o) => app.waitFor((await saved(() => shoot())) ? 'id:stage-ready' : 'id:clock', o);
  app.film = async (name) => {
    // a project just read opens a composition, whose clock this is: until then the palette has none to list
    await app.waitFor('id:clock', { timeout: 30000 });
    await app.keyboard.press('mod+k');
    await app.type('id:palette-input', name);
    await app.waitFor(`id:palette-row-composition:${name}`, { timeout: 5000 });
    await app.press(`id:palette-row-composition:${name}`);
    await app.waitFor(`id:tab-tsx-compositions/${name}.tsx`, { timeout: 5000 });
  };
  app.settled = async () => {
    const asked = () => app.requests().filter((r) => !ALWAYS.test(r.url)).length;
    for (let was = -1; was !== asked();) {
      was = asked();
      await app.wait(1000);
    }
  };
  app.choose = async (on, label) => {
    // the pointer is over what it presses, which some menus go by (a clip's)
    await app.hover(on);
    await app.rightClick(on);
    await app.waitUntil(() => app.menu() !== null || app.shows(`text:${label}`), { timeout: 5000 });
    if (app.menu()) await app.chooseMenuItem(label);
    else await app.press(`text:${label}`);
  };
  return app;
}
