import type { App } from 'nsh/test';

/** The themes a test goes through: both where it takes pictures, light alone in CI, where nothing is drawn and the
 * second time through would check the same again (scripts/studio-ui.ts sets it). */
export const THEMES: readonly ('light' | 'dark')[] = process.env.MOGA_TEST_THEME === 'light' ? ['light'] : ['light', 'dark'];

const drawsNothing = (e: unknown) => /needs a real platform/.test(String(e));

/** A picture of the app, for a person to look at: saved where a platform draws it (`nsh test --target`). A run without a
 * window draws nothing, so the test goes on, and checks what it checks. False when nothing was drawn. */
export const picture = (app: App, path?: string): Promise<boolean> => saved(() => app.screenshot(path));

export const saved = (shoot: () => Promise<Uint8Array>): Promise<boolean> =>
  shoot().then(
    () => true,
    (e) => {
      if (drawsNothing(e)) return false;
      throw e;
    },
  );
